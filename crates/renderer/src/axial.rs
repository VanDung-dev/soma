use crate::Bounds;
use glam::{Vec2, Vec3};

#[derive(Clone, Copy)]
pub struct AxialFrame {
    pub edges: [f32; 4],
    superior: f32,
    inferior: f32,
}

impl AxialFrame {
    pub fn new(bounds: Bounds) -> Self {
        let center = bounds.center();
        let size = bounds.max - bounds.min;
        let half = size.x.max(size.z).max(f32::EPSILON) * 0.56;
        Self {
            edges: [
                center.x - half,
                center.z - half,
                center.x + half,
                center.z + half,
            ],
            superior: bounds.max.y - size.y * 0.005,
            inferior: bounds.min.y + size.y * 0.005,
        }
    }

    pub fn level(self, position: u8) -> f32 {
        self.superior + (self.inferior - self.superior) * (f32::from(position.min(100)) / 100.0)
    }

    fn project(self, point: Vec3, size: f32) -> Vec2 {
        let [left, back, right, front] = self.edges;
        Vec2::new(
            (point.x - left) / (right - left),
            (front - point.z) / (front - back),
        ) * size
    }
}

pub struct AxialSurface {
    pub tone: u8,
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
}

impl AxialImage {
    pub fn render(size: usize, frame: AxialFrame, level: f32, surfaces: &[AxialSurface]) -> Self {
        if size == 0 {
            return Self {
                size,
                pixels: Vec::new(),
                markers: vec![None; surfaces.len()],
            };
        }
        let mut pixels = vec![0; size * size];
        let mut rows = vec![Vec::new(); size];
        for (index, surface) in surfaces.iter().enumerate() {
            for row in &mut rows {
                row.clear();
            }
            for triangle in &surface.triangles {
                let Some([a, b]) = intersect(triangle, level) else {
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
        }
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

fn pixel_edge(value: f32, size: usize) -> usize {
    (value - 0.5).ceil().clamp(0.0, size as f32) as usize
}

fn intersect(triangle: &[Vec3; 3], level: f32) -> Option<[Vec3; 2]> {
    let mut points = [Vec3::ZERO; 2];
    let mut count = 0;
    for (a, b) in [
        (triangle[0], triangle[1]),
        (triangle[1], triangle[2]),
        (triangle[2], triangle[0]),
    ] {
        if (a.y > level) != (b.y > level) {
            points[count] = a.lerp(b, (level - a.y) / (b.y - a.y));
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
