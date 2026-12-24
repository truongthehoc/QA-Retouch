import {
  createDefaultDetail,
  createDefaultPresence,
} from "./colorSpec";
import type { HistogramData } from "./WebGLPipeline";
import type { ColorState } from "../schemas/editState";

export interface EditSuggestion {
  id: string;
  label: string;
  actionText: string;
  severity: "warn" | "info";
  apply: (color: ColorState) => void;
}

function percentileFromBins(bins: Uint32Array, total: number, pct: number): number {
  const target = total * pct;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += bins[i];
    if (acc >= target) return i;
  }
  return 255;
}

function midtoneMean(bins: Uint32Array, lo = 36, hi = 224): number {
  let sum = 0;
  let count = 0;
  for (let i = lo; i <= hi; i++) {
    sum += bins[i] * i;
    count += bins[i];
  }
  return count > 0 ? sum / count : 128;
}

function fractionInRange(bins: Uint32Array, total: number, lo: number, hi: number): number {
  if (total <= 0) return 0;
  let count = 0;
  for (let i = lo; i <= hi; i++) count += bins[i];
  return (count / total) * 100;
}

function roundStep(val: number, step: number): number {
  return Math.round(val / step) * step;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Analyzes an image's RGB + luminance histogram locally (<1ms, 100% offline)
 * and produces actionable one-click edit suggestions.
 */
export function analyzeImageHistogram(hist: HistogramData | null): EditSuggestion[] {
  if (!hist || hist.totalPixels <= 0) return [];

  const suggestions: EditSuggestion[] = [];
  const total = hist.totalPixels;
  const meanL = hist.meanLuma;
  const p05 = percentileFromBins(hist.luma, total, 0.05);
  const p95 = percentileFromBins(hist.luma, total, 0.95);
  const spread = p95 - p05;
  const darkPct = fractionInRange(hist.luma, total, 0, 38);
  const brightPct = fractionInRange(hist.luma, total, 232, 255);

  // 1. Exposure check
  if (meanL < 104) {
    const ev = clamp(roundStep(((124 - meanL) / 95) * 1.1, 0.05), 0.15, 1.15);
    suggestions.push({
      id: "exposure-up",
      label: "Ảnh hơi thiếu sáng",
      actionText: `Exposure +${ev.toFixed(2)} EV`,
      severity: meanL < 82 ? "warn" : "info",
      apply: (c) => {
        c.basic.exposure = clamp(ev, -3, 3);
      },
    });
  } else if (meanL > 168) {
    const ev = -clamp(roundStep(((meanL - 142) / 95) * 0.95, 0.05), 0.15, 1.0);
    suggestions.push({
      id: "exposure-down",
      label: "Ảnh hơi dư sáng",
      actionText: `Exposure ${ev.toFixed(2)} EV`,
      severity: meanL > 192 ? "warn" : "info",
      apply: (c) => {
        c.basic.exposure = clamp(ev, -3, 3);
      },
    });
  }

  // 2. Highlight clipping recovery
  if (hist.highlightClipPct > 0.5 || brightPct > 12) {
    const amt = -clamp(roundStep(0.24 + hist.highlightClipPct * 0.08 + brightPct * 0.008, 0.05), 0.25, 0.65);
    suggestions.push({
      id: "highlights-recover",
      label:
        hist.highlightClipPct > 1.5
          ? `Cháy vùng sáng (${hist.highlightClipPct.toFixed(1)}%)`
          : "Vùng sáng khá gắt",
      actionText: `Highlights ${Math.round(amt * 100)}`,
      severity: hist.highlightClipPct > 1.5 ? "warn" : "info",
      apply: (c) => {
        c.basic.highlights = amt;
      },
    });
  }

  // 3. Shadow lift
  if (hist.shadowClipPct > 0.8 || darkPct > 18) {
    const amt = clamp(roundStep(0.22 + hist.shadowClipPct * 0.07 + darkPct * 0.006, 0.05), 0.2, 0.55);
    suggestions.push({
      id: "shadows-lift",
      label:
        hist.shadowClipPct > 2.0
          ? `Bết vùng tối (${hist.shadowClipPct.toFixed(1)}%)`
          : "Vùng tối hơi sâu",
      actionText: `Shadows +${Math.round(amt * 100)}`,
      severity: hist.shadowClipPct > 2.0 ? "warn" : "info",
      apply: (c) => {
        c.basic.shadows = amt;
      },
    });
  }

  // 4. Contrast / Clarity / Dehaze check
  if (spread < 142) {
    const contrast = clamp(roundStep((165 - spread) / 170, 0.05), 0.15, 0.35);
    const clarity = 0.15;
    const dehaze = spread < 115 ? 0.15 : 0.08;
    suggestions.push({
      id: "contrast-boost",
      label: "Ảnh phẳng, ít tương phản",
      actionText: `Contrast +${Math.round(contrast * 100)}`,
      severity: "info",
      apply: (c) => {
        c.basic.contrast = contrast;
        c.detail = {
          ...createDefaultDetail(),
          ...(c.detail ?? {}),
          clarity,
        };
        c.presence = {
          ...createDefaultPresence(),
          ...(c.presence ?? {}),
          dehaze,
        };
      },
    });
  } else if (spread > 240 && (hist.shadowClipPct > 1.2 || hist.highlightClipPct > 1.2)) {
    suggestions.push({
      id: "contrast-soften",
      label: "Tương phản hơi gắt",
      actionText: "Contrast -12",
      severity: "info",
      apply: (c) => {
        c.basic.contrast = -0.12;
      },
    });
  }

  // 5. White Balance (midtone gray-world estimate)
  const mR = midtoneMean(hist.red);
  const mG = midtoneMean(hist.green);
  const mB = midtoneMean(hist.blue);
  const rbDiff = mR - mB;
  const gDiff = mG - (mR + mB) * 0.5;

  if (Math.abs(rbDiff) > 13) {
    // Cool cast -> warm up; strong warm cast -> gently neutralize
    const temp = clamp(roundStep((-rbDiff / 120) * 0.65, 0.02), -0.32, 0.32);
    if (Math.abs(temp) >= 0.08) {
      suggestions.push({
        id: rbDiff < 0 ? "wb-warm" : "wb-cool",
        label: rbDiff < 0 ? "Ảnh hơi ám xanh lạnh" : "Ảnh hơi ám vàng ấm",
        actionText: `Temp ${temp > 0 ? "+" : ""}${Math.round(temp * 100)}`,
        severity: Math.abs(rbDiff) > 26 ? "warn" : "info",
        apply: (c) => {
          c.whiteBalance.temperature = temp;
        },
      });
    }
  }

  if (Math.abs(gDiff) > 10) {
    const tint = clamp(roundStep((gDiff / 90) * 0.55, 0.02), -0.25, 0.25);
    if (Math.abs(tint) >= 0.06) {
      suggestions.push({
        id: "wb-tint",
        label: gDiff > 0 ? "Ảnh hơi ám xanh lá" : "Ảnh hơi ám hồng tím",
        actionText: `Tint ${tint > 0 ? "+" : ""}${Math.round(tint * 100)}`,
        severity: "info",
        apply: (c) => {
          c.whiteBalance.tint = tint;
        },
      });
    }
  }

  // 6. Gentle Vibrance & Sharpen polish if image looks muted
  const channelSpread = Math.max(mR, mG, mB) - Math.min(mR, mG, mB);
  if (channelSpread < 16) {
    suggestions.push({
      id: "vibrance-boost",
      label: "Màu sắc hơi dịu / nhạt",
      actionText: "Vibrance +22",
      severity: "info",
      apply: (c) => {
        c.presence = {
          ...createDefaultPresence(),
          ...(c.presence ?? {}),
          vibrance: 0.22,
        };
      },
    });
  }

  // If photo is already very balanced, offer a subtle one-click studio polish
  if (suggestions.length === 0) {
    suggestions.push({
      id: "studio-polish",
      label: "Ảnh cân bằng tốt — gợi ý hoàn thiện nhẹ",
      actionText: "Vibrance +12 • Sharpen +18",
      severity: "info",
      apply: (c) => {
        c.presence = {
          ...createDefaultPresence(),
          ...(c.presence ?? {}),
          vibrance: 0.12,
        };
        c.detail = {
          ...createDefaultDetail(),
          ...(c.detail ?? {}),
          clarity: 0.08,
          sharpen: 0.18,
        };
      },
    });
  }

  return suggestions;
}
