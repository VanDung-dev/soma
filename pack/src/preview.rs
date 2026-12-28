use crate::source::{self, System};
use anyhow::{Context, Result, ensure};
use image::{ImageFormat, Rgba, RgbaImage, imageops};
use std::{collections::HashSet, fs, fs::File, io::Cursor, path::Path};

mod render;
mod views;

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

fn geometry(name: &str, systems: &[System<'_>]) -> Result<Vec<render::Geometry>> {
    let first_layer = matches!(name, "eukaryotic-cell" | "secondary-oocyte" | "sperm");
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
            if first_layer {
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

pub fn has_view(name: &str) -> bool {
    views::angle(name).is_some()
}

pub fn png(name: &str, systems: &[System<'_>]) -> Result<Vec<u8>> {
    let view = views::angle(name).context("Missing model preview angle")?;
    let image = render::image(&geometry(name, systems)?, view, SIZE)?;
    let mut output = Cursor::new(Vec::new());
    image.write_to(&mut output, ImageFormat::Png)?;
    Ok(output.into_inner())
}

fn candidates(name: &str, systems: &[System<'_>]) -> Result<RgbaImage> {
    let model = geometry(name, systems)?;
    let size = CANDIDATE_SIZE;
    let mut sheet = RgbaImage::from_pixel(4 * size, 2 * size, Rgba([38, 42, 41, 255]));
    for (i, view) in CANDIDATES.into_iter().enumerate() {
        let image = render::image(&model, view, size)?;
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
        if !has_view(&name) {
            continue;
        }
        let glb = gltf::Gltf::from_reader(File::open(source.join(format!("{name}.glb")))?)?;
        let systems = source::systems(&glb)?;
        if compare {
            candidates(&name, &systems)
                .with_context(|| name.clone())?
                .save(stage.path().join(format!("{name}.png")))?;
        } else {
            let bytes = png(&name, &systems).with_context(|| name.clone())?;
            fs::write(stage.path().join(format!("{name}.png")), bytes)?;
        }
        count += 1;
    }
    ensure!(count > 0, "No small models found");
    fs::rename(stage.path(), output)?;
    println!("previews={count} output={}", output.display());
    Ok(())
}
