use crate::format::{Instance, Mesh, Scene};
use anyhow::{Context, Result, ensure};
use gltf::{
    Accessor, Node,
    accessor::{DataType, Dimensions},
    mesh::{Mode, Semantic},
};
use ring::digest;
use serde::Deserialize;
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    io::{BufReader, Read},
    path::Path,
};

pub fn models(root: &Path) -> Result<Vec<String>> {
    let mut names = Vec::new();
    for file in fs::read_dir(root)? {
        let path = file?.path();
        if path.extension().is_some_and(|ext| ext == "glb") {
            let name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .context("Invalid file name")?;
            crate::format::check_name(name)?;
            names.push(name.to_owned());
        }
    }
    names.sort();
    ensure!(!names.is_empty(), "No GLB models found");
    Ok(names)
}

pub fn hash(path: &Path) -> Result<String> {
    let mut input = BufReader::new(File::open(path)?);
    let mut hash = digest::Context::new(&digest::SHA256);
    let mut buf = [0; 65536];
    loop {
        let count = input.read(&mut buf)?;
        if count == 0 {
            break;
        }
        hash.update(&buf[..count]);
    }
    Ok(hash
        .finish()
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

#[derive(Deserialize)]
struct Extras {
    ca_object_id: String,
    ca_structure_id: String,
    ca_full_name: String,
    ca_layers_json: String,
}

fn world(parent: [[f32; 4]; 4], local: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    std::array::from_fn(|col| {
        std::array::from_fn(|row| (0..4).map(|k| parent[k][row] * local[col][k]).sum())
    })
}

fn collect(
    node: Node<'_>,
    parent: [[f32; 4]; 4],
    objects: &mut BTreeMap<usize, Vec<Instance>>,
) -> Result<()> {
    let transform = world(parent, node.transform().matrix());
    if let Some(mesh) = node.mesh() {
        let raw = node.extras().as_ref().context("Missing object metadata")?;
        let extras: Extras = serde_json::from_str(raw.get())?;
        ensure!(!extras.ca_object_id.is_empty(), "Empty object ID");
        objects.entry(mesh.index()).or_default().push(Instance {
            object_id: extras.ca_object_id,
            structure_id: extras.ca_structure_id,
            name: extras.ca_full_name,
            layers: serde_json::from_str(&extras.ca_layers_json)?,
            transform,
        });
    }
    for child in node.children() {
        collect(child, transform, objects)?;
    }
    Ok(())
}

fn data<'a>(blob: &'a [u8], accessor: &Accessor<'_>) -> Result<&'a [u8]> {
    let view = accessor.view().context("Missing buffer view")?;
    ensure!(
        view.buffer().index() == 0 && view.stride().is_none() && accessor.sparse().is_none(),
        "Expected tightly packed binary data"
    );
    let size = accessor
        .count()
        .checked_mul(accessor.size())
        .context("Accessor size overflow")?;
    let offset = accessor.offset();
    ensure!(
        offset <= view.length() && size <= view.length() - offset,
        "Accessor outside view"
    );
    let start = view
        .offset()
        .checked_add(offset)
        .context("Invalid buffer offset")?;
    blob.get(start..)
        .and_then(|tail| tail.get(..size))
        .context("Invalid geometry range")
}

pub struct System<'a> {
    pub name: String,
    pub scene: Scene,
    pub geometry: Vec<[&'a [u8]; 4]>,
}

pub fn systems(glb: &gltf::Gltf) -> Result<Vec<System<'_>>> {
    let blob = glb.blob.as_deref().context("Missing GLB buffer")?;
    let scene = glb.default_scene().context("Missing scene")?;
    let root = scene.nodes().next().context("Missing root")?;
    ensure!(
        scene.nodes().count() == 1 && root.mesh().is_none(),
        "Expected a single anatomy root"
    );
    ensure!(
        glb.textures().count() == 0 && glb.animations().count() == 0 && glb.skins().count() == 0,
        "Only static plastic-gib models are supported"
    );
    let meshes: Vec<_> = glb.meshes().collect();
    let mut used = HashSet::new();
    let mut result = Vec::new();
    for system in root.children() {
        let mut objects = BTreeMap::new();
        collect(system.clone(), root.transform().matrix(), &mut objects)?;
        let mut scene = Scene {
            meshes: Vec::new(),
            materials: BTreeMap::new(),
        };
        let mut geometry = Vec::new();
        for (id, instances) in objects {
            used.insert(id);
            let mesh = &meshes[id];
            ensure!(
                mesh.primitives().count() == 1,
                "Expected one primitive per mesh"
            );
            let primitive = mesh.primitives().next().context("Missing primitive")?;
            ensure!(primitive.mode() == Mode::Triangles, "Expected triangles");
            let pos = primitive
                .get(&Semantic::Positions)
                .context("Missing positions")?;
            let normal = primitive
                .get(&Semantic::Normals)
                .context("Missing normals")?;
            let color = primitive
                .get(&Semantic::Colors(0))
                .context("Missing color")?;
            let indices = primitive.indices().context("Missing indices")?;
            ensure!(
                [&pos, &normal]
                    .iter()
                    .all(|a| a.data_type() == DataType::F32
                        && a.dimensions() == Dimensions::Vec3
                        && a.count() == pos.count()),
                "Invalid positions or normals"
            );
            ensure!(
                color.data_type() == DataType::U16
                    && color.dimensions() == Dimensions::Vec4
                    && color.normalized()
                    && color.count() == pos.count(),
                "Expected normalized RGBA16"
            );
            ensure!(
                matches!(indices.data_type(), DataType::U16 | DataType::U32)
                    && indices.count() % 3 == 0,
                "Invalid indices"
            );
            let parts = [
                data(blob, &pos)?,
                data(blob, &normal)?,
                data(blob, &color)?,
                data(blob, &indices)?,
            ];
            let material = primitive.material().index().context("Missing material")?;
            if let std::collections::btree_map::Entry::Vacant(entry) =
                scene.materials.entry(material)
            {
                entry.insert(serde_json::to_value(&glb.as_json().materials[material])?);
            }
            scene.meshes.push(Mesh {
                id,
                material,
                index_width: indices.size(),
                lengths: parts.map(|p| p.len()),
                instances,
            });
            geometry.push(parts);
        }
        let name = system
            .name()
            .context("Missing system name")?
            .split(" / ")
            .last()
            .unwrap()
            .to_owned();
        result.push(System {
            name,
            scene,
            geometry,
        });
    }
    ensure!(used.len() == meshes.len(), "Unassigned meshes");
    Ok(result)
}
