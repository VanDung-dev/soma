use ::renderer::Explosion;
use wasm_bindgen::prelude::*;

use super::{AnatomyViewer, util::js_error};

// Aspect of the lesson frame in the default 1280x800 window. Keeping it fixed stops pieces from rearranging on resize.
const LAYOUT_ASPECT: f32 = 1.29;

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn configure_explosion(&mut self, groups_json: JsValue) -> Result<(), JsValue> {
        if self.exploding {
            return Err(js_error("Leave explosion mode before configuring groups"));
        }
        let groups: Vec<Vec<String>> = super::util::read(groups_json)?;
        self.explosion = Explosion::new(&self.scene, groups).map_err(js_error)?;
        Ok(())
    }

    pub fn set_explode_mode(&mut self, enabled: bool) -> Result<(), JsValue> {
        if enabled && !self.separation.is_empty() {
            return Err(js_error(
                "Restore moved structures before enabling explosion",
            ));
        }
        if enabled && !self.explosion.configured() {
            return Err(js_error("Configure explosion groups first"));
        }
        if enabled == self.exploding {
            return Ok(());
        }
        if let Some(mut camera) = self.explosion_camera.take() {
            self.cancel_camera_transition();
            camera.match_viewport(&self.camera);
            self.camera = camera;
        }
        self.explosion.clear();
        self.explosion_target.clear();
        self.exploding = enabled;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn set_explode(
        &mut self,
        amount: f32,
        now: f64,
        animate: bool,
        overview: Option<bool>,
        target_json: Option<JsValue>,
    ) -> Result<(), JsValue> {
        let ids: Vec<String> = target_json
            .map(super::util::read)
            .transpose()?
            .unwrap_or_default();
        self.update_explosion(amount, now, animate, overview.unwrap_or(false), ids)
    }

    pub fn finish_explosion(&mut self) -> Result<(), JsValue> {
        self.explosion.finish();
        if self.explosion_camera.is_some() {
            self.finish_camera_transition();
            self.follow_explosion()?;
            if self.explosion.amount() == 0.0 {
                self.explosion_camera = None;
            }
        }
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn render_explosion(&mut self, now: f64) -> Result<bool, JsValue> {
        let (moving, _) = self
            .explosion
            .advance(now, self.scene.bounds.radius())
            .map_err(js_error)?;
        let camera_moving = self.explosion_camera.is_some() && self.advance_camera(now)?;
        self.follow_explosion()?;
        if !moving && !camera_moving && self.explosion.amount() == 0.0 {
            self.explosion_camera = None;
        }
        self.shadow_cached.set(false);
        self.draw(false);
        Ok(moving || camera_moving)
    }
}

impl AnatomyViewer {
    pub(super) fn focus_exploded_selection(&mut self, now: Option<f64>) -> Result<(), JsValue> {
        if !self.exploding
            || (self.explosion.amount() == 0.0 && self.explosion.displayed_amount() == 0.0)
        {
            return Ok(());
        }
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        if !self.scene.selected.is_empty() {
            let before = self.camera.clone();
            self.explosion_target.push(self.scene.selected.clone());
            self.explosion_camera = Some(before.clone());
            self.follow_explosion()?;
            self.transition_camera(before, now);
            self.shadow_cached.set(false);
        }
        Ok(())
    }

    pub(super) fn update_explosion(
        &mut self,
        amount: f32,
        now: f64,
        animate: bool,
        overview: bool,
        ids: Vec<String>,
    ) -> Result<(), JsValue> {
        if !self.exploding {
            return Err(js_error("Explosion mode is not enabled"));
        }
        self.scene.bounds_for(&ids).map_err(js_error)?;
        let selected = self.tracks_selected_structure(&ids);
        let target_changed = ids != self.explosion_target;
        let keep_focus = if selected {
            !target_changed && self.explosion_camera.is_some()
        } else {
            amount == self.explosion.amount()
        };
        let focusing = keep_focus && self.camera_transition.is_some();
        self.explosion.set(amount, now).map_err(js_error)?;

        if focusing && !selected {
            self.explosion_camera = self
                .camera_transition
                .as_ref()
                .map(|(goal, _)| goal.clone());
        } else if target_changed {
            self.cancel_camera_transition();
            self.explosion_camera = None;
        }
        let has_camera = self.explosion_camera.is_some();
        let tracking = ((overview || !ids.is_empty()) && (amount > 0.0 || has_camera))
            || (selected && self.explosion.displayed_amount() > 0.0);
        let start_following_selection = selected && tracking && !has_camera;
        if !focusing && (tracking || has_camera) {
            self.cancel_camera_transition();
        }
        self.explosion_target = ids;
        if tracking {
            self.explosion_camera
                .get_or_insert_with(|| self.camera.clone());
        } else {
            self.explosion_camera = None;
        }
        self.relayout_explosion()?;
        if !animate {
            self.finish_explosion()?;
        } else if start_following_selection {
            let before = self.camera.clone();
            self.follow_explosion()?;
            self.transition_camera(before, Some(now));
        }
        self.shadow_cached.set(false);
        Ok(())
    }

    fn tracks_selected_structure(&self, ids: &[String]) -> bool {
        matches!(ids, [id] if !id.is_empty() && id == &self.scene.selected)
    }

    pub(super) fn follow_explosion(&mut self) -> Result<(), JsValue> {
        let Some(original) = &self.explosion_camera else {
            return Ok(());
        };
        let Some(goal) = self
            .explosion
            .follow_camera(
                &self.scene,
                &self.reconstruction,
                original,
                &self.camera,
                self.layout_frame,
                &self.explosion_target,
            )
            .map_err(js_error)?
        else {
            return Ok(());
        };
        if let Some((target, _)) = self.camera_transition.as_mut() {
            *target = goal;
        } else {
            self.camera = goal;
        }
        Ok(())
    }

    pub(crate) fn relayout_explosion(&mut self) -> Result<(), JsValue> {
        if !self.exploding {
            return Ok(());
        }
        self.explosion
            .layout_revealed(&self.scene, LAYOUT_ASPECT, &self.reconstruction);
        self.shadow_cached.set(false);
        Ok(())
    }
}
