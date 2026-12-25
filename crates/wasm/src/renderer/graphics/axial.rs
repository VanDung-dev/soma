use super::super::{AnatomyViewer, resources::AxialPlaneMode};
use wasm_bindgen::prelude::*;
use web_sys::WebGl2RenderingContext as Gl;

impl AnatomyViewer {
    pub(in crate::renderer) fn update_axial_cut_surface(&mut self) -> Result<(), JsValue> {
        let (Some(capture), Some(plane)) = (&self.axial, &mut self.gpu.axial_plane) else {
            return Ok(());
        };
        let (vertices, ends) = capture.section_mesh()?;
        plane.upload(&self.gpu.gl, &vertices, ends)
    }

    pub(in crate::renderer) fn apply_axial_clip(&self) {
        let (clip, region_clip) = self.axial.as_ref().map_or(([0.; 4], [0.; 4]), |capture| {
            let state = capture.render_state();
            (state.clip, state.region_clip)
        });
        let gl = &self.gpu.gl;
        gl.uniform4fv_with_f32_array(Some(&self.uniforms.axial_clip), &clip);
        let bounds = self.axial_bounds();
        let min = bounds.map_or([f32::MIN; 3], |bounds| bounds.min.to_array());
        let max = bounds.map_or([f32::MAX; 3], |bounds| bounds.max.to_array());
        gl.uniform3fv_with_f32_array(Some(&self.uniforms.region_min), &min);
        gl.uniform3fv_with_f32_array(Some(&self.uniforms.region_max), &max);
        gl.uniform4fv_with_f32_array(Some(&self.uniforms.region_clip), &region_clip);
    }

    pub(in crate::renderer) fn draw_axial_plane(&self, picking: bool) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        let state = capture.render_state();
        let Some(frame) = state.frame else {
            return;
        };
        let gl = &self.gpu.gl;
        if !picking {
            gl.enable(Gl::BLEND);
            gl.blend_func_separate(
                Gl::SRC_ALPHA,
                Gl::ONE_MINUS_SRC_ALPHA,
                Gl::ONE,
                Gl::ONE_MINUS_SRC_ALPHA,
            );
            gl.depth_mask(!state.focused);
        }
        plane.draw_sections(
            gl,
            &self.camera,
            &state,
            if picking {
                AxialPlaneMode::Pick
            } else {
                AxialPlaneMode::Cut
            },
        );
        if !picking && !state.clipped {
            gl.depth_mask(false);
            plane.draw_guide(gl, &self.camera, frame, state.level);
        }
        gl.depth_mask(true);
        gl.disable(Gl::BLEND);
    }

    pub(in crate::renderer) fn draw_axial_outline(&self) {
        let (Some(capture), Some(plane)) = (&self.axial, &self.gpu.axial_plane) else {
            return;
        };
        let state = capture.render_state();
        if !state.focused && state.pick.is_some() {
            plane.draw_sections(&self.gpu.gl, &self.camera, &state, AxialPlaneMode::Outline);
        }
    }
}
