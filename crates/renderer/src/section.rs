use crate::axial::intersect;
use crate::{AxialFrame, AxialSurface, TissueKind};
use glam::{Vec2, Vec3};
use std::collections::{BTreeMap, HashMap, HashSet};

const MAX_GAP: f32 = 0.03;
const SHELL_ROWS: u16 = 256;

pub struct SectionPatch {
    pub surface: usize,
    pub triangles: Vec<[Vec2; 3]>,
    pub open_segments: Vec<[Vec2; 2]>,
    pub air: bool,
    area: f32,
}

pub struct AxialSection {
    patches: Vec<SectionPatch>,
}

impl AxialSection {
    #[cfg(test)]
    pub(crate) fn new(frame: AxialFrame, level: f32, surfaces: &[AxialSurface]) -> Self {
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
        let tolerance = (frame.plane_width() * 0.000005).max(1e-7);
        let inward = frame.view_normal().dot(normal);
        let sample = (level - inward * tolerance * 0.25).clamp(near, far);
        let mut contours = BTreeMap::<_, Vec<_>>::new();
        let mut open = BTreeMap::<_, Vec<_>>::new();
        let mut shells = BTreeMap::<_, Vec<_>>::new();
        let mut fat = Vec::new();
        let mut lumens = HashSet::new();
        for (surface, mesh) in surfaces {
            let cut = |triangle: &[Vec3; 3]| {
                let segment = intersect(triangle, normal, sample)?;
                Some((
                    surface,
                    segment.map(|point| Vec2::new(point.dot(horizontal), point.dot(vertical))),
                ))
            };
            if !mesh.lumen.is_empty() {
                lumens.insert(surface);
                let lumen = shells.entry(TissueKind::Airway).or_default();
                lumen.extend(mesh.lumen.iter().filter_map(cut));
                if mesh.lumen.len() == mesh.triangles.len() {
                    continue;
                }
            }
            let segments = mesh.triangles.iter().filter_map(cut);
            if matches!(
                mesh.tissue,
                TissueKind::Skin | TissueKind::Dura | TissueKind::Arachnoid | TissueKind::Airway
            ) {
                shells.entry(mesh.tissue).or_default().extend(segments);
                continue;
            }
            let segments: Vec<_> = segments.collect();
            if mesh.tissue == TissueKind::Fat {
                fat.extend_from_slice(&segments);
            }
            for outline in connect(segments.into_iter(), tolerance) {
                if outline.odd == 0 {
                    let segments = outline.segments.into_iter().map(|(_, segment)| segment);
                    contours.entry(surface).or_default().extend(segments);
                } else {
                    open.entry(mesh.tissue)
                        .or_default()
                        .extend(outline.segments);
                }
            }
        }
        for segments in open.values() {
            let mut remaining = segments.clone();
            for spacing in [tolerance, tolerance * 16.0, tolerance * 256.0] {
                for outline in connect(std::mem::take(&mut remaining).into_iter(), spacing) {
                    if let Some(contour) = outline.close().or_else(|| outline.close_trimmed()) {
                        contours
                            .entry(outline.main_surface())
                            .or_default()
                            .extend(contour);
                    } else {
                        remaining.extend(outline.segments);
                    }
                }
            }
        }
        let fat = surfaces_by_length(&fat, &limits).first().copied();
        let outward = horizontal.cross(vertical).dot(normal).signum();
        let mut patches = Vec::new();
        for (&tissue, shell) in &shells {
            let facing = if tissue == TissueKind::Airway {
                -outward
            } else {
                outward
            };
            let mut filled = BTreeMap::<_, Vec<_>>::new();
            let mut area = 0.0;
            for (surface, triangle) in fill_shell(shell, facing, edges, &limits, tolerance) {
                if !lumens.contains(&surface) {
                    area += triangle_area(&triangle);
                }
                let surface = match tissue {
                    TissueKind::Skin => fat.unwrap_or(surface),
                    _ => surface,
                };
                filled.entry(surface).or_default().push(triangle);
            }
            if tissue == TissueKind::Skin {
                area = f32::INFINITY;
            }
            patches.extend(filled.into_iter().map(|(surface, triangles)| SectionPatch {
                surface,
                area: if lumens.contains(&surface) { 0.0 } else { area },
                triangles,
                open_segments: Vec::new(),
                air: tissue == TissueKind::Airway,
            }));
        }
        open.extend(shells);
        let mut open_segments = BTreeMap::<_, Vec<_>>::new();
        for (surface, segment) in open.into_values().flatten() {
            if let Some(segment) = clip_segment(segment, &limits) {
                open_segments.entry(surface).or_default().push(segment);
            }
        }
        patches.extend(contours.into_iter().filter_map(|(surface, contours)| {
            let triangles = tessellate(&contours, edges, &limits);
            (!triangles.is_empty()).then(|| SectionPatch {
                surface,
                area: triangles.iter().map(triangle_area).sum(),
                triangles,
                open_segments: open_segments.remove(&surface).unwrap_or_default(),
                air: false,
            })
        }));
        patches.extend(
            open_segments
                .into_iter()
                .map(|(surface, open_segments)| SectionPatch {
                    surface,
                    triangles: Vec::new(),
                    open_segments,
                    air: false,
                    area: 0.0,
                }),
        );
        patches.sort_by(|a, b| b.area.total_cmp(&a.area).then(a.surface.cmp(&b.surface)));
        Self { patches }
    }

    pub fn patches(&self) -> &[SectionPatch] {
        &self.patches
    }
}

fn triangle_area([a, b, c]: &[Vec2; 3]) -> f32 {
    (*b - *a).perp_dot(*c - *a).abs() * 0.5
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
    // Taking the nearest vertex, not the first found, welds a mirrored view the same way.
    let nearest = (cell[0] - 1..=cell[0] + 1)
        .flat_map(|x| (cell[1] - 1..=cell[1] + 1).map(move |y| [x, y]))
        .filter_map(|cell| cells.get(&cell))
        .flatten()
        .map(|&index| (vertices[index].distance_squared(point), index))
        .filter(|&(distance, _)| distance <= spacing * spacing)
        .min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    if let Some((_, index)) = nearest {
        return index;
    }
    let index = vertices.len();
    vertices.push(point);
    cells.entry(cell).or_default().push(index);
    index
}

struct Outline {
    odd: usize,
    segments: Vec<(usize, [Vec2; 2])>,
}

impl Outline {
    fn close(&self) -> Option<Vec<[Vec2; 2]>> {
        let mut segments: Vec<_> = self.segments.iter().map(|&(_, segment)| segment).collect();
        let mut nodes = HashMap::new();
        let mut points = Vec::new();
        let mut ends: Vec<_> = segments
            .iter()
            .map(|segment| {
                segment.map(|point| {
                    *nodes
                        .entry(point.to_array().map(f32::to_bits))
                        .or_insert_with(|| {
                            points.push(point);
                            points.len() - 1
                        })
                })
            })
            .collect();
        let mut degree = vec![0_usize; points.len()];
        for &node in ends.iter().flatten() {
            degree[node] += 1;
        }

        let length: f32 = segments.iter().map(|[a, b]| a.distance(*b)).sum();
        let odd: Vec<_> = (0..points.len())
            .filter(|&node| degree[node] % 2 == 1)
            .collect();
        let mut gaps = Vec::new();
        for (index, &a) in odd.iter().enumerate() {
            for &b in &odd[index + 1..] {
                let gap = points[a].distance(points[b]);
                if gap <= length * MAX_GAP {
                    gaps.push((gap, a, b));
                }
            }
        }
        gaps.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, a, b) in gaps {
            if degree[a] % 2 == 1 && degree[b] % 2 == 1 {
                segments.push([points[a], points[b]]);
                ends.push([a, b]);
                degree[a] += 1;
                degree[b] += 1;
            }
        }

        let mut incident = vec![Vec::new(); points.len()];
        for (segment, &[a, b]) in ends.iter().enumerate() {
            incident[a].push(segment);
            incident[b].push(segment);
        }
        let mut kept = vec![true; segments.len()];
        let mut tails: Vec<_> = (0..points.len())
            .filter(|&node| degree[node] == 1)
            .collect();
        while let Some(node) = tails.pop() {
            let Some(&segment) = incident[node].iter().find(|&&segment| kept[segment]) else {
                continue;
            };
            kept[segment] = false;
            for end in ends[segment] {
                degree[end] -= 1;
                if degree[end] == 1 {
                    tails.push(end);
                }
            }
        }
        if degree.iter().any(|degree| degree % 2 == 1) {
            return None;
        }
        let contour: Vec<_> = segments
            .into_iter()
            .zip(kept)
            .filter_map(|(segment, kept)| kept.then_some(segment))
            .collect();
        let kept: f32 = contour.iter().map(|[a, b]| a.distance(*b)).sum();
        (kept > length * 0.5).then_some(contour)
    }

    fn close_trimmed(&self) -> Option<Vec<[Vec2; 2]>> {
        if self.odd > 4 {
            return None;
        }
        surfaces_by_length(&self.segments, &[])
            .into_iter()
            .skip(1)
            .rev()
            .find_map(|extra| {
                Self {
                    odd: self.odd,
                    segments: self
                        .segments
                        .iter()
                        .copied()
                        .filter(|&(surface, _)| surface != extra)
                        .collect(),
                }
                .close()
            })
    }

    fn main_surface(&self) -> usize {
        surfaces_by_length(&self.segments, &[])
            .first()
            .copied()
            .unwrap_or(0)
    }
}

fn surfaces_by_length(segments: &[(usize, [Vec2; 2])], limits: &[[f32; 3]]) -> Vec<usize> {
    let mut lengths = BTreeMap::<_, f32>::new();
    for &(surface, segment) in segments {
        if let Some([a, b]) = clip_segment(segment, limits) {
            *lengths.entry(surface).or_default() += a.distance(b);
        }
    }
    let mut lengths: Vec<_> = lengths.into_iter().collect();
    lengths.sort_by(|a, b| b.1.total_cmp(&a.1));
    lengths.into_iter().map(|(surface, _)| surface).collect()
}

fn connect(segments: impl Iterator<Item = (usize, [Vec2; 2])>, spacing: f32) -> Vec<Outline> {
    let mut vertices = Vec::new();
    let mut cells = HashMap::new();
    let mut edges = BTreeMap::new();
    for (surface, segment) in segments {
        let [a, b] = segment.map(|point| weld_vertex(point, spacing, &mut vertices, &mut cells));
        if a == b {
            continue;
        }
        let edge = [a.min(b), a.max(b)];
        if edges.remove(&edge).is_none() {
            edges.insert(edge, surface);
        }
    }
    let mut adjacent = vec![Vec::new(); vertices.len()];
    for &[a, b] in edges.keys() {
        adjacent[a].push(b);
        adjacent[b].push(a);
    }
    let mut outlines = Vec::new();
    let mut members = vec![None; vertices.len()];
    for start in 0..vertices.len() {
        if members[start].is_some() || adjacent[start].is_empty() {
            continue;
        }
        let mut pending = vec![start];
        let mut odd = 0;
        while let Some(index) = pending.pop() {
            if members[index].replace(outlines.len()).is_some() {
                continue;
            }
            odd += adjacent[index].len() % 2;
            pending.extend(adjacent[index].iter().copied());
        }
        outlines.push(Outline {
            odd,
            segments: Vec::new(),
        });
    }
    for ([a, b], surface) in edges {
        if let Some(outline) = members[a] {
            outlines[outline]
                .segments
                .push((surface, [vertices[a], vertices[b]]));
        }
    }
    outlines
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
    surface: Option<usize>,
    bottom: Vec2,
    top: Vec2,
    winding: f32,
}

impl Edge {
    fn new(surface: usize, [a, b]: [Vec2; 2]) -> Self {
        if a.y < b.y {
            Self {
                surface: Some(surface),
                bottom: a,
                top: b,
                winding: -1.0,
            }
        } else {
            Self {
                surface: Some(surface),
                bottom: b,
                top: a,
                winding: 1.0,
            }
        }
    }

    fn vertical(x: f32) -> Self {
        Self {
            surface: None,
            bottom: Vec2::new(x, 0.0),
            top: Vec2::new(x, 1.0),
            winding: 0.0,
        }
    }

    fn x(self, y: f32) -> f32 {
        self.bottom.x
            + (self.top.x - self.bottom.x) * ((y - self.bottom.y) / (self.top.y - self.bottom.y))
    }
}

fn tessellate(contours: &[[Vec2; 2]], region: [f32; 4], limits: &[[f32; 3]]) -> Vec<[Vec2; 3]> {
    let contours: Vec<_> = contours.iter().map(|&segment| (0, segment)).collect();
    sweep(&contours, &[], region, limits, |active, _| {
        if active.len().is_multiple_of(2) {
            active.as_chunks::<2>().0.to_vec()
        } else {
            Vec::new()
        }
    })
    .into_iter()
    .map(|(_, triangle)| triangle)
    .collect()
}

fn fill_shell(
    shell: &[(usize, [Vec2; 2])],
    facing: f32,
    region: [f32; 4],
    limits: &[[f32; 3]],
    spacing: f32,
) -> Vec<(usize, [Vec2; 3])> {
    let mut points = Vec::new();
    let mut cells = HashMap::new();
    let mut balance = Vec::new();
    let mut welded = Vec::with_capacity(shell.len());
    for &(surface, segment) in shell {
        let ends = segment.map(|point| weld_vertex(point, spacing, &mut points, &mut cells));
        balance.resize(points.len(), 0.0);
        balance[ends[0]] -= 1.0;
        balance[ends[1]] += 1.0;
        welded.push((surface, ends.map(|end| points[end])));
    }
    let ends: Vec<_> = points
        .into_iter()
        .zip(balance)
        .filter(|&(_, balance)| balance != 0.0)
        .collect();
    let [left, bottom, right, top] = region;
    let rows: Vec<_> = (0..=SHELL_ROWS)
        .map(|row| bottom + (top - bottom) * f32::from(row) / f32::from(SHELL_ROWS))
        .collect();
    sweep(&welded, &rows, region, limits, |active, y| {
        let mut spans = Vec::new();
        let mut crossed = 0.0;
        let mut start = Edge::vertical(left);
        for end in active.iter().copied().chain([Edge::vertical(right)]) {
            let inside = |x: f32| {
                let angle: f32 = ends
                    .iter()
                    .map(|(point, balance)| balance * (point.y - y).atan2(point.x - x))
                    .sum();
                facing * (crossed + angle / std::f32::consts::TAU) > 0.5
            };
            let (mut near, mut far) = (start.x(y), end.x(y));
            if near < far {
                let margin = (far - near) * 0.01;
                match (inside(near + margin), inside(far - margin)) {
                    (true, true) => spans.push([start, end]),
                    (false, false) => {}
                    (first, _) => {
                        for _ in 0..12 {
                            let middle = near + (far - near) * 0.5;
                            if inside(middle) == first {
                                near = middle;
                            } else {
                                far = middle;
                            }
                        }
                        let cut = Edge::vertical(near);
                        spans.push(if first { [start, cut] } else { [cut, end] });
                    }
                }
            }
            crossed += end.winding;
            start = end;
        }
        spans
    })
}

fn sweep(
    contours: &[(usize, [Vec2; 2])],
    rows: &[f32],
    region: [f32; 4],
    limits: &[[f32; 3]],
    spans: impl Fn(&[Edge], f32) -> Vec<[Edge; 2]>,
) -> Vec<(usize, [Vec2; 3])> {
    let mut edges: Vec<_> = contours
        .iter()
        .copied()
        .filter(|(_, [a, b])| a.y != b.y)
        .map(|(surface, segment)| Edge::new(surface, segment))
        .collect();
    edges.sort_by(|a, b| a.bottom.y.total_cmp(&b.bottom.y));
    let mut levels: Vec<_> = edges
        .iter()
        .flat_map(|edge| [edge.bottom.y, edge.top.y])
        .chain(rows.iter().copied())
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
        if top <= region[1] || bottom >= region[3] {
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
            for [a, b] in spans(&active, middle) {
                let Some(surface) = a.surface.or(b.surface) else {
                    continue;
                };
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
                        triangles.push((surface, [a, b, c]));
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mirrored_view_welds_to_the_same_vertex() {
        let weld = |mirror: f32| {
            let point = |x: f32| Vec2::new(x * mirror, 0.5);
            let (mut vertices, mut cells) = (Vec::new(), HashMap::new());
            for x in [0.1, 1.3] {
                weld_vertex(point(x), 1.0, &mut vertices, &mut cells);
            }
            weld_vertex(point(0.6), 1.0, &mut vertices, &mut cells)
        };
        assert_eq!(weld(1.0), 0);
        assert_eq!(weld(-1.0), 0);
    }
}
