#version 300 es
precision highp float;

in vec2 v_uv;

out vec4 fragColor;

uniform sampler2D u_image;
uniform vec2 u_viewportSize;  // canvas drawingBuffer width/height in px
uniform float u_splitX;       // [0..1] in viewport space
uniform int u_compareMode;    // 0 = single, 1 = split
uniform int u_showOriginal;   // 1 when user holds Space / Before button

void main() {
  vec4 original = texture(u_image, v_uv);

  // V0.1: After pass is strictly identity (Color Grading pipeline lands in V0.2).
  vec4 processed = original;

  if (u_showOriginal == 1) {
    fragColor = original;
    return;
  }

  if (u_compareMode == 1) {
    float vpX = gl_FragCoord.x / max(u_viewportSize.x, 1.0);
    fragColor = (vpX < u_splitX) ? original : processed;
    return;
  }

  fragColor = processed;
}
