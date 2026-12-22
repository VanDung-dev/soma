use crate::{AxialSection, Bounds};
use glam::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SlicePlane {
    #[default]
    Axial,
    AxialInferior,
    Coronal,
    CoronalPosterior,
    Sagittal,
    SagittalRight,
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
    pub const ALL: [Self; 6] = [
        Self::Axial,
        Self::AxialInferior,
        Self::Coronal,
        Self::CoronalPosterior,
        Self::Sagittal,
        Self::SagittalRight,
    ];

    pub fn basis(self) -> [Vec3; 3] {
        match self {
            Self::Axial => [Vec3::NEG_X, Vec3::Z, Vec3::Y],
            Self::AxialInferior => [Vec3::X, Vec3::Z, Vec3::Y],
            Self::Coronal => [Vec3::X, Vec3::Y, Vec3::Z],
            Self::CoronalPosterior => [Vec3::NEG_X, Vec3::Y, Vec3::Z],
            Self::Sagittal => [Vec3::NEG_Z, Vec3::Y, Vec3::NEG_X],
            Self::SagittalRight => [Vec3::Z, Vec3::Y, Vec3::NEG_X],
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AxialRegionLimits {
    pub min: [Option<f32>; 3],
    pub max: [Option<f32>; 3],
    pub clip: Option<[f32; 4]>,
}

impl AxialRegionLimits {
    pub fn resolve(&self, source: Bounds) -> Result<Bounds, String> {
        let mut bounds = source;
        for axis in 0..3 {
            if let Some(min) = self.min[axis] {
                if !min.is_finite() {
                    return Err("Invalid radiology region minimum".into());
                }
                bounds.min[axis] = bounds.min[axis].max(min);
            }
            if let Some(max) = self.max[axis] {
                if !max.is_finite() {
                    return Err("Invalid radiology region maximum".into());
                }
                bounds.max[axis] = bounds.max[axis].min(max);
            }
        }
        if !bounds.min.is_finite() || !bounds.max.is_finite() || !bounds.min.cmplt(bounds.max).all()
        {
            return Err("The radiology region has no volume".into());
        }
        Ok(bounds)
    }

    pub fn clipping_plane(&self, bounds: Bounds) -> Result<Option<[f32; 4]>, String> {
        let Some([x, y, z, offset]) = self.clip else {
            return Ok(None);
        };
        let normal = Vec3::new(x, y, z);
        let length = normal.length();
        if !normal.is_finite()
            || !offset.is_finite()
            || !length.is_finite()
            || length <= f32::EPSILON
        {
            return Err("Invalid scan region clipping plane".into());
        }
        let normal = normal / length;
        let offset = offset / length;
        let [near, far] = bounds.projected_range(normal);
        if offset <= near {
            return Err("The scan region has no volume".into());
        }
        Ok((offset < far).then_some(normal.extend(offset).to_array()))
    }
}

#[derive(Clone, Copy)]
pub struct AxialFrame {
    pub edges: [f32; 4],
    bounds: Bounds,
    basis: [Vec3; 3],
    view: Vec3,
    plane: Option<SlicePlane>,
    region_clip: Option<[f32; 4]>,
    start: f32,
    end: f32,
}

impl AxialFrame {
    pub fn new(bounds: Bounds) -> Self {
        Self::for_plane(bounds, SlicePlane::Axial)
    }

    pub fn for_plane(bounds: Bounds, plane: SlicePlane) -> Self {
        Self::for_region(bounds, plane, None)
    }

    pub fn for_region(bounds: Bounds, plane: SlicePlane, region_clip: Option<[f32; 4]>) -> Self {
        let basis = plane.basis();
        let view = basis[0].cross(basis[1]);
        Self::from_basis(bounds, basis, view, Some(plane), region_clip)
    }

    pub fn for_boundary(bounds: Bounds, clip: [f32; 4]) -> Self {
        let normal = Vec3::new(clip[0], clip[1], clip[2]);
        let reference = if normal.z.abs() < 0.9 {
            Vec3::Z
        } else {
            Vec3::X
        };
        let vertical = normal.cross(reference).normalize();
        let horizontal = vertical.cross(normal).normalize();
        let basis = [horizontal, vertical, normal];
        Self::from_basis(bounds, basis, horizontal.cross(vertical), None, Some(clip))
    }

    fn from_basis(
        bounds: Bounds,
        basis: [Vec3; 3],
        view: Vec3,
        plane: Option<SlicePlane>,
        region_clip: Option<[f32; 4]>,
    ) -> Self {
        let center = bounds.center();
        let size = bounds.max - bounds.min;
        let [horizontal, vertical, normal] = basis;
        let u = center.dot(horizontal);
        let v = center.dot(vertical);
        let half = size
            .dot(horizontal.abs())
            .max(size.dot(vertical.abs()))
            .max(f32::EPSILON)
            * 0.56;
        let [near, far] = bounds.projected_range(normal);
        let inset = size.dot(normal.abs()) * 0.005;
        Self {
            edges: [u - half, v - half, u + half, v + half],
            bounds,
            basis,
            view,
            plane,
            region_clip,
            start: far - inset,
            end: near + inset,
        }
    }

    pub fn level(self, position: u8) -> f32 {
        self.start + (self.end - self.start) * (f32::from(position.min(100)) / 100.0)
    }

    pub fn basis(self) -> [Vec3; 3] {
        self.basis
    }

    pub fn region_clip(self) -> Option<[f32; 4]> {
        self.region_clip
    }

    pub fn view_normal(self) -> Vec3 {
        self.view
    }

    pub fn camera_angles(self) -> (f32, f32) {
        use std::f32::consts::{FRAC_PI_2, PI};
        match self.plane {
            Some(SlicePlane::Axial) => (PI, FRAC_PI_2),
            Some(SlicePlane::AxialInferior) => (0.0, -FRAC_PI_2),
            Some(SlicePlane::Coronal) => (0.0, 0.0),
            Some(SlicePlane::CoronalPosterior) => (PI, 0.0),
            Some(SlicePlane::Sagittal) => (FRAC_PI_2, 0.0),
            Some(SlicePlane::SagittalRight) => (-FRAC_PI_2, 0.0),
            None => {
                let normal = self.view_normal();
                (normal.x.atan2(normal.z), normal.y.asin())
            }
        }
    }

    pub fn clip_plane(self, level: f32) -> [f32; 4] {
        let normal = self.view_normal();
        normal
            .extend(level * normal.dot(self.basis()[2]))
            .to_array()
    }

    pub fn depth_range(self) -> [f32; 2] {
        self.bounds.projected_range(self.basis[2])
    }

    pub fn region_edges(self) -> [f32; 4] {
        let [horizontal, vertical, _] = self.basis();
        let [left, right] = self.bounds.projected_range(horizontal);
        let [bottom, top] = self.bounds.projected_range(vertical);
        [left, bottom, right, top]
    }

    pub(crate) fn pixel_limits(self, size: usize) -> [usize; 4] {
        let [left, bottom, right, top] = self.region_edges();
        let a = self.project_plane(Vec2::new(left, top), size as f32);
        let b = self.project_plane(Vec2::new(right, bottom), size as f32);
        [
            pixel_edge(a.x.min(b.x), size),
            pixel_edge(a.y.min(b.y), size),
            pixel_edge(a.x.max(b.x), size),
            pixel_edge(a.y.max(b.y), size),
        ]
    }

    pub(crate) fn section_limits(self, level: f32) -> Vec<[f32; 3]> {
        let [horizontal, vertical, normal] = self.basis;
        let mut limits = Vec::with_capacity(7);
        for (direction, offset) in [
            (Vec3::X, self.bounds.max.x),
            (Vec3::NEG_X, -self.bounds.min.x),
            (Vec3::Y, self.bounds.max.y),
            (Vec3::NEG_Y, -self.bounds.min.y),
            (Vec3::Z, self.bounds.max.z),
            (Vec3::NEG_Z, -self.bounds.min.z),
        ]
        .into_iter()
        .chain(
            self.region_clip
                .map(|clip| (Vec3::new(clip[0], clip[1], clip[2]), clip[3])),
        ) {
            limits.push([
                direction.dot(horizontal),
                direction.dot(vertical),
                offset - level * direction.dot(normal) + 1e-7,
            ]);
        }
        limits
    }

    pub(crate) fn ray_depth_range(self, pixel: usize, size: usize) -> Option<[f32; 2]> {
        let [mut near, mut far] = self.depth_range();
        let Some([x, y, z, limit]) = self.region_clip else {
            return Some([near, far]);
        };
        let direction = Vec3::new(x, y, z);
        let [left, bottom, right, top] = self.edges;
        let u = left + (right - left) * ((pixel % size) as f32 + 0.5) / size as f32;
        let v = top - (top - bottom) * ((pixel / size) as f32 + 0.5) / size as f32;
        let remaining = limit - direction.dot(self.world_point(Vec2::new(u, v), 0.0));
        let slope = direction.dot(self.basis[2]);
        if slope > 1e-6 {
            far = far.min(remaining / slope);
        } else if slope < -1e-6 {
            near = near.max(remaining / slope);
        } else if remaining < 0.0 {
            return None;
        }
        (near < far).then_some([near, far])
    }

    pub(crate) fn project(self, point: Vec3, size: f32) -> Vec2 {
        let [horizontal, vertical, _] = self.basis();
        self.project_plane(Vec2::new(point.dot(horizontal), point.dot(vertical)), size)
    }

    fn project_plane(self, point: Vec2, size: f32) -> Vec2 {
        let [left, bottom, right, top] = self.edges;
        Vec2::new(
            (point.x - left) / (right - left),
            (top - point.y) / (top - bottom),
        ) * size
    }

    pub fn world_point(self, point: Vec2, level: f32) -> Vec3 {
        let [horizontal, vertical, normal] = self.basis();
        horizontal * point.x + vertical * point.y + normal * level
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
        let section = AxialSection::new(frame, level, surfaces);
        Self::from_section(size, frame, &section, surfaces.len())
    }

    pub fn from_section(
        size: usize,
        frame: AxialFrame,
        section: &AxialSection,
        count: usize,
    ) -> Self {
        if size == 0 {
            return Self {
                size,
                pixels: Vec::new(),
                markers: vec![None; count],
                tones: None,
            };
        }
        let mut pixels = vec![0; size * size];
        for patch in section.patches() {
            for triangle in &patch.triangles {
                let [a, b, c] = triangle.map(|point| frame.project_plane(point, size as f32));
                let ab = b - a;
                let ac = c - a;
                let area = ab.perp_dot(ac);
                if area.abs() < 1e-8 {
                    continue;
                }
                let min = a.min(b).min(c);
                let max = a.max(b).max(c);
                for y in pixel_edge(min.y, size)..pixel_edge(max.y + 0.0001, size) {
                    for x in pixel_edge(min.x, size)..pixel_edge(max.x + 0.0001, size) {
                        let delta = Vec2::new(x as f32 + 0.5, y as f32 + 0.5) - a;
                        let u = delta.perp_dot(ac) / area;
                        let v = ab.perp_dot(delta) / area;
                        if u >= -1e-5 && v >= -1e-5 && u + v <= 1.00001 {
                            pixels[y * size + x] = patch.surface + 1;
                        }
                    }
                }
            }
        }
        for patch in section.patches() {
            for segment in &patch.open_segments {
                let [a, b] = segment.map(|point| frame.project_plane(point, size as f32));
                let edge = b - a;
                let length = edge.length_squared();
                if length == 0.0 {
                    continue;
                }
                let radius = Vec2::splat(0.75);
                let min = a.min(b) - radius;
                let max = a.max(b) + radius;
                for y in pixel_edge(min.y, size)..pixel_edge(max.y, size) {
                    for x in pixel_edge(min.x, size)..pixel_edge(max.x, size) {
                        let point = Vec2::new(x as f32 + 0.5, y as f32 + 0.5);
                        let fraction = ((point - a).dot(edge) / length).clamp(0.0, 1.0);
                        if point.distance_squared(a + edge * fraction) <= 0.75 * 0.75 {
                            pixels[y * size + x] = patch.surface + 1;
                        }
                    }
                }
            }
        }
        let markers = markers(&pixels, size, count);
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

pub(crate) fn intersect(triangle: &[Vec3; 3], normal: Vec3, level: f32) -> Option<[Vec3; 2]> {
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
