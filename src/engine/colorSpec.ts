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

export function getHslBandGradients(centerDeg: number): {
  hue: string;
  sat: string;
  lum: string;
} {
  const wrap = (deg: number) => ((deg % 360) + 360) % 360;
  const hNeg = wrap(centerDeg - 45);
  const hMid = wrap(centerDeg);
  const hPos = wrap(centerDeg + 45);
  return {
    hue: `linear-gradient(to right, hsl(${hNeg}, 85%, 52%), hsl(${hMid}, 90%, 52%), hsl(${hPos}, 85%, 52%))`,
    sat: `linear-gradient(to right, hsl(${hMid}, 0%, 52%), hsl(${hMid}, 92%, 52%))`,
    lum: `linear-gradient(to right, hsl(${hMid}, 65%, 14%), hsl(${hMid}, 88%, 50%), hsl(${hMid}, 75%, 88%))`,
  };
}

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

export function createDefaultPresence(): NonNullable<ColorState["presence"]> {
  return {
    vibrance: 0,
    saturation: 0,
    dehaze: 0,
  };
}

export function createDefaultDetail(): NonNullable<ColorState["detail"]> {
  return {
    sharpen: 0,
    clarity: 0,
    noiseReduction: 0,
  };
}

export function createDefaultLens(): NonNullable<ColorState["lens"]> {
  return {
    distortion: 0,
    chromaticAberration: 0,
    vignette: 0,
  };
}

export function createDefaultColorWheel() {
  return { hue: 0, sat: 0, lum: 0 };
}

export function createDefaultColorGrading(): NonNullable<ColorState["colorGrading"]> {
  return {
    shadows: createDefaultColorWheel(),
    midtones: createDefaultColorWheel(),
    highlights: createDefaultColorWheel(),
    blending: 0.5,
    balance: 0,
  };
}

export function cloneColorGrading(
  cg?: ColorState["colorGrading"]
): NonNullable<ColorState["colorGrading"]> {
  const def = createDefaultColorGrading();
  if (!cg) return def;
  return {
    shadows: { ...def.shadows, ...(cg.shadows ?? {}) },
    midtones: { ...def.midtones, ...(cg.midtones ?? {}) },
    highlights: { ...def.highlights, ...(cg.highlights ?? {}) },
    blending: cg.blending ?? def.blending,
    balance: cg.balance ?? def.balance,
  };
}

export function createDefaultEffects(): NonNullable<ColorState["effects"]> {
  return {
    grainAmount: 0,
    grainSize: 0.35,
    grainRoughness: 0.5,
    glow: 0,
    fade: 0,
  };
}

export function createDefaultCalibration(): NonNullable<ColorState["calibration"]> {
  return {
    shadowTint: 0,
    redHue: 0,
    redSat: 0,
    greenHue: 0,
    greenSat: 0,
    blueHue: 0,
    blueSat: 0,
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
      whites: 0,
      blacks: 0,
    },
    presence: createDefaultPresence(),
    detail: createDefaultDetail(),
    lens: createDefaultLens(),
    colorGrading: createDefaultColorGrading(),
    effects: createDefaultEffects(),
    calibration: createDefaultCalibration(),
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
    basic: {
      exposure: color.basic.exposure,
      contrast: color.basic.contrast,
      highlights: color.basic.highlights,
      shadows: color.basic.shadows,
      whites: color.basic.whites ?? 0,
      blacks: color.basic.blacks ?? 0,
    },
    presence: {
      ...createDefaultPresence(),
      ...(color.presence ?? {}),
    },
    detail: {
      ...createDefaultDetail(),
      ...(color.detail ?? {}),
    },
    lens: {
      ...createDefaultLens(),
      ...(color.lens ?? {}),
    },
    colorGrading: cloneColorGrading(color.colorGrading),
    effects: {
      ...createDefaultEffects(),
      ...(color.effects ?? {}),
    },
    calibration: {
      ...createDefaultCalibration(),
      ...(color.calibration ?? {}),
    },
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
  presence: boolean;
  detail: boolean;
  lens: boolean;
  hsl: boolean;
  colorGrading: boolean;
  effects: boolean;
  calibration: boolean;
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
  if (groups.presence) {
    next.presence = {
      ...createDefaultPresence(),
      ...(source.presence ?? {}),
    };
  }
  if (groups.detail) {
    next.detail = {
      ...createDefaultDetail(),
      ...(source.detail ?? {}),
    };
  }
  if (groups.lens) {
    next.lens = {
      ...createDefaultLens(),
      ...(source.lens ?? {}),
    };
  }
  if (groups.hsl) {
    next.hsl = cloneColorState(source).hsl;
  }
  if (groups.colorGrading) {
    next.colorGrading = cloneColorGrading(source.colorGrading);
  }
  if (groups.effects) {
    next.effects = {
      ...createDefaultEffects(),
      ...(source.effects ?? {}),
    };
  }
  if (groups.calibration) {
    next.calibration = {
      ...createDefaultCalibration(),
      ...(source.calibration ?? {}),
    };
  }
  if (groups.curves) {
    next.curves = cloneColorState(source).curves;
  }
  if (groups.lut) {
    next.lut = { ...source.lut };
  }
  return next;
}
