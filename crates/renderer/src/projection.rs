use crate::axial::{AxialFrame, AxialSurface, ImagingTechnique, TissueKind, pixel_edge};
use crate::geometry::Bounds;
use crate::image::AxialImage;
use glam::{Vec2, Vec3};
use std::collections::{BTreeMap, HashMap};

const JOINT_GAP_METERS: f32 = 0.006;
const RIM_GAP_METERS: f32 = 0.001;

struct RaySpan {
    pixel: usize,
    start: f32,
    end: f32,
}

#[derive(Clone, Copy)]
struct Crossing {
    depth: f32,
    enters: bool,
}

struct SolidCrossing {
    pixel: usize,
    crossing: Crossing,
    surface: usize,
    joint: Option<Bounds>,
    bone: bool,
}

pub struct AxialProjection {
    size: usize,
    spans: Vec<(usize, Vec<RaySpan>)>,
    clip_sign: f32,
    meters_per_unit: f32,
}

impl AxialProjection {
    pub fn new(size: usize, frame: AxialFrame, surfaces: &[AxialSurface]) -> Self {
        Self::from_surfaces(size, frame, 1.0, false, surfaces.iter().enumerate())
    }

    pub fn from_surfaces<'a>(
        size: usize,
        frame: AxialFrame,
        meters_per_unit: f32,
        split_organs: bool,
        surfaces: impl Iterator<Item = (usize, &'a AxialSurface)>,
    ) -> Self {
        let mut rays = vec![Vec::new(); size * size];
        let mut touched = Vec::new();
        let mut spans = Vec::new();
        let mut solid = Vec::new();
        let step = frame.plane_width() / size.max(1) as f32;
        let reach = Vec3::splat(JOINT_GAP_METERS * 0.5 / meters_per_unit);
        let mut bodies = Bodies::default();
        let epsilon = (step * 0.001).max(f32::EPSILON);
        let span = |pixel, start: f32, end: f32| {
            let [near, far] = frame.ray_depth_range(pixel, size)?;
            let [start, end] = [start.max(near), end.min(far)];
            (end > start).then_some(RaySpan { pixel, start, end })
        };
        for (index, surface) in surfaces {
            for triangle in &surface.triangles {
                rasterize_triangle(size, frame, *triangle, &mut rays, &mut touched);
            }
            let sheet = is_sheet(surface);
            let joint = (surface.tissue != TissueKind::Brain).then(|| {
                let Bounds { min, max } = surface_bounds(surface);
                Bounds {
                    min: min - reach,
                    max: max + reach,
                }
            });
            let mut open = false;
            let mut surface_spans = Vec::new();
            for pixel in touched.drain(..) {
                let crossings = &mut rays[pixel];
                crossings.sort_unstable_by(|a, b| a.depth.total_cmp(&b.depth));
                crossings
                    .dedup_by(|a, b| a.enters == b.enters && (a.depth - b.depth).abs() <= epsilon);
                if sheet {
                    surface_spans.extend(crossings.iter().filter_map(|crossing| {
                        span(pixel, crossing.depth, crossing.depth + step * 0.5)
                    }));
                } else {
                    let entries = crossings.iter().filter(|crossing| crossing.enters);
                    open |= entries.count() * 2 != crossings.len();
                    solid.extend(crossings.iter().map(|&crossing| SolidCrossing {
                        pixel,
                        crossing,
                        surface: index,
                        joint,
                        bone: surface.tissue == TissueKind::Bone,
                    }));
                }
                crossings.clear();
            }
            if matches!(
                surface.tissue,
                TissueKind::Bone | TissueKind::Vascular | TissueKind::Brain
            ) {
                bodies.join(index, (surface.tissue, [0; 3]));
            } else if open && split_organs {
                bodies.join_rim(index, surface, RIM_GAP_METERS / meters_per_unit);
            }
            if !surface_spans.is_empty() {
                spans.push((index, surface_spans));
            }
        }
        solid.sort_unstable_by(|a, b| {
            a.pixel
                .cmp(&b.pixel)
                .then_with(|| bodies.of(a.surface).cmp(&bodies.of(b.surface)))
                .then(a.crossing.depth.total_cmp(&b.crossing.depth))
        });
        let mut solid_spans = BTreeMap::<_, Vec<_>>::new();
        for ray in solid
            .chunk_by(|a, b| a.pixel == b.pixel && bodies.of(a.surface) == bodies.of(b.surface))
        {
            let mut pairs = pair_crossings(ray, step * 0.5);
            pairs.sort_by(|a, b| a.1.total_cmp(&b.1));
            let mut covered = f32::NEG_INFINITY;
            for (surface, start, end) in pairs {
                let start = start.max(covered);
                covered = covered.max(end);
                solid_spans
                    .entry(surface)
                    .or_default()
                    .extend(span(ray[0].pixel, start, end));
            }
        }
        spans.extend(solid_spans);
        Self {
            size,
            spans,
            clip_sign: frame.view_normal().dot(frame.basis()[2]),
            meters_per_unit,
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
                    .sum::<f32>()
                    * self.meters_per_unit;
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

fn pair_crossings(ray: &[SolidCrossing], thinnest: f32) -> Vec<(usize, f32, f32)> {
    let mut spans = Vec::new();
    let mut unpaired = join_crossings(ray.iter().collect(), &mut spans);
    unpaired.sort_by_key(|crossing| crossing.surface);
    for surface in unpaired.chunk_by(|a, b| a.surface == b.surface) {
        for pair in surface.chunks(2) {
            let depth = pair[0].crossing.depth;
            let last = spans
                .iter()
                .filter(|span| span.0 == pair[0].surface && span.2 <= depth)
                .map(|span| span.2)
                .max_by(f32::total_cmp);
            let (start, end) = match (pair.get(1), last) {
                (Some(end), _) => (depth, end.crossing.depth),
                (None, Some(last)) if !pair[0].crossing.enters => (last, depth),
                _ => (depth, depth + thinnest),
            };
            spans.push((pair[0].surface, start, end));
        }
    }
    spans
}

fn join_crossings<'a>(
    crossings: Vec<&'a SolidCrossing>,
    spans: &mut Vec<(usize, f32, f32)>,
) -> Vec<&'a SolidCrossing> {
    let mut unpaired: Vec<&SolidCrossing> = Vec::new();
    for exit in crossings {
        let entry = (!exit.crossing.enters)
            .then(|| {
                let entries = || {
                    unpaired
                        .iter()
                        .enumerate()
                        .rev()
                        .filter(|(_, entry)| entry.crossing.enters)
                };
                entries()
                    .find(|(_, entry)| entry.surface == exit.surface)
                    .or_else(|| {
                        let mut joined = entries().filter(|(_, entry)| {
                            entry
                                .joint
                                .zip(exit.joint)
                                .is_none_or(|(entry, exit)| entry.intersection(exit).is_some())
                        });
                        if exit.bone {
                            joined.next_back()
                        } else {
                            joined.next()
                        }
                    })
                    .map(|(index, _)| index)
            })
            .flatten();
        if let Some(entry) = entry {
            let entry = unpaired.remove(entry);
            spans.push((entry.surface, entry.crossing.depth, exit.crossing.depth));
        } else {
            unpaired.push(exit);
        }
    }
    unpaired
}

#[derive(Default)]
struct Bodies {
    parents: HashMap<usize, usize>,
    rims: HashMap<(TissueKind, [i32; 3]), usize>,
}

impl Bodies {
    fn of(&self, surface: usize) -> usize {
        let mut body = surface;
        while let Some(&parent) = self.parents.get(&body) {
            body = parent;
        }
        body
    }

    fn join(&mut self, surface: usize, rim: (TissueKind, [i32; 3])) {
        let other = *self.rims.entry(rim).or_insert(surface);
        let [body, other] = [self.of(surface), self.of(other)];
        if body != other {
            self.parents.insert(body.max(other), body.min(other));
        }
    }

    fn join_rim(&mut self, index: usize, surface: &AxialSurface, gap: f32) {
        let mut edges = HashMap::<_, i32>::new();
        for &[a, b, c] in &surface.triangles {
            for ends in [[a, b], [b, c], [c, a]] {
                let [from, to] =
                    ends.map(|point| (point + Vec3::ZERO).to_array().map(f32::to_bits));
                if from < to {
                    *edges.entry([from, to]).or_default() += 1;
                } else {
                    *edges.entry([to, from]).or_default() -= 1;
                }
            }
        }
        for (ends, balance) in edges {
            if balance != 0 {
                for point in ends {
                    let cell = point.map(|value| (f32::from_bits(value) / gap).round() as i32);
                    self.join(index, (surface.tissue, cell));
                }
            }
        }
    }
}

fn surface_bounds(surface: &AxialSurface) -> Bounds {
    let mut bounds = Bounds {
        min: Vec3::INFINITY,
        max: Vec3::NEG_INFINITY,
    };
    for &vertex in surface.triangles.iter().flatten() {
        bounds.min = bounds.min.min(vertex);
        bounds.max = bounds.max.max(vertex);
    }
    bounds
}

fn is_sheet(surface: &AxialSurface) -> bool {
    match surface.tissue {
        TissueKind::Membrane
        | TissueKind::Fat
        | TissueKind::Skin
        | TissueKind::Dura
        | TissueKind::Arachnoid
        | TissueKind::Airway => return true,
        TissueKind::Bone | TissueKind::Brain | TissueKind::Organ => return false,
        _ => {}
    }
    let (net, total) =
        surface
            .triangles
            .iter()
            .fold((Vec3::ZERO, 0.0), |(net, total), [a, b, c]| {
                let area = (b - a).cross(c - a);
                (net + area, total + area.length())
            });
    net.length() >= total * 0.5
}

fn rasterize_triangle(
    size: usize,
    frame: AxialFrame,
    triangle: [Vec3; 3],
    rays: &mut [Vec<Crossing>],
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
    let [p, q, r] = triangle;
    let enters = (q - p).cross(r - p).dot(normal) < 0.0;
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
            rays[pixel].push(Crossing { depth, enters });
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
            TissueKind::Vascular | TissueKind::BloodWall => 8.0,
            TissueKind::Soft
            | TissueKind::Organ
            | TissueKind::Membrane
            | TissueKind::Fat
            | TissueKind::Skin
            | TissueKind::Dura
            | TissueKind::Arachnoid
            | TissueKind::Airway
            | TissueKind::Bronchus
            | TissueKind::Brain => 6.0,
        },
    }
}
