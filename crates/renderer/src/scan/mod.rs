use crate::axial::AIR_TONE;
use crate::{
    AxialFrame, AxialImage, AxialProjection, AxialRegionLimits, AxialSection, AxialSurface, Bounds,
    Camera, ImagingTechnique, PackedScene, Scene, SlicePlane, TissueKind, part_pick_rgb,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const AXIAL_IMAGE_SIZE: usize = 320;
pub const SECTION_VERTEX_FLOATS: usize = 9;
const AIR_COLOR: [u8; 3] = [24; 3];

pub struct AxialScan {
    source_ids: Vec<String>,
    surfaces: Vec<AxialSurface>,
    surface_bounds: Vec<Option<Bounds>>,
    source_bounds: Option<Bounds>,
    region_indices: Vec<usize>,
    region_limits: AxialRegionLimits,
    bounds: Option<Bounds>,
    region_clip: Option<[f32; 4]>,
    region_faces: Vec<RegionFace>,
    image: Option<AxialImage>,
    cut_section: Option<AxialSection>,
    projection: Option<AxialProjection>,
    meters_per_unit: f32,
    colors: Vec<u8>,
    cut_materials: Vec<CutMaterial>,
    position: u8,
    plane: SlicePlane,
    split_organs: bool,
    technique: ImagingTechnique,
    selected: Option<usize>,
    clipped: bool,
    focused: bool,
}

struct CutMaterial {
    color: [u8; 3],
    pick: [u8; 3],
}

struct RegionFace {
    frame: AxialFrame,
    level: f32,
    section: AxialSection,
}

#[derive(Deserialize)]
struct TissueIds {
    bone: HashSet<String>,
    vascular: HashSet<String>,
    lung: HashSet<String>,
    fluid: HashSet<String>,
    membrane: HashSet<String>,
    fat: HashSet<String>,
    skin: HashSet<String>,
    arachnoid: HashSet<String>,
    airway: HashSet<String>,
    dura: HashSet<String>,
    bronchus: HashSet<String>,
    brain: HashSet<String>,
    organ: HashSet<String>,
    #[serde(rename = "bloodWall")]
    blood_wall: HashSet<String>,
}

#[derive(Deserialize)]
pub struct AxialSettings {
    tissues: TissueIds,
    position: u8,
    plane: SlicePlane,
    technique: ImagingTechnique,
    region: Option<AxialRegionLimits>,
    #[serde(rename = "metersPerUnit")]
    meters_per_unit: f32,
    #[serde(default)]
    clipped: bool,
}

impl TissueIds {
    fn has_named_organs(&self) -> bool {
        !self.organ.is_empty()
    }

    fn tissue(&self, id: &str) -> TissueKind {
        if self.fluid.contains(id) {
            TissueKind::Fluid
        } else if self.lung.contains(id) {
            TissueKind::Lung
        } else if self.blood_wall.contains(id) {
            TissueKind::BloodWall
        } else if self.vascular.contains(id) {
            TissueKind::Vascular
        } else if self.bone.contains(id) {
            TissueKind::Bone
        } else if self.membrane.contains(id) {
            TissueKind::Membrane
        } else if self.fat.contains(id) {
            TissueKind::Fat
        } else if self.skin.contains(id) {
            TissueKind::Skin
        } else if self.arachnoid.contains(id) {
            TissueKind::Arachnoid
        } else if self.airway.contains(id) {
            TissueKind::Airway
        } else if self.dura.contains(id) {
            TissueKind::Dura
        } else if self.bronchus.contains(id) {
            TissueKind::Bronchus
        } else if self.organ.contains(id) {
            TissueKind::Organ
        } else if self.brain.contains(id) {
            TissueKind::Brain
        } else {
            TissueKind::Soft
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AxialSnapshot<'a> {
    position: u8,
    plane: SlicePlane,
    technique: ImagingTechnique,
    has_vessels: bool,
    selected: &'a str,
    clipped: bool,
    focused: bool,
    markers: Vec<(&'a str, [f32; 2])>,
    pins: Vec<&'a str>,
}

pub enum AxialCommand {
    Position(u8),
    Plane(SlicePlane),
    Technique(ImagingTechnique),
    Tools { clipped: bool, focused: bool },
    Select(String),
    Pick(f32, f32),
}

pub struct AxialUpdate {
    pub align_camera: bool,
    pub refresh_shadows: bool,
    pub selected: String,
}

pub struct AxialRenderState<'a> {
    pub frame: Option<AxialFrame>,
    pub level: f32,
    pub bounds: Option<Bounds>,
    pub region_clip: [f32; 4],
    pub focus_id: Option<&'a str>,
    pub clip: [f32; 4],
    pub pick: Option<[u8; 3]>,
    pub focused: bool,
    pub clipped: bool,
}

impl AxialScan {
    pub fn new(source_ids: Vec<String>, settings: AxialSettings) -> Self {
        Self {
            surfaces: source_ids
                .iter()
                .map(|id| AxialSurface {
                    tone: 0,
                    tissue: settings.tissues.tissue(id),
                    triangles: Vec::new(),
                    lumen: Vec::new(),
                })
                .collect(),
            surface_bounds: vec![None; source_ids.len()],
            source_ids,
            source_bounds: None,
            region_indices: Vec::new(),
            region_limits: settings.region.unwrap_or_default(),
            bounds: None,
            region_clip: None,
            region_faces: Vec::new(),
            image: None,
            cut_section: None,
            projection: None,
            meters_per_unit: settings.meters_per_unit,
            split_organs: settings.tissues.has_named_organs(),
            colors: vec![0; AXIAL_IMAGE_SIZE * AXIAL_IMAGE_SIZE * 4],
            cut_materials: Vec::new(),
            position: settings.position.min(100),
            plane: settings.plane,
            technique: settings.technique,
            selected: None,
            clipped: settings.clipped,
            focused: false,
        }
    }

    pub fn finish(&mut self, scene: &Scene) -> Result<(Bounds, Vec<String>), String> {
        if self
            .surfaces
            .iter()
            .any(|surface| surface.triangles.is_empty())
        {
            return Err(String::from(
                "The axial model is missing a requested structure",
            ));
        }
        let source = scene
            .bounds_for(&self.source_ids)?
            .ok_or_else(|| String::from("The axial model has no bounds"))?;
        for surface in &mut self.surfaces {
            match surface.tissue {
                TissueKind::Bronchus => surface.find_lumen(),
                TissueKind::BloodWall => {
                    surface.fill_lumen();
                    surface.tissue = TissueKind::Vascular;
                }
                _ => {}
            }
        }
        for (surface, bounds) in self.surfaces.iter_mut().zip(&self.surface_bounds) {
            if surface.tissue == TissueKind::Skin
                && bounds.is_some_and(|bounds| surface.faces_inward(bounds.center()))
            {
                surface.tissue = TissueKind::Membrane;
            }
        }
        let mut parts = HashMap::new();
        for (index, part) in scene.parts.iter().enumerate() {
            parts
                .entry(part.source_id.as_str())
                .or_insert((index, part));
        }
        self.cut_materials = self
            .source_ids
            .iter()
            .zip(&self.surfaces)
            .map(|(id, surface)| {
                let &(index, part) = parts
                    .get(id.as_str())
                    .ok_or_else(|| String::from("An axial structure has no material"))?;
                Ok(CutMaterial {
                    color: if surface.tissue == TissueKind::Airway {
                        AIR_COLOR
                    } else {
                        part.cut_color
                            .map(|value| (value.sqrt() * 255.0).round() as u8)
                    },
                    pick: part_pick_rgb(index),
                })
            })
            .collect::<Result<Vec<_>, String>>()?;
        self.source_bounds = Some(source);
        let limits = self.region_limits;
        self.change_region(limits, self.position)
    }

    pub fn change_region(
        &mut self,
        limits: AxialRegionLimits,
        position: u8,
    ) -> Result<(Bounds, Vec<String>), String> {
        let source = self
            .source_bounds
            .ok_or_else(|| String::from("The axial model is not ready"))?;
        let bounds = limits.resolve(source)?;
        let clip = limits.clipping_plane(bounds)?;
        self.set_region(source, bounds, clip)?;
        self.position = position.min(100);
        self.update_image()?;
        Ok((bounds, self.region_ids()))
    }

    pub fn change(&mut self, command: AxialCommand) -> Result<Option<AxialUpdate>, String> {
        let mut align_camera = false;
        let mut refresh_shadows = false;
        match command {
            AxialCommand::Position(position) => {
                let position = position.min(100);
                if self.position == position {
                    return Ok(None);
                }
                self.position = position;
                if self.technique.is_projection() && !self.clipped {
                    return Ok(None);
                }
                self.update_image()?;
            }
            AxialCommand::Plane(plane) => {
                if self.plane == plane {
                    return Ok(None);
                }
                self.plane = plane;
                self.projection = None;
                self.update_image()?;
                align_camera = true;
            }
            AxialCommand::Technique(technique) => {
                if self.technique == technique {
                    return Ok(None);
                }
                self.technique = technique;
                self.update_image()?;
            }
            AxialCommand::Tools { clipped, focused } => {
                if self.image.is_none() {
                    return Err(String::from("The axial view is not ready"));
                }
                align_camera = clipped && !self.clipped;
                let projection_changed = self.technique.is_projection() && clipped != self.clipped;
                self.clipped = clipped;
                self.focused = focused && self.selected.is_some();
                if projection_changed {
                    self.update_image()?;
                }
                refresh_shadows = true;
            }
            AxialCommand::Select(id) => {
                let next = self
                    .source_ids
                    .iter()
                    .position(|source_id| source_id == &id)
                    .filter(|&index| self.has_marker(index));
                self.toggle_selection(next);
            }
            AxialCommand::Pick(x, y) => {
                let next = self
                    .image
                    .as_ref()
                    .and_then(|image| image.pick(x, y))
                    .filter(|&index| self.in_region(index));
                self.toggle_selection(next);
            }
        }
        refresh_shadows |= self.clipped || self.focused;
        self.focused &= self.selected.is_some();
        Ok(Some(AxialUpdate {
            align_camera,
            refresh_shadows,
            selected: self.selected_id().to_owned(),
        }))
    }

    fn toggle_selection(&mut self, next: Option<usize>) {
        self.selected = (next != self.selected).then_some(next).flatten();
        self.paint()
    }

    fn frame(&self) -> Option<AxialFrame> {
        self.bounds
            .map(|bounds| AxialFrame::for_region(bounds, self.plane, self.region_clip))
    }

    fn clip(&self) -> [f32; 4] {
        self.frame()
            .filter(|_| self.clipped)
            .map_or([0.0; 4], |frame| {
                frame.clip_plane(frame.level(self.position))
            })
    }

    fn set_region(
        &mut self,
        source: Bounds,
        region: Bounds,
        clip: Option<[f32; 4]>,
    ) -> Result<(), String> {
        let region_indices: Vec<_> = self
            .surface_bounds
            .iter()
            .enumerate()
            .filter_map(|(index, bounds)| {
                let overlap = bounds.and_then(|bounds| bounds.intersection(region))?;
                if let Some([x, y, z, offset]) = clip
                    && overlap.projected_range([x, y, z].into())[0] > offset
                {
                    return None;
                }
                Some(index)
            })
            .collect();
        if region_indices.is_empty() {
            return Err(String::from("The scan region has no anatomy"));
        }
        self.bounds = Some(region);
        self.region_clip = clip;
        self.region_indices = region_indices;
        self.projection = None;
        self.selected = None;
        self.focused = false;
        self.region_faces.clear();
        for plane in [SlicePlane::Axial, SlicePlane::Coronal, SlicePlane::Sagittal] {
            let original = AxialFrame::for_plane(source, plane).depth_range();
            let frame = AxialFrame::for_region(region, plane, clip);
            let [near, far] = frame.depth_range();
            for (level, cut) in [(near, near > original[0]), (far, far < original[1])] {
                if cut {
                    let section = self.section(frame, level);
                    if !section.patches().is_empty() {
                        self.region_faces.push(RegionFace {
                            frame,
                            level,
                            section,
                        });
                    }
                }
            }
        }
        if let Some(clip) = clip {
            let frame = AxialFrame::for_boundary(region, clip);
            let level = clip[3];
            let section = self.section(frame, level);
            if !section.patches().is_empty() {
                self.region_faces.push(RegionFace {
                    frame,
                    level,
                    section,
                });
            }
        }
        Ok(())
    }

    fn section(&self, frame: AxialFrame, level: f32) -> AxialSection {
        let [_, _, normal] = frame.basis();
        AxialSection::from_surfaces(
            frame,
            level,
            self.surfaces
                .iter()
                .enumerate()
                .filter_map(|(index, surface)| {
                    let whole = matches!(
                        surface.tissue,
                        TissueKind::Soft
                            | TissueKind::Organ
                            | TissueKind::Brain
                            | TissueKind::Vascular
                            | TissueKind::Lung
                            | TissueKind::Fluid
                    );
                    if whole && !self.in_region(index) {
                        return None;
                    }
                    let [near, far] = self.surface_bounds[index]?.projected_range(normal);
                    (level >= near - 5e-6 && level <= far + 5e-6).then_some((index, surface))
                }),
        )
    }

    fn region_ids(&self) -> Vec<String> {
        self.region_indices
            .iter()
            .map(|&index| self.source_ids[index].clone())
            .collect()
    }

    pub fn collect(
        &mut self,
        packed: &PackedScene,
        known: &HashSet<&String>,
        mut read_indices: impl FnMut(u32, u32) -> Vec<u32>,
        mut read_vertices: impl FnMut(u32, u32) -> Vec<f32>,
    ) -> Result<(), String> {
        let source_indices: HashMap<_, _> = self
            .source_ids
            .iter()
            .enumerate()
            .map(|(index, id)| (id.as_str(), index))
            .collect();
        for (part, &(count, offset)) in packed.scene.parts.iter().zip(&packed.draws) {
            if known.contains(&part.source_id) {
                continue;
            }
            let Some(&index) = source_indices.get(part.source_id.as_str()) else {
                continue;
            };
            let bounds = &mut self.surface_bounds[index];
            *bounds = Some(bounds.map_or(part.bounds, |current| current.union(part.bounds)));
            let start = offset as u32 / 4;
            let indices = read_indices(start, start + count as u32);
            let first = *indices
                .iter()
                .min()
                .ok_or_else(|| String::from("Empty axial surface"))?;
            let last = *indices
                .iter()
                .max()
                .ok_or_else(|| String::from("Empty axial surface"))?;
            if last as usize >= packed.vertex_count {
                return Err(String::from("Invalid axial surface index"));
            }
            let vertices = read_vertices(first * 6, (last + 1) * 6);
            let surface = &mut self.surfaces[index];
            let [r, g, b] = part.cut_color;
            let lightness = (r * 0.2126 + g * 0.7152 + b * 0.0722).sqrt();
            surface.tone = surface.tone.max((48.0 + lightness * 184.0) as u8);
            surface.append_indexed(&vertices, &indices, first)?;
        }
        Ok(())
    }

    fn update_image(&mut self) -> Result<(), String> {
        let frame = self
            .frame()
            .ok_or_else(|| String::from("Axial frame is unavailable"))?;
        let level = frame.level(self.position);
        if self.technique.is_projection() {
            let projection = self.projection.get_or_insert_with(|| {
                AxialProjection::from_surfaces(
                    AXIAL_IMAGE_SIZE,
                    frame,
                    self.meters_per_unit,
                    self.split_organs,
                    self.region_indices
                        .iter()
                        .map(|&index| (index, &self.surfaces[index])),
                )
            });
            self.image = Some(projection.render(
                self.technique,
                &self.surfaces,
                self.clipped.then_some(level),
            ));
            self.cut_section = self.clipped.then(|| self.section(frame, level));
        } else {
            let section = self.section(frame, level);
            self.image = Some(AxialImage::from_section(
                AXIAL_IMAGE_SIZE,
                frame,
                &section,
                self.surfaces.len(),
            ));
            self.cut_section = Some(section);
        }
        self.selected = self.selected.filter(|&index| self.has_marker(index));
        self.paint();
        Ok(())
    }

    fn in_region(&self, index: usize) -> bool {
        self.region_indices.binary_search(&index).is_ok()
    }

    fn has_marker(&self, index: usize) -> bool {
        self.image
            .as_ref()
            .is_some_and(|image| image.markers().get(index).is_some_and(Option::is_some))
    }

    fn paint(&mut self) {
        let Some(image) = &self.image else {
            return;
        };
        for (offset, (&pixel, rgba)) in image
            .pixels()
            .iter()
            .zip(self.colors.as_chunks_mut::<4>().0)
            .enumerate()
        {
            let index = pixel.checked_sub(1);
            let [r, g, b] = if index.is_some() && index == self.selected {
                [222, 143, 132]
            } else {
                let tone = match (image.tones(), index) {
                    (Some(tones), _) => tones[offset],
                    (None, Some(index)) if !image.is_air(offset) => {
                        self.technique.slice_tone(&self.surfaces[index])
                    }
                    _ => AIR_TONE,
                };
                [tone; 3]
            };
            rgba.copy_from_slice(&[r, g, b, 255]);
        }
    }

    pub fn colors(&self) -> &[u8] {
        &self.colors
    }

    fn selected_id(&self) -> &str {
        self.selected
            .map_or("", |index| self.source_ids[index].as_str())
    }

    pub fn render_state(&self) -> AxialRenderState<'_> {
        let frame = self.frame();
        AxialRenderState {
            frame,
            level: frame.map_or(0., |frame| frame.level(self.position)),
            bounds: self.bounds,
            region_clip: self.region_clip.unwrap_or([0.0; 4]),
            focus_id: self.focused.then(|| self.selected_id()),
            clip: self.clip(),
            pick: self.selected.map(|index| self.cut_materials[index].pick),
            focused: self.focused,
            clipped: self.clipped,
        }
    }

    pub fn section_mesh(&self) -> Result<(Vec<f32>, Vec<[usize; 2]>), String> {
        let mut vertices = Vec::new();
        let mut append = |frame: AxialFrame, level, section: &AxialSection| {
            [false, true].map(|lines| {
                for patch in section.patches() {
                    let material = &self.cut_materials[patch.surface];
                    let color = if patch.air { AIR_COLOR } else { material.color };
                    let points = if lines {
                        patch.open_segments.as_flattened()
                    } else {
                        patch.triangles.as_flattened()
                    };
                    for &point in points {
                        vertices.extend_from_slice(&frame.world_point(point, level).to_array());
                        vertices.extend(color.map(f32::from));
                        vertices.extend(material.pick.map(f32::from));
                    }
                }
                vertices.len() / SECTION_VERTEX_FLOATS
            })
        };
        let mut faces: Vec<_> = self
            .region_faces
            .iter()
            .map(|face| append(face.frame, face.level, &face.section))
            .collect();
        if self.clipped {
            let frame = self
                .frame()
                .ok_or_else(|| String::from("The axial frame is unavailable"))?;
            let section = self
                .cut_section
                .as_ref()
                .ok_or_else(|| String::from("The axial section is unavailable"))?;
            faces.push(append(frame, frame.level(self.position), section));
        }
        Ok((vertices, faces))
    }

    pub fn snapshot(&self) -> AxialSnapshot<'_> {
        let marker = |index: usize| {
            let [x, y] = self.image.as_ref()?.markers()[index]?;
            Some((self.source_ids[index].as_str(), [x * 100.0, y * 100.0]))
        };
        let markers: Vec<_> = self
            .region_indices
            .iter()
            .copied()
            .filter_map(marker)
            .collect();
        let mut pins = Vec::new();
        if let Some(image) = &self.image {
            let mut chosen = Vec::new();
            let order = self
                .selected
                .into_iter()
                .chain(image.largest_markers(self.source_ids.len()))
                .filter(|&index| self.in_region(index));
            for index in order {
                let Some(point) = image.markers()[index] else {
                    continue;
                };
                if chosen.iter().all(|other: &[f32; 2]| {
                    (point[0] - other[0]).hypot(point[1] - other[1]) >= 0.11
                }) {
                    chosen.push(point);
                    pins.push(self.source_ids[index].as_str());
                    if pins.len() == 24 {
                        break;
                    }
                }
            }
        }
        AxialSnapshot {
            position: self.position,
            plane: self.plane,
            technique: self.technique,
            has_vessels: self
                .region_indices
                .iter()
                .any(|&index| self.surfaces[index].tissue == TissueKind::Vascular),
            selected: self.selected_id(),
            clipped: self.clipped,
            focused: self.focused,
            markers,
            pins,
        }
    }
    pub fn cut_camera(&self, aspect: f32, frame: [f32; 4]) -> Result<Option<Camera>, String> {
        let Some(bounds) = self.bounds.filter(|_| self.clipped) else {
            return Ok(None);
        };
        let (yaw, pitch) = AxialFrame::for_plane(bounds, self.plane).camera_angles();
        Camera::layout_oriented(bounds, aspect, frame, yaw, pitch).map(Some)
    }
}

#[cfg(test)]
mod tests;
