use crate::Bounds;
use glam::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SlicePlane {
    #[default]
    Axial,
    Coronal,
    Sagittal,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ImagingTechnique {
    #[default]
    Ct,
    Mri,
    Angiography,
    Radiograph,
    Mammogram,
}

impl ImagingTechnique {
    pub fn is_projection(self) -> bool {
        matches!(self, Self::Angiography | Self::Radiograph | Self::Mammogram)
    }

    pub fn slice_tone(self, surface: &AxialSurface) -> u8 {
        match (self, surface.tissue) {
            (Self::Ct, TissueKind::Bone) => 232,
            (Self::Ct, TissueKind::Lung) => 48,
            (Self::Ct, TissueKind::Fluid) => 65,
            (Self::Mri, TissueKind::Bone) => 29,
            (Self::Mri, TissueKind::Lung) => 23,
            (Self::Mri, TissueKind::Fluid) => 218,
            (Self::Mri, TissueKind::Vascular) => 87,
            (Self::Mri, TissueKind::Soft) => 45 + (f32::from(surface.tone) * 0.62) as u8,
            _ => surface.tone,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum TissueKind {
    #[default]
    Soft,
    Bone,
    Vascular,
    Lung,
    Fluid,
}

impl SlicePlane {
    pub fn basis(self) -> [Vec3; 3] {
        match self {
            Self::Axial => [Vec3::X, Vec3::Z, Vec3::Y],
            Self::Coronal => [Vec3::X, Vec3::Y, Vec3::Z],
            Self::Sagittal => [Vec3::NEG_Z, Vec3::Y, Vec3::NEG_X],
        }
    }
}

#[derive(Clone, Copy)]
pub struct AxialFrame {
    pub edges: [f32; 4],
    plane: SlicePlane,
    start: f32,
    end: f32,
}

impl AxialFrame {
    pub fn new(bounds: Bounds) -> Self {
        Self::for_plane(bounds, SlicePlane::Axial)
    }

    pub fn for_plane(bounds: Bounds, plane: SlicePlane) -> Self {
        let center = bounds.center();
        let size = bounds.max - bounds.min;
        let [horizontal, vertical, normal] = plane.basis();
        let u = center.dot(horizontal);
        let v = center.dot(vertical);
        let half = size
            .dot(horizontal.abs())
            .max(size.dot(vertical.abs()))
            .max(f32::EPSILON)
            * 0.56;
        let near = bounds.min.dot(normal);
        let far = bounds.max.dot(normal);
        let inset = size.dot(normal.abs()) * 0.005;
        Self {
            edges: [u - half, v - half, u + half, v + half],
            plane,
            start: near.max(far) - inset,
            end: near.min(far) + inset,
        }
    }

    pub fn level(self, position: u8) -> f32 {
        self.start + (self.end - self.start) * (f32::from(position.min(100)) / 100.0)
    }

    pub fn basis(self) -> [Vec3; 3] {
        self.plane.basis()
    }

    pub(crate) fn project(self, point: Vec3, size: f32) -> Vec2 {
        let [horizontal, vertical, _] = self.basis();
        let [left, bottom, right, top] = self.edges;
        Vec2::new(
            (point.dot(horizontal) - left) / (right - left),
            (top - point.dot(vertical)) / (top - bottom),
        ) * size
    }
}

pub struct AxialSurface {
    pub tone: u8,
    pub tissue: TissueKind,
    pub triangles: Vec<[Vec3; 3]>,
}

impl AxialSurface {
    pub fn append_indexed(
        &mut self,
        vertices: &[f32],
        indices: &[u32],
        base: u32,
    ) -> Result<(), String> {
        let position = |index: u32| {
            let offset = index.checked_sub(base)? as usize * 6;
            let vertex = vertices.get(offset..offset + 3)?;
            Some(Vec3::new(vertex[0], vertex[1], vertex[2]))
        };
        for triangle in indices.chunks_exact(3) {
            let [Some(a), Some(b), Some(c)] = [
                position(triangle[0]),
                position(triangle[1]),
                position(triangle[2]),
            ] else {
                return Err("Axial triangle index is outside the vertex buffer".into());
            };
            self.triangles.push([a, b, c]);
        }
        Ok(())
    }
}

pub struct AxialImage {
    size: usize,
    pixels: Vec<usize>,
    markers: Vec<Option<[f32; 2]>>,
    tones: Option<Vec<u8>>,
}

impl AxialImage {
    pub fn render(size: usize, frame: AxialFrame, level: f32, surfaces: &[AxialSurface]) -> Self {
        if size == 0 {
            return Self {
                size,
                pixels: Vec::new(),
                markers: vec![None; surfaces.len()],
                tones: None,
            };
        }
        let mut pixels = vec![0; size * size];
        let mut rows = vec![Vec::new(); size];
        let [_, _, normal] = frame.basis();
        for (index, surface) in surfaces.iter().enumerate() {
            for row in &mut rows {
                row.clear();
            }
            for triangle in &surface.triangles {
                let Some([a, b]) = intersect(triangle, normal, level) else {
                    continue;
                };
                let a = frame.project(a, size as f32);
                let b = frame.project(b, size as f32);
                let first = pixel_edge(a.y.min(b.y), size);
                let end = pixel_edge(a.y.max(b.y), size);
                for (y, row) in rows.iter_mut().enumerate().take(end).skip(first) {
                    let fraction = (y as f32 + 0.5 - a.y) / (b.y - a.y);
                    row.push(a.x + fraction * (b.x - a.x));
                }
            }
            for (row, pixels) in rows.iter_mut().zip(pixels.chunks_exact_mut(size)) {
                row.sort_unstable_by(f32::total_cmp);
                for pair in row.chunks_exact(2) {
                    let start = pixel_edge(pair[0], size);
                    let end = pixel_edge(pair[1], size);
                    for pixel in &mut pixels[start..end] {
                        if *pixel == 0 || surfaces[*pixel - 1].tone <= surface.tone {
                            *pixel = index + 1;
                        }
                    }
                }
            }
        }
        let markers = markers(&pixels, size, surfaces.len());
        Self {
            size,
            pixels,
            markers,
            tones: None,
        }
    }

    pub(crate) fn projected(size: usize, pixels: Vec<usize>, tones: Vec<u8>, count: usize) -> Self {
        let markers = markers(&pixels, size, count);
        Self {
            size,
            pixels,
            markers,
            tones: Some(tones),
        }
    }

    pub fn tones(&self) -> Option<&[u8]> {
        self.tones.as_deref()
    }

    pub fn largest_markers(&self, limit: usize) -> Vec<usize> {
        let mut counts = vec![0; self.markers.len()];
        for &id in &self.pixels {
            if let Some(index) = id.checked_sub(1) {
                counts[index] += 1;
            }
        }
        let mut indices: Vec<_> = (0..counts.len())
            .filter(|&index| counts[index] > 0)
            .collect();
        indices.sort_by_key(|&index| std::cmp::Reverse(counts[index]));
        indices.truncate(limit);
        indices
    }

    pub fn pixels(&self) -> &[usize] {
        &self.pixels
    }

    pub fn markers(&self) -> &[Option<[f32; 2]>] {
        &self.markers
    }

    pub fn pick(&self, x: f32, y: f32) -> Option<usize> {
        if !(0.0..1.0).contains(&x) || !(0.0..1.0).contains(&y) {
            return None;
        }
        let x = (x * self.size as f32) as usize;
        let y = (y * self.size as f32) as usize;
        self.pixels.get(y * self.size + x)?.checked_sub(1)
    }
}

pub(crate) fn pixel_edge(value: f32, size: usize) -> usize {
    (value - 0.5).ceil().clamp(0.0, size as f32) as usize
}

fn intersect(triangle: &[Vec3; 3], normal: Vec3, level: f32) -> Option<[Vec3; 2]> {
    let mut points = [Vec3::ZERO; 2];
    let mut count = 0;
    for (a, b) in [
        (triangle[0], triangle[1]),
        (triangle[1], triangle[2]),
        (triangle[2], triangle[0]),
    ] {
        let a_depth = a.dot(normal);
        let b_depth = b.dot(normal);
        if (a_depth > level) != (b_depth > level) {
            points[count] = a.lerp(b, (level - a_depth) / (b_depth - a_depth));
            count += 1;
        }
    }
    (count == 2).then_some(points)
}

fn markers(pixels: &[usize], size: usize, count: usize) -> Vec<Option<[f32; 2]>> {
    let mut sums = vec![(Vec2::ZERO, 0); count];
    for (index, &id) in pixels.iter().enumerate().filter(|(_, id)| **id != 0) {
        let (sum, count) = &mut sums[id - 1];
        *sum += Vec2::new((index % size) as f32, (index / size) as f32);
        *count += 1;
    }
    let centers: Vec<_> = sums
        .into_iter()
        .map(|(sum, count)| sum / count.max(1) as f32)
        .collect();
    let mut nearest = vec![(f32::INFINITY, None); count];
    for (index, &id) in pixels.iter().enumerate().filter(|(_, id)| **id != 0) {
        let point = Vec2::new((index % size) as f32, (index / size) as f32);
        let distance = point.distance_squared(centers[id - 1]);
        if distance < nearest[id - 1].0 {
            nearest[id - 1] = (distance, Some(((point + 0.5) / size as f32).to_array()));
        }
    }
    nearest.into_iter().map(|(_, point)| point).collect()
}
