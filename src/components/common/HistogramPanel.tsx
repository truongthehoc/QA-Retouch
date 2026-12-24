import { useEffect, useRef, useState } from "react";
import { useEditStore } from "../../store/useEditStore";

type HistogramMode = "rgb" | "luma" | "red" | "green" | "blue";

function smoothBins(bins: Uint32Array): Float32Array {
  const out = new Float32Array(256);
  out[0] = bins[0];
  out[255] = bins[255];
  for (let i = 1; i < 255; i++) {
    out[i] = (bins[i - 1] + bins[i] * 2 + bins[i + 1]) * 0.25;
  }
  return out;
}

function drawCurve(
  ctx: CanvasRenderingContext2D,
  bins: Float32Array,
  maxVal: number,
  w: number,
  h: number,
  fillStyle: string | null,
  strokeStyle: string,
  lineWidth = 1.15
): void {
  const safeMax = Math.max(maxVal, 1);
  const padTop = 6;
  const drawH = h - padTop;

  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * w;
    const norm = Math.min(1, bins[i] / safeMax);
    const y = h - norm * drawH;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();

  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }

  ctx.beginPath();
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * w;
    const norm = Math.min(1, bins[i] / safeMax);
    const y = h - norm * drawH;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

const MODE_OPTIONS: { key: HistogramMode; label: string; activeClass: string }[] = [
  { key: "rgb", label: "RGB", activeClass: "bg-studio-accent/25 text-white border-studio-accent/70" },
  { key: "luma", label: "L", activeClass: "bg-zinc-500/30 text-white border-zinc-300/70" },
  { key: "red", label: "R", activeClass: "bg-red-500/25 text-red-200 border-red-400/70" },
  { key: "green", label: "G", activeClass: "bg-emerald-500/25 text-emerald-200 border-emerald-400/70" },
  { key: "blue", label: "B", activeClass: "bg-sky-500/25 text-sky-200 border-sky-400/70" },
];

export function HistogramPanel() {
  const histogram = useEditStore((s) => s.histogram);
  const holdOriginal = useEditStore((s) => s.holdOriginal);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<HistogramMode>("rgb");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, canvas.clientWidth);
    const cssH = Math.max(1, canvas.clientHeight);
    const targetW = Math.floor(cssW * dpr);
    const targetH = Math.floor(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle dark tonal gradient backdrop so blacks vs whites are intuitively oriented
    const bgGrad = ctx.createLinearGradient(0, 0, cssW, 0);
    bgGrad.addColorStop(0, "rgba(0, 0, 0, 0.55)");
    bgGrad.addColorStop(0.5, "rgba(24, 24, 28, 0.25)");
    bgGrad.addColorStop(1, "rgba(255, 255, 255, 0.06)");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // 5 tonal zone dividers (Blacks | Shadows | Exposure | Highlights | Whites)
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.09)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    for (const frac of [0.2, 0.4, 0.6, 0.8]) {
      const x = Math.round(frac * cssW) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
      ctx.stroke();
    }
    ctx.restore();

    if (!histogram) return;

    const rSmooth = smoothBins(histogram.red);
    const gSmooth = smoothBins(histogram.green);
    const bSmooth = smoothBins(histogram.blue);
    const lSmooth = smoothBins(histogram.luma);

    if (mode === "rgb") {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      drawCurve(ctx, rSmooth, histogram.maxRgb, cssW, cssH, "rgba(239, 68, 68, 0.48)", "rgba(248, 113, 113, 0.9)", 1);
      drawCurve(ctx, gSmooth, histogram.maxRgb, cssW, cssH, "rgba(34, 197, 94, 0.48)", "rgba(74, 222, 128, 0.9)", 1);
      drawCurve(ctx, bSmooth, histogram.maxRgb, cssW, cssH, "rgba(59, 130, 246, 0.52)", "rgba(96, 165, 250, 0.95)", 1);
      ctx.restore();
      drawCurve(ctx, lSmooth, histogram.maxLuma, cssW, cssH, null, "rgba(244, 244, 245, 0.55)", 1);
    } else if (mode === "luma") {
      drawCurve(ctx, lSmooth, histogram.maxLuma, cssW, cssH, "rgba(228, 228, 231, 0.35)", "rgba(244, 244, 245, 0.95)", 1.3);
    } else if (mode === "red") {
      drawCurve(ctx, rSmooth, histogram.maxRgb, cssW, cssH, "rgba(239, 68, 68, 0.42)", "rgba(248, 113, 113, 0.95)", 1.3);
    } else if (mode === "green") {
      drawCurve(ctx, gSmooth, histogram.maxRgb, cssW, cssH, "rgba(34, 197, 94, 0.42)", "rgba(74, 222, 128, 0.95)", 1.3);
    } else if (mode === "blue") {
      drawCurve(ctx, bSmooth, histogram.maxRgb, cssW, cssH, "rgba(59, 130, 246, 0.46)", "rgba(96, 165, 250, 0.98)", 1.3);
    }
  }, [histogram, mode]);

  const shadowClip = histogram?.shadowClipPct ?? 0;
  const highlightClip = histogram?.highlightClipPct ?? 0;
  const meanLuma = histogram ? Math.round(histogram.meanLuma) : 0;

  return (
    <section className="space-y-1.5 rounded-lg border border-studio-border bg-studio-elevated/60 p-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold">Histogram</span>
          {holdOriginal && (
            <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-medium text-amber-300">
              GỐC
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setMode(opt.key)}
              className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold transition ${
                mode === opt.key
                  ? opt.activeClass
                  : "border-transparent bg-transparent text-studio-muted hover:bg-studio-panel hover:text-studio-text"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Histogram Canvas */}
      <div className="relative overflow-hidden rounded-md border border-studio-border bg-[#0d0d10]">
        <canvas ref={canvasRef} className="block h-[84px] w-full" />

        {/* Shadow clipping indicator */}
        <div
          title={`Cháy vùng tối (Shadows clipping): ${shadowClip.toFixed(2)}%`}
          className={`absolute left-1 top-1 h-0 w-0 border-b-[6px] border-l-[6px] border-r-[6px] border-b-transparent border-r-transparent transition ${
            shadowClip > 2
              ? "border-l-sky-400"
              : shadowClip > 0.1
              ? "border-l-sky-200/80"
              : "border-l-zinc-700/70"
          }`}
        />

        {/* Highlight clipping indicator */}
        <div
          title={`Cháy vùng sáng (Highlights clipping): ${highlightClip.toFixed(2)}%`}
          className={`absolute right-1 top-1 h-0 w-0 border-b-[6px] border-l-[6px] border-r-[6px] border-b-transparent border-l-transparent transition ${
            highlightClip > 2
              ? "border-r-rose-500"
              : highlightClip > 0.1
              ? "border-r-amber-300/90"
              : "border-r-zinc-700/70"
          }`}
        />

        {!histogram && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] text-studio-muted">
            Đang chờ dữ liệu ảnh...
          </div>
        )}
      </div>

      {/* Tonal zone labels + stats */}
      <div className="grid grid-cols-5 text-center text-[8.5px] tracking-tight text-studio-muted/80">
        <span>Tối</span>
        <span>Shadow</span>
        <span>Mid</span>
        <span>High</span>
        <span>Sáng</span>
      </div>

      {histogram && (
        <div className="flex items-center justify-between border-t border-studio-border/60 pt-1 text-[9.5px] font-mono tabular-nums text-studio-muted">
          <span className={shadowClip > 1 ? "text-sky-300" : ""}>
            S:{shadowClip.toFixed(1)}%
          </span>
          <span>TB:{meanLuma}/255</span>
          <span className={highlightClip > 1 ? "text-rose-300" : ""}>
            H:{highlightClip.toFixed(1)}%
          </span>
        </div>
      )}
    </section>
  );
}
