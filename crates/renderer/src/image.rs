#[cfg(test)]
use crate::AxialSurface;
use crate::axial::pixel_edge;
use crate::{AxialFrame, AxialSection};
use glam::Vec2;

pub struct AxialImage {
    size: usize,
    pixels: Vec<usize>,
    markers: Vec<Option<[f32; 2]>>,
    air: Vec<bool>,
    tones: Option<Vec<u8>>,
}

impl AxialImage {
    #[cfg(test)]
    pub(crate) fn render(
        size: usize,
        frame: AxialFrame,
        level: f32,
        surfaces: &[AxialSurface],
    ) -> Self {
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
                air: Vec::new(),
                tones: None,
            };
        }
        let mut pixels = vec![0; size * size];
        let mut air = vec![false; size * size];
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
                            air[y * size + x] = patch.air;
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
                            air[y * size + x] = false;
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
            air,
            tones: None,
        }
    }

    pub(crate) fn projected(size: usize, pixels: Vec<usize>, tones: Vec<u8>, count: usize) -> Self {
        let markers = markers(&pixels, size, count);
        Self {
            size,
            pixels,
            markers,
            air: Vec::new(),
            tones: Some(tones),
        }
    }

    pub fn is_air(&self, offset: usize) -> bool {
        self.pixels[offset] == 0 || self.air.get(offset).copied().unwrap_or(false)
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
