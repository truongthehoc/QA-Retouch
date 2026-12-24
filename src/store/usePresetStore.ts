import { create } from "zustand";
import {
  cloneColorGrading,
  cloneColorState,
  createDefaultCalibration,
  createDefaultColorState,
  createDefaultDetail,
  createDefaultEffects,
  createDefaultLens,
  createDefaultPresence,
  HSL_BANDS,
  type SyncColorGroups,
} from "../engine/colorSpec";
import type { ColorState, ReshapeParams } from "../schemas/editState";

export interface PresetGroupFlags extends SyncColorGroups {
  reshape: boolean;
}

export const DEFAULT_PRESET_GROUPS: PresetGroupFlags = {
  whiteBalance: true,
  basic: true,
  presence: true,
  detail: true,
  lens: false,
  hsl: true,
  colorGrading: true,
  effects: true,
  calibration: false,
  curves: true,
  lut: false,
  reshape: false,
};

export interface PresetItem {
  id: string;
  name: string;
  category: string;
  isBuiltin: boolean;
  createdAt: string;
  swatch: string;
  groups: PresetGroupFlags;
  color: Partial<ColorState>;
  reshape?: Partial<ReshapeParams>;
}

const STORAGE_KEY = "qa-retouch:presets:v1";

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function makeBuiltin(
  id: string,
  name: string,
  category: string,
  swatch: string,
  mutator: (c: ColorState) => void
): PresetItem {
  const c = createDefaultColorState();
  mutator(c);
  return {
    id,
    name,
    category,
    isBuiltin: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    swatch,
    groups: { ...DEFAULT_PRESET_GROUPS },
    color: c,
  };
}

export const BUILTIN_PRESETS: PresetItem[] = [
  makeBuiltin(
    "builtin-portrait-natural",
    "Chân dung tự nhiên",
    "Chân dung",
    "linear-gradient(135deg, #f5d0c5, #d4a373)",
    (c) => {
      c.whiteBalance.temperature = 0.08;
      c.basic.exposure = 0.15;
      c.basic.contrast = 0.06;
      c.basic.highlights = -0.18;
      c.basic.shadows = 0.22;
      c.presence = { ...createDefaultPresence(), vibrance: 0.12, saturation: 0.02, dehaze: 0.03 };
      c.hsl.orange.lum = 0.14;
      c.hsl.orange.sat = -0.06;
    }
  ),
  makeBuiltin(
    "builtin-portrait-korean",
    "Da sáng Hàn Quốc",
    "Chân dung",
    "linear-gradient(135deg, #fde2e4, #e2ece9)",
    (c) => {
      c.whiteBalance.temperature = -0.04;
      c.whiteBalance.tint = 0.05;
      c.basic.exposure = 0.3;
      c.basic.contrast = -0.08;
      c.basic.highlights = -0.12;
      c.basic.shadows = 0.35;
      c.presence = { ...createDefaultPresence(), vibrance: 0.06, saturation: -0.06, dehaze: -0.05 };
      c.hsl.orange.lum = 0.24;
      c.hsl.orange.sat = -0.12;
      c.hsl.red.sat = -0.1;
      c.effects = { ...createDefaultEffects(), fade: 0.08, glow: 0.1 };
    }
  ),
  makeBuiltin(
    "builtin-film-warm",
    "Film Ấm Kodak",
    "Film / Vintage",
    "linear-gradient(135deg, #f4a261, #264653)",
    (c) => {
      c.whiteBalance.temperature = 0.18;
      c.whiteBalance.tint = 0.04;
      c.basic.contrast = 0.12;
      c.basic.highlights = -0.22;
      c.basic.shadows = 0.14;
      c.colorGrading = {
        ...cloneColorGrading(),
        shadows: { hue: 205, sat: 0.16, lum: -0.02 },
        highlights: { hue: 40, sat: 0.18, lum: 0.04 },
        blending: 0.55,
      };
      c.effects = {
        ...createDefaultEffects(),
        grainAmount: 0.2,
        grainSize: 0.35,
        fade: 0.12,
      };
      c.hsl.green.hue = -0.2;
      c.hsl.green.sat = -0.18;
    }
  ),
  makeBuiltin(
    "builtin-vintage-fade",
    "Vintage Fade",
    "Film / Vintage",
    "linear-gradient(135deg, #a89f91, #4a4e69)",
    (c) => {
      c.whiteBalance.temperature = 0.1;
      c.basic.contrast = -0.12;
      c.basic.highlights = -0.28;
      c.basic.shadows = 0.28;
      c.presence = { ...createDefaultPresence(), saturation: -0.18, vibrance: 0.05, dehaze: -0.08 };
      c.effects = { ...createDefaultEffects(), fade: 0.28, grainAmount: 0.25 };
      c.colorGrading = {
        ...cloneColorGrading(),
        midtones: { hue: 38, sat: 0.1, lum: 0 },
        shadows: { hue: 195, sat: 0.12, lum: 0.05 },
      };
    }
  ),
  makeBuiltin(
    "builtin-landscape-crisp",
    "Trong trẻo sắc nét",
    "Phong cảnh",
    "linear-gradient(135deg, #38bdf8, #22c55e)",
    (c) => {
      c.basic.contrast = 0.16;
      c.basic.highlights = -0.24;
      c.basic.shadows = 0.2;
      c.presence = { ...createDefaultPresence(), vibrance: 0.26, saturation: 0.04, dehaze: 0.18 };
      c.detail = { ...createDefaultDetail(), clarity: 0.22, sharpen: 0.28, noiseReduction: 0 };
      c.hsl.blue.lum = -0.14;
      c.hsl.blue.sat = 0.16;
    }
  ),
  makeBuiltin(
    "builtin-golden-hour",
    "Hoàng hôn vàng",
    "Phong cảnh",
    "linear-gradient(135deg, #fb923c, #7c2d12)",
    (c) => {
      c.whiteBalance.temperature = 0.28;
      c.whiteBalance.tint = 0.08;
      c.basic.exposure = 0.1;
      c.basic.contrast = 0.14;
      c.basic.highlights = -0.2;
      c.basic.shadows = 0.15;
      c.presence = { ...createDefaultPresence(), vibrance: 0.22, dehaze: 0.1, saturation: 0.04 };
      c.colorGrading = {
        ...cloneColorGrading(),
        highlights: { hue: 35, sat: 0.25, lum: 0.04 },
        shadows: { hue: 265, sat: 0.12, lum: -0.02 },
      };
    }
  ),
];

function loadCustomPresets(): PresetItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PresetItem =>
        item &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.category === "string"
    );
  } catch {
    return [];
  }
}

function persistCustomPresets(items: PresetItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Blend `targetPreset` onto `base` according to selected groups and `strength` (0..1).
 */
export function applyPresetToColor(
  base: ColorState,
  presetColor: Partial<ColorState>,
  groups: PresetGroupFlags,
  strength: number
): ColorState {
  const t = Math.max(0, Math.min(1, strength));
  const out = cloneColorState(base);

  if (groups.whiteBalance && presetColor.whiteBalance) {
    out.whiteBalance.temperature = lerp(
      base.whiteBalance.temperature,
      presetColor.whiteBalance.temperature,
      t
    );
    out.whiteBalance.tint = lerp(
      base.whiteBalance.tint,
      presetColor.whiteBalance.tint,
      t
    );
  }

  if (groups.basic && presetColor.basic) {
    out.basic.exposure = lerp(base.basic.exposure, presetColor.basic.exposure, t);
    out.basic.contrast = lerp(base.basic.contrast, presetColor.basic.contrast, t);
    out.basic.highlights = lerp(base.basic.highlights, presetColor.basic.highlights, t);
    out.basic.shadows = lerp(base.basic.shadows, presetColor.basic.shadows, t);
    out.basic.whites = lerp(base.basic.whites ?? 0, presetColor.basic.whites ?? 0, t);
    out.basic.blacks = lerp(base.basic.blacks ?? 0, presetColor.basic.blacks ?? 0, t);
  }

  if (groups.presence && presetColor.presence) {
    const bp = { ...createDefaultPresence(), ...(base.presence ?? {}) };
    const pp = { ...createDefaultPresence(), ...presetColor.presence };
    out.presence = {
      vibrance: lerp(bp.vibrance, pp.vibrance, t),
      saturation: lerp(bp.saturation, pp.saturation, t),
      dehaze: lerp(bp.dehaze, pp.dehaze, t),
    };
  }

  if (groups.detail && presetColor.detail) {
    const bd = { ...createDefaultDetail(), ...(base.detail ?? {}) };
    const pd = { ...createDefaultDetail(), ...presetColor.detail };
    out.detail = {
      sharpen: lerp(bd.sharpen, pd.sharpen, t),
      clarity: lerp(bd.clarity, pd.clarity, t),
      noiseReduction: lerp(bd.noiseReduction, pd.noiseReduction, t),
    };
  }

  if (groups.lens && presetColor.lens) {
    const bl = { ...createDefaultLens(), ...(base.lens ?? {}) };
    const pl = { ...createDefaultLens(), ...presetColor.lens };
    out.lens = {
      distortion: lerp(bl.distortion, pl.distortion, t),
      chromaticAberration: lerp(bl.chromaticAberration, pl.chromaticAberration, t),
      vignette: lerp(bl.vignette, pl.vignette, t),
    };
  }

  if (groups.hsl && presetColor.hsl) {
    for (const band of HSL_BANDS) {
      const k = band.key;
      out.hsl[k] = {
        hue: lerp(base.hsl[k].hue, presetColor.hsl[k].hue, t),
        sat: lerp(base.hsl[k].sat, presetColor.hsl[k].sat, t),
        lum: lerp(base.hsl[k].lum, presetColor.hsl[k].lum, t),
      };
    }
  }

  if (groups.colorGrading && presetColor.colorGrading) {
    const bcg = cloneColorGrading(base.colorGrading);
    const pcg = cloneColorGrading(presetColor.colorGrading);
    out.colorGrading = {
      shadows: {
        hue: t >= 0.5 ? pcg.shadows.hue : lerp(bcg.shadows.hue, pcg.shadows.hue, t),
        sat: lerp(bcg.shadows.sat, pcg.shadows.sat, t),
        lum: lerp(bcg.shadows.lum, pcg.shadows.lum, t),
      },
      midtones: {
        hue: t >= 0.5 ? pcg.midtones.hue : lerp(bcg.midtones.hue, pcg.midtones.hue, t),
        sat: lerp(bcg.midtones.sat, pcg.midtones.sat, t),
        lum: lerp(bcg.midtones.lum, pcg.midtones.lum, t),
      },
      highlights: {
        hue: t >= 0.5 ? pcg.highlights.hue : lerp(bcg.highlights.hue, pcg.highlights.hue, t),
        sat: lerp(bcg.highlights.sat, pcg.highlights.sat, t),
        lum: lerp(bcg.highlights.lum, pcg.highlights.lum, t),
      },
      blending: lerp(bcg.blending, pcg.blending, t),
      balance: lerp(bcg.balance, pcg.balance, t),
    };
  }

  if (groups.effects && presetColor.effects) {
    const be = { ...createDefaultEffects(), ...(base.effects ?? {}) };
    const pe = { ...createDefaultEffects(), ...presetColor.effects };
    out.effects = {
      grainAmount: lerp(be.grainAmount, pe.grainAmount, t),
      grainSize: lerp(be.grainSize, pe.grainSize, t),
      grainRoughness: lerp(be.grainRoughness, pe.grainRoughness, t),
      glow: lerp(be.glow, pe.glow, t),
      fade: lerp(be.fade, pe.fade, t),
    };
  }

  if (groups.calibration && presetColor.calibration) {
    const bc = { ...createDefaultCalibration(), ...(base.calibration ?? {}) };
    const pc = { ...createDefaultCalibration(), ...presetColor.calibration };
    out.calibration = {
      shadowTint: lerp(bc.shadowTint, pc.shadowTint, t),
      redHue: lerp(bc.redHue, pc.redHue, t),
      redSat: lerp(bc.redSat, pc.redSat, t),
      greenHue: lerp(bc.greenHue, pc.greenHue, t),
      greenSat: lerp(bc.greenSat, pc.greenSat, t),
      blueHue: lerp(bc.blueHue, pc.blueHue, t),
      blueSat: lerp(bc.blueSat, pc.blueSat, t),
    };
  }

  if (groups.curves && presetColor.curves) {
    // Curves blend cleanly when strength is applied (> 0.5 switches or exact match at 1)
    if (t >= 0.99) {
      out.curves = {
        master: presetColor.curves.master.map((p) => [p[0], p[1]]),
        red: presetColor.curves.red.map((p) => [p[0], p[1]]),
        green: presetColor.curves.green.map((p) => [p[0], p[1]]),
        blue: presetColor.curves.blue.map((p) => [p[0], p[1]]),
      };
    } else if (t > 0) {
      out.curves = {
        master: presetColor.curves.master.map((p) => [p[0], lerp(p[0], p[1], t)]),
        red: presetColor.curves.red.map((p) => [p[0], lerp(p[0], p[1], t)]),
        green: presetColor.curves.green.map((p) => [p[0], lerp(p[0], p[1], t)]),
        blue: presetColor.curves.blue.map((p) => [p[0], lerp(p[0], p[1], t)]),
      };
    }
  }

  if (groups.lut && presetColor.lut) {
    out.lut = {
      ...presetColor.lut,
      intensity: presetColor.lut.intensity * t,
      enabled: Boolean(presetColor.lut.filePath) && presetColor.lut.intensity * t > 0,
    };
  }

  return out;
}

function buildPresetColorSnapshot(
  color: ColorState,
  groups: PresetGroupFlags
): Partial<ColorState> {
  const full = cloneColorState(color);
  const snap: Partial<ColorState> = {};
  if (groups.whiteBalance) snap.whiteBalance = full.whiteBalance;
  if (groups.basic) snap.basic = full.basic;
  if (groups.presence) snap.presence = full.presence;
  if (groups.detail) snap.detail = full.detail;
  if (groups.lens) snap.lens = full.lens;
  if (groups.hsl) snap.hsl = full.hsl;
  if (groups.colorGrading) snap.colorGrading = full.colorGrading;
  if (groups.effects) snap.effects = full.effects;
  if (groups.calibration) snap.calibration = full.calibration;
  if (groups.curves) snap.curves = full.curves;
  if (groups.lut) snap.lut = full.lut;
  return snap;
}

interface PresetStore {
  customPresets: PresetItem[];
  activePresetId: string | null;
  presetStrength: number;
  setActivePresetId: (id: string | null) => void;
  setPresetStrength: (val: number) => void;
  savePreset: (payload: {
    name: string;
    category: string;
    groups: PresetGroupFlags;
    color: ColorState;
    reshape?: ReshapeParams;
  }) => PresetItem;
  overwritePreset: (
    id: string,
    color: ColorState,
    reshape?: ReshapeParams
  ) => void;
  renamePreset: (id: string, name: string) => void;
  deletePreset: (id: string) => void;
  importPresetsJson: (raw: string) => number;
  exportPresetsJson: () => string;
}

export const usePresetStore = create<PresetStore>((set, get) => ({
  customPresets: typeof window !== "undefined" ? loadCustomPresets() : [],
  activePresetId: null,
  presetStrength: 1,

  setActivePresetId: (id) => set({ activePresetId: id }),
  setPresetStrength: (val) =>
    set({ presetStrength: Math.max(0, Math.min(1, val)) }),

  savePreset: ({ name, category, groups, color, reshape }) => {
    const cleanName = name.trim() || "Preset mới";
    const cleanCat = category.trim() || "Của tôi";
    const temp = color.whiteBalance.temperature;
    const swatch =
      temp > 0.1
        ? "linear-gradient(135deg, #f59e0b, #78350f)"
        : temp < -0.1
        ? "linear-gradient(135deg, #38bdf8, #1e3a8a)"
        : "linear-gradient(135deg, #64748b, #1e293b)";

    const item: PresetItem = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      category: cleanCat,
      isBuiltin: false,
      createdAt: new Date().toISOString(),
      swatch,
      groups: { ...groups },
      color: buildPresetColorSnapshot(color, groups),
      reshape: groups.reshape && reshape ? { ...reshape } : undefined,
    };

    const next = [item, ...get().customPresets];
    persistCustomPresets(next);
    set({ customPresets: next, activePresetId: item.id, presetStrength: 1 });
    return item;
  },

  overwritePreset: (id, color, reshape) => {
    const next = get().customPresets.map((p) => {
      if (p.id !== id) return p;
      return {
        ...p,
        color: buildPresetColorSnapshot(color, p.groups),
        reshape: p.groups.reshape && reshape ? { ...reshape } : p.reshape,
      };
    });
    persistCustomPresets(next);
    set({ customPresets: next });
  },

  renamePreset: (id, name) => {
    const clean = name.trim();
    if (!clean) return;
    const next = get().customPresets.map((p) =>
      p.id === id ? { ...p, name: clean } : p
    );
    persistCustomPresets(next);
    set({ customPresets: next });
  },

  deletePreset: (id) => {
    const next = get().customPresets.filter((p) => p.id !== id);
    persistCustomPresets(next);
    set((s) => ({
      customPresets: next,
      activePresetId: s.activePresetId === id ? null : s.activePresetId,
    }));
  },

  importPresetsJson: (raw) => {
    const parsed = JSON.parse(raw);
    const list: PresetItem[] = Array.isArray(parsed) ? parsed : [parsed];
    const valid = list
      .filter((p) => p && typeof p.name === "string" && p.color)
      .map((p) => ({
        ...p,
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isBuiltin: false,
        category: p.category || "Của tôi",
        swatch: p.swatch || "linear-gradient(135deg, #38bdf8, #334155)",
        groups: { ...DEFAULT_PRESET_GROUPS, ...(p.groups ?? {}) },
        createdAt: new Date().toISOString(),
      }));
    if (valid.length === 0) return 0;
    const next = [...valid, ...get().customPresets];
    persistCustomPresets(next);
    set({ customPresets: next });
    return valid.length;
  },

  exportPresetsJson: () => {
    return JSON.stringify(get().customPresets, null, 2);
  },
}));
