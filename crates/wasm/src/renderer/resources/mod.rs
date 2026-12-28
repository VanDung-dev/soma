use js_sys::{Float32Array, Uint16Array, Uint32Array};
use wasm_bindgen::{JsCast, JsValue};
use web_sys::{
    WebGl2RenderingContext as Gl, WebGlBuffer, WebGlFramebuffer, WebGlProgram, WebGlRenderbuffer,
    WebGlTexture, WebGlVertexArrayObject,
};

use super::util::js_error;
mod axial;
pub(super) use axial::{AxialPlane, AxialPlaneMode};

pub(crate) struct Resources {
    pub(crate) gl: Gl,
    pub(crate) program: Option<WebGlProgram>,
    pub(crate) sphere_program: Option<WebGlProgram>,
    pub(crate) outline_program: Option<WebGlProgram>,
    pub(super) axial_plane: Option<AxialPlane>,
    pub(crate) buffers: Vec<WebGlBuffer>,
    pub(crate) vaos: Vec<WebGlVertexArrayObject>,
    pub(crate) framebuffer: Option<WebGlFramebuffer>,
    pub(crate) texture: Option<WebGlTexture>,
    pub(crate) depth: Option<WebGlRenderbuffer>,
    pub(crate) outline_framebuffer: Option<WebGlFramebuffer>,
    pub(crate) outline_texture: Option<WebGlTexture>,
    pub(crate) shadow_framebuffer: Option<WebGlFramebuffer>,
    pub(crate) shadow_texture: Option<WebGlTexture>,
    pub(crate) shadow_depth: Option<WebGlRenderbuffer>,
    pub(crate) shadow_size: u32,
}

impl Resources {
    pub(crate) fn new(gl: Gl) -> Self {
        Self {
            gl,
            program: None,
            sphere_program: None,
            outline_program: None,
            axial_plane: None,
            buffers: Vec::new(),
            vaos: Vec::new(),
            framebuffer: None,
            texture: None,
            depth: None,
            outline_framebuffer: None,
            outline_texture: None,
            shadow_framebuffer: None,
            shadow_texture: None,
            shadow_depth: None,
            shadow_size: 0,
        }
    }

    pub(crate) fn upload(
        &mut self,
        vertices: Float32Array,
        indices: Uint32Array,
        colors: Option<Uint16Array>,
    ) -> Result<usize, JsValue> {
        let gl = &self.gl;
        let vao = gl
            .create_vertex_array()
            .ok_or_else(|| js_error("Cannot allocate vertex array"))?;
        self.vaos.push(vao);
        gl.bind_vertex_array(self.vaos.last());
        for (target, data) in [
            (
                Gl::ARRAY_BUFFER,
                vertices.unchecked_into::<js_sys::Object>(),
            ),
            (
                Gl::ELEMENT_ARRAY_BUFFER,
                indices.unchecked_into::<js_sys::Object>(),
            ),
        ] {
            let buffer = gl
                .create_buffer()
                .ok_or_else(|| js_error("Cannot allocate geometry buffer"))?;
            self.buffers.push(buffer);
            gl.bind_buffer(target, self.buffers.last());
            gl.buffer_data_with_array_buffer_view(target, &data, Gl::STATIC_DRAW);
        }
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, 3, Gl::FLOAT, false, 24, 0);
        gl.enable_vertex_attrib_array(1);
        gl.vertex_attrib_pointer_with_i32(1, 3, Gl::FLOAT, false, 24, 12);
        if let Some(colors) = colors {
            let buffer = gl
                .create_buffer()
                .ok_or_else(|| js_error("Cannot allocate vertex color buffer"))?;
            self.buffers.push(buffer);
            gl.bind_buffer(Gl::ARRAY_BUFFER, self.buffers.last());
            gl.buffer_data_with_array_buffer_view(Gl::ARRAY_BUFFER, &colors, Gl::STATIC_DRAW);
            gl.enable_vertex_attrib_array(2);
            gl.vertex_attrib_pointer_with_i32(2, 4, Gl::UNSIGNED_SHORT, true, 0, 0);
        } else {
            gl.vertex_attrib4f(2, 1.0, 1.0, 1.0, -1.0);
        }
        if gl.get_error() != Gl::NO_ERROR {
            return Err(js_error("GPU geometry upload failed"));
        }
        Ok(self.vaos.len() - 1)
    }
}

impl Drop for Resources {
    fn drop(&mut self) {
        for b in &self.buffers {
            self.gl.delete_buffer(Some(b));
        }
        for vao in &self.vaos {
            self.gl.delete_vertex_array(Some(vao));
        }
        self.gl.delete_program(self.program.as_ref());
        self.gl.delete_program(self.sphere_program.as_ref());
        self.gl.delete_program(self.outline_program.as_ref());
        drop(self.axial_plane.take());
        self.gl.delete_framebuffer(self.framebuffer.as_ref());
        self.gl.delete_texture(self.texture.as_ref());
        self.gl.delete_renderbuffer(self.depth.as_ref());
        self.gl
            .delete_framebuffer(self.outline_framebuffer.as_ref());
        self.gl.delete_texture(self.outline_texture.as_ref());
        self.gl.delete_framebuffer(self.shadow_framebuffer.as_ref());
        self.gl.delete_texture(self.shadow_texture.as_ref());
        self.gl.delete_renderbuffer(self.shadow_depth.as_ref());
        if let Ok(Some(extension)) = self.gl.get_extension("WEBGL_lose_context")
            && let Ok(function) = js_sys::Reflect::get(&extension, &"loseContext".into())
            && let Some(function) = function.dyn_ref::<js_sys::Function>()
        {
            let _ = function.call0(&extension);
        }
    }
}
