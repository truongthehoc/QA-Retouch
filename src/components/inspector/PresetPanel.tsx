import { useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Check,
  Download,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { cloneColorState } from "../../engine/colorSpec";
import type { ColorState } from "../../schemas/editState";
import { useEditStore } from "../../store/useEditStore";
import {
  applyPresetToColor,
  BUILTIN_PRESETS,
  type PresetItem,
  usePresetStore,
} from "../../store/usePresetStore";
import { SavePresetModal } from "../modals/SavePresetModal";

export function PresetPanel() {
  const sidecar = useEditStore((s) => s.sidecar);
  const pushUndoSnapshot = useEditStore((s) => s.pushUndoSnapshot);
  const updateColor = useEditStore((s) => s.updateColor);
  const updateReshape = useEditStore((s) => s.updateReshape);

  const customPresets = usePresetStore((s) => s.customPresets);
  const activePresetId = usePresetStore((s) => s.activePresetId);
  const presetStrength = usePresetStore((s) => s.presetStrength);
  const setActivePresetId = usePresetStore((s) => s.setActivePresetId);
  const setPresetStrength = usePresetStore((s) => s.setPresetStrength);
  const savePreset = usePresetStore((s) => s.savePreset);
  const overwritePreset = usePresetStore((s) => s.overwritePreset);
  const renamePreset = usePresetStore((s) => s.renamePreset);
  const deletePreset = usePresetStore((s) => s.deletePreset);
  const importPresetsJson = usePresetStore((s) => s.importPresetsJson);
  const exportPresetsJson = usePresetStore((s) => s.exportPresetsJson);

  const [selectedCategory, setSelectedCategory] = useState<string>("Tất cả");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Remember the color snapshot captured before dialing the active preset strength slider
  const baseColorRef = useRef<ColorState | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allPresets = useMemo(
    () => [...customPresets, ...BUILTIN_PRESETS],
    [customPresets]
  );

  const categories = useMemo(() => {
    const cats = new Set<string>();
    for (const p of allPresets) cats.add(p.category);
    return ["Tất cả", ...Array.from(cats)];
  }, [allPresets]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPresets.filter((p) => {
      const catOk = selectedCategory === "Tất cả" || p.category === selectedCategory;
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [allPresets, selectedCategory, searchQuery]);

  const activePreset = allPresets.find((p) => p.id === activePresetId) ?? null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2400);
  };

  const applyPreset = (preset: PresetItem, strength: number, recordUndo: boolean) => {
    const current = useEditStore.getState().sidecar;
    if (!current) return;

    if (recordUndo) {
      baseColorRef.current = cloneColorState(current.color);
      pushUndoSnapshot();
    }

    const baseColor = baseColorRef.current ?? cloneColorState(current.color);
    const nextColor = applyPresetToColor(baseColor, preset.color, preset.groups, strength);
    updateColor((draft) => {
      Object.assign(draft, nextColor);
    });

    if (preset.groups.reshape && preset.reshape && strength >= 0.5) {
      updateReshape((r) => {
        r.enabled = true;
        r.global = { ...r.global, ...preset.reshape };
      });
    }

    setActivePresetId(preset.id);
    setPresetStrength(strength);
  };

  const handleSaveNew = (payload: {
    name: string;
    category: string;
    groups: PresetItem["groups"];
  }) => {
    if (!sidecar) return;
    const saved = savePreset({
      ...payload,
      color: sidecar.color,
      reshape: sidecar.portrait.reshape.global,
    });
    baseColorRef.current = cloneColorState(sidecar.color);
    setShowSaveModal(false);
    setSelectedCategory(saved.category);
    flashNotice(`Đã lưu preset "${saved.name}"`);
  };

  const handleExportJson = () => {
    if (customPresets.length === 0) {
      flashNotice("Chưa có preset tùy chỉnh để xuất.");
      return;
    }
    const blob = new Blob([exportPresetsJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "qa-retouch-presets.json";
    a.click();
    URL.revokeObjectURL(url);
    flashNotice(`Đã xuất ${customPresets.length} preset.`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const count = importPresetsJson(String(reader.result ?? ""));
        flashNotice(
          count > 0 ? `Đã nhập ${count} preset.` : "File JSON không chứa preset hợp lệ."
        );
      } catch {
        flashNotice("Không thể đọc file preset JSON.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-2.5">
      {/* Top Action Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!sidecar}
          onClick={() => setShowSaveModal(true)}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-studio-accent px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Lưu preset hiện tại
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Nhập preset từ file JSON"
          className="rounded-md border border-studio-border bg-studio-bg p-1.5 text-studio-muted transition hover:border-white/30 hover:text-white"
        >
          <Upload className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleExportJson}
          title="Xuất preset tùy chỉnh ra file JSON"
          className="rounded-md border border-studio-border bg-studio-bg p-1.5 text-studio-muted transition hover:border-white/30 hover:text-white"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportFile}
        />
      </div>

      {notice && (
        <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-200">
          {notice}
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-studio-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Tìm preset..."
          className="w-full rounded-md border border-studio-border bg-studio-bg py-1 pl-7 pr-2 text-[11px] text-studio-text outline-none focus:border-studio-accent"
        />
      </div>

      {/* Category Chips */}
      <div className="flex flex-wrap gap-1">
        {categories.map((cat) => {
          const active = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                active
                  ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                  : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Active Preset Strength Slider */}
      {activePreset && sidecar && (
        <div className="space-y-1 rounded-lg border border-studio-accent/40 bg-studio-accent/10 p-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className="truncate font-medium text-sky-200">
              Độ mạnh: {activePreset.name}
            </span>
            <span className="font-mono text-sky-300">
              {Math.round(presetStrength * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={presetStrength}
            onChange={(e) => applyPreset(activePreset, Number(e.target.value), false)}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-studio-bg accent-blue-500"
          />
        </div>
      )}

      {/* Preset Cards Grid */}
      {filteredPresets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-studio-border p-4 text-center text-[11px] text-studio-muted">
          Không tìm thấy preset phù hợp.
        </div>
      ) : (
        <div className="space-y-1.5">
          {filteredPresets.map((preset) => {
            const isActive = preset.id === activePresetId;
            const isEditing = editingId === preset.id;
            return (
              <div
                key={preset.id}
                className={`group flex items-center gap-2 rounded-lg border p-1.5 transition ${
                  isActive
                    ? "border-studio-accent bg-studio-accent/15"
                    : "border-studio-border/80 bg-studio-elevated/40 hover:border-white/25 hover:bg-studio-elevated"
                }`}
              >
                {/* Swatch preview */}
                <button
                  type="button"
                  disabled={!sidecar}
                  onClick={() => applyPreset(preset, 1, true)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/15 shadow-inner disabled:opacity-50"
                  style={{ background: preset.swatch }}
                  title={`Áp dụng "${preset.name}"`}
                >
                  {isActive ? (
                    <Check className="h-3.5 w-3.5 text-white drop-shadow" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-white/75 opacity-0 transition group-hover:opacity-100" />
                  )}
                </button>

                {/* Name & category */}
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        renamePreset(preset.id, editingName);
                        setEditingId(null);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onBlur={() => {
                          renamePreset(preset.id, editingName);
                          setEditingId(null);
                        }}
                        className="w-full rounded border border-studio-accent bg-studio-bg px-1.5 py-0.5 text-[11px] text-white outline-none"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      disabled={!sidecar}
                      onClick={() => applyPreset(preset, 1, true)}
                      className="block w-full truncate text-left text-[11px] font-medium text-studio-text hover:text-white disabled:opacity-60"
                    >
                      {preset.name}
                    </button>
                  )}
                  <div className="flex items-center gap-1.5 text-[9px] text-studio-muted">
                    <span className="truncate">{preset.category}</span>
                    {!preset.isBuiltin && (
                      <span className="rounded bg-sky-500/20 px-1 text-sky-300">
                        Tùy chỉnh
                      </span>
                    )}
                  </div>
                </div>

                {/* Custom preset actions */}
                {!preset.isBuiltin && (
                  <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                    {sidecar && (
                      <button
                        type="button"
                        onClick={() => {
                          overwritePreset(
                            preset.id,
                            sidecar.color,
                            sidecar.portrait.reshape.global
                          );
                          flashNotice(`Đã cập nhật "${preset.name}"`);
                        }}
                        title="Ghi đè bằng thông số hiện tại"
                        className="rounded p-1 text-studio-muted hover:bg-studio-border hover:text-sky-300"
                      >
                        <RefreshCw className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(preset.id);
                        setEditingName(preset.name);
                      }}
                      title="Đổi tên preset"
                      className="rounded p-1 text-studio-muted hover:bg-studio-border hover:text-white"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deletePreset(preset.id);
                        flashNotice(`Đã xóa "${preset.name}"`);
                      }}
                      title="Xóa preset"
                      className="rounded p-1 text-studio-muted hover:bg-studio-border hover:text-red-300"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {showSaveModal && (
        <SavePresetModal
          existingCategories={customPresets.map((p) => p.category)}
          onClose={() => setShowSaveModal(false)}
          onConfirm={handleSaveNew}
        />
      )}
    </div>
  );
}
