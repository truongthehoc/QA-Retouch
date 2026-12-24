import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Eye,
  FileJson2,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Save,
  ScanFace,
  SlidersHorizontal,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import { HSL_BANDS, type HslBandKey } from "../../engine/colorSpec";
import type { ReshapeParams } from "../../schemas/editState";
import { useEditStore } from "../../store/useEditStore";
import { useProjectStore, type ProxyMaxEdge } from "../../store/useProjectStore";
import { CurveEditor, type CurveChannel } from "../common/CurveEditor";
import { StudioSlider } from "../common/StudioSlider";

interface InspectorProps {
  onSaveSidecar: () => void;
  onReloadSidecar: () => void;
  onChangeProxyEdge: (edge: ProxyMaxEdge) => void;
  onLoadLutFile: () => void;
  onOpenBatchSync: () => void;
  onUndoBatchSync: () => void;
  onAnalyzeFaces: (force: boolean) => void;
  onSeedDemoFaces: () => void;
  onToggleForceCpu: (enabled: boolean) => void;
}

type InspectorTab = "color" | "reshape";

export function Inspector({
  onSaveSidecar,
  onReloadSidecar,
  onChangeProxyEdge,
  onLoadLutFile,
  onOpenBatchSync,
  onUndoBatchSync,
  onAnalyzeFaces,
  onSeedDemoFaces,
  onToggleForceCpu,
}: InspectorProps) {
  const images = useProjectStore((s) => s.images);
  const activeId = useProjectStore((s) => s.activeId);
  const selectedIds = useProjectStore((s) => s.selectedIds);
  const proxyMaxEdge = useProjectStore((s) => s.proxyMaxEdge);

  const sidecar = useEditStore((s) => s.sidecar);
  const sidecarPath = useEditStore((s) => s.sidecarPath);
  const proxyWidth = useEditStore((s) => s.proxyWidth);
  const proxyHeight = useEditStore((s) => s.proxyHeight);
  const isSavingSidecar = useEditStore((s) => s.isSavingSidecar);
  const isDirty = useEditStore((s) => s.isDirty);
  const lastSavedAt = useEditStore((s) => s.lastSavedAt);
  const loadedLut = useEditStore((s) => s.loadedLut);
  const lastBatchSyncBackups = useEditStore((s) => s.lastBatchSyncBackups);

  const visionStatus = useEditStore((s) => s.visionStatus);
  const faceAnalysis = useEditStore((s) => s.faceAnalysis);
  const isAnalyzingFaces = useEditStore((s) => s.isAnalyzingFaces);
  const visionError = useEditStore((s) => s.visionError);
  const selectedFaceId = useEditStore((s) => s.selectedFaceId);
  const showLandmarksOverlay = useEditStore((s) => s.showLandmarksOverlay);

  const updateColor = useEditStore((s) => s.updateColor);
  const pushUndoSnapshot = useEditStore((s) => s.pushUndoSnapshot);
  const resetColorGroup = useEditStore((s) => s.resetColorGroup);
  const resetAllColor = useEditStore((s) => s.resetAllColor);
  const updateReshape = useEditStore((s) => s.updateReshape);
  const updateActiveFaceReshape = useEditStore((s) => s.updateActiveFaceReshape);
  const resetReshape = useEditStore((s) => s.resetReshape);
  const clearPerFaceOverride = useEditStore((s) => s.clearPerFaceOverride);
  const setSelectedFaceId = useEditStore((s) => s.setSelectedFaceId);
  const setShowLandmarksOverlay = useEditStore((s) => s.setShowLandmarksOverlay);
  const resetView = useEditStore((s) => s.resetView);

  const [activeTab, setActiveTab] = useState<InspectorTab>("color");
  const [activeHslBand, setActiveHslBand] = useState<HslBandKey>("orange");
  const [activeCurveChannel, setActiveCurveChannel] = useState<CurveChannel>("master");
  const [showMeta, setShowMeta] = useState(false);
  const [showJson, setShowJson] = useState(false);

  const activeImage = images.find((i) => i.id === activeId) ?? null;
  const color = sidecar?.color ?? null;
  const reshape = sidecar?.portrait.reshape ?? null;
  const targetSyncCount = selectedIds.filter((id) => id !== activeId).length;

  const activeReshapeValues: ReshapeParams | null = reshape
    ? reshape.applyMode === "selected" && selectedFaceId !== null
      ? reshape.perFaceOverrides[String(selectedFaceId)] ?? reshape.global
      : reshape.global
    : null;

  const hasPerFaceOverride =
    reshape && selectedFaceId !== null
      ? Boolean(reshape.perFaceOverrides[String(selectedFaceId)])
      : false;

  const reshapeSliders: { key: keyof ReshapeParams; label: string }[] = [
    { key: "jawSlim", label: "Thon hàm (Jaw Slim)" },
    { key: "cheekSlim", label: "Gọn má (Cheek Slim)" },
    { key: "eyeEnlarge", label: "To mắt (Eye Enlarge)" },
    { key: "noseNarrow", label: "Thu nhỏ mũi (Nose Narrow)" },
    { key: "smileLift", label: "Nâng khóe môi (Smile Lift)" },
  ];

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-studio-border bg-studio-panel">
      {/* Tab switcher */}
      <div className="grid grid-cols-2 border-b border-studio-border bg-studio-bg/60 p-1 text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("color")}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition ${
            activeTab === "color"
              ? "bg-studio-panel text-sky-300 shadow"
              : "text-studio-muted hover:text-studio-text"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Màu sắc (V0.2)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("reshape")}
          className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition ${
            activeTab === "reshape"
              ? "bg-studio-panel text-sky-300 shadow"
              : "text-studio-muted hover:text-studio-text"
          }`}
        >
          <UserRound className="h-3.5 w-3.5" />
          Nắn mặt (V0.3)
        </button>
      </div>

      {/* Scrollable controls */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {!sidecar ? (
          <div className="rounded-lg border border-dashed border-studio-border p-4 text-center text-[11px] text-studio-muted">
            Mở và chọn một ảnh để bắt đầu chỉnh sửa.
          </div>
        ) : activeTab === "color" && color ? (
          <>
            {/* Color Header Row */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() =>
                  updateColor((c) => {
                    c.enabled = !c.enabled;
                  }, true)
                }
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition ${
                  color.enabled
                    ? "bg-studio-accent/25 text-sky-300"
                    : "bg-studio-bg text-studio-muted"
                }`}
              >
                Pipeline: {color.enabled ? "ON" : "OFF"}
              </button>
              <button
                type="button"
                onClick={resetAllColor}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-studio-muted hover:bg-studio-border hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Reset hết
              </button>
            </div>

            {/* Batch Sync Bar */}
            <section className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenBatchSync}
                disabled={targetSyncCount === 0}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-studio-accent/60 bg-studio-accent/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-200 transition hover:bg-studio-accent/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Copy className="h-3.5 w-3.5" />
                Batch Sync ({targetSyncCount} ảnh đích)
              </button>
              {lastBatchSyncBackups && lastBatchSyncBackups.length > 0 && (
                <button
                  type="button"
                  onClick={onUndoBatchSync}
                  className="flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
                  title="Hoàn tác lần Batch Sync gần nhất"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
              )}
            </section>

            {/* White Balance */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">White Balance</span>
                <button
                  type="button"
                  onClick={() => resetColorGroup("whiteBalance")}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>
              <StudioSlider
                label="Temperature (Nhiệt độ)"
                value={color.whiteBalance.temperature}
                min={-1}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.whiteBalance.temperature = v;
                  })
                }
              />
              <StudioSlider
                label="Tint (Ám xanh / hồng)"
                value={color.whiteBalance.tint}
                min={-1}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.whiteBalance.tint = v;
                  })
                }
              />
            </section>

            {/* Basic Color */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">Basic (Linear + Roll-off)</span>
                <button
                  type="button"
                  onClick={() => resetColorGroup("basic")}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>
              <StudioSlider
                label="Exposure (EV)"
                value={color.basic.exposure}
                min={-3}
                max={3}
                step={0.05}
                format={(v) => `${v.toFixed(2)} EV`}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.exposure = v;
                  })
                }
              />
              <StudioSlider
                label="Contrast"
                value={color.basic.contrast}
                min={-1}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.contrast = v;
                  })
                }
              />
              <StudioSlider
                label="Highlights"
                value={color.basic.highlights}
                min={-1}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.highlights = v;
                  })
                }
              />
              <StudioSlider
                label="Shadows"
                value={color.basic.shadows}
                min={-1}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.shadows = v;
                  })
                }
              />
            </section>

            {/* HSL 8 bands */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">HSL (8 dải màu)</span>
                <button
                  type="button"
                  onClick={() => resetColorGroup("hsl")}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-8 gap-1">
                {HSL_BANDS.map((band) => {
                  const active = band.key === activeHslBand;
                  const bVal = color.hsl[band.key];
                  const modified =
                    Math.abs(bVal.hue) > 0.005 ||
                    Math.abs(bVal.sat) > 0.005 ||
                    Math.abs(bVal.lum) > 0.005;
                  return (
                    <button
                      key={band.key}
                      type="button"
                      onClick={() => setActiveHslBand(band.key)}
                      title={band.label}
                      className={`relative flex h-6 items-center justify-center rounded border transition ${
                        active
                          ? "border-white bg-studio-bg"
                          : "border-studio-border bg-studio-panel hover:border-white/40"
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: band.color }}
                      />
                      {modified && (
                        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-sky-300" />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2 pt-0.5">
                <StudioSlider
                  label={`${HSL_BANDS.find((b) => b.key === activeHslBand)?.label} — Hue`}
                  value={color.hsl[activeHslBand].hue}
                  min={-1}
                  max={1}
                  step={0.01}
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.hsl[activeHslBand].hue = v;
                    })
                  }
                />
                <StudioSlider
                  label="Saturation"
                  value={color.hsl[activeHslBand].sat}
                  min={-1}
                  max={1}
                  step={0.01}
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.hsl[activeHslBand].sat = v;
                    })
                  }
                />
                <StudioSlider
                  label="Luminance"
                  value={color.hsl[activeHslBand].lum}
                  min={-1}
                  max={1}
                  step={0.01}
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.hsl[activeHslBand].lum = v;
                    })
                  }
                />
              </div>
            </section>

            {/* Curves */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">Curves (1D LUT 256×1)</span>
                <button
                  type="button"
                  onClick={() => resetColorGroup("curves")}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(["master", "red", "green", "blue"] as CurveChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setActiveCurveChannel(ch)}
                    className={`rounded border py-1 text-[10px] font-medium capitalize transition ${
                      activeCurveChannel === ch
                        ? "border-studio-accent bg-studio-accent/20 text-white"
                        : "border-studio-border bg-studio-panel text-studio-muted hover:text-white"
                    }`}
                  >
                    {ch === "master" ? "RGB" : ch[0].toUpperCase()}
                  </button>
                ))}
              </div>
              <CurveEditor
                channel={activeCurveChannel}
                points={color.curves[activeCurveChannel]}
                onInteractionStart={pushUndoSnapshot}
                onChange={(pts) =>
                  updateColor((c) => {
                    c.curves[activeCurveChannel] = pts;
                  })
                }
              />
            </section>

            {/* 3D LUT */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold">3D LUT (.cube)</span>
                <button
                  type="button"
                  onClick={() => resetColorGroup("lut")}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onLoadLutFile}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-studio-border bg-studio-panel px-2 py-1.5 text-[11px] hover:bg-studio-border"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                  Nạp file .cube
                </button>
                {loadedLut && (
                  <button
                    type="button"
                    onClick={() => resetColorGroup("lut")}
                    className="rounded-md border border-studio-border bg-studio-panel p-1.5 text-studio-muted hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {color.lut.filePath && (
                <div
                  className="truncate rounded bg-studio-bg px-2 py-1 font-mono text-[10px] text-sky-300"
                  title={color.lut.filePath}
                >
                  {loadedLut?.title || color.lut.filePath.split(/[/\\]/).pop()}
                  {loadedLut ? ` (${loadedLut.size}³)` : ""}
                </div>
              )}
              <StudioSlider
                label="Intensity"
                value={color.lut.intensity}
                min={0}
                max={1}
                step={0.01}
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.lut.intensity = v;
                    if (c.lut.filePath) c.lut.enabled = v > 0;
                  })
                }
              />
            </section>
          </>
        ) : activeTab === "reshape" && reshape && activeReshapeValues ? (
          <>
            {/* Local AI Execution Provider Status */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <Cpu className="h-3.5 w-3.5 text-sky-400" />
                  Local AI Engine (0đ API)
                </span>
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                  EP: {visionStatus?.ep.activeLabel ?? "CPU"}
                </span>
              </div>

              {visionStatus && (
                <div className="space-y-1 text-[10px] text-studio-muted">
                  <div>
                    Chuỗi ưu tiên: {visionStatus.ep.preferredChain.join(" → ")}
                  </div>
                  {visionStatus.ep.fallbackReason && (
                    <div className="text-amber-300/90">
                      Fallback: {visionStatus.ep.fallbackReason}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {visionStatus.models.map((m) => (
                      <span
                        key={m.id}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                          m.exists
                            ? "border-emerald-500/40 text-emerald-300"
                            : "border-studio-border text-studio-muted"
                        }`}
                      >
                        {m.fileName}: {m.exists ? "OK" : "chưa có"}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 pt-1 text-[10px] text-studio-muted">
                <input
                  type="checkbox"
                  checked={visionStatus?.ep.forceCpuOnly ?? false}
                  onChange={(e) => onToggleForceCpu(e.target.checked)}
                  className="accent-blue-500"
                />
                Ép chế độ CPU-only (an toàn khi GPU/driver lỗi)
              </label>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onAnalyzeFaces(false)}
                  disabled={isAnalyzingFaces}
                  className="flex items-center justify-center gap-1 rounded-md bg-studio-accent px-2 py-1.5 text-[11px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  <ScanFace className="h-3.5 w-3.5" />
                  {isAnalyzingFaces ? "Đang quét..." : "Phân tích mặt"}
                </button>
                <button
                  type="button"
                  onClick={onSeedDemoFaces}
                  disabled={isAnalyzingFaces}
                  title="Tạo khung mặt mẫu trong cache để test nhanh thuật toán nắn mặt WebGL2 khi chưa có file .onnx"
                  className="rounded-md border border-studio-border bg-studio-panel px-2 py-1.5 text-[10px] text-studio-text transition hover:bg-studio-border disabled:opacity-50"
                >
                  Đặt khung mẫu
                </button>
              </div>

              {visionError && (
                <div className="rounded border border-amber-500/40 bg-amber-950/30 p-2 text-[10px] leading-relaxed text-amber-200">
                  {visionError}
                </div>
              )}

              {faceAnalysis && (
                <div className="flex items-center justify-between border-t border-studio-border/60 pt-1.5 text-[10px]">
                  <span className="text-emerald-300">
                    {faceAnalysis.faces.length} khuôn mặt{" "}
                    {faceAnalysis.fromCache ? "(Cache HIT)" : "(Đã lưu cache)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLandmarksOverlay(!showLandmarksOverlay)}
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${
                      showLandmarksOverlay
                        ? "bg-sky-500/20 text-sky-300"
                        : "text-studio-muted hover:text-white"
                    }`}
                  >
                    <Eye className="h-3 w-3" />
                    Điểm mốc
                  </button>
                </div>
              )}
            </section>

            {/* Multi-face selector */}
            {faceAnalysis && faceAnalysis.faces.length > 0 && (
              <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold">Phạm vi áp dụng</span>
                  <div className="flex gap-1">
                    {(["all_faces", "selected"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          updateReshape((r) => {
                            r.applyMode = mode;
                          })
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          reshape.applyMode === mode
                            ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                            : "border-studio-border bg-studio-panel text-studio-muted"
                        }`}
                      >
                        {mode === "all_faces" ? "Tất cả mặt" : "Từng mặt"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {faceAnalysis.faces.map((f) => {
                    const active = f.faceId === selectedFaceId;
                    const overridden = Boolean(
                      reshape.perFaceOverrides[String(f.faceId)]
                    );
                    return (
                      <button
                        key={f.faceId}
                        type="button"
                        onClick={() => setSelectedFaceId(f.faceId)}
                        className={`rounded border px-2 py-0.5 text-[10px] transition ${
                          active
                            ? "border-sky-400 bg-sky-500/20 text-sky-200"
                            : "border-studio-border bg-studio-panel text-studio-muted hover:text-white"
                        }`}
                      >
                        Face #{f.faceId}
                        {overridden ? " *" : ""}
                      </button>
                    );
                  })}
                  {reshape.applyMode === "selected" &&
                    hasPerFaceOverride &&
                    selectedFaceId !== null && (
                      <button
                        type="button"
                        onClick={() => clearPerFaceOverride(selectedFaceId)}
                        className="rounded border border-studio-border px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-studio-border"
                      >
                        Xóa override
                      </button>
                    )}
                </div>
              </section>
            )}

            {/* 5 Reshape Sliders */}
            <section className="space-y-2.5 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold">Nắn mặt (Reshape)</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateReshape((r) => {
                        r.enabled = !r.enabled;
                      })
                    }
                    className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                      reshape.enabled
                        ? "bg-studio-accent/25 text-sky-300"
                        : "bg-studio-bg text-studio-muted"
                    }`}
                  >
                    {reshape.enabled ? "ON" : "OFF"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={resetReshape}
                  className="text-[10px] text-studio-muted hover:text-white"
                >
                  Reset
                </button>
              </div>

              {reshapeSliders.map((s) => (
                <StudioSlider
                  key={s.key}
                  label={s.label}
                  value={activeReshapeValues[s.key]}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0}
                  onChange={(v) => updateActiveFaceReshape(s.key, v)}
                />
              ))}

              {(!faceAnalysis || faceAnalysis.faces.length === 0) && (
                <div className="rounded bg-studio-bg p-2 text-[10px] text-studio-muted">
                  Chưa có điểm mốc khuôn mặt. Bấm <strong>Phân tích mặt</strong> (hoặc{" "}
                  <strong>Đặt khung mẫu</strong> để test ngay hiệu ứng nắn mặt).
                </div>
              )}
            </section>
          </>
        ) : null}

        {/* Collapsible Metadata & Sidecar */}
        <section className="space-y-2 rounded-lg border border-studio-border/80 bg-studio-bg/50 p-2.5">
          <button
            type="button"
            onClick={() => setShowMeta((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] font-medium text-studio-muted hover:text-studio-text"
          >
            <span className="flex items-center gap-1.5">
              {showMeta ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Proxy, Metadata &amp; Sidecar JSON
            </span>
            <span className="text-[10px] text-emerald-300">
              {isSavingSidecar ? "Đang lưu..." : isDirty ? "Chưa lưu" : "Đã lưu"}
            </span>
          </button>

          {showMeta && (
            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-2 gap-1.5">
                {([1280, 1600] as ProxyMaxEdge[]).map((edge) => (
                  <button
                    key={edge}
                    type="button"
                    onClick={() => onChangeProxyEdge(edge)}
                    className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                      proxyMaxEdge === edge
                        ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                        : "border-studio-border bg-studio-panel text-studio-muted hover:text-studio-text"
                    }`}
                  >
                    Proxy {edge}px
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={resetView}
                className="w-full rounded-md border border-studio-border bg-studio-panel py-1 text-[10px] text-studio-text hover:bg-studio-border"
              >
                Vừa khung (Reset Zoom/Pan)
              </button>

              {activeImage && (
                <div className="grid grid-cols-[84px_1fr] gap-y-1 text-[10px]">
                  <span className="text-studio-muted">Ảnh gốc</span>
                  <span>
                    {activeImage.width} × {activeImage.height}
                  </span>
                  <span className="text-studio-muted">Proxy</span>
                  <span className="text-sky-300">
                    {proxyWidth} × {proxyHeight}
                  </span>
                  <span className="text-studio-muted">Hash</span>
                  <span className="font-mono text-studio-muted">
                    {activeImage.sha256Prefix}
                  </span>
                </div>
              )}

              {sidecar && (
                <div className="space-y-1.5 border-t border-studio-border/60 pt-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1 text-emerald-300">
                      <FileJson2 className="h-3 w-3" />
                      v{sidecar.schemaVersion}
                    </span>
                    {lastSavedAt && (
                      <span className="text-studio-muted">
                        {new Date(lastSavedAt).toLocaleTimeString("vi-VN")}
                      </span>
                    )}
                  </div>
                  {sidecarPath && (
                    <div
                      className="truncate rounded bg-studio-panel px-2 py-1 font-mono text-[9px] text-studio-muted"
                      title={sidecarPath}
                    >
                      {sidecarPath.split(/[/\\]/).pop()}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={onSaveSidecar}
                      disabled={isSavingSidecar}
                      className="flex items-center justify-center gap-1 rounded bg-emerald-600/20 py-1 text-[10px] font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-50"
                    >
                      <Save className="h-3 w-3" />
                      Lưu ngay
                    </button>
                    <button
                      type="button"
                      onClick={onReloadSidecar}
                      className="flex items-center justify-center gap-1 rounded border border-studio-border bg-studio-panel py-1 text-[10px] text-studio-text hover:bg-studio-border"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Đọc lại
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowJson((v) => !v)}
                    className="text-[10px] text-studio-muted hover:text-studio-text"
                  >
                    {showJson ? "Ẩn JSON sidecar" : "Xem JSON sidecar"}
                  </button>
                  {showJson && (
                    <pre className="max-h-48 overflow-auto rounded bg-studio-panel p-2 font-mono text-[9px] leading-relaxed text-studio-muted">
                      {JSON.stringify(
                        activeTab === "reshape" ? sidecar.portrait.reshape : sidecar.color,
                        null,
                        2
                      )}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
