#version 300 es
precision highp float;
in vec2 uv;
out vec4 output_color;

void main() {
    vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), vec2(0.0001));
    float border = 1.0 - smoothstep(0.8, 2.4, min(edge.x, edge.y));
    output_color = vec4(0.34, 0.75, 0.82, mix(0.21, 0.85, border));
}
