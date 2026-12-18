#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
uniform sampler2D cut_surface;
uniform int draw_mode;
uniform ivec3 selected_part;
out vec4 output_color;

void main() {
    if (draw_mode != 0) {
        int size = textureSize(cut_surface, 0).y;
        ivec2 pixel = clamp(ivec2(vec2(uv.x, 1.0 - uv.y) * float(size)), ivec2(0), ivec2(size - 1));
        if (draw_mode >= 2) pixel.x += size;
        vec4 surface = texelFetch(cut_surface, pixel, 0);
        if (surface.a == 0.0) discard;
        if (draw_mode == 3) {
            float selected = float(all(equal(ivec3(round(surface.rgb * 255.0)), selected_part)));
            output_color = vec4(vec3(selected), 1.0);
        } else {
            output_color = surface;
        }
        return;
    }
    vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(0.0001));
    float border = 1.0 - smoothstep(0.8, 2.4, min(edge.x, edge.y));
    output_color = vec4(0.34, 0.75, 0.82, mix(0.21, 0.85, border));
}
