import { useMemo, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import type { ExportColorSpace, ExportFormat } from "../../utils/tauriBridge";

export interface ExportOptions {
  format: ExportFormat;
  colorSpace: ExportColorSpace;
  quality: number;
  maxEdge: number | null;
  suffix: string;
}

interface ExportModalProps {
  sourceFileName: string;
  proxyWidth: number;
  proxyHeight: number;
  isExporting: boolean;
  onClose: () => void;
  onConfirm: (options: ExportOptions) => void;
}

const FORMAT_OPTIONS: {
  key: ExportFormat;
  label: string;
  ext: string;
  desc: string;
}[] = [
  { key: "jpeg", label: "JPEG", ext: "jpg", desc: "Nhẹ, tùy chỉnh chất lượng" },
  { key: "png", label: "PNG", ext: "png", desc: "Không nén mất dữ liệu" },
  { key: "webp", label: "WebP", ext: "webp", desc: "Lossless tối ưu cho web" },
  { key: "tiff", label: "TIFF", ext: "tif", desc: "Chuẩn in ấn & Photoshop" },
];

const COLOR_SPACE_OPTIONS: {
  key: ExportColorSpace;
  label: string;
  desc: string;
}[] = [
  { key: "srgb", label: "sRGB", desc: "Chuẩn web, mạng xã hội & đa số màn hình" },
  { key: "display-p3", label: "Display P3", desc: "Dải màu rộng cho macOS / iPhone / màn hình mới" },
  { key: "adobe-rgb", label: "Adobe RGB (1998)", desc: "Dải màu rộng cho in ấn & Photoshop" },
  { key: "prophoto-rgb", label: "ProPhoto RGB", desc: "Dải màu cực rộng cho lưu trữ / hậu kỳ sâu" },
];

const RESIZE_PRESETS: { label: string; value: number | null }[] = [
  { label: "Gốc (Proxy)", value: null },
  { label: "4K (3840)", value: 3840 },
  { label: "2K (2560)", value: 2560 },
  { label: "FHD (1920)", value: 1920 },
  { label: "Web (1280)", value: 1280 },
];

const QUALITY_PRESETS: { label: string; value: number }[] = [
  { label: "60%", value: 60 },
  { label: "80%", value: 80 },
  { label: "92%", value: 92 },
  { label: "100%", value: 100 },
];

export function ExportModal({
  sourceFileName,
  proxyWidth,
  proxyHeight,
  isExporting,
  onClose,
  onConfirm,
}: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>("jpeg");
  const [colorSpace, setColorSpace] = useState<ExportColorSpace>("srgb");
  const [quality, setQuality] = useState(92);
  const [maxEdge, setMaxEdge] = useState<number | null>(null);
  const [suffix, setSuffix] = useState("_edited");

  const stem = useMemo(() => {
    const dot = sourceFileName.lastIndexOf(".");
    return dot > 0 ? sourceFileName.slice(0, dot) : sourceFileName;
  }, [sourceFileName]);

  const activeFormat =
    FORMAT_OPTIONS.find((f) => f.key === format) ?? FORMAT_OPTIONS[0];

  const outputDims = useMemo(() => {
    const w = Math.max(1, proxyWidth);
    const h = Math.max(1, proxyHeight);
    if (!maxEdge) return { w, h };
    const longest = Math.max(w, h);
    if (longest <= maxEdge) return { w, h };
    const scale = maxEdge / longest;
    return {
      w: Math.max(1, Math.round(w * scale)),
      h: Math.max(1, Math.round(h * scale)),
    };
  }, [proxyWidth, proxyHeight, maxEdge]);

  const isLossless = format !== "jpeg";
  const previewName = `${stem}${suffix.trim()}.${activeFormat.ext}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-xl border border-studio-border bg-studio-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-studio-border px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Download className="h-4 w-4 text-sky-400" />
            Xuất ảnh (Export)
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="rounded p-1 text-studio-muted transition hover:bg-studio-border hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-4 text-xs">
          {/* Format */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-studio-text">Định dạng file</div>
            <div className="grid grid-cols-4 gap-1.5">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFormat(opt.key)}
                    className={`rounded-lg border px-2 py-2 text-left transition ${
                      active
                        ? "border-studio-accent bg-studio-accent/20 text-white"
                        : "border-studio-border bg-studio-elevated/60 text-studio-muted hover:border-white/30 hover:text-studio-text"
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{opt.label}</div>
                    <div className="mt-0.5 text-[9px] leading-tight opacity-80">
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Space */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-studio-text">Hệ màu (Color Space)</div>
            <div className="grid grid-cols-2 gap-1.5">
              {COLOR_SPACE_OPTIONS.map((cs) => {
                const active = colorSpace === cs.key;
                return (
                  <button
                    key={cs.key}
                    type="button"
                    onClick={() => setColorSpace(cs.key)}
                    className={`rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? "border-studio-accent bg-studio-accent/20 text-white"
                        : "border-studio-border bg-studio-elevated/60 text-studio-muted hover:border-white/30 hover:text-studio-text"
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{cs.label}</div>
                    <div className="mt-0.5 text-[9px] leading-tight opacity-80">
                      {cs.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-studio-text">Chất lượng</span>
              <span className="font-mono text-[11px] text-sky-300">
                {isLossless ? "Lossless (100%)" : `${quality}%`}
              </span>
            </div>
            {isLossless ? (
              <div className="rounded-md border border-studio-border/80 bg-studio-bg/60 px-2.5 py-1.5 text-[10px] text-studio-muted">
                Định dạng {activeFormat.label} xuất ở chế độ không nén mất dữ liệu (lossless).
              </div>
            ) : (
              <div className="space-y-1.5">
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-studio-bg accent-blue-500"
                />
                <div className="flex items-center gap-1.5">
                  {QUALITY_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => setQuality(p.value)}
                      className={`rounded border px-2 py-0.5 text-[10px] transition ${
                        quality === p.value
                          ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                          : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Resize */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-studio-text">
                Kích thước cạnh dài
              </span>
              <span className="font-mono text-[10px] text-studio-muted">
                {outputDims.w} × {outputDims.h} px
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {RESIZE_PRESETS.map((preset) => {
                const active = maxEdge === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setMaxEdge(preset.value)}
                    className={`rounded border px-2 py-1 text-[10px] transition ${
                      active
                        ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                        : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filename Suffix */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-studio-text">Hậu tố tên file</span>
              <span className="max-w-[260px] truncate font-mono text-[10px] text-emerald-300">
                {previewName}
              </span>
            </div>
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              placeholder="_edited"
              className="w-full rounded-md border border-studio-border bg-studio-bg px-2.5 py-1.5 text-[11px] text-studio-text outline-none focus:border-studio-accent"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-studio-border px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="rounded-md border border-studio-border bg-studio-elevated px-3 py-1.5 text-xs text-studio-text hover:bg-studio-border disabled:opacity-40"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() =>
              onConfirm({
                format,
                colorSpace,
                quality,
                maxEdge,
                suffix: suffix.trim(),
              })
            }
            className="flex items-center gap-1.5 rounded-md bg-studio-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {isExporting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Đang xuất...
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                Xuất ảnh
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
