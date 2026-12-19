use crate::axial::intersect;
use crate::{AxialFrame, AxialSurface};
use glam::Vec2;
use std::collections::{HashMap, HashSet};

pub struct SectionPatch {
    pub surface: usize,
    pub triangles: Vec<[Vec2; 3]>,
    pub open_segments: Vec<[Vec2; 2]>,
    area: f32,
}

pub struct AxialSection {
    patches: Vec<SectionPatch>,
}

impl AxialSection {
    pub fn new(frame: AxialFrame, level: f32, surfaces: &[AxialSurface]) -> Self {
        Self::from_surfaces(frame, level, surfaces.iter().enumerate())
    }

    pub fn from_surfaces<'a>(
        frame: AxialFrame,
        level: f32,
        surfaces: impl Iterator<Item = (usize, &'a AxialSurface)>,
    ) -> Self {
        let [near, far] = frame.depth_range();
        if level < near || level > far {
            return Self {
                patches: Vec::new(),
            };
        }
        let [horizontal, vertical, normal] = frame.basis();
        let edges = frame.region_edges();
        let limits = frame.section_limits(level);
        let tolerance = ((frame.edges[2] - frame.edges[0]) * 0.000005).clamp(1e-7, 5e-6);
        let inward = frame.view_normal().dot(normal);
        let sample = (level - inward * tolerance * 0.25).clamp(near, far);
        let mut patches = Vec::new();
        for (surface, mesh) in surfaces {
            let segments = mesh.triangles.iter().filter_map(|triangle| {
                intersect(triangle, normal, sample).map(|segment| {
                    segment.map(|point| Vec2::new(point.dot(horizontal), point.dot(vertical)))
                })
            });
            let (contours, open) = split_segments(segments, tolerance);
            let triangles = tessellate(&contours, edges, &limits);
            let open_segments = open
                .into_iter()
                .filter_map(|segment| clip_segment(segment, &limits))
                .collect::<Vec<_>>();
            let area = triangles
                .iter()
                .map(|[a, b, c]| (b - a).perp_dot(c - a).abs() * 0.5)
                .sum();
            if !triangles.is_empty() || !open_segments.is_empty() {
                patches.push(SectionPatch {
                    surface,
                    triangles,
                    open_segments,
                    area,
                });
            }
        }
        patches.sort_by(|a, b| b.area.total_cmp(&a.area).then(a.surface.cmp(&b.surface)));
        Self { patches }
    }

    pub fn patches(&self) -> &[SectionPatch] {
        &self.patches
    }
}

fn weld_vertex(
    point: Vec2,
    spacing: f32,
    vertices: &mut Vec<Vec2>,
    cells: &mut HashMap<[i64; 2], Vec<usize>>,
) -> usize {
    let cell = [
        (point.x / spacing).floor() as i64,
        (point.y / spacing).floor() as i64,
    ];
    for x in cell[0] - 1..=cell[0] + 1 {
        for y in cell[1] - 1..=cell[1] + 1 {
            if let Some(indices) = cells.get(&[x, y]) {
                for &index in indices {
                    if vertices[index].distance_squared(point) <= spacing * spacing {
                        return index;
                    }
                }
            }
        }
    }
    let index = vertices.len();
    vertices.push(point);
    cells.entry(cell).or_default().push(index);
    index
}

fn split_segments(
    segments: impl Iterator<Item = [Vec2; 2]>,
    spacing: f32,
) -> (Vec<[Vec2; 2]>, Vec<[Vec2; 2]>) {
    let mut vertices = Vec::new();
    let mut cells = HashMap::new();
    let mut edges = HashSet::new();
    for segment in segments {
        let [a, b] = segment.map(|point| weld_vertex(point, spacing, &mut vertices, &mut cells));
        if a == b {
            continue;
        }
        let edge = [a.min(b), a.max(b)];
        if !edges.insert(edge) {
            edges.remove(&edge);
        }
    }
    let mut adjacent = vec![Vec::new(); vertices.len()];
    for &[a, b] in &edges {
        adjacent[a].push(b);
        adjacent[b].push(a);
    }
    let mut visited = vec![false; vertices.len()];
    let mut closed = vec![false; vertices.len()];
    for start in 0..vertices.len() {
        if visited[start] || adjacent[start].is_empty() {
            continue;
        }
        let mut component = Vec::new();
        let mut pending = vec![start];
        let mut complete = true;
        while let Some(index) = pending.pop() {
            if std::mem::replace(&mut visited[index], true) {
                continue;
            }
            component.push(index);
            complete &= adjacent[index].len() % 2 == 0;
            pending.extend(adjacent[index].iter().copied());
        }
        if complete {
            for index in component {
                closed[index] = true;
            }
        }
    }
    let mut edges: Vec<_> = edges.into_iter().collect();
    edges.sort_unstable();
    let mut contours = Vec::new();
    let mut open = Vec::new();
    for edge @ [a, b] in edges {
        let segment = edge.map(|index| vertices[index]);
        if closed[a] && closed[b] {
            contours.push(segment);
        } else {
            open.push(segment);
        }
    }
    (contours, open)
}

fn signed_distance(point: Vec2, [x, y, offset]: [f32; 3]) -> f32 {
    offset - point.dot(Vec2::new(x, y))
}

fn clip_segment(mut segment: [Vec2; 2], limits: &[[f32; 3]]) -> Option<[Vec2; 2]> {
    for &limit in limits {
        let [a, b] = segment;
        let da = signed_distance(a, limit);
        let db = signed_distance(b, limit);
        let inside_a = da >= 0.0;
        let inside_b = db >= 0.0;
        if !inside_a && !inside_b {
            return None;
        }
        if inside_a != inside_b {
            let point = a.lerp(b, da / (da - db));
            segment[usize::from(inside_a)] = point;
        }
    }
    (segment[0] != segment[1]).then_some(segment)
}

#[derive(Clone, Copy)]
struct Edge {
    bottom: Vec2,
    top: Vec2,
}

impl Edge {
    fn x(self, y: f32) -> f32 {
        self.bottom.x
            + (self.top.x - self.bottom.x) * ((y - self.bottom.y) / (self.top.y - self.bottom.y))
    }
}

fn tessellate(contours: &[[Vec2; 2]], region: [f32; 4], limits: &[[f32; 3]]) -> Vec<[Vec2; 3]> {
    let mut edges: Vec<_> = contours
        .iter()
        .filter_map(|&[a, b]| {
            (a.y != b.y).then(|| {
                if a.y < b.y {
                    Edge { bottom: a, top: b }
                } else {
                    Edge { bottom: b, top: a }
                }
            })
        })
        .collect();
    edges.sort_by(|a, b| a.bottom.y.total_cmp(&b.bottom.y));
    let mut levels: Vec<_> = edges
        .iter()
        .flat_map(|edge| [edge.bottom.y, edge.top.y])
        .collect();
    levels.sort_by(f32::total_cmp);
    levels.dedup();
    let mut active = Vec::<Edge>::new();
    let mut next = 0;
    let mut triangles = Vec::new();
    let mut breaks = Vec::new();
    for strip in levels.windows(2) {
        let [bottom, top] = [strip[0], strip[1]];
        active.retain(|edge| edge.top.y > bottom);
        while next < edges.len() && edges[next].bottom.y <= bottom {
            active.push(edges[next]);
            next += 1;
        }
        if active.len() % 2 != 0 || top <= region[1] || bottom >= region[3] {
            continue;
        }
        active.sort_by(|a, b| {
            a.x(bottom)
                .total_cmp(&b.x(bottom))
                .then(a.x(top).total_cmp(&b.x(top)))
        });
        breaks.clear();
        breaks.push(bottom);
        if active
            .windows(2)
            .any(|pair| pair[0].x(top) > pair[1].x(top))
        {
            for (i, a) in active.iter().enumerate() {
                for b in &active[i + 1..] {
                    let start = b.x(bottom) - a.x(bottom);
                    let end = b.x(top) - a.x(top);
                    if start > 0.0 && end < 0.0 {
                        breaks.push(bottom + (top - bottom) * (start / (start - end)));
                    }
                }
            }
        }
        breaks.push(top);
        breaks.sort_by(f32::total_cmp);
        breaks.dedup();
        for strip in breaks.windows(2) {
            let [lo, hi] = [strip[0], strip[1]];
            let middle = lo + (hi - lo) * 0.5;
            active.sort_by(|a, b| a.x(middle).total_cmp(&b.x(middle)));
            for pair in active.chunks_exact(2) {
                let [a, b] = [pair[0], pair[1]];
                let polygon = vec![
                    Vec2::new(a.x(lo), lo),
                    Vec2::new(b.x(lo), lo),
                    Vec2::new(b.x(hi), hi),
                    Vec2::new(a.x(hi), hi),
                ];
                let polygon = clip_to_region(polygon, limits);
                for i in 1..polygon.len().saturating_sub(1) {
                    let [a, b, c] = [polygon[0], polygon[i], polygon[i + 1]];
                    if (b - a).perp_dot(c - a).abs() > 1e-14 {
                        triangles.push([a, b, c]);
                    }
                }
            }
        }
    }
    triangles
}

fn clip_to_region(mut polygon: Vec<Vec2>, limits: &[[f32; 3]]) -> Vec<Vec2> {
    for &limit in limits {
        if polygon.is_empty() {
            break;
        }
        if polygon
            .iter()
            .all(|&point| signed_distance(point, limit) >= 0.0)
        {
            continue;
        }
        let mut output = Vec::new();
        for i in 0..polygon.len() {
            let a = polygon[i];
            let b = polygon[(i + 1) % polygon.len()];
            let da = signed_distance(a, limit);
            let db = signed_distance(b, limit);
            let inside_a = da >= 0.0;
            let inside_b = db >= 0.0;
            if inside_a {
                output.push(a);
            }
            if inside_a != inside_b {
                output.push(a.lerp(b, da / (da - db)));
            }
        }
        polygon = output;
    }
    polygon
}
