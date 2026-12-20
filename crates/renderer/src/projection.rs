use crate::axial::{
    AxialFrame, AxialImage, AxialSurface, ImagingTechnique, TissueKind, pixel_edge,
};
use glam::{Vec2, Vec3};

struct RaySpan {
    pixel: usize,
    start: f32,
    end: f32,
}

pub struct AxialProjection {
    size: usize,
    spans: Vec<(usize, Vec<RaySpan>)>,
    clip_sign: f32,
}

impl AxialProjection {
    pub fn new(size: usize, frame: AxialFrame, surfaces: &[AxialSurface]) -> Self {
        Self::from_surfaces(size, frame, surfaces.iter().enumerate())
    }

    pub fn from_surfaces<'a>(
        size: usize,
        frame: AxialFrame,
        surfaces: impl Iterator<Item = (usize, &'a AxialSurface)>,
    ) -> Self {
        let mut rays = vec![Vec::new(); size * size];
        let mut touched = Vec::new();
        let mut spans = Vec::new();
        let step = (frame.edges[2] - frame.edges[0]) / size.max(1) as f32;
        let epsilon = (step * 0.001).max(f32::EPSILON);
        for (index, surface) in surfaces {
            for triangle in &surface.triangles {
                rasterize_triangle(size, frame, *triangle, &mut rays, &mut touched);
            }
            let mut surface_spans = Vec::new();
            for pixel in touched.drain(..) {
                let depths = &mut rays[pixel];
                let Some([near, far]) = frame.ray_depth_range(pixel, size) else {
                    depths.clear();
                    continue;
                };
                depths.sort_unstable_by(f32::total_cmp);
                depths.dedup_by(|a, b| (*a - *b).abs() <= epsilon);
                for pair in depths.chunks(2) {
                    let start = pair[0].max(near);
                    let end = pair
                        .get(1)
                        .copied()
                        .unwrap_or(pair[0] + step * 0.5)
                        .min(far);
                    if end > start {
                        surface_spans.push(RaySpan { pixel, start, end });
                    }
                }
                depths.clear();
            }
            if !surface_spans.is_empty() {
                spans.push((index, surface_spans));
            }
        }
        Self {
            size,
            spans,
            clip_sign: frame.view_normal().dot(frame.basis()[2]),
        }
    }

    pub fn render(
        &self,
        technique: ImagingTechnique,
        surfaces: &[AxialSurface],
        clipped_level: Option<f32>,
    ) -> AxialImage {
        let mut sums = vec![0.0_f32; self.size * self.size];
        let mut strongest = vec![0.0_f32; sums.len()];
        let mut pixels = vec![0; sums.len()];
        let (near, far) = match clipped_level {
            Some(level) if self.clip_sign < 0.0 => (level, f32::INFINITY),
            Some(level) => (f32::NEG_INFINITY, level),
            None => (f32::NEG_INFINITY, f32::INFINITY),
        };
        for (index, spans) in &self.spans {
            let surface = &surfaces[*index];
            let attenuation = attenuation(technique, surface);
            let selectable = technique != ImagingTechnique::Angiography
                || surface.tissue == TissueKind::Vascular;
            for ray in spans.chunk_by(|a, b| a.pixel == b.pixel) {
                let pixel = ray[0].pixel;
                let thickness = ray
                    .iter()
                    .map(|span| (span.end.min(far) - span.start.max(near)).max(0.0))
                    .sum::<f32>();
                let contribution = thickness * attenuation;
                sums[pixel] += contribution;
                if selectable && contribution > strongest[pixel] {
                    strongest[pixel] = contribution;
                    pixels[pixel] = *index + 1;
                }
            }
        }
        let tones = sums
            .into_iter()
            .map(|sum| {
                let signal = if technique == ImagingTechnique::Angiography {
                    sum / (1.0 + sum)
                } else {
                    1.0 - (-sum).exp()
                };
                (19.0 + 236.0 * signal).round() as u8
            })
            .collect();
        AxialImage::projected(self.size, pixels, tones, surfaces.len())
    }
}

fn rasterize_triangle(
    size: usize,
    frame: AxialFrame,
    triangle: [Vec3; 3],
    rays: &mut [Vec<f32>],
    touched: &mut Vec<usize>,
) {
    let points = triangle.map(|vertex| frame.project(vertex, size as f32));
    let [a, b, c] = points;
    let ab = b - a;
    let ac = c - a;
    let area = ab.perp_dot(ac);
    if area.abs() < 1e-6 {
        return;
    }
    let [_, _, normal] = frame.basis();
    let depths = triangle.map(|vertex| vertex.dot(normal));
    let min = a.min(b).min(c);
    let max = a.max(b).max(c);
    let [left, top, right, bottom] = frame.pixel_limits(size);
    for y in pixel_edge(min.y, size).max(top)..pixel_edge(max.y + 0.0001, size).min(bottom) {
        for x in pixel_edge(min.x, size).max(left)..pixel_edge(max.x + 0.0001, size).min(right) {
            let delta = Vec2::new(x as f32 + 0.5, y as f32 + 0.5) - a;
            let u = delta.perp_dot(ac) / area;
            let v = ab.perp_dot(delta) / area;
            if u < -1e-5 || v < -1e-5 || u + v > 1.00001 {
                continue;
            }
            let depth = depths[0] + u * (depths[1] - depths[0]) + v * (depths[2] - depths[0]);
            let pixel = y * size + x;
            if rays[pixel].is_empty() {
                touched.push(pixel);
            }
            rays[pixel].push(depth);
        }
    }
}

fn attenuation(technique: ImagingTechnique, surface: &AxialSurface) -> f32 {
    match technique {
        ImagingTechnique::Angiography => match surface.tissue {
            TissueKind::Vascular => 110.0,
            _ => 0.35,
        },
        ImagingTechnique::Mammogram => match surface.tissue {
            TissueKind::Bone => 24.0,
            TissueKind::Lung => 1.5,
            TissueKind::Fluid => 9.0,
            _ => 7.0 + f32::from(surface.tone) * 0.055,
        },
        _ => match surface.tissue {
            TissueKind::Bone => 30.0,
            TissueKind::Lung => 1.5,
            TissueKind::Fluid => 5.0,
            TissueKind::Vascular => 8.0,
            TissueKind::Soft => 6.0,
        },
    }
}
