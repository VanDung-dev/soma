use ::renderer::{AxialFrame, AxialImage, AxialSurface, Camera, PackedScene};
use js_sys::{Float32Array, Uint32Array};
use serde::Serialize;
use std::collections::HashSet;
use wasm_bindgen::{Clamped, prelude::*};
use web_sys::{
    CanvasRenderingContext2d, HtmlCanvasElement, ImageData, WebGl2RenderingContext as Gl,
    WebGlProgram, WebGlUniformLocation,
};

use super::AnatomyViewer;
use super::util::{js_error, program};

const SIZE: usize = 320;

pub(super) struct AxialCapture {
    canvas: CanvasRenderingContext2d,
    source_ids: Vec<String>,
    landmark_indices: Vec<usize>,
    surfaces: Vec<AxialSurface>,
    frame: Option<AxialFrame>,
    image: Option<AxialImage>,
    colors: Vec<u8>,
    position: u8,
    selected: Option<usize>,
}

#[derive(Serialize)]
struct Snapshot<'a> {
    position: u8,
    selected: &'a str,
    markers: Vec<(&'a str, [f32; 2])>,
}

impl AxialCapture {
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
            .frame
            .ok_or_else(|| js_error("Axial frame is unavailable"))?;
        self.image = Some(AxialImage::render(
            SIZE,
            frame,
            frame.level(self.position),
            &self.surfaces,
        ));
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
        for (&pixel, rgba) in image.pixels().iter().zip(self.colors.chunks_exact_mut(4)) {
            let [r, g, b] = match pixel.checked_sub(1) {
                Some(index) if self.selected == Some(index) => [222, 143, 132],
                Some(index) => [self.surfaces[index].tone; 3],
                None => [19; 3],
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
        let mut markers: Vec<_> = self
            .landmark_indices
            .iter()
            .copied()
            .filter_map(marker)
            .collect();
        if let Some(index) = self
            .selected
            .filter(|index| !self.landmark_indices.contains(index))
        {
            markers.extend(marker(index));
        }
        serde_wasm_bindgen::to_value(&Snapshot {
            position: self.position,
            selected: self.selected_id(),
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
                .map(|_| AxialSurface {
                    tone: 0,
                    triangles: Vec::new(),
                })
                .collect(),
            source_ids,
            landmark_indices,
            frame: None,
            image: None,
            colors: vec![0; SIZE * SIZE * 4],
            position: 45,
            selected: None,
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
        self.set_visibility_ids(&ids)?;
        self.camera =
            Camera::layout(bounds, self.camera.aspect, self.layout_frame).map_err(js_error)?;
        self.camera.align_viewport();
        self.rotate(0.28, 0.29)?;
        let capture = self.axial_capture_mut()?;
        capture.frame = Some(AxialFrame::new(bounds));
        capture.update_image()?;
        capture.snapshot()
    }

    pub fn set_axial_position(&mut self, position: u8) -> Result<JsValue, JsValue> {
        let capture = self.axial_capture_mut()?;
        let position = position.min(100);
        if capture.position != position {
            capture.position = position;
            capture.update_image()?;
        }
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
        let id = self.axial_capture()?.selected_id().to_owned();
        self.scene.select(&id).map_err(js_error)?;
        self.axial_capture()?.snapshot()
    }

    pub(super) fn draw_axial_plane(&self) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        let Some(frame) = capture.frame else { return };
        let gl = &self.gpu.gl;
        gl.use_program(Some(&plane.program));
        gl.bind_vertex_array(None);
        gl.uniform_matrix4fv_with_f32_array(
            Some(&plane.projection),
            false,
            &self.camera.matrix().to_cols_array(),
        );
        gl.uniform4fv_with_f32_array(Some(&plane.edges), &frame.edges);
        gl.uniform1f(Some(&plane.height), frame.level(capture.position));
        gl.disable(Gl::CULL_FACE);
        gl.enable(Gl::DEPTH_TEST);
        gl.enable(Gl::BLEND);
        gl.blend_func_separate(
            Gl::SRC_ALPHA,
            Gl::ONE_MINUS_SRC_ALPHA,
            Gl::ONE,
            Gl::ONE_MINUS_SRC_ALPHA,
        );
        gl.depth_mask(false);
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
        gl.depth_mask(true);
        gl.disable(Gl::BLEND);
    }
}

pub(super) struct AxialPlane {
    pub(super) program: WebGlProgram,
    projection: WebGlUniformLocation,
    edges: WebGlUniformLocation,
    height: WebGlUniformLocation,
}

impl AxialPlane {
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
        let uniforms = (
            location("view_projection"),
            location("edges"),
            location("height"),
        );
        match uniforms {
            (Ok(projection), Ok(edges), Ok(height)) => Ok(Self {
                program,
                projection,
                edges,
                height,
            }),
            (Err(error), _, _) | (_, Err(error), _) | (_, _, Err(error)) => {
                gl.delete_program(Some(&program));
                Err(error)
            }
        }
    }
}
