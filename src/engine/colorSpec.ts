import type { ColorState, HslBand } from "../schemas/editState";

/**
 * SINGLE SOURCE OF TRUTH — QA-Retouch Color Pipeline (v1.0)
 *
 * All constants here MUST be mirrored 1:1 in:
 *  - GLSL ES 3.00 (WebGL2 Preview): src/engine/shaders/pass_color.frag
 *  - WGSL (wgpu Full-Res Export, Milestone V0.5)
 *
 * Pipeline order (strictly per SPEC.md §6.2):
 *  1. sRGB -> Linear RGB (IEC 61966-2-1 exact piecewise)
 *  2. White Balance (Temperature & Tint in simplified LMS/Bradford gain space)
 *  3. Exposure (EV stops: color *= exp2(exposure))
 *  4. Highlights & Shadows (luminance smoothstep masks in linear space)
 *  5. Contrast (S-curve around middle gray pivot 0.18 in linear space)
 *  6. Highlight Roll-off / Soft Tone Mapping (luminance-preserving shoulder knee)
 *  7. Clamp [0, 1] & Linear RGB -> sRGB (IEC 61966-2-1 exact piecewise)
 *  8. HSL (8-band angular hue weighting)
 *  9. Curves (Master RGB + R, G, B via 256x1 1D LUT from Monotone Cubic Spline)
 * 10. 3D LUT (.cube trilinear interpolation, blended by intensity)
 */

export const COLOR_CONSTANTS = {
  // Rec.709 / sRGB luminance weights
  LUMA_R: 0.2126,
  LUMA_G: 0.7152,
  LUMA_B: 0.0722,

  // White balance gain scaling (safe for portraits without clipping blues/reds harshly)
  WB_TEMP_STRENGTH: 0.28,
  WB_TINT_STRENGTH: 0.22,

  // Linear space middle-gray pivot for contrast
  CONTRAST_PIVOT_LINEAR: 0.18,
  CONTRAST_STRENGTH: 1.35,

  // Highlights / Shadows smoothstep ranges in linear luminance
  SHADOW_START: 0.0,
  SHADOW_END: 0.45,
  HIGHLIGHT_START: 0.35,
  HIGHLIGHT_END: 1.15,

  // Highlight Roll-off / Soft Tone Mapping (SPEC.md §6.2 step 6)
  // Shoulder knee at linear luminance 0.80 preserves skin highlight texture
  ROLLOFF_KNEE: 0.80,
  ROLLOFF_SOFTNESS_K: 0.38,

  // Curves 1D LUT resolution
  CURVE_LUT_SIZE: 256,

  // Default 3D LUT size when no cube is loaded
  DEFAULT_LUT_SIZE: 2,
} as const;

export const HSL_BANDS = [
  { key: "red", label: "Red", centerDeg: 0, color: "#ef4444" },
  { key: "orange", label: "Orange", centerDeg: 30, color: "#f97316" },
  { key: "yellow", label: "Yellow", centerDeg: 60, color: "#eab308" },
  { key: "green", label: "Green", centerDeg: 120, color: "#22c55e" },
  { key: "aqua", label: "Aqua", centerDeg: 180, color: "#06b6d4" },
  { key: "blue", label: "Blue", centerDeg: 240, color: "#3b82f6" },
  { key: "purple", label: "Purple", centerDeg: 270, color: "#a855f7" },
  { key: "magenta", label: "Magenta", centerDeg: 300, color: "#ec4899" },
] as const;

export type HslBandKey = (typeof HSL_BANDS)[number]["key"];

export const DEFAULT_HSL_BAND: HslBand = { hue: 0, sat: 0, lum: 0 };

export function createDefaultHsl(): ColorState["hsl"] {
  return {
    red: { ...DEFAULT_HSL_BAND },
    orange: { ...DEFAULT_HSL_BAND },
    yellow: { ...DEFAULT_HSL_BAND },
    green: { ...DEFAULT_HSL_BAND },
    aqua: { ...DEFAULT_HSL_BAND },
    blue: { ...DEFAULT_HSL_BAND },
    purple: { ...DEFAULT_HSL_BAND },
    magenta: { ...DEFAULT_HSL_BAND },
  };
}

export function createDefaultCurves(): ColorState["curves"] {
  return {
    master: [
      [0, 0],
      [1, 1],
    ],
    red: [
      [0, 0],
      [1, 1],
    ],
    green: [
      [0, 0],
      [1, 1],
    ],
    blue: [
      [0, 0],
      [1, 1],
    ],
  };
}

export function createDefaultColorState(): ColorState {
  return {
    enabled: true,
    whiteBalance: {
      temperature: 0,
      tint: 0,
    },
    basic: {
      exposure: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
    },
    hsl: createDefaultHsl(),
    curves: createDefaultCurves(),
    lut: {
      enabled: false,
      id: null,
      filePath: null,
      intensity: 0,
    },
  };
}

export function cloneColorState(color: ColorState): ColorState {
  return {
    enabled: color.enabled,
    whiteBalance: { ...color.whiteBalance },
    basic: { ...color.basic },
    hsl: {
      red: { ...color.hsl.red },
      orange: { ...color.hsl.orange },
      yellow: { ...color.hsl.yellow },
      green: { ...color.hsl.green },
      aqua: { ...color.hsl.aqua },
      blue: { ...color.hsl.blue },
      purple: { ...color.hsl.purple },
      magenta: { ...color.hsl.magenta },
    },
    curves: {
      master: color.curves.master.map((p) => [p[0], p[1]]),
      red: color.curves.red.map((p) => [p[0], p[1]]),
      green: color.curves.green.map((p) => [p[0], p[1]]),
      blue: color.curves.blue.map((p) => [p[0], p[1]]),
    },
    lut: { ...color.lut },
  };
}

export interface SyncColorGroups {
  whiteBalance: boolean;
  basic: boolean;
  hsl: boolean;
  curves: boolean;
  lut: boolean;
}

export function applyColorGroups(
  target: ColorState,
  source: ColorState,
  groups: SyncColorGroups
): ColorState {
  const next = cloneColorState(target);
  next.enabled = source.enabled;
  if (groups.whiteBalance) next.whiteBalance = { ...source.whiteBalance };
  if (groups.basic) next.basic = { ...source.basic };
  if (groups.hsl) {
    next.hsl = cloneColorState(source).hsl;
  }
  if (groups.curves) {
    next.curves = cloneColorState(source).curves;
  }
  if (groups.lut) {
    next.lut = { ...source.lut };
  }
  return next;
}
