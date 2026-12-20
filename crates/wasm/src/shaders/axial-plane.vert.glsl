#version 300 es
layout(location = 0) in vec3 section_position;
layout(location = 1) in vec3 section_color;
layout(location = 2) in vec3 section_part;
uniform mat4 view_projection;
uniform vec4 edges;
uniform float height;
uniform mat3 plane_basis;
uniform int draw_mode;
out vec2 uv;
out vec3 world_position;
flat out vec3 surface_color;
flat out vec3 surface_part;

void main() {
    if (draw_mode == 0) {
        uv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
        vec2 point = mix(edges.xy, edges.zw, uv);
        world_position = plane_basis * vec3(point, height);
    } else {
        uv = vec2(0.0);
        world_position = section_position;
    }
    surface_color = section_color;
    surface_part = section_part;
    gl_Position = view_projection * vec4(world_position, 1.0);
}
