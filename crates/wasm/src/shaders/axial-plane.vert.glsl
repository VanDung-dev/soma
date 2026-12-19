#version 300 es
uniform mat4 view_projection;
uniform vec4 edges;
uniform float height;
uniform mat3 plane_basis;
out vec2 uv;

void main() {
    uv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
    vec2 point = mix(edges.xy, edges.zw, uv);
    gl_Position = view_projection * vec4(plane_basis * vec3(point, height), 1.0);
}
