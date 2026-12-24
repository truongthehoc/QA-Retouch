import { create } from "zustand";
import {
  cloneColorState,
  createDefaultCalibration,
  createDefaultColorGrading,
  createDefaultColorState,
  createDefaultCurves,
  createDefaultDetail,
  createDefaultEffects,
  createDefaultHsl,
  createDefaultLens,
  createDefaultPresence,
} from "../engine/colorSpec";
import { createDefaultReshapeParams } from "../engine/reshapeSpec";
import type { EditSuggestion } from "../engine/autoAnalyze";
import type { ParsedLut3D } from "../engine/LutLoader";
import type { HistogramData } from "../engine/WebGLPipeline";
import type {
  ColorState,
  EditState,
  FaceAnalysisResult,
  PortraitState,
  ReshapeParams,
  VisionStatus,
} from "../schemas/editState";
import type { BatchSyncTargetBackup } from "../utils/tauriBridge";

export type CompareMode = "split" | "single";
export type ColorGroupKey =
  | "whiteBalance"
  | "basic"
  | "presence"
  | "detail"
  | "lens"
  | "hsl"
  | "colorGrading"
  | "effects"
  | "calibration"
  | "curves"
  | "lut";

const MAX_UNDO_STACK = 40;

function cloneReshapeState(r: PortraitState["reshape"]): PortraitState["reshape"] {
  const overrides: Record<string, ReshapeParams> = {};
  for (const [k, v] of Object.entries(r.perFaceOverrides)) {
    overrides[k] = { ...v };
  }
  return {
    enabled: r.enabled,
    applyMode: r.applyMode,
    global: { ...r.global },
    perFaceOverrides: overrides,
  };
}

interface EditStore {
  sidecar: EditState | null;
  sidecarPath: string | null;
  proxyUrl: string | null;
  proxyWidth: number;
  proxyHeight: number;
  isLoadingProxy: boolean;
  isSavingSidecar: boolean;
  isDirty: boolean;
  lastSavedAt: string | null;

  loadedLut: ParsedLut3D | null;
  histogram: HistogramData | null;
  suggestions: EditSuggestion[];
  appliedSuggestionIds: string[];

  // V0.3 Vision & Reshape state
  visionStatus: VisionStatus | null;
  faceAnalysis: FaceAnalysisResult | null;
  isAnalyzingFaces: boolean;
  visionError: string | null;
  selectedFaceId: number | null;
  showLandmarksOverlay: boolean;

  undoStack: ColorState[];
  redoStack: ColorState[];
  lastBatchSyncBackups: BatchSyncTargetBackup[] | null;

  compareMode: CompareMode;
  splitPosition: number;
  holdOriginal: boolean;
  zoom: number;
  panX: number;
  panY: number;

  setLoadedProxy: (payload: {
    sidecar: EditState;
    sidecarPath: string;
    proxyUrl: string;
    proxyWidth: number;
    proxyHeight: number;
  }) => void;
  setSidecar: (sidecar: EditState | null) => void;
  setLoadingProxy: (val: boolean) => void;
  setSavingSidecar: (val: boolean) => void;
  setLastSavedAt: (iso: string) => void;
  markClean: (iso: string) => void;

  // Color mutations
  updateColor: (mutator: (draft: ColorState) => void, recordUndo?: boolean) => void;
  resetColorGroup: (group: ColorGroupKey) => void;
  resetAllColor: () => void;
  pushUndoSnapshot: () => void;
  undo: () => void;
  redo: () => void;
  setLoadedLut: (lut: ParsedLut3D | null) => void;
  setHistogram: (data: HistogramData | null) => void;
  setSuggestions: (items: EditSuggestion[]) => void;
  applySuggestion: (id: string) => void;
  applyAllSuggestions: () => void;

  // Vision & Reshape mutations
  setVisionStatus: (status: VisionStatus | null) => void;
  setFaceAnalysis: (analysis: FaceAnalysisResult | null) => void;
  setAnalyzingFaces: (val: boolean) => void;
  setVisionError: (msg: string | null) => void;
  setSelectedFaceId: (faceId: number | null) => void;
  setShowLandmarksOverlay: (val: boolean) => void;
  updateReshape: (mutator: (draft: PortraitState["reshape"]) => void) => void;
  updateActiveFaceReshape: (key: keyof ReshapeParams, value: number) => void;
  resetReshape: () => void;
  clearPerFaceOverride: (faceId: number) => void;

  setLastBatchSyncBackups: (backups: BatchSyncTargetBackup[] | null) => void;

  setCompareMode: (mode: CompareMode) => void;
  setSplitPosition: (pos: number) => void;
  setHoldOriginal: (val: boolean) => void;
  setZoom: (zoom: number) => void;
  setPan: (panX: number, panY: number) => void;
  resetView: () => void;
  clearActive: () => void;
}

export const useEditStore = create<EditStore>((set) => ({
  sidecar: null,
  sidecarPath: null,
  proxyUrl: null,
  proxyWidth: 0,
  proxyHeight: 0,
  isLoadingProxy: false,
  isSavingSidecar: false,
  isDirty: false,
  lastSavedAt: null,
  loadedLut: null,
  histogram: null,
  suggestions: [],
  appliedSuggestionIds: [],

  visionStatus: null,
  faceAnalysis: null,
  isAnalyzingFaces: false,
  visionError: null,
  selectedFaceId: null,
  showLandmarksOverlay: false,

  undoStack: [],
  redoStack: [],
  lastBatchSyncBackups: null,

  compareMode: "split",
  splitPosition: 0.5,
  holdOriginal: false,
  zoom: 1,
  panX: 0,
  panY: 0,

  setLoadedProxy: ({ sidecar, sidecarPath, proxyUrl, proxyWidth, proxyHeight }) =>
    set({
      sidecar,
      sidecarPath,
      proxyUrl,
      proxyWidth,
      proxyHeight,
      isLoadingProxy: false,
      isDirty: false,
      lastSavedAt: sidecar.updatedAt,
      faceAnalysis: null,
      visionError: null,
      selectedFaceId: null,
      undoStack: [],
      redoStack: [],
      zoom: 1,
      panX: 0,
      panY: 0,
    }),

  setSidecar: (sidecar) => set({ sidecar, isDirty: false }),
  setLoadingProxy: (val) => set({ isLoadingProxy: val }),
  setSavingSidecar: (val) => set({ isSavingSidecar: val }),
  setLastSavedAt: (iso) => set({ lastSavedAt: iso }),
  markClean: (iso) => set({ isDirty: false, lastSavedAt: iso }),

  pushUndoSnapshot: () =>
    set((state) => {
      if (!state.sidecar) return state;
      const snap = cloneColorState(state.sidecar.color);
      return {
        undoStack: [...state.undoStack, snap].slice(-MAX_UNDO_STACK),
        redoStack: [],
      };
    }),

  updateColor: (mutator, recordUndo = false) =>
    set((state) => {
      if (!state.sidecar) return state;
      const nextColor = cloneColorState(state.sidecar.color);
      const prevSnap = recordUndo ? cloneColorState(state.sidecar.color) : null;
      mutator(nextColor);
      return {
        sidecar: { ...state.sidecar, color: nextColor },
        isDirty: true,
        undoStack: prevSnap
          ? [...state.undoStack, prevSnap].slice(-MAX_UNDO_STACK)
          : state.undoStack,
        redoStack: prevSnap ? [] : state.redoStack,
      };
    }),

  resetColorGroup: (group) =>
    set((state) => {
      if (!state.sidecar) return state;
      const prevSnap = cloneColorState(state.sidecar.color);
      const nextColor = cloneColorState(state.sidecar.color);
      if (group === "whiteBalance") nextColor.whiteBalance = { temperature: 0, tint: 0 };
      else if (group === "basic") nextColor.basic = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 };
      else if (group === "presence") nextColor.presence = createDefaultPresence();
      else if (group === "detail") nextColor.detail = createDefaultDetail();
      else if (group === "lens") nextColor.lens = createDefaultLens();
      else if (group === "hsl") nextColor.hsl = createDefaultHsl();
      else if (group === "colorGrading") nextColor.colorGrading = createDefaultColorGrading();
      else if (group === "effects") nextColor.effects = createDefaultEffects();
      else if (group === "calibration") nextColor.calibration = createDefaultCalibration();
      else if (group === "curves") nextColor.curves = createDefaultCurves();
      else if (group === "lut") nextColor.lut = { enabled: false, id: null, filePath: null, intensity: 0 };
      return {
        sidecar: { ...state.sidecar, color: nextColor },
        loadedLut: group === "lut" ? null : state.loadedLut,
        isDirty: true,
        undoStack: [...state.undoStack, prevSnap].slice(-MAX_UNDO_STACK),
        redoStack: [],
      };
    }),

  resetAllColor: () =>
    set((state) => {
      if (!state.sidecar) return state;
      const prevSnap = cloneColorState(state.sidecar.color);
      return {
        sidecar: { ...state.sidecar, color: createDefaultColorState() },
        loadedLut: null,
        appliedSuggestionIds: [],
        isDirty: true,
        undoStack: [...state.undoStack, prevSnap].slice(-MAX_UNDO_STACK),
        redoStack: [],
      };
    }),

  undo: () =>
    set((state) => {
      if (!state.sidecar || state.undoStack.length === 0) return state;
      const prev = state.undoStack[state.undoStack.length - 1];
      const current = cloneColorState(state.sidecar.color);
      return {
        sidecar: { ...state.sidecar, color: prev },
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, current].slice(-MAX_UNDO_STACK),
        isDirty: true,
      };
    }),

  redo: () =>
    set((state) => {
      if (!state.sidecar || state.redoStack.length === 0) return state;
      const next = state.redoStack[state.redoStack.length - 1];
      const current = cloneColorState(state.sidecar.color);
      return {
        sidecar: { ...state.sidecar, color: next },
        redoStack: state.redoStack.slice(0, -1),
        undoStack: [...state.undoStack, current].slice(-MAX_UNDO_STACK),
        isDirty: true,
      };
    }),

  setLoadedLut: (lut) => set({ loadedLut: lut }),

  setVisionStatus: (visionStatus) => set({ visionStatus }),
  setFaceAnalysis: (faceAnalysis) =>
    set((state) => ({
      faceAnalysis,
      selectedFaceId:
        faceAnalysis && faceAnalysis.faces.length > 0
          ? state.selectedFaceId !== null &&
            faceAnalysis.faces.some((f) => f.faceId === state.selectedFaceId)
            ? state.selectedFaceId
            : faceAnalysis.faces[0].faceId
          : null,
    })),
  setAnalyzingFaces: (isAnalyzingFaces) => set({ isAnalyzingFaces }),
  setVisionError: (visionError) => set({ visionError }),
  setSelectedFaceId: (selectedFaceId) => set({ selectedFaceId }),
  setShowLandmarksOverlay: (showLandmarksOverlay) => set({ showLandmarksOverlay }),

  updateReshape: (mutator) =>
    set((state) => {
      if (!state.sidecar) return state;
      const nextReshape = cloneReshapeState(state.sidecar.portrait.reshape);
      mutator(nextReshape);
      return {
        sidecar: {
          ...state.sidecar,
          portrait: { ...state.sidecar.portrait, reshape: nextReshape },
        },
        isDirty: true,
      };
    }),

  updateActiveFaceReshape: (key, value) =>
    set((state) => {
      if (!state.sidecar) return state;
      const nextReshape = cloneReshapeState(state.sidecar.portrait.reshape);
      if (nextReshape.applyMode === "selected" && state.selectedFaceId !== null) {
        const fid = String(state.selectedFaceId);
        const existing = nextReshape.perFaceOverrides[fid] ?? { ...nextReshape.global };
        nextReshape.perFaceOverrides[fid] = { ...existing, [key]: value };
      } else {
        nextReshape.global[key] = value;
      }
      return {
        sidecar: {
          ...state.sidecar,
          portrait: { ...state.sidecar.portrait, reshape: nextReshape },
        },
        // Auto-hide landmark overlay while adjusting so user can inspect facial details clearly
        showLandmarksOverlay: false,
        isDirty: true,
      };
    }),

  resetReshape: () =>
    set((state) => {
      if (!state.sidecar) return state;
      return {
        sidecar: {
          ...state.sidecar,
          portrait: {
            ...state.sidecar.portrait,
            reshape: {
              enabled: true,
              applyMode: state.sidecar.portrait.reshape.applyMode,
              global: createDefaultReshapeParams(),
              perFaceOverrides: {},
            },
          },
        },
        isDirty: true,
      };
    }),

  clearPerFaceOverride: (faceId) =>
    set((state) => {
      if (!state.sidecar) return state;
      const nextReshape = cloneReshapeState(state.sidecar.portrait.reshape);
      delete nextReshape.perFaceOverrides[String(faceId)];
      return {
        sidecar: {
          ...state.sidecar,
          portrait: { ...state.sidecar.portrait, reshape: nextReshape },
        },
        isDirty: true,
      };
    }),

  setHistogram: (data) => set({ histogram: data }),
  setSuggestions: (items) => set({ suggestions: items, appliedSuggestionIds: [] }),
  applySuggestion: (id) =>
    set((state) => {
      if (!state.sidecar) return state;
      const item = state.suggestions.find((s) => s.id === id);
      if (!item) return state;
      const prevSnap = cloneColorState(state.sidecar.color);
      const nextColor = cloneColorState(state.sidecar.color);
      item.apply(nextColor);
      return {
        sidecar: { ...state.sidecar, color: nextColor },
        isDirty: true,
        appliedSuggestionIds: state.appliedSuggestionIds.includes(id)
          ? state.appliedSuggestionIds
          : [...state.appliedSuggestionIds, id],
        undoStack: [...state.undoStack, prevSnap].slice(-MAX_UNDO_STACK),
        redoStack: [],
      };
    }),
  applyAllSuggestions: () =>
    set((state) => {
      if (!state.sidecar || state.suggestions.length === 0) return state;
      const pending = state.suggestions.filter(
        (s) => !state.appliedSuggestionIds.includes(s.id)
      );
      if (pending.length === 0) return state;
      const prevSnap = cloneColorState(state.sidecar.color);
      const nextColor = cloneColorState(state.sidecar.color);
      for (const item of pending) {
        item.apply(nextColor);
      }
      return {
        sidecar: { ...state.sidecar, color: nextColor },
        isDirty: true,
        appliedSuggestionIds: state.suggestions.map((s) => s.id),
        undoStack: [...state.undoStack, prevSnap].slice(-MAX_UNDO_STACK),
        redoStack: [],
      };
    }),
  setLastBatchSyncBackups: (backups) => set({ lastBatchSyncBackups: backups }),

  setCompareMode: (mode) => set({ compareMode: mode }),
  setSplitPosition: (pos) =>
    set({ splitPosition: Math.max(0, Math.min(1, pos)) }),
  setHoldOriginal: (val) => set({ holdOriginal: val }),
  setZoom: (zoom) => set({ zoom: Math.max(0.2, Math.min(8, zoom)) }),
  setPan: (panX, panY) => set({ panX, panY }),
  resetView: () => set({ zoom: 1, panX: 0, panY: 0 }),
  clearActive: () =>
    set({
      sidecar: null,
      sidecarPath: null,
      proxyUrl: null,
      proxyWidth: 0,
      proxyHeight: 0,
      isLoadingProxy: false,
      isDirty: false,
      histogram: null,
      suggestions: [],
      appliedSuggestionIds: [],
      faceAnalysis: null,
      visionError: null,
      selectedFaceId: null,
      undoStack: [],
      redoStack: [],
    }),
}));
