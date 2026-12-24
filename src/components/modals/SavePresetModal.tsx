import { useState } from "react";
import { BookmarkPlus, X } from "lucide-react";
import {
  DEFAULT_PRESET_GROUPS,
  type PresetGroupFlags,
} from "../../store/usePresetStore";

interface SavePresetModalProps {
  existingCategories: string[];
  onClose: () => void;
  onConfirm: (payload: {
    name: string;
    category: string;
    groups: PresetGroupFlags;
  }) => void;
}

const GROUP_ITEMS: { key: keyof PresetGroupFlags; label: string }[] = [
  { key: "whiteBalance", label: "White Balance" },
  { key: "basic", label: "Light (Exposure / Contrast)" },
  { key: "presence", label: "Vibrance / Saturation / Dehaze" },
  { key: "detail", label: "Detail (Clarity / Sharpen / NR)" },
  { key: "lens", label: "Optics (Distortion / CA / Vignette)" },
  { key: "hsl", label: "Color Mixer (HSL 8 dải)" },
  { key: "colorGrading", label: "Color Grading (3-Way)" },
  { key: "effects", label: "Effects (Grain / Glow / Fade)" },
  { key: "calibration", label: "Calibration (RGB Primary)" },
  { key: "curves", label: "Curves (RGB / R / G / B)" },
  { key: "lut", label: "3D LUT (.cube)" },
  { key: "reshape", label: "Nắn mặt (Reshape)" },
];

export function SavePresetModal({
  existingCategories,
  onClose,
  onConfirm,
}: SavePresetModalProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Của tôi");
  const [groups, setGroups] = useState<PresetGroupFlags>({
    ...DEFAULT_PRESET_GROUPS,
  });

  const categories = Array.from(
    new Set(["Của tôi", "Chân dung", "Film / Vintage", "Phong cảnh", "Studio", ...existingCategories])
  );
  const anyGroup = Object.values(groups).some(Boolean);

  const toggle = (key: keyof PresetGroupFlags) => {
    setGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAll = (val: boolean) => {
    const next = { ...groups };
    for (const item of GROUP_ITEMS) {
      next[item.key] = val;
    }
    setGroups(next);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !anyGroup) return;
    onConfirm({
      name: name.trim(),
      category: category.trim() || "Của tôi",
      groups,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-studio-border bg-studio-panel shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-studio-border px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <BookmarkPlus className="h-4 w-4 text-sky-400" />
            Lưu Preset mới
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-studio-muted transition hover:bg-studio-border hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-studio-text">Tên preset</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Chân dung studio ấm áp"
              className="w-full rounded-md border border-studio-border bg-studio-bg px-2.5 py-1.5 text-xs text-studio-text outline-none focus:border-studio-accent"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-studio-text">Danh mục</label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              list="qa-preset-categories"
              className="w-full rounded-md border border-studio-border bg-studio-bg px-2.5 py-1.5 text-xs text-studio-text outline-none focus:border-studio-accent"
            />
            <datalist id="qa-preset-categories">
              {categories.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {categories.slice(0, 5).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded border px-2 py-0.5 text-[10px] transition ${
                    category === cat
                      ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                      : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-studio-text">
                Nhóm thông số lưu vào preset
              </span>
              <div className="flex items-center gap-2 text-[10px]">
                <button
                  type="button"
                  onClick={() => setAll(true)}
                  className="text-sky-300 hover:underline"
                >
                  Chọn hết
                </button>
                <button
                  type="button"
                  onClick={() => setAll(false)}
                  className="text-studio-muted hover:text-white"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
            <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto rounded-lg border border-studio-border/80 bg-studio-bg/60 p-2">
              {GROUP_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[11px] transition hover:bg-studio-elevated"
                >
                  <input
                    type="checkbox"
                    checked={groups[item.key]}
                    onChange={() => toggle(item.key)}
                    className="accent-blue-500"
                  />
                  <span className="text-studio-text">{item.label}</span>
                </label>
              ))}
            </div>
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
            type="submit"
            disabled={!name.trim() || !anyGroup}
            className="rounded-md bg-studio-accent px-3.5 py-1.5 text-xs font-medium text-white transition hover:brightness-110 disabled:opacity-40"
          >
            Lưu Preset
          </button>
        </div>
      </form>
    </div>
  );
}
