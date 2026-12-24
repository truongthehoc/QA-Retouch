#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;

out vec2 v_uv;
out vec2 v_screenUv;

uniform vec2 u_scale;
uniform vec2 u_pan;

void main() {
  // Screen UV in [0, 1] left-to-right, bottom-to-top
  v_screenUv = a_pos * 0.5 + 0.5;
  // Texture UV with Y flipped so top-left image pixel maps to top-left screen
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);

  vec2 transformed = a_pos * u_scale + u_pan;
  gl_Position = vec4(transformed, 0.0, 1.0);
}
