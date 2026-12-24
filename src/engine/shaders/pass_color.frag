#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 v_uv;
out vec4 fragColor;

// Textures
uniform sampler2D u_image;
uniform sampler2D u_curveLut;     // 256x1 RGBA: R=red, G=green, B=blue, A=master
uniform sampler3D u_lut3d;        // NxNxN RGBA 3D LUT (.cube)

// Viewport / Compare uniforms
uniform vec2 u_viewportSize;
uniform float u_splitX;
uniform int u_compareMode;        // 0 = single, 1 = split
uniform int u_showOriginal;       // 1 = hold original

// Stage 0: Reshape / Liquify inverse warp field (mirrors src/engine/reshapeSpec.ts)
const int MAX_WARP_POINTS = 40;
uniform int u_reshapeEnabled;
uniform float u_imageAspect;
uniform int u_numWarpPoints;
uniform vec2 u_warpCenters[MAX_WARP_POINTS];
uniform vec4 u_warpParams[MAX_WARP_POINTS]; // (dx_or_k, dy, radius, mode: 0=disp, 1=radial)

// Color Pipeline uniforms (mirrors src/engine/colorSpec.ts 1:1)
uniform int u_colorEnabled;
uniform float u_temperature;      // [-1, 1]
uniform float u_tint;             // [-1, 1]
uniform float u_exposure;         // EV [-3, 3]
uniform float u_contrast;         // [-1, 1]
uniform float u_highlights;       // [-1, 1]
uniform float u_shadows;          // [-1, 1]

// 8 HSL bands: [red, orange, yellow, green, aqua, blue, purple, magenta]
// each vec3 = (deltaHue [-1..1], deltaSat [-1..1], deltaLum [-1..1])
uniform vec3 u_hsl[8];

// 3D LUT controls
uniform int u_lutEnabled;
uniform float u_lutIntensity;     // [0, 1]
uniform float u_lutSize;          // e.g. 33.0
uniform vec3 u_lutDomainMin;
uniform vec3 u_lutDomainMax;

// --- Canonical Constants (MUST match src/engine/colorSpec.ts) ---
const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);
const float WB_TEMP_STRENGTH = 0.28;
const float WB_TINT_STRENGTH = 0.22;
const float CONTRAST_PIVOT_LINEAR = 0.18;
const float CONTRAST_STRENGTH = 1.35;
const float SHADOW_START = 0.0;
const float SHADOW_END = 0.45;
const float HIGHLIGHT_START = 0.35;
const float HIGHLIGHT_END = 1.15;
const float ROLLOFF_KNEE = 0.80;
const float ROLLOFF_SOFTNESS_K = 0.38;

// 1. Exact IEC 61966-2-1 sRGB <-> Linear conversions
vec3 srgbToLinear(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

// 2. White Balance in simplified LMS/Bradford gain space
vec3 applyWhiteBalance(vec3 linearRgb, float temp, float tint) {
  // Subtle balanced gains preserve skin highlights and neutral grays
  float rGain = 1.0 + temp * WB_TEMP_STRENGTH + tint * (WB_TINT_STRENGTH * 0.35);
  float gGain = 1.0 - tint * WB_TINT_STRENGTH;
  float bGain = 1.0 - temp * WB_TEMP_STRENGTH + tint * (WB_TINT_STRENGTH * 0.35);
  vec3 gains = max(vec3(rGain, gGain, bGain), vec3(0.25));
  return linearRgb * gains;
}

// 4. Highlights & Shadows luminance masks (linear space)
vec3 applyHighlightsShadows(vec3 linearRgb, float highlights, float shadows) {
  float luma = dot(linearRgb, LUMA_WEIGHTS);
  float shadowMask = 1.0 - smoothstep(SHADOW_START, SHADOW_END, luma);
  float highlightMask = smoothstep(HIGHLIGHT_START, HIGHLIGHT_END, luma);

  // Use EV-like scaling in shadows and smooth compression/boost in highlights
  float shadowFactor = exp2(shadows * 1.15 * shadowMask);
  float highlightFactor = exp2(highlights * 0.90 * highlightMask);

  return linearRgb * shadowFactor * highlightFactor;
}

// 5. Contrast around middle gray pivot (0.18 in linear space)
vec3 applyContrast(vec3 linearRgb, float contrast) {
  if (abs(contrast) < 0.0001) return linearRgb;
  float exponent = pow(2.0, contrast * CONTRAST_STRENGTH * 0.65);
  vec3 safe = max(linearRgb, vec3(0.00001));
  return CONTRAST_PIVOT_LINEAR * pow(safe / CONTRAST_PIVOT_LINEAR, vec3(exponent));
}

// 6. Highlight Roll-off / Soft Tone Mapping (SPEC.md §6.2 step 6)
// Luminance-preserving shoulder knee avoids washed-out/clipped portrait skin.
vec3 applyHighlightRolloff(vec3 linearRgb) {
  float luma = dot(linearRgb, LUMA_WEIGHTS);
  if (luma <= ROLLOFF_KNEE) {
    return max(linearRgb, vec3(0.0));
  }
  float excess = luma - ROLLOFF_KNEE;
  float lumaOut = ROLLOFF_KNEE + (1.0 - ROLLOFF_KNEE) * (excess / (excess + ROLLOFF_SOFTNESS_K));
  float ratio = lumaOut / max(luma, 0.00001);
  // Gently desaturate only extreme highlights (>1.0) so skin stays natural
  float desat = smoothstep(1.0, 2.5, luma) * 0.25;
  vec3 scaled = linearRgb * ratio;
  return max(mix(scaled, vec3(lumaOut), desat), vec3(0.0));
}

// RGB <-> HSL helpers (sRGB space)
vec3 rgbToHsl(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float delta = maxC - minC;
  float l = (maxC + minC) * 0.5;
  float s = 0.0;
  float h = 0.0;

  if (delta > 1e-5) {
    s = delta / (1.0 - abs(2.0 * l - 1.0) + 1e-6);
    if (maxC == c.r) {
      h = mod((c.g - c.b) / delta, 6.0);
    } else if (maxC == c.g) {
      h = ((c.b - c.r) / delta) + 2.0;
    } else {
      h = ((c.r - c.g) / delta) + 4.0;
    }
    h /= 6.0;
  }
  return vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

float hueToRgb(float p, float q, float t) {
  float tt = mod(t + 1.0, 1.0);
  if (tt < 1.0 / 6.0) return p + (q - p) * 6.0 * tt;
  if (tt < 0.5) return q;
  if (tt < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - tt) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  float h = hsl.x;
  float s = hsl.y;
  float l = hsl.z;
  if (s < 1e-5) return vec3(l);
  float q = (l < 0.5) ? l * (1.0 + s) : (l + s - l * s);
  float p = 2.0 * l - q;
  return vec3(
    hueToRgb(p, q, h + 1.0 / 3.0),
    hueToRgb(p, q, h),
    hueToRgb(p, q, h - 1.0 / 3.0)
  );
}

float hueDistance(float h1, float h2) {
  float d = abs(h1 - h2);
  return min(d, 1.0 - d);
}

// 8. 8-Band HSL Adjustment
vec3 applyHslBands(vec3 srgb) {
  vec3 hsl = rgbToHsl(srgb);
  // Skip near-achromatic pixels to avoid color noise in deep shadows/whites
  float chromaWeight = smoothstep(0.02, 0.14, hsl.y);
  if (chromaWeight <= 0.0001) return srgb;

  // Hue centers in [0..1] matching HSL_BANDS in colorSpec.ts
  const float centers[8] = float[8](
    0.0 / 360.0,
    30.0 / 360.0,
    60.0 / 360.0,
    120.0 / 360.0,
    180.0 / 360.0,
    240.0 / 360.0,
    270.0 / 360.0,
    300.0 / 360.0
  );
  const float halfWidths[8] = float[8](
    32.0 / 360.0,
    32.0 / 360.0,
    40.0 / 360.0,
    55.0 / 360.0,
    55.0 / 360.0,
    45.0 / 360.0,
    40.0 / 360.0,
    45.0 / 360.0
  );

  float dH = 0.0;
  float dS = 0.0;
  float dL = 0.0;

  for (int i = 0; i < 8; i++) {
    float dist = hueDistance(hsl.x, centers[i]);
    float w = 1.0 - smoothstep(halfWidths[i] * 0.25, halfWidths[i], dist);
    dH += u_hsl[i].x * w;
    dS += u_hsl[i].y * w;
    dL += u_hsl[i].z * w;
  }

  hsl.x = mod(hsl.x + dH * 0.08 * chromaWeight + 1.0, 1.0);
  hsl.y = clamp(hsl.y * (1.0 + dS * chromaWeight), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dL * 0.25 * chromaWeight * (1.0 - abs(2.0 * hsl.z - 1.0) * 0.35), 0.0, 1.0);

  return clamp(hslToRgb(hsl), 0.0, 1.0);
}

// 9. Curves via 256x1 RGBA 1D LUT (Master + R/G/B)
vec3 applyCurves(vec3 srgb) {
  // Apply half-texel center offset for exact 1D lookup
  const float halfTexel = 0.5 / 256.0;
  const float scale = 255.0 / 256.0;

  // Per-channel curves first
  float r = texture(u_curveLut, vec2(clamp(srgb.r, 0.0, 1.0) * scale + halfTexel, 0.5)).r;
  float g = texture(u_curveLut, vec2(clamp(srgb.g, 0.0, 1.0) * scale + halfTexel, 0.5)).g;
  float b = texture(u_curveLut, vec2(clamp(srgb.b, 0.0, 1.0) * scale + halfTexel, 0.5)).b;

  // Master RGB curve second (alpha channel)
  r = texture(u_curveLut, vec2(r * scale + halfTexel, 0.5)).a;
  g = texture(u_curveLut, vec2(g * scale + halfTexel, 0.5)).a;
  b = texture(u_curveLut, vec2(b * scale + halfTexel, 0.5)).a;

  return vec3(r, g, b);
}

// 10. 3D LUT (.cube) trilinear interpolation
vec3 applyLut3D(vec3 srgb) {
  if (u_lutEnabled == 0 || u_lutIntensity <= 0.0001 || u_lutSize < 2.0) {
    return srgb;
  }
  vec3 denom = max(u_lutDomainMax - u_lutDomainMin, vec3(1e-5));
  vec3 normalized = clamp((srgb - u_lutDomainMin) / denom, 0.0, 1.0);
  float scale = (u_lutSize - 1.0) / u_lutSize;
  float offset = 0.5 / u_lutSize;
  vec3 lutCoord = normalized * scale + offset;
  vec3 lutColor = texture(u_lut3d, lutCoord).rgb;
  return mix(srgb, lutColor, clamp(u_lutIntensity, 0.0, 1.0));
}

vec3 runColorPipeline(vec3 originalSrgb) {
  if (u_colorEnabled == 0) {
    return originalSrgb;
  }

  // Step 1: sRGB -> Linear RGB
  vec3 linear = srgbToLinear(originalSrgb);

  // Step 2: White Balance
  linear = applyWhiteBalance(linear, u_temperature, u_tint);

  // Step 3: Exposure (EV)
  linear *= exp2(u_exposure);

  // Step 4: Highlights & Shadows
  linear = applyHighlightsShadows(linear, u_highlights, u_shadows);

  // Step 5: Contrast
  linear = applyContrast(linear, u_contrast);

  // Step 6: Highlight Roll-off / Soft Tone Mapping (Linear space)
  linear = applyHighlightRolloff(linear);

  // Step 7: Clamp [0, 1] & Linear -> sRGB
  vec3 srgb = linearToSrgb(clamp(linear, 0.0, 1.0));

  // Step 8: HSL (8 bands)
  srgb = applyHslBands(srgb);

  // Step 9: Curves (1D LUT 256x1)
  srgb = applyCurves(srgb);

  // Step 10: 3D LUT (.cube trilinear)
  srgb = applyLut3D(srgb);

  return clamp(srgb, 0.0, 1.0);
}

// Stage 0: Hybrid local inverse warp field (isotropic aspect-corrected UV)
// Uses compact (1 - r^2)^3 falloff + outward directional damping (mode 2) so
// background edges (lanterns, frames, earrings, collars) stay rock-solid.
vec2 applyReshapeWarp(vec2 uv) {
  if (u_reshapeEnabled == 0 || u_numWarpPoints <= 0) {
    return uv;
  }

  vec2 iso = vec2(uv.x * u_imageAspect, uv.y);
  vec2 delta = vec2(0.0);
  float maxAllowedDelta = 0.0;

  for (int i = 0; i < MAX_WARP_POINTS; i++) {
    if (i >= u_numWarpPoints) break;
    vec2 center = u_warpCenters[i];
    vec4 param = u_warpParams[i];
    float radius = max(param.z, 0.0001);
    vec2 diff = iso - center;
    float dist = length(diff);
    if (dist >= radius) continue;

    float normR = dist / radius;
    float t = clamp(1.0 - normR * normR, 0.0, 1.0);
    float falloff = t * t * t; // steeper C2 compact falloff

    if (param.w > 0.5 && param.w < 1.5) {
      // mode 1: Radial enlarge/shrink (inverse pinch around iris center)
      delta -= diff * (param.x * falloff);
      maxAllowedDelta = max(maxAllowedDelta, radius * 0.25);
    } else if (param.w >= 1.5) {
      // mode 2: Contour slim with outward directional damping (protects background)
      float dispLen = length(param.xy);
      if (dispLen > 1e-6) {
        vec2 dir = param.xy / dispLen;
        // Positive proj = moving inward onto the cheek/jaw; negative = background side
        float proj = dot(diff, dir);
        float bgGuard = smoothstep(-radius * 0.52, radius * 0.12, proj);
        delta -= param.xy * (falloff * mix(0.18, 1.0, bgGuard));
        maxAllowedDelta = max(maxAllowedDelta, dispLen * 1.15);
      }
    } else {
      // mode 0: General smooth local displacement
      delta -= param.xy * falloff;
      maxAllowedDelta = max(maxAllowedDelta, length(param.xy) * 1.25);
    }
  }

  // Softly prevent overlapping jaw+cheek vectors from double-warping the same pixel
  float deltaLen = length(delta);
  if (maxAllowedDelta > 0.0 && deltaLen > maxAllowedDelta) {
    delta *= (maxAllowedDelta / deltaLen);
  }

  vec2 warpedIso = iso + delta;
  return clamp(vec2(warpedIso.x / max(u_imageAspect, 0.0001), warpedIso.y), vec2(0.0), vec2(1.0));
}

void main() {
  vec4 original = texture(u_image, v_uv);

  if (u_showOriginal == 1) {
    fragColor = original;
    return;
  }

  if (u_compareMode == 1) {
    float vpX = gl_FragCoord.x / max(u_viewportSize.x, 1.0);
    if (vpX < u_splitX) {
      fragColor = original;
      return;
    }
  }

  // Reshape ALWAYS runs before Color (and future Makeup mask sampling in V0.4)
  vec2 warpedUv = applyReshapeWarp(v_uv);
  vec4 reshaped = texture(u_image, warpedUv);
  vec3 graded = runColorPipeline(reshaped.rgb);
  fragColor = vec4(graded, reshaped.a);
}
