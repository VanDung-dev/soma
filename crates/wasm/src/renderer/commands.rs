mod axial;

use ::renderer::{Camera, FocusVisibility, SceneView};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use super::{
    AnatomyViewer, background_bounds,
    util::{js_error, read},
};

#[derive(Serialize)]
struct VisibilityUpdate {
    change: &'static str,
    ids: Vec<String>,
}

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn resize(&mut self, width: u32, height: u32) -> Result<(), JsValue> {
        self.resize_render_targets(width, height, self.shadow_quality)?;
        self.cancel_camera_transition();
        self.camera.resize_preserving_pose(width, height);
        self.center_camera()?;
        Ok(())
    }

    pub fn set_viewport(
        &mut self,
        width: u32,
        height: u32,
        frame: JsValue,
        overview_window: Option<JsValue>,
        fit: bool,
    ) -> Result<(), JsValue> {
        let frame: [f32; 4] = read(frame)?;
        let overview_window: Option<[f32; 3]> = overview_window.map(read).transpose()?;
        if let Some([scale, x, y]) = overview_window
            && !(scale > 0.0 && scale.is_finite() && x.is_finite() && y.is_finite())
        {
            return Err(js_error("Invalid overview window"));
        }
        if (self.canvas.width(), self.canvas.height()) != (width, height) {
            self.resize_render_targets(width, height, self.shadow_quality)?;
        }
        self.layout_frame = frame;
        self.overview_window = overview_window.or(self.overview_window);
        // A running transition continues towards its goal in the new viewport.
        let mut displayed = self
            .camera_transition
            .take()
            .map(|(goal, now)| (std::mem::replace(&mut self.camera, goal), now));
        for camera in [
            Some(&mut self.camera),
            displayed.as_mut().map(|(camera, _)| camera),
            self.explosion_camera.as_mut(),
            self.uncentered_camera.as_mut(),
        ]
        .into_iter()
        .flatten()
        {
            if self.axial.is_some() {
                camera.set_viewport_following_model(width, height, frame)
            } else if self.background_camera.is_some() {
                camera.set_viewport(width, height, frame)
            } else {
                camera.resize_preserving_pose(width, height);
                camera.reframe(frame)
            }
            .map_err(js_error)?;
            if let Some(window) = overview_window {
                camera.update_overview_window(window);
            }
        }
        if self.exploding {
            self.camera.align_viewport();
            if let Some((camera, _)) = &mut displayed {
                camera.align_viewport();
            }
        }
        self.center_camera()?;
        if let Some((displayed, now)) = displayed {
            let goal = std::mem::replace(&mut self.camera, displayed);
            self.camera_transition = Some((goal, now));
        }
        self.shadow_cached.set(false);
        if fit {
            self.fit_scene_frame()?;
        }
        Ok(())
    }

    pub fn change_study_visibility(
        &mut self,
        ids: JsValue,
        shown: bool,
        now: Option<f64>,
    ) -> Result<JsValue, JsValue> {
        let ids: Vec<String> = read(ids)?;
        self.clear_selection();
        self.change_visibility_ids(&ids, shown, now)?;
        serde_wasm_bindgen::to_value(&VisibilityUpdate {
            change: if shown { "show" } else { "hide" },
            ids,
        })
        .map_err(js_error)
    }

    pub fn focus_scene(
        &mut self,
        ids: JsValue,
        folder: bool,
        frame: JsValue,
        now: Option<f64>,
    ) -> Result<JsValue, JsValue> {
        let ids: Vec<String> = read(ids)?;
        let frame = read(frame)?;
        let focus = self
            .scene
            .focus_visibility(&ids, folder)
            .map_err(js_error)?;
        let revealed = matches!(&focus, FocusVisibility::Folder { reveal: true, .. });
        self.clear_selection();
        match &focus {
            FocusVisibility::Folder { hide, reveal } => {
                if *reveal {
                    self.change_visibility_ids(&ids, false, None)?;
                    self.change_visibility_ids(&ids, true, now)?;
                }
                self.change_visibility_ids(hide, false, now)?;
            }
            FocusVisibility::Isolate => self.set_visibility_ids(&ids)?,
            FocusVisibility::Add => {}
        }
        self.focus_with_transition(&ids, frame, now)?;
        self.select(if matches!(&focus, FocusVisibility::Isolate) {
            ids[0].as_str()
        } else {
            ""
        })?;

        #[derive(Serialize)]
        struct FocusResult {
            visibility: VisibilityUpdate,
            revealed: bool,
        }

        let change = if matches!(focus, FocusVisibility::Add) {
            "show"
        } else {
            "replace"
        };
        serde_wasm_bindgen::to_value(&FocusResult {
            visibility: VisibilityUpdate { change, ids },
            revealed,
        })
        .map_err(js_error)
    }

    pub fn apply_study_scene(
        &mut self,
        ids: JsValue,
        view: Option<JsValue>,
        frame: Option<JsValue>,
        now: Option<f64>,
    ) -> Result<JsValue, JsValue> {
        let ids: Vec<String> = read(ids)?;
        if !self.scene.has_visibility_ids(&ids) {
            return Ok(JsValue::UNDEFINED);
        }
        let view: Option<SceneView> = view.map(read).transpose()?;
        let reveal = self.background_camera.is_some() && self.visible_count() == 0;
        let fit = frame.is_some() && view.is_none() && !ids.is_empty();
        let framed = frame.is_some();
        if let Some(frame) = frame {
            let [left, top, width, height]: [f32; 4] = read(frame)?;
            self.reframe(left, top, width, height)?;
        }
        self.apply_scene_view(&ids, view, now)?;
        if fit {
            self.fit_scene_frame()?;
        } else if framed {
            self.align_viewport(None)?;
        }
        if reveal {
            self.set_visibility_ids(&[])?;
            self.change_visibility_ids(&ids, true, now)?;
        }

        #[derive(Serialize)]
        struct SceneResult {
            visibility: VisibilityUpdate,
            fit: bool,
        }

        serde_wasm_bindgen::to_value(&SceneResult {
            visibility: VisibilityUpdate {
                change: "replace",
                ids,
            },
            fit,
        })
        .map_err(js_error)
    }

    pub fn reset_study_scene(
        &mut self,
        ids: JsValue,
        now: f64,
        animate: bool,
    ) -> Result<JsValue, JsValue> {
        let ids: Vec<String> = read(ids)?;
        self.clear_selection();
        self.clear_center(None)?;
        self.select("")?;
        self.restore_structure("", None)?;
        if self.exploding {
            self.update_explosion(0.0, now, false, false, Vec::new())?;
            self.set_explode_mode(false)?;
        }
        let time = animate.then_some(now);
        self.change_visibility_ids(&ids, true, time)?;
        self.inspect("reset", time)?;
        serde_wasm_bindgen::to_value(&VisibilityUpdate {
            change: "replace",
            ids,
        })
        .map_err(js_error)
    }

    pub fn explosion_active(&self) -> bool {
        self.exploding
    }

    pub fn set_study_explosion(
        &mut self,
        amount: f32,
        ids: JsValue,
        frame: Option<JsValue>,
        now: f64,
        animate: bool,
        moving: bool,
    ) -> Result<bool, JsValue> {
        if moving || !self.separation.is_empty() {
            return Ok(false);
        }
        self.clear_selection();
        if amount > 0.0 && !self.exploding {
            self.set_explode_mode(true)?;
            if let Some(frame) = frame {
                let [left, top, width, height]: [f32; 4] = read(frame)?;
                self.reframe(left, top, width, height)?;
            }
        }
        if self.exploding {
            let ids: Vec<String> = read(ids)?;
            self.update_explosion(amount, now, animate, ids.is_empty(), ids)?;
        }
        Ok(true)
    }

    pub fn render_study_explosion(&mut self, now: f64) -> Result<bool, JsValue> {
        let animating = self.render_explosion(now)?;
        if !animating && self.explosion.amount() == 0.0 {
            self.set_explode_mode(false)?;
        }
        Ok(animating)
    }
}

#[wasm_bindgen]
impl AnatomyViewer {
    pub fn inspect(&mut self, action: &str, now: Option<f64>) -> Result<(), JsValue> {
        if now.is_some_and(|time| !time.is_finite() || time < 0.0) {
            return Err(js_error("Invalid camera transition timestamp"));
        }
        if action == "focus-exploded-selection" {
            return self.focus_exploded_selection(now);
        }
        let before = self.camera.clone();
        self.cancel_camera_transition();
        self.explosion_camera = None;
        if action == "reset" {
            if let Some(camera) = self.axial_cut_camera()? {
                self.camera = camera;
            } else if self.exploding && self.explosion.amount() > 0.0 {
                self.relayout_explosion()?;
                self.explosion.finish();
                self.camera = self
                    .explosion
                    .overview_camera_revealed(
                        &self.scene,
                        self.camera.aspect(),
                        self.layout_frame,
                        &self.reconstruction,
                    )
                    .map_err(js_error)?;
            } else {
                self.explosion.finish();
                self.camera = Camera::new(self.scene.bounds);
                self.camera
                    .resize(self.canvas.width(), self.canvas.height());
                let ids: std::collections::HashSet<_> = self
                    .scene
                    .parts
                    .iter()
                    .filter(|part| part.active && part.visible)
                    .map(|part| part.source_id.clone())
                    .collect();
                if let Some(bounds) = self
                    .axial_bounds()
                    .or(self.display_bounds(&ids.into_iter().collect::<Vec<_>>())?)
                {
                    if self.background_camera.is_some() {
                        self.camera =
                            Camera::layout(bounds, self.camera.aspect(), self.layout_frame)
                                .map_err(js_error)?;
                    } else {
                        self.camera
                            .focus(bounds, self.layout_frame)
                            .map_err(js_error)?;
                    }
                }
                if let Some((framing, window)) = self.overview_framing.zip(self.overview_window)
                    && self.separation.is_empty()
                    && self
                        .scene
                        .parts
                        .iter()
                        .all(|part| part.active && part.visible)
                {
                    self.camera.fit_overview(framing, window);
                }
            }
        } else {
            let bounds = self.scene.inspect(action).map_err(js_error)?;
            self.reconstruction
                .set_visibility(&self.scene.parts, None)
                .map_err(js_error)?;
            if let Some(bounds) = bounds {
                self.relayout_explosion()?;
                self.explosion.finish();
                let ids: std::collections::HashSet<_> = if action == "all" {
                    self.scene
                        .parts
                        .iter()
                        .filter(|p| p.visible)
                        .map(|p| p.source_id.clone())
                        .collect()
                } else {
                    [self.scene.selected.clone()].into_iter().collect()
                };
                self.camera.fit(
                    self.display_bounds(&ids.into_iter().collect::<Vec<_>>())?
                        .unwrap_or(bounds),
                );
            }
        }
        self.center_camera()?;
        self.transition_camera(before, now);
        self.shadow_cached.set(false);
        Ok(())
    }

    pub fn capture_view(&mut self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.capture_scene_view()?).map_err(js_error)
    }

    pub fn apply_scene(
        &mut self,
        ids: JsValue,
        view: Option<JsValue>,
        now: Option<f64>,
    ) -> Result<(), JsValue> {
        let ids: Vec<String> = super::util::read(ids)?;
        let view: Option<SceneView> = view.map(super::util::read).transpose()?;
        self.apply_scene_view(&ids, view, now)
    }

    pub fn focus(
        &mut self,
        ids_json: JsValue,
        left: f32,
        top: f32,
        width: f32,
        height: f32,
    ) -> Result<(), JsValue> {
        let ids: Vec<String> = super::util::read(ids_json)?;
        self.focus_ids(&ids, [left, top, width, height])
    }
}

impl AnatomyViewer {
    pub(super) fn capture_scene_view(&mut self) -> Result<SceneView, JsValue> {
        self.finish_explosion()?;
        self.finish_camera_transition();
        Ok(SceneView {
            camera: self.camera.pose(),
            explosion: self.explosion.amount() * 100.0,
        })
    }

    pub(super) fn apply_scene_view(
        &mut self,
        ids: &[String],
        view: Option<SceneView>,
        now: Option<f64>,
    ) -> Result<(), JsValue> {
        if now.is_some_and(|time| !time.is_finite() || time < 0.0) {
            return Err(js_error("Invalid scene timestamp"));
        }
        if let Some(view) = &view {
            view.validate().map_err(js_error)?;
        }
        self.scene.set_visibility(ids).map_err(js_error)?;
        let before = self.camera.clone();
        let previous_explosion = self.explosion.displayed_amount();
        self.clear_selection();
        self.view_center = None;
        self.uncentered_camera = None;
        self.restore_structure("", None)?;
        self.set_explode_mode(false)?;
        self.reconstruction
            .set_visibility(&self.scene.parts, None)
            .map_err(js_error)?;
        self.camera = Camera::new(self.scene.bounds);
        self.camera
            .resize(self.canvas.width(), self.canvas.height());
        self.camera.reframe(self.layout_frame).map_err(js_error)?;
        if !ids.is_empty() {
            self.focus_ids(ids, self.layout_frame)?;
        }
        let amount = view.as_ref().map_or(0.0, |view| view.explosion / 100.0);
        if amount > 0.0 {
            self.set_explode_mode(true)?;
            self.set_explode(amount, now.unwrap_or(0.0), false, Some(true), None)?;
        }
        self.stop_explosion_follow();
        if let Some(view) = &view {
            self.camera.apply_pose(&view.camera).map_err(js_error)?;
            if amount > 0.0 {
                self.explosion
                    .keep_in_view(&self.scene, &mut self.camera, self.layout_frame)
                    .map_err(js_error)?;
            }
        }
        if let Some(now) = now
            && (amount > 0.0 || previous_explosion > 0.0)
        {
            self.set_explode_mode(true)?;
            self.set_explode(previous_explosion, now, false, Some(false), None)?;
            self.set_explode(amount, now, true, Some(false), None)?;
        }
        if let Some(camera) = &mut self.background_camera {
            let mut reset = Camera::new(background_bounds());
            reset.match_viewport(camera);
            *camera = reset;
        }
        self.transition_camera(before, now);
        self.shadow_cached.set(false);
        Ok(())
    }

    pub(super) fn focus_with_transition(
        &mut self,
        ids: &[String],
        frame: [f32; 4],
        now: Option<f64>,
    ) -> Result<(), JsValue> {
        if let Some(now) = now {
            if !now.is_finite() || now < 0.0 {
                return Err(js_error("Invalid focus timestamp"));
            }
            let before = self.camera.clone();
            self.focus_ids(ids, frame)?;
            self.transition_camera(before, Some(now));
            Ok(())
        } else {
            self.focus_ids(ids, frame)
        }
    }

    fn focus_ids(&mut self, ids: &[String], frame: [f32; 4]) -> Result<(), JsValue> {
        self.scene.bounds_for(ids).map_err(js_error)?;
        Camera::layout(self.scene.bounds, self.camera.aspect(), frame).map_err(js_error)?;
        self.scene.change_visibility(ids, true).map_err(js_error)?;
        self.reconstruction
            .set_visibility(&self.scene.parts, None)
            .map_err(js_error)?;
        self.cancel_camera_transition();
        self.explosion_camera = None;
        self.relayout_explosion()?;
        self.explosion.finish();
        if let Some(bounds) = self.display_bounds(ids)? {
            if self.exploding && self.explosion.amount() == 1.0 {
                self.camera =
                    Camera::layout(bounds, self.camera.aspect(), frame).map_err(js_error)?;
            } else {
                self.camera.focus(bounds, frame).map_err(js_error)?;
            }
            self.shadow_cached.set(false);
        }
        self.center_camera()?;
        Ok(())
    }
}
