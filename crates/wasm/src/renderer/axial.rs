use ::renderer::{
    AxialFrame, AxialImage, AxialProjection, AxialRegionLimits, AxialSection, AxialSurface, Bounds,
    Camera, ImagingTechnique, PackedScene, SlicePlane, TissueKind,
};
use js_sys::{Float32Array, Uint32Array};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use wasm_bindgen::{Clamped, prelude::*};
use web_sys::{
    CanvasRenderingContext2d, HtmlCanvasElement, ImageData, WebGl2RenderingContext as Gl,
    WebGlBuffer, WebGlProgram, WebGlUniformLocation, WebGlVertexArrayObject,
};

use super::AnatomyViewer;
use super::util::{js_error, part_pick_rgb, program};

const SIZE: usize = 320;
const SECTION_VERTEX_FLOATS: usize = 9;
pub(super) const AXIAL_CONTEXT_OPACITY: f32 = 0.05;

pub(super) struct AxialCapture {
    canvas: CanvasRenderingContext2d,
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
    colors: Vec<u8>,
    cut_materials: Vec<CutMaterial>,
    position: u8,
    plane: SlicePlane,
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
}

#[derive(Deserialize)]
struct AxialSettings {
    tissues: TissueIds,
    position: u8,
    plane: SlicePlane,
    technique: ImagingTechnique,
    region: Option<AxialRegionLimits>,
    #[serde(default)]
    clipped: bool,
}

impl TissueIds {
    fn tissue(&self, id: &str) -> TissueKind {
        if self.fluid.contains(id) {
            TissueKind::Fluid
        } else if self.lung.contains(id) {
            TissueKind::Lung
        } else if self.vascular.contains(id) {
            TissueKind::Vascular
        } else if self.bone.contains(id) {
            TissueKind::Bone
        } else {
            TissueKind::Soft
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot<'a> {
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

impl AxialCapture {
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
    ) -> Result<(), JsValue> {
        let region_indices: Vec<_> = self
            .surface_bounds
            .iter()
            .enumerate()
            .filter_map(|(index, bounds)| {
                let overlap = bounds.and_then(|bounds| bounds.intersection(region))?;
                if let Some([x, y, z, offset]) = clip {
                    if overlap.projected_range([x, y, z].into())[0] > offset {
                        return None;
                    }
                }
                Some(index)
            })
            .collect();
        if region_indices.is_empty() {
            return Err(js_error("The scan region has no anatomy"));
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
            self.region_indices.iter().filter_map(|&index| {
                let bounds = self.surface_bounds[index]?;
                let [near, far] = bounds.projected_range(normal);
                (level >= near - 5e-6 && level <= far + 5e-6)
                    .then_some((index, &self.surfaces[index]))
            }),
        )
    }

    fn region_ids(&self) -> Vec<String> {
        self.region_indices
            .iter()
            .map(|&index| self.source_ids[index].clone())
            .collect()
    }

    pub(super) fn collect(
        &mut self,
        packed: &PackedScene,
        vertices: &Float32Array,
        indices: &Uint32Array,
        known: &HashSet<&String>,
    ) -> Result<(), JsValue> {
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
            let indices = indices.subarray(start, start + count as u32).to_vec();
            let first = *indices
                .iter()
                .min()
                .ok_or_else(|| js_error("Empty axial surface"))?;
            let last = *indices
                .iter()
                .max()
                .ok_or_else(|| js_error("Empty axial surface"))?;
            if last as usize >= packed.vertex_count {
                return Err(js_error("Invalid axial surface index"));
            }
            let vertices = vertices.subarray(first * 6, (last + 1) * 6).to_vec();
            let surface = &mut self.surfaces[index];
            let [r, g, b, _] = part.color;
            let lightness = (r * 0.2126 + g * 0.7152 + b * 0.0722).sqrt();
            surface.tone = surface.tone.max((48.0 + lightness * 184.0) as u8);
            surface
                .append_indexed(&vertices, &indices, first)
                .map_err(js_error)?;
        }
        Ok(())
    }

    fn update_image(&mut self) -> Result<(), JsValue> {
        let frame = self
            .frame()
            .ok_or_else(|| js_error("Axial frame is unavailable"))?;
        let level = frame.level(self.position);
        if self.technique.is_projection() {
            let projection = self.projection.get_or_insert_with(|| {
                AxialProjection::from_surfaces(
                    SIZE,
                    frame,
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
                SIZE,
                frame,
                &section,
                self.surfaces.len(),
            ));
            self.cut_section = Some(section);
        }
        self.selected = self.selected.filter(|&index| self.has_marker(index));
        self.paint()
    }

    fn has_marker(&self, index: usize) -> bool {
        self.image
            .as_ref()
            .is_some_and(|image| image.markers().get(index).is_some_and(Option::is_some))
    }

    fn paint(&mut self) -> Result<(), JsValue> {
        let Some(image) = &self.image else {
            return Ok(());
        };
        for (offset, (&pixel, rgba)) in image
            .pixels()
            .iter()
            .zip(self.colors.chunks_exact_mut(4))
            .enumerate()
        {
            let index = pixel.checked_sub(1);
            let [r, g, b] = if index.is_some() && index == self.selected {
                [222, 143, 132]
            } else {
                let tone = image.tones().map(|tones| tones[offset]).unwrap_or_else(|| {
                    index.map_or(19, |index| self.technique.slice_tone(&self.surfaces[index]))
                });
                [tone; 3]
            };
            rgba.copy_from_slice(&[r, g, b, 255]);
        }
        let image = ImageData::new_with_u8_clamped_array_and_sh(
            Clamped(self.colors.as_slice()),
            SIZE as u32,
            SIZE as u32,
        )?;
        self.canvas.put_image_data(&image, 0.0, 0.0)
    }

    fn selected_id(&self) -> &str {
        self.selected
            .map_or("", |index| self.source_ids[index].as_str())
    }

    fn snapshot(&self) -> Result<JsValue, JsValue> {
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
                .chain(image.largest_markers(self.source_ids.len()));
            for index in order {
                let Some(point) = image.markers()[index] else {
                    continue;
                };
                if chosen.iter().all(|other: &[f32; 2]| {
                    (point[0] - other[0]).hypot(point[1] - other[1]) >= 0.09
                }) {
                    chosen.push(point);
                    pins.push(self.source_ids[index].as_str());
                    if pins.len() == 24 {
                        break;
                    }
                }
            }
        }
        serde_wasm_bindgen::to_value(&Snapshot {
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
        })
        .map_err(js_error)
    }
}

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn prepare_axial(
        &mut self,
        canvas: HtmlCanvasElement,
        source_ids: Vec<String>,
        settings: JsValue,
    ) -> Result<(), JsValue> {
        if !self.scene.parts.is_empty() || self.axial.is_some() || source_ids.is_empty() {
            return Err(js_error(
                "Axial capture must be configured before loading the model",
            ));
        }
        let settings: AxialSettings = serde_wasm_bindgen::from_value(settings).map_err(js_error)?;
        let context = canvas
            .get_context("2d")?
            .ok_or_else(|| js_error("Canvas 2D is unavailable"))?
            .dyn_into()?;
        let plane = AxialPlane::new(&self.gpu.gl)?;
        canvas.set_width(SIZE as u32);
        canvas.set_height(SIZE as u32);
        self.gpu.axial_plane = Some(plane);
        self.axial = Some(AxialCapture {
            canvas: context,
            surfaces: source_ids
                .iter()
                .map(|id| AxialSurface {
                    tone: 0,
                    tissue: settings.tissues.tissue(id),
                    triangles: Vec::new(),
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
            colors: vec![0; SIZE * SIZE * 4],
            cut_materials: Vec::new(),
            position: settings.position.min(100),
            plane: settings.plane,
            technique: settings.technique,
            selected: None,
            clipped: settings.clipped,
            focused: false,
        });
        Ok(())
    }

    pub fn finish_axial(&mut self) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture()?;
        if capture
            .surfaces
            .iter()
            .any(|surface| surface.triangles.is_empty())
        {
            return Err(js_error("The axial model is missing a requested structure"));
        }
        let ids = capture.source_ids.clone();
        let source_bounds = self
            .scene
            .bounds_for(&ids)
            .map_err(js_error)?
            .ok_or_else(|| js_error("The axial model has no bounds"))?;
        let bounds = capture
            .region_limits
            .resolve(source_bounds)
            .map_err(js_error)?;
        let clip = capture
            .region_limits
            .clipping_plane(bounds)
            .map_err(js_error)?;
        let mut parts = HashMap::new();
        for (index, part) in self.scene.parts.iter().enumerate() {
            parts
                .entry(part.source_id.as_str())
                .or_insert((index, part));
        }
        let materials = ids
            .iter()
            .map(|id| {
                let &(index, part) = parts
                    .get(id.as_str())
                    .ok_or_else(|| js_error("An axial structure has no material"))?;
                let [r, g, b, _] = part.color;
                Ok(CutMaterial {
                    color: [r, g, b].map(|value| (value.sqrt() * 255.0).round() as u8),
                    pick: part_pick_rgb(index),
                })
            })
            .collect::<Result<Vec<_>, JsValue>>()?;
        let capture = self.axial_capture_mut()?;
        capture.cut_materials = materials;
        capture.source_bounds = Some(source_bounds);
        let position = capture.position;
        self.apply_axial_region(source_bounds, bounds, clip, position)
    }

    pub fn set_axial_region(
        &mut self,
        settings: JsValue,
        position: u8,
    ) -> Result<JsValue, JsValue> {
        let limits: AxialRegionLimits =
            serde_wasm_bindgen::from_value(settings).map_err(js_error)?;
        let source = self
            .axial_capture()?
            .source_bounds
            .ok_or_else(|| js_error("The axial model is not ready"))?;
        let bounds = limits.resolve(source).map_err(js_error)?;
        let clip = limits.clipping_plane(bounds).map_err(js_error)?;
        self.apply_axial_region(source, bounds, clip, position)
    }

    pub fn set_axial_position(&mut self, position: u8) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        let position = position.min(100);
        if capture.position == position {
            return capture.snapshot();
        }
        capture.position = position;
        if capture.technique.is_projection() && !capture.clipped {
            return capture.snapshot();
        }
        capture.update_image()?;
        self.commit_axial_selection()
    }

    pub fn set_axial_plane(&mut self, plane: &str) -> Result<JsValue, JsValue> {
        let plane = match plane {
            "axial" => SlicePlane::Axial,
            "axial-inferior" => SlicePlane::AxialInferior,
            "coronal" => SlicePlane::Coronal,
            "coronal-posterior" => SlicePlane::CoronalPosterior,
            "sagittal" => SlicePlane::Sagittal,
            "sagittal-right" => SlicePlane::SagittalRight,
            _ => return Err(js_error("Unknown anatomical plane")),
        };
        let capture = self.axial_capture_mut()?;
        if capture.plane == plane {
            return capture.snapshot();
        }
        capture.plane = plane;
        capture.projection = None;
        capture.update_image()?;
        self.align_axial_camera()?;
        self.commit_axial_selection()
    }

    pub fn set_axial_technique(&mut self, technique: &str) -> Result<JsValue, JsValue> {
        let technique = match technique {
            "ct" => ImagingTechnique::Ct,
            "mri" => ImagingTechnique::Mri,
            "angiography" => ImagingTechnique::Angiography,
            "radiograph" => ImagingTechnique::Radiograph,
            "mammogram" => ImagingTechnique::Mammogram,
            _ => return Err(js_error("Unknown imaging technique")),
        };
        let capture = self.axial_capture_mut()?;
        if capture.technique == technique {
            return capture.snapshot();
        }
        capture.technique = technique;
        capture.update_image()?;
        self.commit_axial_selection()
    }

    pub fn set_axial_tools(&mut self, clipped: bool, focused: bool) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        if capture.image.is_none() {
            return Err(js_error("The axial view is not ready"));
        }
        let align = clipped && !capture.clipped;
        let projection_changed = capture.technique.is_projection() && clipped != capture.clipped;
        capture.clipped = clipped;
        capture.focused = focused && capture.selected.is_some();
        if projection_changed {
            capture.update_image()?;
        }
        if align {
            self.align_axial_camera()?;
        }
        self.shadow_cached.set(false);
        self.commit_axial_selection()
    }

    pub fn select_axial_structure(&mut self, id: &str) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        let next = capture
            .source_ids
            .iter()
            .position(|source_id| source_id == id)
            .filter(|&index| capture.has_marker(index));
        self.toggle_axial_selection(next)
    }

    pub fn pick_axial(
        &mut self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
    ) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture()?;
        let next = capture
            .image
            .as_ref()
            .and_then(|image| image.pick(x / width, y / height));
        self.toggle_axial_selection(next)
    }
}

impl AnatomyViewer {
    fn apply_axial_region(
        &mut self,
        source: Bounds,
        bounds: Bounds,
        clip: Option<[f32; 4]>,
        position: u8,
    ) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        capture.set_region(source, bounds, clip)?;
        capture.position = position.min(100);
        capture.update_image()?;
        let ids = capture.region_ids();
        self.set_visibility_ids(&ids)?;
        self.scene.select("").map_err(js_error)?;
        self.cancel_camera_transition();
        if let Some(camera) = self.axial_cut_camera()? {
            self.camera = camera;
        } else {
            self.camera =
                Camera::layout(bounds, self.camera.aspect, self.layout_frame).map_err(js_error)?;
            self.rotate(0.28, 0.29)?;
        }
        self.shadow_cached.set(false);
        self.update_axial_cut_surface()?;
        self.axial_capture()?.snapshot()
    }

    pub(super) fn axial_cut_camera(&self) -> Result<Option<Camera>, JsValue> {
        let Some(capture) = self.axial.as_ref().filter(|capture| capture.clipped) else {
            return Ok(None);
        };
        let Some(bounds) = capture.bounds else {
            return Ok(None);
        };
        let (yaw, pitch) = AxialFrame::for_plane(bounds, capture.plane).camera_angles();
        Camera::layout_oriented(bounds, self.camera.aspect, self.layout_frame, yaw, pitch)
            .map(Some)
            .map_err(js_error)
    }

    fn align_axial_camera(&mut self) -> Result<(), JsValue> {
        if let Some(camera) = self.axial_cut_camera()? {
            self.cancel_camera_transition();
            self.camera = camera;
            self.shadow_cached.set(false);
        }
        Ok(())
    }

    fn axial_capture(&self) -> Result<&AxialCapture, JsValue> {
        self.axial
            .as_ref()
            .ok_or_else(|| js_error("Axial capture is unavailable"))
    }

    fn axial_capture_mut(&mut self) -> Result<&mut AxialCapture, JsValue> {
        self.axial
            .as_mut()
            .ok_or_else(|| js_error("Axial capture is unavailable"))
    }

    fn toggle_axial_selection(&mut self, next: Option<usize>) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        capture.selected = (next != capture.selected).then_some(next).flatten();
        capture.paint()?;
        self.commit_axial_selection()
    }

    fn commit_axial_selection(&mut self) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        let shadow_changed = capture.clipped || capture.focused;
        capture.focused &= capture.selected.is_some();
        let id = capture.selected_id().to_owned();
        self.scene.select(&id).map_err(js_error)?;
        if shadow_changed {
            self.shadow_cached.set(false);
        }
        self.update_axial_cut_surface()?;
        self.axial_capture()?.snapshot()
    }

    fn update_axial_cut_surface(&mut self) -> Result<(), JsValue> {
        let (Some(capture), Some(plane)) = (&self.axial, &mut self.gpu.axial_plane) else {
            return Ok(());
        };
        let mut vertices = Vec::new();
        let mut append = |frame: AxialFrame, level, section: &AxialSection, lines: bool| {
            for patch in section.patches() {
                let material = &capture.cut_materials[patch.surface];
                let mut vertex = |point| {
                    vertices.extend_from_slice(&frame.world_point(point, level).to_array());
                    vertices.extend(material.color.map(f32::from));
                    vertices.extend(material.pick.map(f32::from));
                };
                if lines {
                    patch
                        .open_segments
                        .iter()
                        .flatten()
                        .copied()
                        .for_each(&mut vertex);
                } else {
                    patch
                        .triangles
                        .iter()
                        .flatten()
                        .copied()
                        .for_each(&mut vertex);
                }
            }
            vertices.len() / SECTION_VERTEX_FLOATS
        };
        let mut ends = [0; 4];
        for (index, lines) in [false, true].into_iter().enumerate() {
            ends[index] = if index == 0 { 0 } else { ends[index - 1] };
            for face in &capture.region_faces {
                ends[index] = append(face.frame, face.level, &face.section, lines);
            }
        }
        ends[2] = ends[1];
        ends[3] = ends[1];
        if capture.clipped {
            let frame = capture
                .frame()
                .ok_or_else(|| js_error("The axial frame is unavailable"))?;
            let section = capture
                .cut_section
                .as_ref()
                .ok_or_else(|| js_error("The axial section is unavailable"))?;
            ends[2] = append(frame, frame.level(capture.position), section, false);
            ends[3] = append(frame, frame.level(capture.position), section, true);
        }
        plane.upload(&self.gpu.gl, &vertices, ends)
    }

    pub(super) fn apply_axial_clip(&self) {
        let clip = self.axial.as_ref().map_or([0.0; 4], AxialCapture::clip);
        let gl = &self.gpu.gl;
        gl.uniform4fv_with_f32_array(Some(&self.uniforms.axial_clip), &clip);
        let min = self
            .axial_bounds()
            .map_or([f32::MIN; 3], |bounds| bounds.min.to_array());
        let max = self
            .axial_bounds()
            .map_or([f32::MAX; 3], |bounds| bounds.max.to_array());
        gl.uniform3fv_with_f32_array(Some(&self.uniforms.region_min), &min);
        gl.uniform3fv_with_f32_array(Some(&self.uniforms.region_max), &max);
        let region_clip = self
            .axial
            .as_ref()
            .and_then(|capture| capture.region_clip)
            .unwrap_or([0.0; 4]);
        gl.uniform4fv_with_f32_array(Some(&self.uniforms.region_clip), &region_clip);
    }

    pub(super) fn axial_bounds(&self) -> Option<Bounds> {
        self.axial.as_ref()?.bounds
    }

    pub(super) fn axial_focus_id(&self) -> Option<&str> {
        self.axial
            .as_ref()
            .filter(|capture| capture.focused)
            .map(AxialCapture::selected_id)
    }

    pub(super) fn draw_axial_plane(&self, picking: bool) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        let Some(frame) = capture.frame() else { return };
        let gl = &self.gpu.gl;
        if !picking {
            gl.enable(Gl::BLEND);
            gl.blend_func_separate(
                Gl::SRC_ALPHA,
                Gl::ONE_MINUS_SRC_ALPHA,
                Gl::ONE,
                Gl::ONE_MINUS_SRC_ALPHA,
            );
            gl.depth_mask(!capture.focused);
        }
        let cut_mode = if picking {
            AxialPlaneMode::Pick
        } else {
            AxialPlaneMode::Cut
        };
        plane.draw_sections(gl, &self.camera, capture, cut_mode);
        if !picking && !capture.clipped {
            gl.depth_mask(false);
            plane.draw_guide(gl, &self.camera, frame, frame.level(capture.position));
        }
        gl.depth_mask(true);
        gl.disable(Gl::BLEND);
    }

    pub(super) fn draw_axial_outline(&self) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        if capture.focused {
            return;
        }
        if capture.selected.is_none() {
            return;
        }
        plane.draw_sections(&self.gpu.gl, &self.camera, capture, AxialPlaneMode::Outline);
    }
}

#[repr(i32)]
#[derive(Clone, Copy)]
enum AxialPlaneMode {
    Guide,
    Cut,
    Pick,
    Outline,
}

pub(super) struct AxialPlane {
    pub(super) program: WebGlProgram,
    pub(super) vao: WebGlVertexArrayObject,
    pub(super) buffer: WebGlBuffer,
    ends: [i32; 4],
    projection: WebGlUniformLocation,
    edges: WebGlUniformLocation,
    height: WebGlUniformLocation,
    basis: WebGlUniformLocation,
    draw_mode: WebGlUniformLocation,
    clip: WebGlUniformLocation,
    selected_part: WebGlUniformLocation,
    focused: WebGlUniformLocation,
}

impl AxialPlane {
    fn bind(&self, gl: &Gl, camera: &Camera, mode: AxialPlaneMode) {
        gl.use_program(Some(&self.program));
        gl.uniform_matrix4fv_with_f32_array(
            Some(&self.projection),
            false,
            &camera.matrix().to_cols_array(),
        );
        gl.uniform1i(Some(&self.draw_mode), mode as i32);
        gl.disable(Gl::CULL_FACE);
        gl.enable(Gl::DEPTH_TEST);
    }

    fn draw_sections(
        &self,
        gl: &Gl,
        camera: &Camera,
        capture: &AxialCapture,
        mode: AxialPlaneMode,
    ) {
        if self.ends[3] == 0 {
            return;
        }
        self.bind(gl, camera, mode);
        gl.bind_vertex_array(Some(&self.vao));
        let [r, g, b] = capture
            .selected
            .map_or([0; 3], |index| capture.cut_materials[index].pick)
            .map(i32::from);
        gl.uniform3i(Some(&self.selected_part), r, g, b);
        gl.uniform1i(Some(&self.focused), i32::from(capture.focused));
        gl.uniform4fv_with_f32_array(Some(&self.clip), &capture.clip());
        let [region_fill, region_lines, slice_fill, slice_lines] = self.ends;
        gl.draw_arrays(Gl::TRIANGLES, 0, region_fill);
        gl.draw_arrays(Gl::LINES, region_fill, region_lines - region_fill);
        if capture.clipped {
            gl.uniform4fv_with_f32_array(Some(&self.clip), &[0.0; 4]);
            gl.draw_arrays(Gl::TRIANGLES, region_lines, slice_fill - region_lines);
            gl.draw_arrays(Gl::LINES, slice_fill, slice_lines - slice_fill);
        }
    }

    fn draw_guide(&self, gl: &Gl, camera: &Camera, frame: AxialFrame, level: f32) {
        self.bind(gl, camera, AxialPlaneMode::Guide);
        gl.bind_vertex_array(None);
        gl.uniform4fv_with_f32_array(Some(&self.edges), &frame.region_edges());
        gl.uniform1f(Some(&self.height), level);
        let basis = frame.basis().map(|axis| axis.to_array());
        gl.uniform_matrix3fv_with_f32_array(Some(&self.basis), false, basis.as_flattened());
        gl.uniform4fv_with_f32_array(Some(&self.clip), &frame.region_clip().unwrap_or([0.0; 4]));
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
    }

    fn upload(&mut self, gl: &Gl, vertices: &[f32], ends: [usize; 4]) -> Result<(), JsValue> {
        let count = i32::try_from(ends[3]).map_err(js_error)?;
        gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&self.buffer));
        gl.buffer_data_with_array_buffer_view(
            Gl::ARRAY_BUFFER,
            &Float32Array::from(vertices),
            Gl::DYNAMIC_DRAW,
        );
        gl.bind_buffer(Gl::ARRAY_BUFFER, None);
        if gl.get_error() != Gl::NO_ERROR {
            return Err(js_error("Cannot upload axial surface geometry"));
        }
        self.ends = [ends[0] as i32, ends[1] as i32, ends[2] as i32, count];
        Ok(())
    }

    fn new(gl: &Gl) -> Result<Self, JsValue> {
        let program = program(
            gl,
            include_str!("../shaders/axial-plane.vert.glsl"),
            include_str!("../shaders/axial-plane.frag.glsl"),
        )?;
        let location = |name| {
            gl.get_uniform_location(&program, name)
                .ok_or_else(|| js_error(format!("Missing axial plane uniform: {name}")))
        };
        let result = (|| {
            let projection = location("view_projection")?;
            let edges = location("edges")?;
            let height = location("height")?;
            let basis = location("plane_basis")?;
            let draw_mode = location("draw_mode")?;
            let clip = location("axial_clip")?;
            let selected_part = location("selected_part")?;
            let focused = location("focused")?;
            let vao = gl
                .create_vertex_array()
                .ok_or_else(|| js_error("Cannot allocate axial surface vertex array"))?;
            let Some(buffer) = gl.create_buffer() else {
                gl.delete_vertex_array(Some(&vao));
                return Err(js_error("Cannot allocate axial surface buffer"));
            };
            gl.bind_vertex_array(Some(&vao));
            gl.bind_buffer(Gl::ARRAY_BUFFER, Some(&buffer));
            for attribute in 0..3 {
                gl.enable_vertex_attrib_array(attribute);
                gl.vertex_attrib_pointer_with_i32(
                    attribute,
                    3,
                    Gl::FLOAT,
                    false,
                    (SECTION_VERTEX_FLOATS * 4) as i32,
                    (attribute * 12) as i32,
                );
            }
            gl.bind_vertex_array(None);
            gl.bind_buffer(Gl::ARRAY_BUFFER, None);
            if gl.get_error() != Gl::NO_ERROR {
                gl.delete_buffer(Some(&buffer));
                gl.delete_vertex_array(Some(&vao));
                return Err(js_error("Cannot initialize axial surface geometry"));
            }
            Ok(Self {
                program: program.clone(),
                vao,
                buffer,
                ends: [0; 4],
                projection,
                edges,
                height,
                basis,
                draw_mode,
                clip,
                selected_part,
                focused,
            })
        })();
        if result.is_err() {
            gl.delete_program(Some(&program));
        }
        result
    }
}
