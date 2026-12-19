use ::renderer::{
    AxialFrame, AxialImage, AxialProjection, AxialSurface, Bounds, Camera, ImagingTechnique,
    PackedScene, SlicePlane, TissueKind,
};
use js_sys::{Float32Array, Uint32Array};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use wasm_bindgen::{Clamped, prelude::*};
use web_sys::{
    CanvasRenderingContext2d, HtmlCanvasElement, ImageData, WebGl2RenderingContext as Gl,
    WebGlProgram, WebGlTexture, WebGlUniformLocation,
};

use super::AnatomyViewer;
use super::util::{js_error, part_pick_rgb, program};

const SIZE: usize = 320;
pub(super) const AXIAL_CONTEXT_OPACITY: f32 = 0.05;

pub(super) struct AxialCapture {
    canvas: CanvasRenderingContext2d,
    source_ids: Vec<String>,
    landmark_indices: Vec<usize>,
    surfaces: Vec<AxialSurface>,
    bounds: Option<Bounds>,
    image: Option<AxialImage>,
    cut_image: Option<AxialImage>,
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
}

impl AxialCapture {
    fn frame(&self) -> Option<AxialFrame> {
        self.bounds
            .map(|bounds| AxialFrame::for_plane(bounds, self.plane))
    }

    pub(super) fn collect(
        &mut self,
        packed: &PackedScene,
        vertices: &Float32Array,
        indices: &Uint32Array,
        known: &HashSet<&String>,
    ) -> Result<(), JsValue> {
        for (part, &(count, offset)) in packed.scene.parts.iter().zip(&packed.draws) {
            if known.contains(&part.source_id) {
                continue;
            }
            let Some(index) = self.source_ids.iter().position(|id| *id == part.source_id) else {
                continue;
            };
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
            let projection = self
                .projection
                .get_or_insert_with(|| AxialProjection::new(SIZE, frame, &self.surfaces));
            self.image = Some(projection.render(
                self.technique,
                &self.surfaces,
                self.clipped.then_some(level),
            ));
            self.cut_image = self
                .clipped
                .then(|| AxialImage::render(SIZE, frame, level, &self.surfaces));
        } else {
            self.image = Some(AxialImage::render(SIZE, frame, level, &self.surfaces));
            self.cut_image = None;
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
        let indices = if self.technique == ImagingTechnique::Angiography {
            self.image
                .as_ref()
                .map(|image| image.largest_markers(16))
                .unwrap_or_default()
        } else {
            self.landmark_indices.clone()
        };
        let mut markers: Vec<_> = indices.iter().copied().filter_map(marker).collect();
        if let Some(index) = self.selected.filter(|index| !indices.contains(index)) {
            markers.extend(marker(index));
        }
        serde_wasm_bindgen::to_value(&Snapshot {
            position: self.position,
            plane: self.plane,
            technique: self.technique,
            has_vessels: self
                .surfaces
                .iter()
                .any(|surface| surface.tissue == TissueKind::Vascular),
            selected: self.selected_id(),
            clipped: self.clipped,
            focused: self.focused,
            markers,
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
        landmark_ids: Vec<String>,
        settings: JsValue,
    ) -> Result<(), JsValue> {
        if !self.scene.parts.is_empty() || self.axial.is_some() || source_ids.is_empty() {
            return Err(js_error(
                "Axial capture must be configured before loading the model",
            ));
        }
        let landmark_indices = landmark_ids
            .iter()
            .map(|id| {
                source_ids
                    .iter()
                    .position(|source| source == id)
                    .ok_or_else(|| js_error("An axial landmark is outside the model group"))
            })
            .collect::<Result<Vec<_>, _>>()?;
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
            source_ids,
            landmark_indices,
            bounds: None,
            image: None,
            cut_image: None,
            projection: None,
            colors: vec![0; SIZE * SIZE * 4],
            cut_materials: Vec::new(),
            position: settings.position.min(100),
            plane: settings.plane,
            technique: settings.technique,
            selected: None,
            clipped: false,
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
        let bounds = self
            .scene
            .bounds_for(&ids)
            .map_err(js_error)?
            .ok_or_else(|| js_error("The axial model has no bounds"))?;
        let materials = ids
            .iter()
            .map(|id| {
                let (index, part) = self
                    .scene
                    .parts
                    .iter()
                    .enumerate()
                    .find(|(_, part)| part.source_id == *id)
                    .ok_or_else(|| js_error("An axial structure has no material"))?;
                let [r, g, b, _] = part.color;
                Ok(CutMaterial {
                    color: [r, g, b].map(|value| (value.sqrt() * 255.0).round() as u8),
                    pick: part_pick_rgb(index),
                })
            })
            .collect::<Result<Vec<_>, JsValue>>()?;
        self.set_visibility_ids(&ids)?;
        self.camera =
            Camera::layout(bounds, self.camera.aspect, self.layout_frame).map_err(js_error)?;
        self.camera.align_viewport();
        self.rotate(0.28, 0.29)?;
        let capture = self.axial_capture_mut()?;
        capture.cut_materials = materials;
        capture.bounds = Some(bounds);
        capture.update_image()?;
        capture.snapshot()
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
            "coronal" => SlicePlane::Coronal,
            "sagittal" => SlicePlane::Sagittal,
            _ => return Err(js_error("Unknown anatomical plane")),
        };
        let capture = self.axial_capture_mut()?;
        if capture.plane == plane {
            return capture.snapshot();
        }
        capture.plane = plane;
        capture.projection = None;
        capture.update_image()?;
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
        let projection_changed = capture.technique.is_projection() && clipped != capture.clipped;
        capture.clipped = clipped;
        capture.focused = focused && capture.selected.is_some();
        if projection_changed {
            capture.update_image()?;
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
        let (Some(capture), Some(plane)) = (&mut self.axial, &self.gpu.axial_plane) else {
            return Ok(());
        };
        if !capture.clipped {
            return Ok(());
        }
        let image = capture
            .cut_image
            .as_ref()
            .or(capture.image.as_ref())
            .ok_or_else(|| js_error("The axial image is unavailable"))?;
        let gl = &self.gpu.gl;
        gl.active_texture(Gl::TEXTURE0);
        gl.bind_texture(Gl::TEXTURE_2D, Some(&plane.texture));
        let result = (|| {
            for picking in [false, true] {
                for (&pixel, rgba) in image
                    .pixels()
                    .iter()
                    .zip(capture.colors.chunks_exact_mut(4))
                {
                    let color = match pixel.checked_sub(1) {
                        Some(index) => {
                            let material = &capture.cut_materials[index];
                            let [r, g, b] = if picking {
                                material.pick
                            } else {
                                material.color
                            };
                            let opacity =
                                if !picking && capture.focused && Some(index) != capture.selected {
                                    (AXIAL_CONTEXT_OPACITY * 255.0).round() as u8
                                } else {
                                    255
                                };
                            [r, g, b, opacity]
                        }
                        None => [0; 4],
                    };
                    rgba.copy_from_slice(&color);
                }
                gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
                    Gl::TEXTURE_2D,
                    0,
                    if picking { SIZE as i32 } else { 0 },
                    0,
                    SIZE as i32,
                    SIZE as i32,
                    Gl::RGBA,
                    Gl::UNSIGNED_BYTE,
                    Some(&capture.colors),
                )?;
            }
            Ok(())
        })();
        gl.bind_texture(Gl::TEXTURE_2D, None);
        result
    }

    pub(super) fn apply_axial_clip(&self) {
        let clip = self
            .axial
            .as_ref()
            .filter(|capture| capture.clipped)
            .and_then(|capture| {
                capture.frame().map(|frame| {
                    let [_, _, normal] = frame.basis();
                    normal.extend(frame.level(capture.position)).to_array()
                })
            })
            .unwrap_or([0.0; 4]);
        self.gpu
            .gl
            .uniform4fv_with_f32_array(Some(&self.uniforms.axial_clip), &clip);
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
        if picking && !capture.clipped {
            return;
        }
        let Some(frame) = capture.frame() else { return };
        let gl = &self.gpu.gl;
        let mode = if picking {
            AxialPlaneMode::Pick
        } else if capture.clipped {
            AxialPlaneMode::Cut
        } else {
            AxialPlaneMode::Guide
        };
        plane.bind(gl, &self.camera, frame, capture.position, mode);
        if !picking {
            gl.enable(Gl::BLEND);
            gl.blend_func_separate(
                Gl::SRC_ALPHA,
                Gl::ONE_MINUS_SRC_ALPHA,
                Gl::ONE,
                Gl::ONE_MINUS_SRC_ALPHA,
            );
            gl.depth_mask(capture.clipped && !capture.focused);
        }
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
        gl.depth_mask(true);
        gl.disable(Gl::BLEND);
        gl.bind_texture(Gl::TEXTURE_2D, None);
    }

    pub(super) fn draw_axial_outline(&self) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        if !capture.clipped || capture.focused {
            return;
        }
        let (Some(frame), Some(selected)) = (capture.frame(), capture.selected) else {
            return;
        };
        let gl = &self.gpu.gl;
        plane.bind(
            gl,
            &self.camera,
            frame,
            capture.position,
            AxialPlaneMode::Outline,
        );
        let [r, g, b] = capture.cut_materials[selected].pick.map(i32::from);
        gl.uniform3i(Some(&plane.selected_part), r, g, b);
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
        gl.bind_texture(Gl::TEXTURE_2D, None);
    }
}

#[repr(i32)]
enum AxialPlaneMode {
    Guide,
    Cut,
    Pick,
    Outline,
}

pub(super) struct AxialPlane {
    pub(super) program: WebGlProgram,
    pub(super) texture: WebGlTexture,
    projection: WebGlUniformLocation,
    edges: WebGlUniformLocation,
    height: WebGlUniformLocation,
    basis: WebGlUniformLocation,
    draw_mode: WebGlUniformLocation,
    cut_surface: WebGlUniformLocation,
    selected_part: WebGlUniformLocation,
}

impl AxialPlane {
    fn bind(
        &self,
        gl: &Gl,
        camera: &Camera,
        frame: AxialFrame,
        position: u8,
        mode: AxialPlaneMode,
    ) {
        gl.use_program(Some(&self.program));
        gl.bind_vertex_array(None);
        gl.uniform_matrix4fv_with_f32_array(
            Some(&self.projection),
            false,
            &camera.matrix().to_cols_array(),
        );
        gl.uniform4fv_with_f32_array(Some(&self.edges), &frame.edges);
        gl.uniform1f(Some(&self.height), frame.level(position));
        let basis = frame.basis().map(|axis| axis.to_array());
        gl.uniform_matrix3fv_with_f32_array(Some(&self.basis), false, basis.as_flattened());
        gl.uniform1i(Some(&self.draw_mode), mode as i32);
        gl.active_texture(Gl::TEXTURE0);
        gl.bind_texture(Gl::TEXTURE_2D, Some(&self.texture));
        gl.uniform1i(Some(&self.cut_surface), 0);
        gl.disable(Gl::CULL_FACE);
        gl.enable(Gl::DEPTH_TEST);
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
            let cut_surface = location("cut_surface")?;
            let selected_part = location("selected_part")?;
            let texture = gl
                .create_texture()
                .ok_or_else(|| js_error("Cannot allocate axial surface texture"))?;
            gl.bind_texture(Gl::TEXTURE_2D, Some(&texture));
            gl.tex_storage_2d(Gl::TEXTURE_2D, 1, Gl::RGBA8, (SIZE * 2) as i32, SIZE as i32);
            gl.tex_parameteri(Gl::TEXTURE_2D, Gl::TEXTURE_MIN_FILTER, Gl::NEAREST as i32);
            gl.tex_parameteri(Gl::TEXTURE_2D, Gl::TEXTURE_MAG_FILTER, Gl::NEAREST as i32);
            gl.bind_texture(Gl::TEXTURE_2D, None);
            if gl.get_error() != Gl::NO_ERROR {
                gl.delete_texture(Some(&texture));
                return Err(js_error("Cannot initialize axial surface texture"));
            }
            Ok(Self {
                program: program.clone(),
                texture,
                projection,
                edges,
                height,
                basis,
                draw_mode,
                cut_surface,
                selected_part,
            })
        })();
        if result.is_err() {
            gl.delete_program(Some(&program));
        }
        result
    }
}
