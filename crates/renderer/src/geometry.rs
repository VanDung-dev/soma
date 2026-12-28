use glam::{Mat3, Mat4, Vec3};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Bounds {
    pub min: Vec3,
    pub max: Vec3,
}

impl Bounds {
    pub fn center(self) -> Vec3 {
        (self.min + self.max) * 0.5
    }
    pub fn radius(self) -> f32 {
        (self.max - self.min).length() * 0.5
    }
    pub fn translated(self, offset: Vec3) -> Self {
        Self {
            min: self.min + offset,
            max: self.max + offset,
        }
    }
    pub fn shadow_matrix_at(center: Vec3, radius: f32, light: Vec3) -> Mat4 {
        let radius = radius.max(1e-6);
        glam::camera::rh::proj::opengl::orthographic(
            -radius,
            radius,
            -radius,
            radius,
            radius,
            radius * 3.0,
        ) * glam::camera::rh::view::look_at_mat4(center + light * radius * 2.0, center, Vec3::Y)
    }
    pub fn union(self, other: Self) -> Self {
        Self {
            min: self.min.min(other.min),
            max: self.max.max(other.max),
        }
    }

    pub fn intersection(self, other: Self) -> Option<Self> {
        let min = self.min.max(other.min);
        let max = self.max.min(other.max);
        min.cmple(max).all().then_some(Self { min, max })
    }

    pub fn projected_range(self, direction: Vec3) -> [f32; 2] {
        let center = self.center().dot(direction);
        let extent = ((self.max - self.min) * 0.5).dot(direction.abs());
        [center - extent, center + extent]
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Primitive {
    pub source_id: String,
    #[serde(skip)]
    pub vertices: Vec<f32>,
    #[serde(skip)]
    pub indices: Vec<u32>,
    pub bounds: Bounds,
    pub color: [f32; 4],
    pub cut_color: [f32; 3],
    pub roughness: f32,
    pub metallic: f32,
    pub specular: f32,
    pub subsurface: f32,
    pub double_sided: bool,
    pub blend: bool,
    pub alpha_cutoff: f32,
    pub active: bool,
    pub visible: bool,
}

pub(crate) fn transform_mesh(
    transform: Mat4,
    positions: &[[f32; 3]],
    normals: &[[f32; 3]],
    indices: &mut [u32],
) -> Result<(Vec<f32>, Bounds), String> {
    if positions.is_empty() || positions.len() != normals.len() {
        return Err("Invalid position/normal counts".into());
    }
    let normal_matrix = Mat3::from_mat4(transform).inverse().transpose();
    if indices.is_empty()
        || !indices.len().is_multiple_of(3)
        || indices.iter().any(|&i| i as usize >= positions.len())
    {
        return Err("Invalid triangle indices".into());
    }
    if transform.determinant() < 0.0 {
        for tri in indices.as_chunks_mut::<3>().0 {
            tri.swap(1, 2);
        }
    }
    let mut bounds = Bounds {
        min: Vec3::splat(f32::INFINITY),
        max: Vec3::splat(f32::NEG_INFINITY),
    };
    let mut vertices = Vec::with_capacity(positions.len() * 6);
    for (p, n) in positions.iter().zip(normals) {
        let p = transform.transform_point3(Vec3::from_array(*p));
        let n = (normal_matrix * Vec3::from_array(*n)).normalize_or_zero();
        if !p.is_finite() || !n.is_finite() || n.length_squared() < 0.5 {
            return Err("Non-finite positions or invalid normals".into());
        }
        bounds.min = bounds.min.min(p);
        bounds.max = bounds.max.max(p);
        vertices.extend_from_slice(&p.to_array());
        vertices.extend_from_slice(&n.to_array());
    }
    Ok((vertices, bounds))
}

pub fn part_pick_rgb(index: usize) -> [u8; 3] {
    let [r, g, b, _] = ((index + 1) as u32).to_le_bytes();
    [r, g, b]
}
