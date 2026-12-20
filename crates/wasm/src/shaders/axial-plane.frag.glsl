#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
in vec3 world_position;
flat in vec3 surface_color;
flat in vec3 surface_part;
uniform int draw_mode;
uniform vec4 axial_clip;
uniform ivec3 selected_part;
uniform bool focused;
out vec4 output_color;

void main() {
    if (dot(axial_clip.xyz, world_position) > axial_clip.w) discard;
    if (draw_mode != 0) {
        bool selected = all(equal(ivec3(surface_part), selected_part));
        if (draw_mode == 3) {
            output_color = vec4(vec3(float(selected)), 1.0);
        } else if (draw_mode == 2) {
            output_color = vec4(surface_part / 255.0, 1.0);
        } else {
            output_color = vec4(surface_color / 255.0, focused && !selected ? 0.05 : 1.0);
        }
        return;
    }
    vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(0.0001));
    float border = 1.0 - smoothstep(0.8, 2.4, min(edge.x, edge.y));
    output_color = vec4(0.34, 0.75, 0.82, mix(0.21, 0.85, border));
}
