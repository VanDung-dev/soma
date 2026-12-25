use super::super::{AnatomyViewer, axial::AxialCapture, resources::AxialPlane, util::js_error};
use ::renderer::{AxialCommand, AxialRegionLimits, Bounds, Camera, ImagingTechnique, SlicePlane};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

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
        let capture = AxialCapture::new(canvas, source_ids, settings)?;
        self.gpu.axial_plane = Some(AxialPlane::new(&self.gpu.gl)?);
        self.axial = Some(capture);
        Ok(())
    }

    pub fn finish_axial(&mut self) -> Result<JsValue, JsValue> {
        let capture = self
            .axial
            .as_mut()
            .ok_or_else(|| js_error("Axial capture is unavailable"))?;
        let (bounds, ids) = capture.finish(&self.scene)?;
        self.apply_axial_region(bounds, &ids)
    }

    pub fn set_axial_region(
        &mut self,
        settings: JsValue,
        position: u8,
    ) -> Result<JsValue, JsValue> {
        let limits: AxialRegionLimits =
            serde_wasm_bindgen::from_value(settings).map_err(js_error)?;
        let (bounds, ids) = self.axial_capture_mut()?.change_region(limits, position)?;
        self.apply_axial_region(bounds, &ids)
    }

    pub fn set_axial_position(&mut self, position: u8) -> Result<JsValue, JsValue> {
        self.change_axial(AxialCommand::Position(position))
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
        self.change_axial(AxialCommand::Plane(plane))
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
        self.change_axial(AxialCommand::Technique(technique))
    }

    pub fn set_axial_tools(&mut self, clipped: bool, focused: bool) -> Result<JsValue, JsValue> {
        self.change_axial(AxialCommand::Tools { clipped, focused })
    }

    pub fn select_axial_structure(&mut self, id: &str) -> Result<JsValue, JsValue> {
        self.change_axial(AxialCommand::Select(id.to_owned()))
    }

    pub fn pick_axial(
        &mut self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
    ) -> Result<JsValue, JsValue> {
        self.change_axial(AxialCommand::Pick(x / width, y / height))
    }
}

impl AnatomyViewer {
    fn apply_axial_region(&mut self, bounds: Bounds, ids: &[String]) -> Result<JsValue, JsValue> {
        self.set_visibility_ids(ids)?;
        self.scene.select("").map_err(js_error)?;
        self.cancel_camera_transition();
        if let Some(camera) = self.axial_cut_camera()? {
            self.camera = camera;
        } else {
            self.camera = Camera::layout(bounds, self.camera.aspect(), self.layout_frame)
                .map_err(js_error)?;
            self.rotate(0.28, 0.29)?;
        }
        self.shadow_cached.set(false);
        self.update_axial_cut_surface()?;
        self.axial_capture_mut()?.snapshot()
    }

    fn change_axial(&mut self, command: AxialCommand) -> Result<JsValue, JsValue> {
        if let Some(update) = self.axial_capture_mut()?.change(command)? {
            if update.align_camera
                && let Some(camera) = self.axial_cut_camera()?
            {
                self.cancel_camera_transition();
                self.camera = camera;
                self.shadow_cached.set(false);
            }
            self.scene.select(&update.selected).map_err(js_error)?;
            if update.refresh_shadows {
                self.shadow_cached.set(false);
            }
            self.update_axial_cut_surface()?;
        }
        self.axial_capture_mut()?.snapshot()
    }

    fn axial_capture_mut(&mut self) -> Result<&mut AxialCapture, JsValue> {
        self.axial
            .as_mut()
            .ok_or_else(|| js_error("Axial capture is unavailable"))
    }
}
