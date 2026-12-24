import { useState } from "react";
import {
  Bookmark,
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
import {
  cloneColorGrading,
  createDefaultCalibration,
  createDefaultDetail,
  createDefaultEffects,
  createDefaultLens,
  createDefaultPresence,
  getHslBandGradients,
  HSL_BANDS,
  type HslBandKey,
} from "../../engine/colorSpec";
import type { ReshapeParams } from "../../schemas/editState";
import { useEditStore } from "../../store/useEditStore";
import { useProjectStore, type ProxyMaxEdge } from "../../store/useProjectStore";
import { AutoSuggestionsCard } from "../common/AutoSuggestionsCard";
import { ColorWheel } from "../common/ColorWheel";
import { CurveEditor, type CurveChannel } from "../common/CurveEditor";
import { HistogramPanel } from "../common/HistogramPanel";
import { StudioSlider } from "../common/StudioSlider";
import { PresetPanel } from "./PresetPanel";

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

type InspectorTab = "color" | "presets" | "reshape" | "info";
type ColorSectionKey =
  | "light"
  | "color"
  | "curves"
  | "hsl"
  | "colorGrading"
  | "detail"
  | "optics"
  | "effects"
  | "calibration"
  | "lut";

function AccordionSection({
  title,
  isOpen,
  onToggle,
  modified = false,
  onReset,
  children,
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  modified?: boolean;
  onReset?: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-studio-border/80">
      <div className="flex items-center justify-between px-1 py-1.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex flex-1 items-center gap-1.5 text-left text-[11px] font-semibold text-studio-text/95 transition hover:text-white"
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-studio-muted" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-studio-muted" />
          )}
          <span>{title}</span>
          {modified && (
            <span
              title="Có thông số đã chỉnh sửa"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400"
            />
          )}
        </button>
        {onReset && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReset();
            }}
            className="rounded px-1.5 py-0.5 text-[10px] text-studio-muted transition hover:bg-studio-border hover:text-white"
          >
            Reset
          </button>
        )}
      </div>
      {isOpen && <div className="space-y-2 pb-2.5 pl-1 pr-1">{children}</div>}
    </section>
  );
}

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

  const [activeTab, setActiveTab] = useState<InspectorTab | null>("color");
  const [openSections, setOpenSections] = useState<Record<ColorSectionKey, boolean>>({
    light: true,
    color: true,
    curves: false,
    hsl: false,
    colorGrading: false,
    detail: false,
    optics: false,
    effects: false,
    calibration: false,
    lut: false,
  });
  const [activeHslBand, setActiveHslBand] = useState<HslBandKey>("orange");
  const [activeCgZone, setActiveCgZone] = useState<"shadows" | "midtones" | "highlights">("midtones");
  const [activeCurveChannel, setActiveCurveChannel] = useState<CurveChannel>("master");
  const [showJson, setShowJson] = useState(false);

  const toggleSection = (key: ColorSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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

  const activeHslBandObj =
    HSL_BANDS.find((b) => b.key === activeHslBand) ?? HSL_BANDS[0];
  const hslGradients = getHslBandGradients(activeHslBandObj.centerDeg);

  const railItems: { key: InspectorTab; label: string; icon: typeof SlidersHorizontal }[] = [
    { key: "color", label: "Chỉnh sửa (Edit)", icon: SlidersHorizontal },
    { key: "presets", label: "Preset màu", icon: Bookmark },
    { key: "reshape", label: "Nắn mặt (Reshape)", icon: UserRound },
  ];

  const isLightModified = Boolean(
    color &&
      (Math.abs(color.basic.exposure) > 0.005 ||
        Math.abs(color.basic.contrast) > 0.005 ||
        Math.abs(color.basic.highlights) > 0.005 ||
        Math.abs(color.basic.shadows) > 0.005 ||
        Math.abs(color.basic.whites ?? 0) > 0.005 ||
        Math.abs(color.basic.blacks ?? 0) > 0.005)
  );
  const isColorModified = Boolean(
    color &&
      (Math.abs(color.whiteBalance.temperature) > 0.005 ||
        Math.abs(color.whiteBalance.tint) > 0.005 ||
        Math.abs(color.presence?.vibrance ?? 0) > 0.005 ||
        Math.abs(color.presence?.saturation ?? 0) > 0.005 ||
        Math.abs(color.presence?.dehaze ?? 0) > 0.005)
  );
  const isCurvesModified = Boolean(
    color &&
      (["master", "red", "green", "blue"] as CurveChannel[]).some((ch) => {
        const pts = color.curves[ch];
        return (
          pts.length !== 2 ||
          pts[0][0] !== 0 ||
          pts[0][1] !== 0 ||
          pts[1][0] !== 1 ||
          pts[1][1] !== 1
        );
      })
  );
  const isHslModified = Boolean(
    color &&
      HSL_BANDS.some((b) => {
        const v = color.hsl[b.key];
        return Math.abs(v.hue) > 0.005 || Math.abs(v.sat) > 0.005 || Math.abs(v.lum) > 0.005;
      })
  );
  const isColorGradingModified = Boolean(
    color?.colorGrading &&
      (["shadows", "midtones", "highlights"] as const).some((z) => {
        const w = color.colorGrading![z];
        return w.sat > 0.005 || Math.abs(w.lum) > 0.005;
      })
  );
  const isDetailModified = Boolean(
    color &&
      (Math.abs(color.detail?.clarity ?? 0) > 0.005 ||
        Math.abs(color.detail?.sharpen ?? 0) > 0.005 ||
        Math.abs(color.detail?.noiseReduction ?? 0) > 0.005)
  );
  const isOpticsModified = Boolean(
    color &&
      (Math.abs(color.lens?.distortion ?? 0) > 0.005 ||
        Math.abs(color.lens?.chromaticAberration ?? 0) > 0.005 ||
        Math.abs(color.lens?.vignette ?? 0) > 0.005)
  );
  const isEffectsModified = Boolean(
    color &&
      (Math.abs(color.effects?.grainAmount ?? 0) > 0.005 ||
        Math.abs(color.effects?.glow ?? 0) > 0.005 ||
        Math.abs(color.effects?.fade ?? 0) > 0.005)
  );
  const isCalibrationModified = Boolean(
    color?.calibration &&
      (Math.abs(color.calibration.shadowTint) > 0.005 ||
        Math.abs(color.calibration.redHue) > 0.005 ||
        Math.abs(color.calibration.redSat) > 0.005 ||
        Math.abs(color.calibration.greenHue) > 0.005 ||
        Math.abs(color.calibration.greenSat) > 0.005 ||
        Math.abs(color.calibration.blueHue) > 0.005 ||
        Math.abs(color.calibration.blueSat) > 0.005)
  );
  const isLutModified = Boolean(color?.lut.filePath && color.lut.intensity > 0);

  const handleTogglePanel = (tab: InspectorTab) => {
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  return (
    <div className="flex shrink-0 border-l border-studio-border bg-studio-panel">
      {/* Expandable Tool Drawer */}
      {activeTab !== null && (
        <aside className="flex w-72 shrink-0 flex-col border-r border-studio-border bg-studio-panel">
          {/* Panel header */}
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-studio-border bg-studio-bg/50 px-3">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-300">
              {activeTab === "color" ? (
                <>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Chỉnh sửa (Edit)
                </>
              ) : activeTab === "presets" ? (
                <>
                  <Bookmark className="h-3.5 w-3.5" />
                  Preset màu
                </>
              ) : activeTab === "reshape" ? (
                <>
                  <UserRound className="h-3.5 w-3.5" />
                  Nắn mặt (Reshape)
                </>
              ) : (
                <>
                  <FileJson2 className="h-3.5 w-3.5" />
                  Metadata &amp; Sidecar
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setActiveTab(null)}
              title="Thu gọn bảng công cụ"
              className="rounded p-0.5 text-studio-muted transition hover:bg-studio-border hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Pinned Real-time Histogram */}
          {sidecar && activeTab === "color" && (
            <div className="shrink-0 border-b border-studio-border bg-studio-panel/95 px-2.5 py-2">
              <HistogramPanel />
            </div>
          )}

          {/* Scrollable controls */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5 text-xs">
        {activeTab === "presets" ? (
          <PresetPanel />
        ) : !sidecar ? (
          <div className="rounded-lg border border-dashed border-studio-border p-4 text-center text-[11px] text-studio-muted">
            Mở và chọn một ảnh để bắt đầu chỉnh sửa.
          </div>
        ) : activeTab === "color" && color ? (
          <div className="space-y-1.5">
            {/* Color Header Row */}
            <div className="flex items-center justify-between pb-1">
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

            {/* Smart Auto-Analysis Suggestions */}
            <div className="pb-1">
              <AutoSuggestionsCard />
            </div>

            {/* Light (Ánh sáng) */}
            <AccordionSection
              title="Light (Ánh sáng)"
              isOpen={openSections.light}
              onToggle={() => toggleSection("light")}
              modified={isLightModified}
              onReset={() => resetColorGroup("basic")}
            >
              <StudioSlider
                label="Exposure (EV)"
                value={color.basic.exposure}
                min={-3}
                max={3}
                step={0.05}
                trackGradient="linear-gradient(to right, #09090b, #3f3f46 25%, #8b8b96 50%, #d4d4d8 75%, #ffffff)"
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
                trackGradient="linear-gradient(to right, #71717a 0%, #9ca3af 38%, #27272a 55%, #f4f4f5 100%)"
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
                trackGradient="linear-gradient(to right, #52525b, #a1a1aa 45%, #fef9c3 78%, #ffffff)"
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
                trackGradient="linear-gradient(to right, #09090b, #27272a 32%, #71717a 72%, #d4d4d8)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.shadows = v;
                  })
                }
              />
              <StudioSlider
                label="Whites"
                value={color.basic.whites ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #71717a, #d4d4d8 50%, #ffffff)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.whites = v;
                  })
                }
              />
              <StudioSlider
                label="Blacks"
                value={color.basic.blacks ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #000000, #27272a 50%, #71717a)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.basic.blacks = v;
                  })
                }
              />
            </AccordionSection>

            {/* Color (White Balance + Presence) */}
            <AccordionSection
              title="Color (Màu sắc)"
              isOpen={openSections.color}
              onToggle={() => toggleSection("color")}
              modified={isColorModified}
              onReset={() => {
                resetColorGroup("whiteBalance");
                resetColorGroup("presence");
              }}
            >
              <StudioSlider
                label="Temperature (Nhiệt độ)"
                value={color.whiteBalance.temperature}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #2563eb, #60a5fa 28%, #e4e4e7 50%, #fbbf24 72%, #f97316)"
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
                trackGradient="linear-gradient(to right, #10b981, #6ee7b7 28%, #e4e4e7 50%, #f0abfc 72%, #d946ef)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.whiteBalance.tint = v;
                  })
                }
              />
              <div className="space-y-2 border-t border-studio-border/50 pt-2">
                <StudioSlider
                  label="Vibrance (Rực rỡ tự nhiên)"
                  value={color.presence?.vibrance ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #52525b, #94a3b8 32%, #38bdf8 62%, #a855f7 82%, #f43f5e)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.presence = {
                        ...createDefaultPresence(),
                        ...(c.presence ?? {}),
                        vibrance: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Saturation (Bão hòa màu)"
                  value={color.presence?.saturation ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #52525b, #a1a1aa 35%, #22c55e 58%, #eab308 78%, #ef4444)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.presence = {
                        ...createDefaultPresence(),
                        ...(c.presence ?? {}),
                        saturation: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Dehaze (Khử sương mù)"
                  value={color.presence?.dehaze ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #d4d4d8, #94a3b8 45%, #334155 75%, #0f172a)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.presence = {
                        ...createDefaultPresence(),
                        ...(c.presence ?? {}),
                        dehaze: v,
                      };
                    })
                  }
                />
              </div>
            </AccordionSection>

            {/* Effects (Hiệu ứng) */}
            <AccordionSection
              title="Effects (Hiệu ứng)"
              isOpen={openSections.effects}
              onToggle={() => toggleSection("effects")}
              modified={isEffectsModified}
              onReset={() => resetColorGroup("effects")}
            >
              <StudioSlider
                label="Grain Amount (Hạt film)"
                value={color.effects?.grainAmount ?? 0}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0}
                trackGradient="linear-gradient(to right, #27272a, #71717a 55%, #e4e4e7)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.effects = {
                      ...createDefaultEffects(),
                      ...(c.effects ?? {}),
                      grainAmount: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Grain Size (Kích thước hạt)"
                value={color.effects?.grainSize ?? 0.35}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.35}
                trackGradient="linear-gradient(to right, #3f3f46, #a1a1aa 60%, #f4f4f5)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.effects = {
                      ...createDefaultEffects(),
                      ...(c.effects ?? {}),
                      grainSize: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Grain Roughness (Độ thô hạt)"
                value={color.effects?.grainRoughness ?? 0.5}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.5}
                trackGradient="linear-gradient(to right, #3f3f46, #94a3b8 55%, #e2e8f0)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.effects = {
                      ...createDefaultEffects(),
                      ...(c.effects ?? {}),
                      grainRoughness: v,
                    };
                  })
                }
              />
              <div className="space-y-2 border-t border-studio-border/50 pt-2">
                <StudioSlider
                  label="Orton Glow (Ánh sương)"
                  value={color.effects?.glow ?? 0}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0}
                  trackGradient="linear-gradient(to right, #3f3f46, #fde68a 60%, #fffbeb)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.effects = {
                        ...createDefaultEffects(),
                        ...(c.effects ?? {}),
                        glow: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Fade (Mờ film / Lift Blacks)"
                  value={color.effects?.fade ?? 0}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0}
                  trackGradient="linear-gradient(to right, #09090b, #52525b 50%, #a1a1aa)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.effects = {
                        ...createDefaultEffects(),
                        ...(c.effects ?? {}),
                        fade: v,
                      };
                    })
                  }
                />
              </div>
            </AccordionSection>

            {/* Curve (Tone Curve) */}
            <AccordionSection
              title="Curve (Đường cong)"
              isOpen={openSections.curves}
              onToggle={() => toggleSection("curves")}
              modified={isCurvesModified}
              onReset={() => resetColorGroup("curves")}
            >
              <div className="grid grid-cols-4 gap-1">
                {(["master", "red", "green", "blue"] as CurveChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setActiveCurveChannel(ch)}
                    className={`rounded border py-1 text-[10px] font-medium capitalize transition ${
                      activeCurveChannel === ch
                        ? "border-studio-accent bg-studio-accent/20 text-white"
                        : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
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
            </AccordionSection>

            {/* Color Mixer (HSL 8 bands) */}
            <AccordionSection
              title="Color Mixer (HSL)"
              isOpen={openSections.hsl}
              onToggle={() => toggleSection("hsl")}
              modified={isHslModified}
              onReset={() => resetColorGroup("hsl")}
            >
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
                  label={`${activeHslBandObj.label} — Hue`}
                  value={color.hsl[activeHslBand].hue}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient={hslGradients.hue}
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
                  trackGradient={hslGradients.sat}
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
                  trackGradient={hslGradients.lum}
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.hsl[activeHslBand].lum = v;
                    })
                  }
                />
              </div>
            </AccordionSection>

            {/* Color Grading (3-Way) */}
            {(() => {
              const cg = cloneColorGrading(color.colorGrading);
              const wheel = cg[activeCgZone];
              const zones: { key: "shadows" | "midtones" | "highlights"; label: string }[] = [
                { key: "shadows", label: "Shadows" },
                { key: "midtones", label: "Midtones" },
                { key: "highlights", label: "Highlights" },
              ];
              const wheelSatGrad = `linear-gradient(to right, #71717a, hsl(${Math.round(
                wheel.hue
              )}, 90%, 55%))`;
              return (
                <AccordionSection
                  title="Color Grading (3-Way)"
                  isOpen={openSections.colorGrading}
                  onToggle={() => toggleSection("colorGrading")}
                  modified={isColorGradingModified}
                  onReset={() => resetColorGroup("colorGrading")}
                >
                  <div className="grid grid-cols-3 gap-1">
                    {zones.map((z) => {
                      const zVal = cg[z.key];
                      const active = activeCgZone === z.key;
                      const modified = zVal.sat > 0.005 || Math.abs(zVal.lum) > 0.005;
                      return (
                        <button
                          key={z.key}
                          type="button"
                          onClick={() => setActiveCgZone(z.key)}
                          className={`relative flex items-center justify-center gap-1 rounded border py-1 text-[10px] font-medium transition ${
                            active
                              ? "border-studio-accent bg-studio-accent/20 text-white"
                              : "border-studio-border bg-studio-bg text-studio-muted hover:text-white"
                          }`}
                        >
                          {modified && (
                            <span
                              className="h-1.5 w-1.5 rounded-full ring-1 ring-white/50"
                              style={{
                                backgroundColor:
                                  zVal.sat > 0.01
                                    ? `hsl(${Math.round(zVal.hue)}, 90%, 58%)`
                                    : "#7dd3fc",
                              }}
                            />
                          )}
                          {z.label}
                        </button>
                      );
                    })}
                  </div>

                  <ColorWheel
                    hue={wheel.hue}
                    sat={wheel.sat}
                    size={146}
                    onInteractionStart={pushUndoSnapshot}
                    onChange={(hue, sat) =>
                      updateColor((c) => {
                        const next = cloneColorGrading(c.colorGrading);
                        next[activeCgZone] = { ...next[activeCgZone], hue, sat };
                        c.colorGrading = next;
                      })
                    }
                    onReset={() =>
                      updateColor((c) => {
                        const next = cloneColorGrading(c.colorGrading);
                        next[activeCgZone] = { ...next[activeCgZone], hue: 0, sat: 0 };
                        c.colorGrading = next;
                      })
                    }
                  />

                  <div className="space-y-2 pt-0.5">
                    <StudioSlider
                      label="Hue"
                      value={wheel.hue}
                      min={0}
                      max={360}
                      step={1}
                      defaultValue={0}
                      format={(v) => `${Math.round(v)}°`}
                      trackGradient="linear-gradient(to right, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ec4899, #ef4444)"
                      onInteractionStart={pushUndoSnapshot}
                      onChange={(v) =>
                        updateColor((c) => {
                          const next = cloneColorGrading(c.colorGrading);
                          next[activeCgZone] = { ...next[activeCgZone], hue: v };
                          c.colorGrading = next;
                        })
                      }
                    />
                    <StudioSlider
                      label="Saturation"
                      value={wheel.sat}
                      min={0}
                      max={1}
                      step={0.01}
                      defaultValue={0}
                      trackGradient={wheelSatGrad}
                      onInteractionStart={pushUndoSnapshot}
                      onChange={(v) =>
                        updateColor((c) => {
                          const next = cloneColorGrading(c.colorGrading);
                          next[activeCgZone] = { ...next[activeCgZone], sat: v };
                          c.colorGrading = next;
                        })
                      }
                    />
                    <StudioSlider
                      label="Luminance"
                      value={wheel.lum}
                      min={-1}
                      max={1}
                      step={0.01}
                      defaultValue={0}
                      trackGradient="linear-gradient(to right, #09090b, #71717a 50%, #f4f4f5)"
                      onInteractionStart={pushUndoSnapshot}
                      onChange={(v) =>
                        updateColor((c) => {
                          const next = cloneColorGrading(c.colorGrading);
                          next[activeCgZone] = { ...next[activeCgZone], lum: v };
                          c.colorGrading = next;
                        })
                      }
                    />
                  </div>

                  <div className="space-y-2 border-t border-studio-border/50 pt-2">
                    <StudioSlider
                      label="Blending"
                      value={cg.blending}
                      min={0}
                      max={1}
                      step={0.01}
                      defaultValue={0.5}
                      trackGradient="linear-gradient(to right, #3f3f46, #94a3b8 55%, #e4e4e7)"
                      onInteractionStart={pushUndoSnapshot}
                      onChange={(v) =>
                        updateColor((c) => {
                          const next = cloneColorGrading(c.colorGrading);
                          next.blending = v;
                          c.colorGrading = next;
                        })
                      }
                    />
                    <StudioSlider
                      label="Balance"
                      value={cg.balance}
                      min={-1}
                      max={1}
                      step={0.01}
                      defaultValue={0}
                      trackGradient="linear-gradient(to right, #1e293b, #64748b 50%, #fef3c7)"
                      onInteractionStart={pushUndoSnapshot}
                      onChange={(v) =>
                        updateColor((c) => {
                          const next = cloneColorGrading(c.colorGrading);
                          next.balance = v;
                          c.colorGrading = next;
                        })
                      }
                    />
                  </div>
                </AccordionSection>
              );
            })()}

            {/* Detail (Chi tiết) */}
            <AccordionSection
              title="Detail (Chi tiết)"
              isOpen={openSections.detail}
              onToggle={() => toggleSection("detail")}
              modified={isDetailModified}
              onReset={() => resetColorGroup("detail")}
            >
              <StudioSlider
                label="Clarity (Rõ nét cục bộ)"
                value={color.detail?.clarity ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #71717a, #9ca3af 38%, #0ea5e9 70%, #f8fafc)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.detail = {
                      ...createDefaultDetail(),
                      ...(c.detail ?? {}),
                      clarity: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Sharpen (Độ sắc nét)"
                value={color.detail?.sharpen ?? 0}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0}
                trackGradient="linear-gradient(to right, #3f3f46, #38bdf8 55%, #f8fafc)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.detail = {
                      ...createDefaultDetail(),
                      ...(c.detail ?? {}),
                      sharpen: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Khử nhiễu (Noise Reduction)"
                value={color.detail?.noiseReduction ?? 0}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0}
                trackGradient="linear-gradient(to right, #3f3f46, #14b8a6 55%, #99f6e4)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.detail = {
                      ...createDefaultDetail(),
                      ...(c.detail ?? {}),
                      noiseReduction: v,
                    };
                  })
                }
              />
            </AccordionSection>

            {/* Optics (Ống kính) */}
            <AccordionSection
              title="Optics (Ống kính)"
              isOpen={openSections.optics}
              onToggle={() => toggleSection("optics")}
              modified={isOpticsModified}
              onReset={() => resetColorGroup("lens")}
            >
              <StudioSlider
                label="Độ méo len (Distortion)"
                value={color.lens?.distortion ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #6366f1, #818cf8 25%, #e4e4e7 50%, #fb923c 75%, #ea580c)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.lens = {
                      ...createDefaultLens(),
                      ...(c.lens ?? {}),
                      distortion: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Viền màu (Chromatic Aberration)"
                value={color.lens?.chromaticAberration ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #06b6d4, #67e8f9 25%, #e4e4e7 50%, #f472b6 75%, #e11d48)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.lens = {
                      ...createDefaultLens(),
                      ...(c.lens ?? {}),
                      chromaticAberration: v,
                    };
                  })
                }
              />
              <StudioSlider
                label="Vignette (Tối / sáng góc)"
                value={color.lens?.vignette ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #09090b, #3f3f46 35%, #a1a1aa 65%, #f4f4f5)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.lens = {
                      ...createDefaultLens(),
                      ...(c.lens ?? {}),
                      vignette: v,
                    };
                  })
                }
              />
            </AccordionSection>

            {/* Calibration (Cân chỉnh RGB Primary) */}
            <AccordionSection
              title="Calibration (Cân chỉnh RGB)"
              isOpen={openSections.calibration}
              onToggle={() => toggleSection("calibration")}
              modified={isCalibrationModified}
              onReset={() => resetColorGroup("calibration")}
            >
              <StudioSlider
                label="Shadows Tint"
                value={color.calibration?.shadowTint ?? 0}
                min={-1}
                max={1}
                step={0.01}
                trackGradient="linear-gradient(to right, #10b981, #d4d4d8 50%, #e879f9)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.calibration = {
                      ...createDefaultCalibration(),
                      ...(c.calibration ?? {}),
                      shadowTint: v,
                    };
                  })
                }
              />

              <div className="space-y-1.5 border-t border-studio-border/50 pt-2">
                <div className="text-[10px] font-medium text-red-300">Red Primary</div>
                <StudioSlider
                  label="Hue"
                  value={color.calibration?.redHue ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #ec4899, #ef4444 50%, #f97316)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        redHue: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Saturation"
                  value={color.calibration?.redSat ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #52525b, #ef4444)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        redSat: v,
                      };
                    })
                  }
                />
              </div>

              <div className="space-y-1.5 border-t border-studio-border/50 pt-2">
                <div className="text-[10px] font-medium text-emerald-300">Green Primary</div>
                <StudioSlider
                  label="Hue"
                  value={color.calibration?.greenHue ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #eab308, #22c55e 50%, #06b6d4)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        greenHue: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Saturation"
                  value={color.calibration?.greenSat ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #52525b, #22c55e)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        greenSat: v,
                      };
                    })
                  }
                />
              </div>

              <div className="space-y-1.5 border-t border-studio-border/50 pt-2">
                <div className="text-[10px] font-medium text-sky-300">Blue Primary</div>
                <StudioSlider
                  label="Hue"
                  value={color.calibration?.blueHue ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #06b6d4, #3b82f6 50%, #a855f7)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        blueHue: v,
                      };
                    })
                  }
                />
                <StudioSlider
                  label="Saturation"
                  value={color.calibration?.blueSat ?? 0}
                  min={-1}
                  max={1}
                  step={0.01}
                  trackGradient="linear-gradient(to right, #52525b, #3b82f6)"
                  onInteractionStart={pushUndoSnapshot}
                  onChange={(v) =>
                    updateColor((c) => {
                      c.calibration = {
                        ...createDefaultCalibration(),
                        ...(c.calibration ?? {}),
                        blueSat: v,
                      };
                    })
                  }
                />
              </div>
            </AccordionSection>

            {/* 3D LUT (.cube) */}
            <AccordionSection
              title="3D LUT (.cube)"
              isOpen={openSections.lut}
              onToggle={() => toggleSection("lut")}
              modified={isLutModified}
              onReset={() => resetColorGroup("lut")}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onLoadLutFile}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-studio-border bg-studio-bg px-2 py-1.5 text-[11px] hover:bg-studio-border"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                  Nạp file .cube
                </button>
                {loadedLut && (
                  <button
                    type="button"
                    onClick={() => resetColorGroup("lut")}
                    className="rounded-md border border-studio-border bg-studio-bg p-1.5 text-studio-muted hover:text-white"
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
                trackGradient="linear-gradient(to right, #3f3f46, #38bdf8 55%, #818cf8)"
                onInteractionStart={pushUndoSnapshot}
                onChange={(v) =>
                  updateColor((c) => {
                    c.lut.intensity = v;
                    if (c.lut.filePath) c.lut.enabled = v > 0;
                  })
                }
              />
            </AccordionSection>
          </div>
        ) : activeTab === "reshape" && reshape && activeReshapeValues ? (
          <>
            {/* Local AI Execution Provider Status */}
            <section className="space-y-2 rounded-lg border border-studio-border bg-studio-elevated/50 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <Cpu className="h-3.5 w-3.5 text-sky-400" />
                  MediaPipe 478 (100% Local)
                </span>
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                  {faceAnalysis?.executionProvider ??
                    (visionStatus?.ep.forceCpuOnly ? "CPU (WASM)" : "GPU → CPU")}
                </span>
              </div>

              <div className="space-y-1 text-[10px] text-studio-muted">
                <div>Model: face_landmarker.task (offline, 0đ API)</div>
                <div>Auto-fallback: WebGL2 GPU → WASM CPU</div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[10px] text-studio-muted">
                <input
                  type="checkbox"
                  checked={visionStatus?.ep.forceCpuOnly ?? false}
                  onChange={(e) => onToggleForceCpu(e.target.checked)}
                  className="accent-blue-500"
                />
                Ép chế độ CPU (WASM) nếu GPU/driver lỗi
              </label>

              <div className="grid grid-cols-[1fr_auto] gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onAnalyzeFaces(false)}
                  disabled={isAnalyzingFaces}
                  className="flex items-center justify-center gap-1.5 rounded-md bg-studio-accent px-2 py-1.5 text-[11px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  <ScanFace className="h-3.5 w-3.5" />
                  {isAnalyzingFaces ? "Đang nhận diện..." : "Phân tích mặt"}
                </button>
                <button
                  type="button"
                  onClick={onSeedDemoFaces}
                  disabled={isAnalyzingFaces}
                  title="Bỏ qua cache và chạy lại nhận diện khuôn mặt"
                  className="flex items-center justify-center rounded-md border border-studio-border bg-studio-panel px-2.5 py-1.5 text-[10px] text-studio-text transition hover:bg-studio-border disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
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
                    {showLandmarksOverlay ? "Ẩn điểm mốc" : "Hiện điểm mốc"}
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
        ) : activeTab === "info" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-studio-border/80 pb-2 text-[11px]">
              <span className="font-medium text-studio-muted">Trạng thái Sidecar</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  isSavingSidecar
                    ? "bg-sky-500/20 text-sky-300"
                    : isDirty
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-emerald-500/20 text-emerald-300"
                }`}
              >
                {isSavingSidecar ? "Đang lưu..." : isDirty ? "Chưa lưu" : "Đã lưu"}
              </span>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold">Độ phân giải Proxy</div>
              <div className="grid grid-cols-2 gap-1.5">
                {([1280, 1600] as ProxyMaxEdge[]).map((edge) => (
                  <button
                    key={edge}
                    type="button"
                    onClick={() => onChangeProxyEdge(edge)}
                    className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                      proxyMaxEdge === edge
                        ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                        : "border-studio-border bg-studio-bg text-studio-muted hover:text-studio-text"
                    }`}
                  >
                    Proxy {edge}px
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={resetView}
                className="w-full rounded-md border border-studio-border bg-studio-bg py-1 text-[10px] text-studio-text hover:bg-studio-border"
              >
                Vừa khung (Reset Zoom/Pan)
              </button>
            </div>

            {activeImage && (
              <div className="grid grid-cols-[84px_1fr] gap-y-1.5 border-t border-studio-border/80 pt-2.5 text-[10px]">
                <span className="text-studio-muted">Định dạng</span>
                <span className="font-semibold uppercase text-amber-300">
                  {activeImage.format}
                </span>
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
              <div className="space-y-2 border-t border-studio-border/80 pt-2.5">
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
                    className="truncate rounded bg-studio-bg px-2 py-1 font-mono text-[9px] text-studio-muted"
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
                    className="flex items-center justify-center gap-1 rounded bg-emerald-600/20 py-1.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-50"
                  >
                    <Save className="h-3 w-3" />
                    Lưu ngay
                  </button>
                  <button
                    type="button"
                    onClick={onReloadSidecar}
                    className="flex items-center justify-center gap-1 rounded border border-studio-border bg-studio-bg py-1.5 text-[10px] text-studio-text hover:bg-studio-border"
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
                  <pre className="max-h-64 overflow-auto rounded bg-studio-bg p-2 font-mono text-[9px] leading-relaxed text-studio-muted">
                    {JSON.stringify(sidecar, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        ) : null}
          </div>
        </aside>
      )}

      {/* Far-right vertical icon rail (Adobe Camera Raw style) */}
      <nav
        aria-label="Thanh công cụ bên phải"
        className="flex w-11 shrink-0 flex-col items-center gap-1.5 bg-studio-bg/90 py-2"
      >
        {/* Top Editing Tools */}
        {railItems.map(({ key, label, icon: Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleTogglePanel(key)}
              aria-label={label}
              aria-pressed={isActive}
              title={label}
              className={`group relative flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                isActive
                  ? "border-studio-accent/70 bg-studio-accent/20 text-sky-300 shadow"
                  : "border-transparent text-studio-muted hover:border-studio-border hover:bg-studio-panel hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4" />
              {isActive && (
                <span className="absolute -right-[5px] top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-sky-400" />
              )}
              <span className="pointer-events-none absolute right-full top-1/2 z-50 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-studio-border bg-zinc-900/95 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100">
                {label}
              </span>
            </button>
          );
        })}

        {/* Bottom Utility Actions */}
        <div className="mt-auto flex flex-col items-center gap-1.5 border-t border-studio-border/80 pt-2">
          {lastBatchSyncBackups && lastBatchSyncBackups.length > 0 && (
            <button
              type="button"
              onClick={onUndoBatchSync}
              aria-label="Hoàn tác Batch Sync"
              title="Hoàn tác Batch Sync gần nhất"
              className="group relative flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/50 bg-amber-500/15 text-amber-300 transition hover:bg-amber-500/25"
            >
              <Undo2 className="h-4 w-4" />
              <span className="pointer-events-none absolute right-full top-1/2 z-50 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-studio-border bg-zinc-900/95 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100">
                Hoàn tác Batch Sync
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenBatchSync}
            disabled={targetSyncCount === 0 || !sidecar}
            aria-label={`Batch Sync (${targetSyncCount} ảnh đích)`}
            title={`Batch Sync (${targetSyncCount} ảnh đích)`}
            className="group relative flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-studio-muted transition hover:border-studio-border hover:bg-studio-panel hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Copy className="h-4 w-4" />
            {targetSyncCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-studio-accent px-0.5 text-[9px] font-semibold text-white">
                {targetSyncCount}
              </span>
            )}
            <span className="pointer-events-none absolute right-full top-1/2 z-50 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-studio-border bg-zinc-900/95 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100">
              Batch Sync ({targetSyncCount} ảnh đích)
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleTogglePanel("info")}
            aria-label="Metadata & Sidecar"
            aria-pressed={activeTab === "info"}
            title="Metadata & Sidecar"
            className={`group relative flex h-8 w-8 items-center justify-center rounded-lg border transition ${
              activeTab === "info"
                ? "border-studio-accent/70 bg-studio-accent/20 text-sky-300 shadow"
                : "border-transparent text-studio-muted hover:border-studio-border hover:bg-studio-panel hover:text-white"
            }`}
          >
            <FileJson2 className="h-4 w-4" />
            {sidecar && (
              <span
                className={`absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full ${
                  isSavingSidecar
                    ? "bg-sky-400"
                    : isDirty
                    ? "bg-amber-400"
                    : "bg-emerald-400"
                }`}
              />
            )}
            {activeTab === "info" && (
              <span className="absolute -right-[5px] top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-sky-400" />
            )}
            <span className="pointer-events-none absolute right-full top-1/2 z-50 mr-2 -translate-y-1/2 whitespace-nowrap rounded-md border border-studio-border bg-zinc-900/95 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100">
              Metadata &amp; Sidecar
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
