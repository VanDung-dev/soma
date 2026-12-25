use wasm_bindgen::prelude::*;

use super::{AnatomyViewer, util::js_error};

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn begin_selection_drag(&mut self) -> Result<(), JsValue> {
        let ids = self.selection_ids();
        if self.exploding || !self.can_drag_selection(&ids) {
            return Err(js_error("Selection is unavailable for movement"));
        }
        self.detach_selection(&ids);
        Ok(())
    }

    pub fn begin_study_drag(&mut self, id: &str) -> bool {
        if self.exploding || self.separation.restoring() || !self.can_drag_structure(id) {
            return false;
        }
        self.separation.begin_drag(id, None);
        self.separation.clear_connection();
        true
    }

    pub fn begin_held_study_drag(&mut self, id: &str, grouped: bool) -> Result<bool, JsValue> {
        if self.separation.restoring() || !self.can_drag_structure(id) {
            return Ok(false);
        }
        let selection = grouped.then(|| self.selection_ids());
        if selection.as_ref().is_some_and(|ids| {
            !ids.iter().any(|member| member == id) || !self.can_drag_selection(ids)
        }) || !self.select_for_movement(id, false)?
        {
            return Ok(false);
        }
        if let Some(ids) = &selection {
            self.detach_selection(ids);
        } else {
            self.separation.detach(id);
        }
        self.separation.begin_drag(id, selection);
        self.separation.clear_connection();
        Ok(true)
    }

    pub fn move_study_drag(&mut self, id: &str, x: f32, y: f32) -> Result<Option<String>, JsValue> {
        let result = self
            .separation
            .move_study_drag(
                &mut self.scene,
                &self.camera,
                id,
                [x, y],
                self.canvas.client_width().max(1) as u32,
                !self.exploding,
            )
            .map_err(js_error)?;
        if result.is_some() {
            self.cancel_camera_transition();
            self.shadow_cached.set(false);
        }
        Ok(result)
    }

    pub fn finish_study_drag(&mut self, dropped: bool, moving_id: &str) -> Result<bool, JsValue> {
        let result = self
            .separation
            .finish_study_drag(
                &self.scene,
                &self.camera,
                dropped,
                moving_id,
                self.canvas.client_width().max(1) as u32,
                !self.exploding,
            )
            .map_err(js_error)?;
        self.shadow_cached.set(false);
        Ok(result)
    }

    pub fn cancel_study_drag(&mut self) {
        self.separation.cancel_study_drag();
        self.shadow_cached.set(false);
    }

    pub fn move_selection(&mut self, anchor: &str, x: f32, y: f32) -> Result<(), JsValue> {
        if self.exploding {
            return Err(js_error(
                "Return explosion to zero before moving a selection",
            ));
        }
        self.separation
            .drag_selection(
                &self.scene,
                &self.camera,
                &self.selection_ids(),
                anchor,
                x,
                y,
            )
            .map_err(js_error)?;
        self.cancel_camera_transition();
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn structure_offset(&self, id: &str) -> Vec<f32> {
        self.separation.offset(id).to_array().to_vec()
    }

    pub fn structure_group(&self, id: &str) -> Vec<String> {
        self.separation.members(id)
    }

    pub fn separated_ids(&self) -> Vec<String> {
        self.separation.separated_ids()
    }

    pub fn preview_connection(&mut self, id: &str) -> String {
        self.separation.preview_connection(
            &self.scene,
            &self.camera,
            id,
            self.canvas.client_width().max(1) as u32,
            !self.exploding,
        )
    }

    pub fn move_structure(&mut self, id: &str, x: f32, y: f32) -> Result<(), JsValue> {
        if self.exploding {
            return Err(js_error(
                "Return explosion to zero before moving a structure",
            ));
        }
        self.cancel_camera_transition();
        self.separation
            .drag(&self.scene, &self.camera, id, x, y)
            .map_err(js_error)?;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn restore_structure(&mut self, id: &str, offset: Option<Vec<f32>>) -> Result<(), JsValue> {
        self.separation.clear_connection();
        if let Some(offset) = offset {
            let offset: [f32; 3] = offset
                .try_into()
                .map_err(|_| js_error("Invalid structure position"))?;
            self.separation
                .set(&self.scene, id, offset)
                .map_err(js_error)?;
        } else {
            self.separation.clear(id);
        }
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn begin_study_restoration(
        &mut self,
        id: &str,
        now: f64,
        animate: bool,
        moving_id: &str,
    ) -> Result<Option<bool>, JsValue> {
        let (_, outcome) = self
            .separation
            .begin_restore_for(&self.scene, id, now, animate, moving_id)
            .map_err(js_error)?;
        self.clear_selection();
        self.separation.clear_connection();
        self.shadow_cached.set(false);
        Ok(outcome)
    }

    pub fn advance_study_restoration(
        &mut self,
        now: f64,
        moving_id: &str,
    ) -> Result<Option<bool>, JsValue> {
        let outcome = self
            .separation
            .advance_restore_for(now, moving_id)
            .map_err(js_error)?;
        self.shadow_cached.set(false);
        Ok(outcome)
    }

    pub fn finish_study_restoration(&mut self, moving_id: &str) -> bool {
        let outcome = self.separation.finish_restore_for(moving_id);
        self.shadow_cached.set(false);
        outcome
    }
}

impl AnatomyViewer {
    fn can_drag_structure(&self, id: &str) -> bool {
        self.scene
            .parts
            .iter()
            .any(|part| part.active && part.visible && part.source_id == id)
    }

    fn can_drag_selection(&self, ids: &[String]) -> bool {
        !ids.is_empty() && ids.iter().all(|id| self.can_drag_structure(id))
    }

    fn detach_selection(&mut self, ids: &[String]) {
        for id in ids {
            self.separation.detach(id);
        }
        self.separation.clear_connection();
    }
}

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn can_move_structures(&self) -> bool {
        !self.exploding || self.explosion.amount() == 0.0
    }

    pub fn select_for_movement(&mut self, id: &str, selected_only: bool) -> Result<bool, JsValue> {
        if !id.is_empty() {
            if selected_only
                && (self.scene.selected != id
                    || !self
                        .scene
                        .parts
                        .iter()
                        .any(|part| part.active && part.visible && part.source_id == id))
            {
                return Ok(false);
            }
            if !self.can_move_structures() {
                return Ok(false);
            }
            if self.exploding {
                self.finish_explosion()?;
                self.set_explode_mode(false)?;
            }
            self.select(id)?;
        }
        Ok(true)
    }
}
