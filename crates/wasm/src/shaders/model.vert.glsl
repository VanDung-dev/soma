#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec4 vertex_color;
uniform mat4 view_projection;
uniform vec3 part_offset;
out vec3 world_position;
out vec3 world_normal;
out vec4 interpolated_color;
void main() {
    world_position = position + part_offset; world_normal = normal;
    interpolated_color = vertex_color;
    gl_Position = view_projection * vec4(world_position, 1.0);
}
