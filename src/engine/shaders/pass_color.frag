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
uniform float u_whites;           // [-1, 1]
uniform float u_blacks;           // [-1, 1]

// 8 HSL bands: [red, orange, yellow, green, aqua, blue, purple, magenta]
// each vec3 = (deltaHue [-1..1], deltaSat [-1..1], deltaLum [-1..1])
uniform vec3 u_hsl[8];

// 3D LUT controls
uniform int u_lutEnabled;
uniform float u_lutIntensity;     // [0, 1]
uniform float u_lutSize;          // e.g. 33.0
uniform vec3 u_lutDomainMin;
uniform vec3 u_lutDomainMax;

// Presence (Màu sắc bổ sung)
uniform float u_vibrance;         // [-1, 1]
uniform float u_saturation;       // [-1, 1]
uniform float u_dehaze;           // [-1, 1]

// Detail (Chi tiết)
uniform float u_sharpen;          // [0, 1]
uniform float u_clarity;          // [-1, 1]
uniform float u_noiseReduction;   // [0, 1]

// Lens Corrections (Ống kính / Độ méo len)
uniform float u_lensDistortion;      // [-1, 1]
uniform float u_chromaticAberration; // [-1, 1]
uniform float u_vignette;            // [-1, 1]

// 3-Way Color Grading (Shadows / Midtones / Highlights)
uniform vec3 u_cgShadows;            // (hueDeg 0..360, sat 0..1, lum -1..1)
uniform vec3 u_cgMidtones;
uniform vec3 u_cgHighlights;
uniform float u_cgBlending;          // [0, 1]
uniform float u_cgBalance;           // [-1, 1]

// Effects (Hiệu ứng: Film Grain, Orton Glow, Fade)
uniform float u_fxGrainAmount;       // [0, 1]
uniform float u_fxGrainSize;         // [0, 1]
uniform float u_fxGrainRoughness;    // [0, 1]
uniform float u_fxGlow;              // [0, 1]
uniform float u_fxFade;              // [0, 1]

// Calibration (Cân chỉnh kênh RGB Primary)
uniform float u_calShadowTint;       // [-1, 1]
uniform vec2 u_calRed;               // (hue, sat)
uniform vec2 u_calGreen;             // (hue, sat)
uniform vec2 u_calBlue;              // (hue, sat)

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

// 4.5. Whites & Blacks point adjustments (linear space, Camera Raw style)
vec3 applyWhitesBlacks(vec3 linearRgb, float whites, float blacks) {
  if (abs(whites) < 0.0001 && abs(blacks) < 0.0001) return linearRgb;
  float luma = dot(linearRgb, LUMA_WEIGHTS);
  // Whites targets the upper tonal range cleanly without shifting deep shadows
  float whiteMask = smoothstep(0.45, 1.0, luma);
  // Blacks targets the lowest tonal range cleanly without washing out midtones
  float blackMask = 1.0 - smoothstep(0.0, 0.25, luma);

  vec3 outColor = linearRgb;
  if (abs(whites) >= 0.0001) {
    outColor *= exp2(whites * 0.75 * whiteMask);
    outColor += vec3(whites * 0.08 * whiteMask);
  }
  if (abs(blacks) >= 0.0001) {
    outColor += vec3(blacks * 0.09 * blackMask);
  }
  return max(outColor, vec3(0.0));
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

// 7.5. Dehaze (contrast + black-point + subtle saturation push)
vec3 applyDehaze(vec3 linearRgb, float dehaze) {
  if (abs(dehaze) < 0.0005) return linearRgb;
  float lift = dehaze * 0.045;
  vec3 shifted = max(linearRgb - vec3(lift), vec3(0.0));
  float scale = 1.0 / max(1.0 - lift * 0.85, 0.25);
  vec3 contrasted = applyContrast(shifted * scale, dehaze * 0.35);
  float luma = dot(contrasted, LUMA_WEIGHTS);
  return max(mix(vec3(luma), contrasted, 1.0 + dehaze * 0.18), vec3(0.0));
}

// 7.6. Skin-safe Vibrance & Global Saturation (sRGB space)
vec3 applyVibranceSaturation(vec3 srgb, float vibrance, float saturation) {
  if (abs(vibrance) < 0.0005 && abs(saturation) < 0.0005) return srgb;
  float maxC = max(srgb.r, max(srgb.g, srgb.b));
  float minC = min(srgb.r, min(srgb.g, srgb.b));
  float sat = maxC - minC;
  float luma = dot(srgb, LUMA_WEIGHTS);

  // Vibrance boosts muted colors more and gently shields warm skin tones
  float skinMask = smoothstep(0.02, 0.22, srgb.r - srgb.b) * smoothstep(0.0, 0.15, srgb.r - srgb.g);
  float vibWeight = (1.0 - sat) * mix(1.0, 0.55, skinMask);
  float amount = 1.0 + saturation + vibrance * vibWeight * 0.85;
  return clamp(mix(vec3(luma), srgb, max(amount, 0.0)), 0.0, 1.0);
}

// 11. Smooth radial lens vignette
vec3 applyVignette(vec3 srgb, vec2 uv, float vignette) {
  if (abs(vignette) < 0.0005) return srgb;
  vec2 d = (uv - vec2(0.5)) * vec2(u_imageAspect, 1.0);
  float normDist = length(d) / max(length(vec2(0.5 * u_imageAspect, 0.5)), 0.001);
  float mask = smoothstep(0.42, 1.15, normDist);
  float gain = exp2(vignette * 1.15 * mask);
  return clamp(srgb * gain, 0.0, 1.0);
}

// Lens radial distortion (barrel/pincushion) in aspect-corrected normalized coords
vec2 applyLensDistortion(vec2 uv, float k, out bool outOfBounds) {
  outOfBounds = false;
  if (abs(k) < 0.0005) return uv;
  vec2 centered = (uv - vec2(0.5)) * vec2(u_imageAspect, 1.0);
  float r2 = dot(centered, centered);
  float strength = k * 0.38;
  // Subtle auto-zoom when correcting pincushion/barrel so edges fill nicely
  float zoomComp = strength < 0.0 ? (1.0 + strength * 0.42) : 1.0 / (1.0 + strength * 0.15);
  float factor = (1.0 + strength * r2 + strength * 0.35 * r2 * r2) * zoomComp;
  vec2 distorted = (centered * factor) / vec2(u_imageAspect, 1.0) + vec2(0.5);
  if (distorted.x < 0.0 || distorted.x > 1.0 || distorted.y < 0.0 || distorted.y > 1.0) {
    outOfBounds = true;
  }
  return clamp(distorted, vec2(0.0), vec2(1.0));
}

// Sample RGB with optional radial chromatic aberration correction
vec4 sampleWithCa(vec2 uv) {
  vec4 center = texture(u_image, uv);
  if (abs(u_chromaticAberration) < 0.0005) {
    return center;
  }
  vec2 offset = (uv - vec2(0.5));
  float r2 = dot(offset, offset);
  vec2 shift = offset * (u_chromaticAberration * 0.012 * (0.4 + r2 * 2.2));
  float r = texture(u_image, clamp(uv + shift, vec2(0.0), vec2(1.0))).r;
  float b = texture(u_image, clamp(uv - shift, vec2(0.0), vec2(1.0))).b;
  return vec4(r, center.g, b, center.a);
}

// Detail stage: edge-preserving Noise Reduction, midtone Clarity, thresholded Sharpen
vec3 applyDetail(vec2 uv, vec3 baseRgb) {
  bool doNr = u_noiseReduction > 0.001;
  bool doSharpen = u_sharpen > 0.001;
  bool doClarity = abs(u_clarity) > 0.001;
  if (!doNr && !doSharpen && !doClarity) {
    return baseRgb;
  }

  vec2 texel = vec2(1.0) / vec2(textureSize(u_image, 0));
  vec3 result = baseRgb;

  // Fast edge-preserving bilateral-style 3x3 smoothing
  if (doNr) {
    vec3 sum = result * 2.0;
    float wSum = 2.0;
    float sigma = mix(0.04, 0.22, u_noiseReduction);
    float invTwoSigma2 = 1.0 / (2.0 * sigma * sigma);
    vec2 offs[4] = vec2[4](
      vec2(texel.x, 0.0),
      vec2(-texel.x, 0.0),
      vec2(0.0, texel.y),
      vec2(0.0, -texel.y)
    );
    for (int i = 0; i < 4; i++) {
      vec3 s = sampleWithCa(clamp(uv + offs[i] * 1.25, vec2(0.0), vec2(1.0))).rgb;
      float diff = dot(s - result, LUMA_WEIGHTS);
      float w = exp(-(diff * diff) * invTwoSigma2);
      sum += s * w;
      wSum += w;
    }
    vec3 smoothed = sum / wSum;
    result = mix(result, smoothed, u_noiseReduction * 0.85);
  }

  // Midtone-weighted local micro-contrast (Clarity)
  if (doClarity) {
    vec2 rad = texel * 3.8;
    vec3 blurWide = (
      sampleWithCa(clamp(uv + vec2(rad.x, rad.y), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(-rad.x, rad.y), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(rad.x, -rad.y), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(-rad.x, -rad.y), vec2(0.0), vec2(1.0))).rgb
    ) * 0.25;
    float luma = dot(result, LUMA_WEIGHTS);
    float midMask = 1.0 - pow(abs(luma - 0.5) * 2.0, 2.0);
    result = clamp(result + (result - blurWide) * (u_clarity * 0.95 * mix(0.35, 1.0, midMask)), 0.0, 1.0);
  }

  // Thresholded unsharp mask (Sharpen)
  if (doSharpen) {
    vec2 sRad = texel * 1.2;
    vec3 blurTight = (
      sampleWithCa(clamp(uv + vec2(sRad.x, 0.0), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(-sRad.x, 0.0), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(0.0, sRad.y), vec2(0.0), vec2(1.0))).rgb +
      sampleWithCa(clamp(uv + vec2(0.0, -sRad.y), vec2(0.0), vec2(1.0))).rgb
    ) * 0.25;
    vec3 highPass = result - blurTight;
    float edgeMag = length(highPass);
    float edgeGate = smoothstep(0.008, 0.055, edgeMag);
    result = clamp(result + highPass * (u_sharpen * 1.65 * edgeGate), 0.0, 1.0);
  }

  return result;
}

// 8.5. 3-Way Color Grading (Shadows / Midtones / Highlights)
vec3 wheelTintOffset(vec3 wheel) {
  if (wheel.y <= 0.0005) return vec3(0.0);
  vec3 tintRgb = hslToRgb(vec3(mod(wheel.x / 360.0, 1.0), 1.0, 0.5));
  float tintLuma = dot(tintRgb, LUMA_WEIGHTS);
  // Zero-luminance chrominance shift preserves natural brightness balance
  return (tintRgb - vec3(tintLuma)) * (wheel.y * 0.42);
}

vec3 applyColorGrading(vec3 srgb) {
  bool hasTint = u_cgShadows.y > 0.0005 || u_cgMidtones.y > 0.0005 || u_cgHighlights.y > 0.0005;
  bool hasLum = abs(u_cgShadows.z) > 0.0005 || abs(u_cgMidtones.z) > 0.0005 || abs(u_cgHighlights.z) > 0.0005;
  if (!hasTint && !hasLum) return srgb;

  float luma = dot(srgb, LUMA_WEIGHTS);
  float pivot = clamp(0.5 - u_cgBalance * 0.25, 0.2, 0.8);
  float feather = mix(0.14, 0.48, clamp(u_cgBlending, 0.0, 1.0));

  float shadowW = 1.0 - smoothstep(max(0.0, pivot - feather), min(1.0, pivot + feather * 0.35), luma);
  float highlightW = smoothstep(max(0.0, pivot - feather * 0.35), min(1.0, pivot + feather), luma);
  float midtoneW = clamp(1.0 - abs(luma - pivot) / max(feather * 1.45, 0.12), 0.0, 1.0);
  midtoneW = midtoneW * midtoneW * (3.0 - 2.0 * midtoneW);

  vec3 sTint = wheelTintOffset(u_cgShadows);
  vec3 mTint = wheelTintOffset(u_cgMidtones);
  vec3 hTint = wheelTintOffset(u_cgHighlights);

  // Softly taper tint at pure black/white so extremes remain clean
  float chromaGuard = smoothstep(0.0, 0.08, luma) * (1.0 - smoothstep(0.92, 1.0, luma));
  vec3 tintDelta = (sTint * shadowW + mTint * midtoneW + hTint * highlightW) * mix(0.25, 1.0, chromaGuard);

  float lumDelta = (
    u_cgShadows.z * shadowW +
    u_cgMidtones.z * midtoneW +
    u_cgHighlights.z * highlightW
  ) * 0.22;

  return clamp(srgb + tintDelta + vec3(lumDelta), 0.0, 1.0);
}

// 1.5. Camera Calibration (Shadows Tint + 3x3 RGB Primary Hue/Sat in linear space)
vec3 applyCalibration(vec3 linearRgb) {
  bool anyActive = abs(u_calShadowTint) > 0.0005 ||
    abs(u_calRed.x) > 0.0005 || abs(u_calRed.y) > 0.0005 ||
    abs(u_calGreen.x) > 0.0005 || abs(u_calGreen.y) > 0.0005 ||
    abs(u_calBlue.x) > 0.0005 || abs(u_calBlue.y) > 0.0005;
  if (!anyActive) return linearRgb;

  vec3 c = max(linearRgb, vec3(0.0));

  // Shadows green <-> magenta tint
  if (abs(u_calShadowTint) > 0.0005) {
    float luma = dot(c, LUMA_WEIGHTS);
    float sMask = 1.0 - smoothstep(0.0, 0.36, luma);
    float shift = u_calShadowTint * 0.14 * sMask;
    c.r += shift * 0.55;
    c.g -= shift;
    c.b += shift * 0.55;
    c = max(c, vec3(0.0));
  }

  // Subtle primary hue rotation preserving neutral gray (rows sum to 1.0)
  float rH = u_calRed.x * 0.24;
  float gH = u_calGreen.x * 0.24;
  float bH = u_calBlue.x * 0.24;

  vec3 rVec = vec3(1.0 - abs(rH), max(rH, 0.0), max(-rH, 0.0));
  vec3 gVec = vec3(max(-gH, 0.0), 1.0 - abs(gH), max(gH, 0.0));
  vec3 bVec = vec3(max(bH, 0.0), max(-bH, 0.0), 1.0 - abs(bH));

  vec3 rotated = rVec * c.r + gVec * c.g + bVec * c.b;
  float rotLuma = dot(rotated, LUMA_WEIGHTS);
  // Per-primary saturation weighting based on dominant channel
  float sumC = max(c.r + c.g + c.b, 1e-4);
  float satBoost = (
    c.r * u_calRed.y +
    c.g * u_calGreen.y +
    c.b * u_calBlue.y
  ) / sumC;
  vec3 calibrated = mix(vec3(rotLuma), rotated, max(1.0 + satBoost * 0.65, 0.0));
  return max(calibrated, vec3(0.0));
}

// Fast deterministic hash for procedural film grain
float grainHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// 12. Effects: Orton Glow, Matte Fade, and Film Grain
vec3 applyEffects(vec3 srgb, vec2 uv) {
  vec3 c = srgb;

  // Soft highlight Orton glow
  if (u_fxGlow > 0.001) {
    vec2 texel = vec2(1.0) / vec2(textureSize(u_image, 0));
    vec2 rad = texel * (4.5 + u_fxGlow * 6.5);
    vec3 bloom = (
      texture(u_image, clamp(uv + vec2(rad.x, 0.0), vec2(0.0), vec2(1.0))).rgb +
      texture(u_image, clamp(uv + vec2(-rad.x, 0.0), vec2(0.0), vec2(1.0))).rgb +
      texture(u_image, clamp(uv + vec2(0.0, rad.y), vec2(0.0), vec2(1.0))).rgb +
      texture(u_image, clamp(uv + vec2(0.0, -rad.y), vec2(0.0), vec2(1.0))).rgb
    ) * 0.25;
    float bLuma = dot(bloom, LUMA_WEIGHTS);
    float brightMask = smoothstep(0.35, 0.95, bLuma);
    vec3 screened = 1.0 - (1.0 - c) * (1.0 - bloom * brightMask * 0.65);
    c = mix(c, screened, u_fxGlow * 0.65);
  }

  // Vintage matte film fade (lift black point gently)
  if (u_fxFade > 0.001) {
    float lift = u_fxFade * 0.15;
    float slope = 1.0 - u_fxFade * 0.18;
    c = clamp(c * slope + vec3(lift), 0.0, 1.0);
  }

  // Procedural silver-halide monochromatic film grain
  if (u_fxGrainAmount > 0.001) {
    vec2 imgSize = vec2(textureSize(u_image, 0));
    float cellScale = mix(0.95, 3.8, clamp(u_fxGrainSize, 0.0, 1.0));
    vec2 grainCoord = floor((uv * imgSize) / cellScale);
    float fine = grainHash(grainCoord) - 0.5;
    float coarse = grainHash(floor(grainCoord * 0.5) + 17.3) - 0.5;
    float n = mix(fine, (fine + coarse) * 0.65, clamp(u_fxGrainRoughness, 0.0, 1.0));
    float luma = dot(c, LUMA_WEIGHTS);
    // Authentic film grain is slightly stronger in midtones/shadows than pure white
    float weight = mix(0.35, 1.0, 1.0 - abs(luma - 0.42) * 1.15);
    c = clamp(c + vec3(n * u_fxGrainAmount * 0.22 * weight), 0.0, 1.0);
  }

  return c;
}

vec3 runColorPipeline(vec3 originalSrgb, vec2 vignetteUv) {
  if (u_colorEnabled == 0) {
    return originalSrgb;
  }

  // Step 1: sRGB -> Linear RGB
  vec3 linear = srgbToLinear(originalSrgb);

  // Step 1.5: Camera Calibration (Linear space)
  linear = applyCalibration(linear);

  // Step 2: White Balance
  linear = applyWhiteBalance(linear, u_temperature, u_tint);

  // Step 3: Exposure (EV)
  linear *= exp2(u_exposure);

  // Step 4: Highlights & Shadows
  linear = applyHighlightsShadows(linear, u_highlights, u_shadows);

  // Step 4.5: Whites & Blacks
  linear = applyWhitesBlacks(linear, u_whites, u_blacks);

  // Step 5: Contrast
  linear = applyContrast(linear, u_contrast);

  // Step 5.5: Dehaze
  linear = applyDehaze(linear, u_dehaze);

  // Step 6: Highlight Roll-off / Soft Tone Mapping (Linear space)
  linear = applyHighlightRolloff(linear);

  // Step 7: Clamp [0, 1] & Linear -> sRGB
  vec3 srgb = linearToSrgb(clamp(linear, 0.0, 1.0));

  // Step 7.5: Vibrance & Global Saturation
  srgb = applyVibranceSaturation(srgb, u_vibrance, u_saturation);

  // Step 8: HSL (8 bands)
  srgb = applyHslBands(srgb);

  // Step 8.5: 3-Way Color Grading
  srgb = applyColorGrading(srgb);

  // Step 9: Curves (1D LUT 256x1)
  srgb = applyCurves(srgb);

  // Step 10: 3D LUT (.cube trilinear)
  srgb = applyLut3D(srgb);

  // Step 11: Radial Lens Vignette
  srgb = applyVignette(srgb, vignetteUv, u_vignette);

  // Step 12: Effects (Orton Glow, Matte Fade, Film Grain)
  srgb = applyEffects(srgb, vignetteUv);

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

  // Apply Lens Distortion first (physical optics), then Reshape warp
  bool lensOob = false;
  vec2 lensUv = (u_colorEnabled == 1)
    ? applyLensDistortion(v_uv, u_lensDistortion, lensOob)
    : v_uv;
  if (lensOob) {
    fragColor = vec4(0.04, 0.04, 0.05, 1.0);
    return;
  }

  vec2 warpedUv = applyReshapeWarp(lensUv);
  vec4 sampled = (u_colorEnabled == 1) ? sampleWithCa(warpedUv) : texture(u_image, warpedUv);
  vec3 detailed = (u_colorEnabled == 1) ? applyDetail(warpedUv, sampled.rgb) : sampled.rgb;
  vec3 graded = runColorPipeline(detailed, v_uv);
  fragColor = vec4(graded, sampled.a);
}
