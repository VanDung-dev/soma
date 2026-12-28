use super::Scene;
use crate::{Bounds, Primitive, geometry::transform_mesh};
use glam::Mat4;
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize)]
struct System {
    meshes: Vec<Mesh>,
    materials: BTreeMap<usize, Material>,
}

#[derive(Deserialize)]
struct Material {
    #[serde(rename = "pbrMetallicRoughness")]
    pbr: Pbr,
    #[serde(rename = "alphaMode", default)]
    alpha_mode: String,
    #[serde(default)]
    extras: MaterialExtras,
}

#[derive(Default, Deserialize)]
struct MaterialExtras {
    ca_source_parameters_json: Option<String>,
}

impl Material {
    fn source_opacity(&self) -> Option<f32> {
        if self.alpha_mode != "BLEND" {
            return None;
        }
        let source = self.extras.ca_source_parameters_json.as_deref()?;
        let parameters: serde_json::Value = serde_json::from_str(source).ok()?;
        let opacity = parameters["extensions"]["3D4M_material"]["defaultOpacity"].as_f64()?;
        (0.0..=1.0).contains(&opacity).then_some(opacity as f32)
    }
}

#[derive(Deserialize)]
struct Pbr {
    #[serde(rename = "baseColorFactor", default = "white")]
    color: [f32; 4],
}

fn white() -> [f32; 4] {
    [1.0; 4]
}

#[derive(Deserialize)]
struct Mesh {
    material: usize,
    index_width: usize,
    lengths: [usize; 4],
    instances: Vec<Instance>,
}

#[derive(Deserialize)]
struct Instance {
    object_id: String,
    transform: [[f32; 4]; 4],
}

fn vectors(bytes: &[u8]) -> Vec<[f32; 3]> {
    bytes
        .as_chunks::<12>()
        .0
        .iter()
        .map(|v| {
            std::array::from_fn(|i| f32::from_le_bytes(v[i * 4..i * 4 + 4].try_into().unwrap()))
        })
        .collect()
}

impl Scene {
    pub fn from_plastic_system(bytes: &[u8]) -> Result<(Self, Vec<u16>), String> {
        let (header, bytes) = bytes.split_at_checked(4).ok_or("Missing system header")?;
        let length = u32::from_le_bytes(header.try_into().unwrap()) as usize;
        let (json, mut geometry) = bytes
            .split_at_checked(length)
            .ok_or("Missing system metadata")?;
        let system: System = serde_json::from_slice(json).map_err(|error| error.to_string())?;
        let materials: BTreeMap<_, _> = system
            .materials
            .iter()
            .map(|(&id, material)| (id, (material.pbr.color, material.source_opacity())))
            .collect();
        let mut parts = Vec::new();
        let mut vertex_colors = Vec::new();
        for mesh in system.meshes {
            let [p, n, c, i] = mesh.lengths;
            if p == 0
                || p % 12 != 0
                || n != p
                || c != p / 12 * 8
                || !matches!(mesh.index_width, 2 | 4)
                || i % mesh.index_width != 0
                || mesh.instances.is_empty()
            {
                return Err("Invalid plastic mesh".into());
            }
            let mut take = |size| {
                let (data, rest) = geometry
                    .split_at_checked(size)
                    .ok_or("Truncated plastic mesh")?;
                geometry = rest;
                Ok::<_, &str>(data)
            };
            let positions = vectors(take(p)?);
            let normals = vectors(take(n)?);
            let &(mut color, opacity) = materials
                .get(&mesh.material)
                .ok_or("Unknown plastic material")?;
            let colors: Vec<u16> = take(c)?
                .as_chunks::<2>()
                .0
                .iter()
                .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
                .collect();
            let mut total = [0.0; 3];
            for rgba in colors.as_chunks::<4>().0 {
                for (sum, &value) in total.iter_mut().zip(rgba) {
                    *sum += f64::from(value);
                }
            }
            let scale = (p / 12) as f64 * f64::from(u16::MAX);
            let cut_color =
                std::array::from_fn(|channel| color[channel] * (total[channel] / scale) as f32);
            let translucent = colors
                .as_chunks::<4>()
                .0
                .iter()
                .any(|rgba| rgba[3] < u16::MAX);
            if !translucent && color[3] == 1.0 {
                color[3] = opacity.unwrap_or(1.0);
            }
            let indices: Vec<u32> = take(i)?
                .chunks_exact(mesh.index_width)
                .map(|v| {
                    if v.len() == 2 {
                        u16::from_le_bytes([v[0], v[1]]) as u32
                    } else {
                        u32::from_le_bytes(v.try_into().unwrap())
                    }
                })
                .collect();
            for instance in mesh.instances {
                let transform = Mat4::from_cols_array_2d(&instance.transform);
                let mut indices = indices.clone();
                let (vertices, bounds) =
                    transform_mesh(transform, &positions, &normals, &mut indices)?;
                vertex_colors.extend_from_slice(&colors);
                parts.push(Primitive {
                    source_id: instance.object_id,
                    vertices,
                    indices,
                    bounds,
                    color,
                    cut_color,
                    roughness: 0.6,
                    metallic: 0.0,
                    specular: 0.04,
                    subsurface: 0.0,
                    double_sided: true,
                    blend: translucent || color[3] < 1.0,
                    alpha_cutoff: 0.0,
                    active: true,
                    visible: true,
                });
            }
        }
        if !geometry.is_empty() {
            return Err("Unexpected plastic geometry".into());
        }
        let bounds = parts
            .iter()
            .map(|part| part.bounds)
            .reduce(Bounds::union)
            .ok_or("Empty system")?;
        let scene = Self {
            parts,
            bounds,
            selected: String::new(),
        };
        Ok((scene, vertex_colors))
    }
}
