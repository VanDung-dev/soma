use ::renderer::{Camera, CameraPose};
use wasm_bindgen::prelude::*;

use super::{AnatomyViewer, util::js_error};

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn camera_pose(&self) -> Result<JsValue, JsValue> {
        let camera = self
            .camera_transition
            .as_ref()
            .map_or(&self.camera, |(goal, _)| goal);
        serde_wasm_bindgen::to_value(&camera.pose()).map_err(js_error)
    }

    pub fn set_camera_pose(&mut self, pose: JsValue) -> Result<(), JsValue> {
        let pose: CameraPose = super::util::read(pose)?;
        pose.validate().map_err(js_error)?;
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        self.camera.apply_pose(&pose).map_err(js_error)?;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn align_viewport(&mut self, fit: Option<bool>) -> Result<(), JsValue> {
        let fitted = if fit == Some(true) {
            Some(
                Camera::layout(
                    self.orbit_bounds()?,
                    self.camera.aspect(),
                    self.layout_frame,
                )
                .map_err(js_error)?,
            )
        } else {
            None
        };
        match (&mut self.camera_transition, fitted) {
            (Some((goal, _)), Some(fitted)) => *goal = fitted,
            (None, Some(fitted)) => self.camera = fitted,
            (Some((goal, _)), None) => goal.align_viewport(),
            (None, None) => {}
        }
        self.camera.align_viewport();
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn fit_scene_frame(&mut self) -> Result<(), JsValue> {
        let parts = self
            .scene
            .parts
            .iter()
            .filter(|part| part.active && part.visible)
            .map(|part| part.bounds);
        let Some(fitted) = Camera::fit_scene_frame(self.camera.aspect(), self.layout_frame, parts)
            .map_err(js_error)?
        else {
            return self.align_viewport(None);
        };
        if let Some((goal, _)) = &mut self.camera_transition {
            *goal = fitted;
            self.camera.align_viewport();
        } else {
            self.camera = fitted;
        }
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn camera_axes(&self) -> Vec<f32> {
        let basis = self.camera.light_basis().transpose();
        [basis.z_axis, basis.x_axis, basis.y_axis]
            .into_iter()
            .flat_map(|axis| axis.to_array())
            .collect()
    }

    pub fn reframe(&mut self, left: f32, top: f32, width: f32, height: f32) -> Result<(), JsValue> {
        self.cancel_camera_transition();
        if self.exploding {
            let frame = [left, top, width, height];
            self.layout_frame = frame;
            self.camera.reframe(frame).map_err(js_error)?;
            self.camera.align_viewport();
            self.shadow_cached.set(false);
            return Ok(());
        }
        self.camera
            .reframe([left, top, width, height])
            .map_err(js_error)?;
        self.layout_frame = [left, top, width, height];
        self.center_camera()?;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn set_overview_window(&mut self, height: f32, x: f32, y: f32) -> Result<(), JsValue> {
        let window = [height, x, y];
        if height <= 0.0 || window.iter().any(|value| !value.is_finite()) {
            return Err(js_error("Invalid overview window"));
        }
        self.overview_window = Some(window);
        self.camera.update_overview_window(window);
        for camera in [&mut self.explosion_camera, &mut self.uncentered_camera]
            .into_iter()
            .flatten()
        {
            camera.match_viewport(&self.camera);
            camera.update_overview_window(window);
        }
        self.center_camera()?;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn rotate(&mut self, yaw: f32, pitch: f32) -> Result<(), JsValue> {
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        let pivot = self.orbit_bounds()?.center();
        self.camera
            .rotate_around(pivot, yaw, pitch)
            .map_err(js_error)?;
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn orient(&mut self, axis: &str, direction: i32, now: Option<f64>) -> Result<(), JsValue> {
        use std::f32::consts::{FRAC_PI_2, PI};
        let (yaw, pitch) = match (axis, direction) {
            ("X", 1) => (0.0, 0.0),
            ("X", -1) => (PI, 0.0),
            ("Y", 1) => (FRAC_PI_2, 0.0),
            ("Y", -1) => (3.0 * FRAC_PI_2, 0.0),
            ("Z", 1) => (0.0, FRAC_PI_2),
            ("Z", -1) => (0.0, -FRAC_PI_2),
            _ => return Err(js_error("Invalid camera axis")),
        };
        if now.is_some_and(|time| !time.is_finite() || time < 0.0) {
            return Err(js_error("Invalid camera transition timestamp"));
        }
        let before = self.camera.clone();
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        let pivot = self.orbit_bounds()?.center();
        self.camera
            .orient_around(pivot, yaw, pitch)
            .map_err(js_error)?;
        self.transition_camera(before, now);
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn face_structure(&mut self, id: &str, now: Option<f64>) -> Result<bool, JsValue> {
        if now.is_some_and(|time| !time.is_finite() || time < 0.0) {
            return Err(js_error("Invalid camera transition timestamp"));
        }
        let visible: std::collections::HashSet<_> = self
            .scene
            .parts
            .iter()
            .filter(|part| part.active && part.visible)
            .map(|part| part.source_id.clone())
            .collect();
        if self.explosion.amount() > 0.0 || !visible.contains(id) {
            return Ok(false);
        }
        let part = self.display_bounds(&[id.into()])?;
        let visible = self.display_bounds(&visible.into_iter().collect::<Vec<_>>())?;
        let (Some(part), Some(visible)) = (part, visible) else {
            return Ok(false);
        };
        let mut goal = self
            .camera_transition
            .as_ref()
            .map_or(&self.camera, |(goal, _)| goal)
            .clone();
        let turned = goal.turn_to_face(part, visible).map_err(js_error)?;
        if turned {
            let before = std::mem::replace(&mut self.camera, goal);
            self.transition_camera(before, now);
            self.shadow_cached.set(false);
        }
        Ok(turned)
    }

    pub fn center(&mut self, x: f32, y: f32, now: Option<f64>) -> Result<(), JsValue> {
        if !x.is_finite()
            || !y.is_finite()
            || !(0.0..=1.0).contains(&x)
            || !(0.0..=1.0).contains(&y)
            || now.is_some_and(|time| !time.is_finite() || time < 0.0)
        {
            return Err(js_error("Invalid model viewport center"));
        }
        if self.uncentered_camera.is_none() {
            self.uncentered_camera = Some(self.camera.clone());
        }
        let before = self.camera.clone();
        self.view_center = Some([x, y]);
        self.center_camera()?;
        self.transition_camera(before, now);
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn clear_center(&mut self, now: Option<f64>) -> Result<(), JsValue> {
        if now.is_some_and(|time| !time.is_finite() || time < 0.0) {
            return Err(js_error("Invalid camera transition timestamp"));
        }
        if self.view_center.is_none() {
            return Ok(());
        }
        self.view_center = None;
        if let Some(mut camera) = self.uncentered_camera.clone() {
            camera.match_viewport(&self.camera);
            let before = std::mem::replace(&mut self.camera, camera);
            self.transition_camera(before, now);
            self.shadow_cached.set(false);
        }
        Ok(())
    }

    pub fn advance_camera(&mut self, now: f64) -> Result<bool, JsValue> {
        if !now.is_finite() || now < 0.0 {
            return Err(js_error("Invalid camera transition timestamp"));
        }
        let Some((goal, previous)) = self.camera_transition.as_mut() else {
            return Ok(false);
        };
        let paused = self.explosion_camera.is_some()
            && self.explosion.amount() == 1.0
            && (0..self.scene.parts.len()).any(|i| self.reconstruction.fading_out(i));
        let moving = self
            .camera
            .advance_transition(goal, previous, now, paused)
            .map_err(js_error)?;
        self.shadow_cached.set(false);
        if !moving {
            self.finish_camera_transition();
        }
        Ok(moving)
    }

    pub fn finish_camera_transition(&mut self) {
        if let Some((goal, _)) = self.camera_transition.take() {
            self.camera = goal;
            self.shadow_cached.set(false);
        }
        if self.view_center.is_none() {
            self.uncentered_camera = None;
        }
    }

    pub fn zoom(&mut self, factor: f32) -> Result<(), JsValue> {
        self.zoom_at(0.5, 0.5, factor)
    }

    pub fn zoom_at(&mut self, x: f32, y: f32, factor: f32) -> Result<(), JsValue> {
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        self.camera
            .zoom_at_tracking(
                2.0 * x - 1.0,
                1.0 - 2.0 * y,
                factor,
                self.background_camera.as_mut(),
            )
            .map_err(js_error)?;
        // The shadow frustum fits the viewed region, so zooming refits it.
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn pan(&mut self, x: f32, y: f32) -> Result<(), JsValue> {
        self.cancel_camera_transition();
        self.stop_explosion_follow();
        self.camera.pan(x, y).map_err(js_error)?;
        // Panning moves the fitted shadow volume with the orbit target.
        self.shadow_cached.set(false);
        Ok(())
    }
}

impl AnatomyViewer {
    pub(super) fn transition_camera(&mut self, before: Camera, now: Option<f64>) {
        if let Some(now) = now {
            let goal = std::mem::replace(&mut self.camera, before);
            self.camera_transition = Some((goal, now));
        } else {
            self.camera_transition = None;
            if self.view_center.is_none() {
                self.uncentered_camera = None;
            }
        }
    }

    pub(super) fn cancel_camera_transition(&mut self) {
        self.camera_transition = None;
        if self.view_center.is_none() {
            self.uncentered_camera = None;
        }
    }

    pub(super) fn center_camera(&mut self) -> Result<(), JsValue> {
        if let Some([x, y]) = self.view_center {
            let pivot = self.orbit_bounds()?.center();
            self.camera
                .center_on(pivot, 2.0 * x - 1.0, 1.0 - 2.0 * y)
                .map_err(js_error)?;
        }
        Ok(())
    }
}

impl AnatomyViewer {
    pub(super) fn stop_explosion_follow(&mut self) {
        self.explosion_target.clear();
        self.explosion_camera = None;
    }
}
