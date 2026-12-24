import { useState } from "react";
import { Copy, X } from "lucide-react";
import type { SyncColorGroups } from "../../engine/colorSpec";

interface BatchSyncModalProps {
  sourceFileName: string;
  targetCount: number;
  isSyncing: boolean;
  onClose: () => void;
  onConfirm: (groups: SyncColorGroups) => void;
}

export function BatchSyncModal({
  sourceFileName,
  targetCount,
  isSyncing,
  onClose,
  onConfirm,
}: BatchSyncModalProps) {
  const [groups, setGroups] = useState<SyncColorGroups>({
    whiteBalance: true,
    basic: true,
    presence: true,
    detail: true,
    lens: false,
    hsl: true,
    colorGrading: true,
    effects: false,
    calibration: false,
    curves: true,
    lut: true,
  });

  const anySelected = Object.values(groups).some(Boolean);

  const toggle = (key: keyof SyncColorGroups) => {
    setGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const options: { key: keyof SyncColorGroups; label: string; desc: string }[] = [
    { key: "whiteBalance", label: "White Balance", desc: "Temperature & Tint" },
    { key: "basic", label: "Basic Color", desc: "Exposure, Contrast, Highlights, Shadows" },
    { key: "presence", label: "Màu sắc & Độ trong", desc: "Vibrance, Saturation, Dehaze" },
    { key: "detail", label: "Chi tiết (Detail)", desc: "Clarity, Sharpen, Khử nhiễu" },
    { key: "lens", label: "Ống kính (Lens)", desc: "Độ méo len, Viền màu (CA), Vignette" },
    { key: "hsl", label: "HSL (8 dải màu)", desc: "Hue, Saturation, Luminance" },
    { key: "colorGrading", label: "Color Grading (3-Way)", desc: "Shadows, Midtones, Highlights, Blending, Balance" },
    { key: "effects", label: "Effects (Hiệu ứng)", desc: "Film Grain, Orton Glow, Fade" },
    { key: "calibration", label: "Calibration (RGB)", desc: "Shadows Tint & Red/Green/Blue Primary" },
    { key: "curves", label: "Curves", desc: "Master RGB & R/G/B" },
    { key: "lut", label: "3D LUT (.cube)", desc: "Đường dẫn file & cường độ LUT" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded-xl border border-studio-border bg-studio-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-studio-border px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Copy className="h-4 w-4 text-sky-400" />
            Đồng bộ màu hàng loạt (Batch Sync)
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-studio-muted hover:bg-studio-border hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="text-studio-muted">
            Sao chép nhóm thông số màu từ{" "}
            <span className="font-medium text-studio-text">{sourceFileName}</span> sang{" "}
            <span className="font-semibold text-sky-300">{targetCount} ảnh</span> đang chọn
            trên Filmstrip. Không ghi đè file ảnh gốc hay `source`/`proxy`.
          </p>

          <div className="space-y-1.5">
            {options.map((opt) => (
              <label
                key={opt.key}
                className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-studio-border bg-studio-elevated/60 px-3 py-2 transition hover:border-studio-accent/60"
              >
                <input
                  type="checkbox"
                  checked={groups[opt.key]}
                  onChange={() => toggle(opt.key)}
                  className="mt-0.5 accent-blue-500"
                />
                <div>
                  <div className="font-medium text-studio-text">{opt.label}</div>
                  <div className="text-[10px] text-studio-muted">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-studio-border px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-studio-border bg-studio-elevated px-3 py-1.5 text-xs text-studio-text hover:bg-studio-border"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={!anySelected || isSyncing || targetCount === 0}
            onClick={() => onConfirm(groups)}
            className="rounded-md bg-studio-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-40"
          >
            {isSyncing ? "Đang đồng bộ..." : `Áp dụng cho ${targetCount} ảnh`}
          </button>
        </div>
      </div>
    </div>
  );
}
