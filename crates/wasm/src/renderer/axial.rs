use super::{AnatomyViewer, util::js_error};
use ::renderer::{
    AXIAL_IMAGE_SIZE, AxialCommand, AxialRegionLimits, AxialRenderState, AxialScan, AxialSettings,
    AxialUpdate, Bounds, Camera, PackedScene, Scene,
};
use js_sys::{Float32Array, Uint32Array};
use std::collections::HashSet;
use wasm_bindgen::{Clamped, JsCast, prelude::*};
use web_sys::{CanvasRenderingContext2d, HtmlCanvasElement, ImageData};

pub(super) const AXIAL_CONTEXT_OPACITY: f32 = 0.05;

pub(super) struct AxialCapture {
    canvas: CanvasRenderingContext2d,
    scan: AxialScan,
}

impl AxialCapture {
    pub(super) fn new(
        canvas: HtmlCanvasElement,
        source_ids: Vec<String>,
        settings: JsValue,
    ) -> Result<Self, JsValue> {
        let settings: AxialSettings = serde_wasm_bindgen::from_value(settings).map_err(js_error)?;
        let context = canvas
            .get_context("2d")?
            .ok_or_else(|| js_error("Canvas 2D is unavailable"))?
            .dyn_into()?;
        canvas.set_width(AXIAL_IMAGE_SIZE as u32);
        canvas.set_height(AXIAL_IMAGE_SIZE as u32);
        Ok(Self {
            canvas: context,
            scan: AxialScan::new(source_ids, settings),
        })
    }
    pub(super) fn finish(&mut self, scene: &Scene) -> Result<(Bounds, Vec<String>), JsValue> {
        let region = self.scan.finish(scene).map_err(js_error)?;
        self.paint()?;
        Ok(region)
    }
    pub(super) fn change_region(
        &mut self,
        limits: AxialRegionLimits,
        position: u8,
    ) -> Result<(Bounds, Vec<String>), JsValue> {
        let region = self
            .scan
            .change_region(limits, position)
            .map_err(js_error)?;
        self.paint()?;
        Ok(region)
    }
    pub(super) fn change(&mut self, command: AxialCommand) -> Result<Option<AxialUpdate>, JsValue> {
        let update = self.scan.change(command).map_err(js_error)?;
        if update.is_some() {
            self.paint()?;
        }
        Ok(update)
    }
    pub(super) fn render_state(&self) -> AxialRenderState<'_> {
        self.scan.render_state()
    }
    pub(super) fn section_mesh(&self) -> Result<(Vec<f32>, Vec<[usize; 2]>), JsValue> {
        self.scan.section_mesh().map_err(js_error)
    }
    pub(super) fn cut_camera(
        &self,
        aspect: f32,
        frame: [f32; 4],
    ) -> Result<Option<Camera>, JsValue> {
        self.scan.cut_camera(aspect, frame).map_err(js_error)
    }
    fn paint(&self) -> Result<(), JsValue> {
        let image = ImageData::new_with_u8_clamped_array_and_sh(
            Clamped(self.scan.colors()),
            AXIAL_IMAGE_SIZE as u32,
            AXIAL_IMAGE_SIZE as u32,
        )?;
        self.canvas.put_image_data(&image, 0.0, 0.0)
    }
    pub(super) fn snapshot(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.scan.snapshot()).map_err(js_error)
    }
    pub(super) fn collect(
        &mut self,
        packed: &PackedScene,
        vertices: &Float32Array,
        indices: &Uint32Array,
        known: &HashSet<&String>,
    ) -> Result<(), JsValue> {
        self.scan
            .collect(
                packed,
                known,
                |start, end| indices.subarray(start, end).to_vec(),
                |start, end| vertices.subarray(start, end).to_vec(),
            )
            .map_err(js_error)
    }
}

impl AnatomyViewer {
    pub(super) fn axial_cut_camera(&self) -> Result<Option<Camera>, JsValue> {
        self.axial.as_ref().map_or(Ok(None), |capture| {
            capture.cut_camera(self.camera.aspect(), self.layout_frame)
        })
    }
    pub(super) fn axial_bounds(&self) -> Option<Bounds> {
        self.axial.as_ref()?.render_state().bounds
    }
    pub(super) fn axial_focus_id(&self) -> Option<&str> {
        self.axial.as_ref()?.render_state().focus_id
    }
}
