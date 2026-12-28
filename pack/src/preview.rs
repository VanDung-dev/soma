use crate::{
    format::NOTES,
    source::{self, System},
};
use anyhow::{Context, Result, ensure};
use image::{ImageFormat, Rgba, RgbaImage, imageops};
use serde::Deserialize;
use std::{collections::HashSet, fs, fs::File, io::Cursor, path::Path};

mod render;

const SIZE: u32 = 512;
const CANDIDATE_SIZE: u32 = 224;
const CANDIDATES: [[f32; 3]; 8] = [
    [0., 0., 0.],
    [35., 18., 0.],
    [90., 0., 0.],
    [145., 18., 0.],
    [180., 0., 0.],
    [-90., 0., 0.],
    [-35., 18., 0.],
    [0., 90., 0.],
];

#[derive(Deserialize)]
struct Notes {
    preview: Option<View>,
}

#[derive(Deserialize)]
pub struct View {
    angle: [f32; 3],
    #[serde(default)]
    first_layer: bool,
}

pub fn view(source: &Path, name: &str) -> Result<Option<View>> {
    let path = source.join(name).join(NOTES);
    if !path.exists() {
        return Ok(None);
    }
    let notes: Notes = serde_json::from_slice(&fs::read(&path)?)
        .with_context(|| format!("Invalid {}", path.display()))?;
    Ok(notes.preview)
}

fn geometry(view: &View, systems: &[System<'_>]) -> Result<Vec<render::Geometry>> {
    systems
        .iter()
        .map(|system| {
            let header = serde_json::to_vec(&system.scene)?;
            let mut bytes = Vec::with_capacity(
                4 + header.len()
                    + system
                        .geometry
                        .iter()
                        .flatten()
                        .map(|block| block.len())
                        .sum::<usize>(),
            );
            bytes.extend_from_slice(&u32::try_from(header.len())?.to_le_bytes());
            bytes.extend_from_slice(&header);
            for block in system.geometry.iter().flatten() {
                bytes.extend_from_slice(block);
            }
            let (mut scene, colors) =
                renderer::Scene::from_plastic_system(&bytes).map_err(anyhow::Error::msg)?;
            if view.first_layer {
                let ids: HashSet<_> = system
                    .scene
                    .meshes
                    .iter()
                    .flat_map(|mesh| &mesh.instances)
                    .filter(|instance| instance.layers.contains(&0))
                    .map(|instance| instance.object_id.as_str())
                    .collect();
                for part in &mut scene.parts {
                    part.visible = ids.contains(part.source_id.as_str());
                }
            }
            Ok(render::Geometry { scene, colors })
        })
        .collect()
}

pub fn png(view: &View, systems: &[System<'_>]) -> Result<Vec<u8>> {
    let image = render::image(&geometry(view, systems)?, view.angle, SIZE)?;
    let mut output = Cursor::new(Vec::new());
    image.write_to(&mut output, ImageFormat::Png)?;
    Ok(output.into_inner())
}

fn candidates(view: &View, systems: &[System<'_>]) -> Result<RgbaImage> {
    let model = geometry(view, systems)?;
    let size = CANDIDATE_SIZE;
    let mut sheet = RgbaImage::from_pixel(4 * size, 2 * size, Rgba([38, 42, 41, 255]));
    for (i, angle) in CANDIDATES.into_iter().enumerate() {
        let image = render::image(&model, angle, size)?;
        imageops::overlay(
            &mut sheet,
            &image,
            (i as i64 % 4) * i64::from(size),
            (i as i64 / 4) * i64::from(size),
        );
    }
    Ok(sheet)
}

pub fn previews(source: &Path, output: &Path, compare: bool) -> Result<()> {
    let names = source::models(source)?;
    ensure!(!output.exists(), "Use a new preview directory");
    let stage = tempfile::tempdir_in(
        output
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .unwrap_or(Path::new(".")),
    )?;
    let mut count = 0;
    for name in names {
        let Some(view) = view(source, &name)? else {
            continue;
        };
        let glb = gltf::Gltf::from_reader(File::open(source.join(format!("{name}.glb")))?)?;
        let systems = source::systems(&glb)?;
        if compare {
            candidates(&view, &systems)
                .with_context(|| name.clone())?
                .save(stage.path().join(format!("{name}.png")))?;
        } else {
            let bytes = png(&view, &systems).with_context(|| name.clone())?;
            fs::write(stage.path().join(format!("{name}.png")), bytes)?;
        }
        count += 1;
    }
    ensure!(count > 0, "No small models found");
    fs::rename(stage.path(), output)?;
    println!("previews={count} output={}", output.display());
    Ok(())
}
