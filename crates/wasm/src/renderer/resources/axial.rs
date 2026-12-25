use super::super::util::{js_error, program};
use ::renderer::{AxialFrame, AxialRenderState, Camera, SECTION_VERTEX_FLOATS};
use js_sys::Float32Array;
use wasm_bindgen::prelude::*;
use web_sys::{
    WebGl2RenderingContext as Gl, WebGlBuffer, WebGlProgram, WebGlUniformLocation,
    WebGlVertexArrayObject,
};

#[repr(i32)]
#[derive(Clone, Copy)]
pub(in crate::renderer) enum AxialPlaneMode {
    Guide,
    Cut,
    Pick,
    Outline,
}

pub(in crate::renderer) struct AxialPlane {
    gl: Gl,
    program: WebGlProgram,
    vao: WebGlVertexArrayObject,
    buffer: WebGlBuffer,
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

    pub(in crate::renderer) fn draw_sections(
        &self,
        gl: &Gl,
        camera: &Camera,
        capture: &AxialRenderState<'_>,
        mode: AxialPlaneMode,
    ) {
        if self.ends[3] == 0 {
            return;
        }
        self.bind(gl, camera, mode);
        gl.bind_vertex_array(Some(&self.vao));
        let [r, g, b] = capture.pick.unwrap_or([0; 3]).map(i32::from);
        gl.uniform3i(Some(&self.selected_part), r, g, b);
        gl.uniform1i(Some(&self.focused), i32::from(capture.focused));
        gl.uniform4fv_with_f32_array(Some(&self.clip), &capture.clip);
        let [region_fill, region_lines, slice_fill, slice_lines] = self.ends;
        gl.draw_arrays(Gl::TRIANGLES, 0, region_fill);
        gl.draw_arrays(Gl::LINES, region_fill, region_lines - region_fill);
        if capture.clipped {
            gl.uniform4fv_with_f32_array(Some(&self.clip), &[0.0; 4]);
            gl.draw_arrays(Gl::TRIANGLES, region_lines, slice_fill - region_lines);
            gl.draw_arrays(Gl::LINES, slice_fill, slice_lines - slice_fill);
        }
    }

    pub(in crate::renderer) fn draw_guide(
        &self,
        gl: &Gl,
        camera: &Camera,
        frame: AxialFrame,
        level: f32,
    ) {
        self.bind(gl, camera, AxialPlaneMode::Guide);
        gl.bind_vertex_array(None);
        gl.uniform4fv_with_f32_array(Some(&self.edges), &frame.region_edges());
        gl.uniform1f(Some(&self.height), level);
        let basis = frame.basis().map(|axis| axis.to_array());
        gl.uniform_matrix3fv_with_f32_array(Some(&self.basis), false, basis.as_flattened());
        gl.uniform4fv_with_f32_array(Some(&self.clip), &frame.region_clip().unwrap_or([0.0; 4]));
        gl.draw_arrays(Gl::TRIANGLE_STRIP, 0, 4);
    }

    pub(in crate::renderer) fn upload(
        &mut self,
        gl: &Gl,
        vertices: &[f32],
        ends: [usize; 4],
    ) -> Result<(), JsValue> {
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

    pub(in crate::renderer) fn new(gl: &Gl) -> Result<Self, JsValue> {
        let program = program(
            gl,
            include_str!("../../shaders/axial-plane.vert.glsl"),
            include_str!("../../shaders/axial-plane.frag.glsl"),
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
                gl: gl.clone(),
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

impl Drop for AxialPlane {
    fn drop(&mut self) {
        self.gl.delete_program(Some(&self.program));
        self.gl.delete_vertex_array(Some(&self.vao));
        self.gl.delete_buffer(Some(&self.buffer));
    }
}
