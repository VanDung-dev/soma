use crate::Bounds;
use glam::{Vec2, Vec3};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const INWARD_VOLUME: f32 = 0.014;
const SMOOTH_EDGE: f32 = 0.7;
const LINING_SAMPLE: usize = 128;
pub(crate) const AIR_TONE: u8 = 19;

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
            (Self::Ct | Self::Mri, TissueKind::Airway) => AIR_TONE,
            (Self::Ct, TissueKind::Fluid | TissueKind::Arachnoid | TissueKind::Dura) => 100,
            (Self::Ct, TissueKind::Membrane | TissueKind::Fat | TissueKind::Skin) => 82,
            (Self::Ct, TissueKind::Vascular) => 165,
            (
                Self::Ct,
                TissueKind::Soft | TissueKind::Organ | TissueKind::Bronchus | TissueKind::Brain,
            ) => 110 + surface.tone / 5,
            (Self::Mri, TissueKind::Bone) => 29,
            (Self::Mri, TissueKind::Lung) => 23,
            (Self::Mri, TissueKind::Fluid | TissueKind::Arachnoid | TissueKind::Dura) => 218,
            (Self::Mri, TissueKind::Vascular) => 87,
            (Self::Mri, TissueKind::Membrane | TissueKind::Fat | TissueKind::Skin) => 215,
            (
                Self::Mri,
                TissueKind::Soft | TissueKind::Organ | TissueKind::Bronchus | TissueKind::Brain,
            ) => 45 + (f32::from(surface.tone) * 0.62) as u8,
            _ => surface.tone,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, Hash, Ord, PartialEq, PartialOrd)]
pub enum TissueKind {
    #[default]
    Soft,
    Organ,
    Bone,
    Vascular,
    BloodWall,
    Lung,
    Fluid,
    Membrane,
    Fat,
    Skin,
    Dura,
    Arachnoid,
    Airway,
    Bronchus,
    Brain,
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

    fn basis(self) -> [Vec3; 3] {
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

#[derive(Clone, Copy, Default, Deserialize)]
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
    edges: [f32; 4],
    bounds: Bounds,
    basis: [Vec3; 3],
    view: Vec3,
    plane: Option<SlicePlane>,
    region_clip: Option<[f32; 4]>,
    start: f32,
    end: f32,
}

impl AxialFrame {
    #[cfg(test)]
    pub(crate) fn new(bounds: Bounds) -> Self {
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
        let margin = size.dot(normal.abs()) * 0.005;
        Self {
            edges: [u - half, v - half, u + half, v + half],
            bounds,
            basis,
            view,
            plane,
            region_clip,
            start: far + margin,
            end: near - margin,
        }
    }

    pub fn level(self, position: u8) -> f32 {
        self.start + (self.end - self.start) * (f32::from(position.min(100)) / 100.0)
    }

    pub(crate) fn plane_width(self) -> f32 {
        self.edges[2] - self.edges[0]
    }

    pub fn basis(self) -> [Vec3; 3] {
        self.basis
    }

    pub fn region_clip(self) -> Option<[f32; 4]> {
        self.region_clip
    }

    pub(crate) fn view_normal(self) -> Vec3 {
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

    pub(crate) fn project_plane(self, point: Vec2, size: f32) -> Vec2 {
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
    pub lumen: Vec<[Vec3; 3]>,
}

impl AxialSurface {
    pub fn find_lumen(&mut self) {
        self.lumen = match self.lining() {
            Some(lining) => lining.iter().map(|&index| self.triangles[index]).collect(),
            None => self.triangles.iter().map(|&[a, b, c]| [a, c, b]).collect(),
        };
    }

    pub fn fill_lumen(&mut self) {
        let mut lining = vec![false; self.triangles.len()];
        for index in self.lining().into_iter().flatten() {
            lining[index] = true;
        }
        let mut lining = lining.into_iter();
        self.triangles.retain(|_| lining.next() != Some(true));
    }

    fn lining(&self) -> Option<Vec<usize>> {
        let faces_wall = |index: usize| {
            let [a, b, c] = self.triangles[index];
            let direction = (b - a).cross(c - a);
            self.triangles
                .iter()
                .any(|other| faces_ray(other, (a + b + c) / 3.0, direction))
        };
        let mut patches = smooth_patches(&self.triangles);
        patches.retain(|patch| {
            let sample = patch.iter().step_by(patch.len().div_ceil(LINING_SAMPLE));
            let count = sample.len();
            sample.filter(|&&index| faces_wall(index)).count() * 2 > count
        });
        let lining = patches.concat();
        (lining.len() >= self.triangles.len() / 5).then_some(lining)
    }

    pub(crate) fn faces_inward(&self, center: Vec3) -> bool {
        let (volume, area) =
            self.triangles
                .iter()
                .fold((0.0, 0.0), |(volume, area), &[a, b, c]| {
                    let normal = (b - a).cross(c - a);
                    (
                        volume + normal.dot(a - center) / 6.0,
                        area + normal.length() / 2.0,
                    )
                });
        volume < -INWARD_VOLUME * area.powf(1.5)
    }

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
        for triangle in indices.as_chunks::<3>().0 {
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

fn smooth_patches(triangles: &[[Vec3; 3]]) -> Vec<Vec<usize>> {
    let mut edges = HashMap::<_, Vec<usize>>::new();
    let mut normals = Vec::with_capacity(triangles.len());
    for (index, &[a, b, c]) in triangles.iter().enumerate() {
        normals.push((b - a).cross(c - a).normalize_or_zero());
        for ends in [[a, b], [b, c], [c, a]] {
            let mut edge = ends.map(|point| point.to_array().map(f32::to_bits));
            edge.sort_unstable();
            edges.entry(edge).or_default().push(index);
        }
    }
    let mut adjacent = vec![Vec::new(); triangles.len()];
    for sharing in edges.values() {
        for &a in sharing {
            adjacent[a].extend(
                sharing
                    .iter()
                    .copied()
                    .filter(|&b| normals[a].dot(normals[b]) > SMOOTH_EDGE),
            );
        }
    }
    let mut seen = vec![false; triangles.len()];
    let mut patches = Vec::new();
    for start in 0..triangles.len() {
        let mut pending = vec![start];
        let mut patch = Vec::new();
        while let Some(index) = pending.pop() {
            if !std::mem::replace(&mut seen[index], true) {
                patch.push(index);
                pending.extend(&adjacent[index]);
            }
        }
        if !patch.is_empty() {
            patches.push(patch);
        }
    }
    patches
}

fn faces_ray(&[a, b, c]: &[Vec3; 3], origin: Vec3, direction: Vec3) -> bool {
    let (ab, ac) = (b - a, c - a);
    let determinant = -direction.dot(ab.cross(ac));
    if determinant <= 0.0 {
        return false;
    }
    let offset = origin - a;
    let turn = offset.cross(direction);
    let u = ac.dot(turn) / determinant;
    let v = -ab.dot(turn) / determinant;
    let distance = offset.dot(ab.cross(ac)) / determinant;
    u >= 0.0 && v >= 0.0 && u + v <= 1.0 && distance > 1e-4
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
            let start = usize::from(a_depth <= level);
            points[start] = a.lerp(b, (level - a_depth) / (b_depth - a_depth));
            count += 1;
        }
    }
    (count == 2).then_some(points)
}
