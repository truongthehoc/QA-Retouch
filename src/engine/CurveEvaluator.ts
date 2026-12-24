import { COLOR_CONSTANTS } from "./colorSpec";
import type { ColorState } from "../schemas/editState";

export type CurvePoint = [number, number];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Fritsch-Carlson Monotone Cubic Spline evaluator.
 * Guarantees no overshoot/ringing between control points.
 */
export function evaluateCurveLut(points: CurvePoint[], size: number = COLOR_CONSTANTS.CURVE_LUT_SIZE): Float32Array {
  const out = new Float32Array(size);
  const sorted = [...points]
    .map(([x, y]): CurvePoint => [clamp01(x), clamp01(y)])
    .sort((a, b) => a[0] - b[0]);

  // Deduplicate identical x values keeping the last
  const pts: CurvePoint[] = [];
  for (const p of sorted) {
    if (pts.length > 0 && Math.abs(pts[pts.length - 1][0] - p[0]) < 1e-5) {
      pts[pts.length - 1] = p;
    } else {
      pts.push(p);
    }
  }

  if (pts.length === 0) {
    for (let i = 0; i < size; i++) out[i] = i / (size - 1);
    return out;
  }
  if (pts.length === 1) {
    out.fill(pts[0][1]);
    return out;
  }

  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);

  if (n === 2) {
    for (let i = 0; i < size; i++) {
      const x = i / (size - 1);
      if (x <= xs[0]) out[i] = ys[0];
      else if (x >= xs[1]) out[i] = ys[1];
      else {
        const t = (x - xs[0]) / Math.max(xs[1] - xs[0], 1e-6);
        out[i] = clamp01(ys[0] + t * (ys[1] - ys[0]));
      }
    }
    return out;
  }

  // Secant slopes
  const d = new Array<number>(n - 1);
  const h = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = xs[i + 1] - xs[i];
    d[i] = (ys[i + 1] - ys[i]) / Math.max(h[i], 1e-6);
  }

  // Initial tangents
  const m = new Array<number>(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (d[i - 1] + d[i]) * 0.5;
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-8) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const alpha = m[i] / d[i];
      const beta = m[i + 1] / d[i];
      const s = alpha * alpha + beta * beta;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        m[i] = tau * alpha * d[i];
        m[i + 1] = tau * beta * d[i];
      }
    }
  }

  // Sample Hermite basis
  let seg = 0;
  for (let i = 0; i < size; i++) {
    const x = i / (size - 1);
    if (x <= xs[0]) {
      out[i] = ys[0];
      continue;
    }
    if (x >= xs[n - 1]) {
      out[i] = ys[n - 1];
      continue;
    }
    while (seg < n - 2 && x > xs[seg + 1]) {
      seg++;
    }
    const dx = Math.max(h[seg], 1e-6);
    const t = (x - xs[seg]) / dx;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * ys[seg] + h10 * dx * m[seg] + h01 * ys[seg + 1] + h11 * dx * m[seg + 1];
    out[i] = clamp01(y);
  }

  return out;
}

/**
 * Packs RGB + Master curve LUTs into a single 256x1 RGBA Uint8Array texture:
 *  - R channel: Red curve
 *  - G channel: Green curve
 *  - B channel: Blue curve
 *  - A channel: Master curve
 */
export function buildCurveLutTextureData(curves: ColorState["curves"]): Uint8Array {
  const size = COLOR_CONSTANTS.CURVE_LUT_SIZE;
  const master = evaluateCurveLut(curves.master, size);
  const red = evaluateCurveLut(curves.red, size);
  const green = evaluateCurveLut(curves.green, size);
  const blue = evaluateCurveLut(curves.blue, size);

  const rgba = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const idx = i * 4;
    rgba[idx + 0] = Math.round(red[i] * 255);
    rgba[idx + 1] = Math.round(green[i] * 255);
    rgba[idx + 2] = Math.round(blue[i] * 255);
    rgba[idx + 3] = Math.round(master[i] * 255);
  }
  return rgba;
}
