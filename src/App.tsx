import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Columns2,
  Download,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Redo2,
  Square,
  Trash2,
  Undo2,
} from "lucide-react";
import type { ImageEntry } from "./schemas/editState";
import { BatchSyncModal } from "./components/modals/BatchSyncModal";
import { ExportModal, type ExportOptions } from "./components/modals/ExportModal";
import { CanvasViewport } from "./components/workspace/CanvasViewport";
import { Filmstrip } from "./components/filmstrip/Filmstrip";
import { Inspector } from "./components/inspector/Inspector";
import type { SyncColorGroups } from "./engine/colorSpec";
import { detectFacesLocally } from "./engine/faceLandmarker";
import { parseCubeLut } from "./engine/LutLoader";
import { WebGLPipeline } from "./engine/WebGLPipeline";
import { useEditStore } from "./store/useEditStore";
import { useProjectStore, type ProxyMaxEdge } from "./store/useProjectStore";
import {
  batchSyncColorCmd,
  exportRenderedImageCmd,
  getCachedLandmarksCmd,
  getVisionStatusCmd,
  importFolderCmd,
  importImageCmd,
  isTauriRuntime,
  loadImageProxyCmd,
  loadSidecarCmd,
  pickCubeLutFile,
  pickExportFilePath,
  pickImageFile,
  pickImageFolder,
  readLutFileCmd,
  resolveLocalImageUrl,
  restoreBatchSyncColorCmd,
  saveFaceAnalysisCmd,
  saveSidecarCmd,
  setForceCpuOnlyCmd,
} from "./utils/tauriBridge";

export default function App() {
  const images = useProjectStore((s) => s.images);
  const activeId = useProjectStore((s) => s.activeId);
  const selectedIds = useProjectStore((s) => s.selectedIds);
  const proxyMaxEdge = useProjectStore((s) => s.proxyMaxEdge);
  const isImporting = useProjectStore((s) => s.isImporting);
  const importProgress = useProjectStore((s) => s.importProgress);
  const statusMessage = useProjectStore((s) => s.statusMessage);
  const errorMessage = useProjectStore((s) => s.errorMessage);
  const addImages = useProjectStore((s) => s.addImages);
  const addImageStreaming = useProjectStore((s) => s.addImageStreaming);
  const upsertImage = useProjectStore((s) => s.upsertImage);
  const setActiveId = useProjectStore((s) => s.setActiveId);
  const toggleSelectId = useProjectStore((s) => s.toggleSelectId);
  const setProxyMaxEdge = useProjectStore((s) => s.setProxyMaxEdge);
  const setImporting = useProjectStore((s) => s.setImporting);
  const setImportProgress = useProjectStore((s) => s.setImportProgress);
  const setStatus = useProjectStore((s) => s.setStatus);
  const setError = useProjectStore((s) => s.setError);
  const clearImages = useProjectStore((s) => s.clearImages);

  const compareMode = useEditStore((s) => s.compareMode);
  const zoom = useEditStore((s) => s.zoom);
  const sidecar = useEditStore((s) => s.sidecar);
  const isDirty = useEditStore((s) => s.isDirty);
  const undoStackLen = useEditStore((s) => s.undoStack.length);
  const redoStackLen = useEditStore((s) => s.redoStack.length);
  const lastBatchSyncBackups = useEditStore((s) => s.lastBatchSyncBackups);

  const setLoadedProxy = useEditStore((s) => s.setLoadedProxy);
  const setSidecar = useEditStore((s) => s.setSidecar);
  const setLoadingProxy = useEditStore((s) => s.setLoadingProxy);
  const setSavingSidecar = useEditStore((s) => s.setSavingSidecar);
  const markClean = useEditStore((s) => s.markClean);
  const setLastSavedAt = useEditStore((s) => s.setLastSavedAt);
  const setLoadedLut = useEditStore((s) => s.setLoadedLut);
  const setLastBatchSyncBackups = useEditStore((s) => s.setLastBatchSyncBackups);
  const setVisionStatus = useEditStore((s) => s.setVisionStatus);
  const setFaceAnalysis = useEditStore((s) => s.setFaceAnalysis);
  const setAnalyzingFaces = useEditStore((s) => s.setAnalyzingFaces);
  const setVisionError = useEditStore((s) => s.setVisionError);
  const undo = useEditStore((s) => s.undo);
  const redo = useEditStore((s) => s.redo);
  const setCompareMode = useEditStore((s) => s.setCompareMode);
  const setHoldOriginal = useEditStore((s) => s.setHoldOriginal);
  const resetView = useEditStore((s) => s.resetView);
  const clearActive = useEditStore((s) => s.clearActive);

  const [showBatchSyncModal, setShowBatchSyncModal] = useState(false);
  const [isSyncingBatch, setIsSyncingBatch] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const loadTokenRef = useRef(0);
  const loadedLutPathRef = useRef<string | null>(null);
  const activePipelineRef = useRef<WebGLPipeline | null>(null);

  // Fetch local AI Execution Provider & model status on startup
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getVisionStatusCmd()
      .then((status) => setVisionStatus(status))
      .catch(() => {});
  }, [setVisionStatus]);

  // Listen to progressive folder import events so photo #1 opens immediately while rest stream in
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const unlisteners: (() => void)[] = [];

    void Promise.all([
      listen<{ total: number }>("import-started", (e) => {
        if (!active) return;
        setImportProgress({ done: 0, total: e.payload.total, fileName: "" });
        setStatus(`Đang nạp 0/${e.payload.total} ảnh...`);
      }),
      listen<{
        done: number;
        total: number;
        fileName: string;
        entry: ImageEntry | null;
      }>("import-progress", (e) => {
        if (!active) return;
        const { done, total, fileName, entry } = e.payload;
        setImportProgress({ done, total, fileName });
        setStatus(`Đang nạp (${done}/${total}): ${fileName}`);
        if (entry) {
          addImageStreaming(entry);
        }
      }),
      listen<{ total: number }>("import-finished", (e) => {
        if (!active) return;
        setImportProgress(null);
        setStatus(`Đã nạp xong ${e.payload.total} ảnh`);
      }),
    ]).then((fns) => {
      if (!active) {
        fns.forEach((u) => u());
      } else {
        unlisteners.push(...fns);
      }
    });

    return () => {
      active = false;
      unlisteners.forEach((u) => u());
    };
  }, [addImageStreaming, setImportProgress, setStatus]);

  const loadLutFromPath = useCallback(
    async (filePath: string | null) => {
      if (!filePath || !isTauriRuntime()) {
        loadedLutPathRef.current = null;
        setLoadedLut(null);
        return;
      }
      if (loadedLutPathRef.current === filePath) return;
      try {
        const text = await readLutFileCmd(filePath);
        const parsed = parseCubeLut(text, filePath.split(/[/\\]/).pop());
        loadedLutPathRef.current = filePath;
        setLoadedLut(parsed);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [setError, setLoadedLut]
  );

  const loadActiveImageProxy = useCallback(
    async (imageId: string, maxEdge: ProxyMaxEdge) => {
      const target = useProjectStore.getState().images.find((i) => i.id === imageId);
      if (!target || !isTauriRuntime()) return;

      const token = ++loadTokenRef.current;
      setLoadingProxy(true);
      setError(null);
      try {
        const res = await loadImageProxyCmd(target.absolutePath, maxEdge);
        if (token !== loadTokenRef.current) return;
        upsertImage(res.entry);
        setLoadedProxy({
          sidecar: res.sidecar,
          sidecarPath: res.entry.sidecarPath,
          proxyUrl: resolveLocalImageUrl(res.proxyPath),
          proxyWidth: res.proxyWidth,
          proxyHeight: res.proxyHeight,
        });
        await loadLutFromPath(res.sidecar.color.lut.filePath);
        // Load cached face landmarks instantly if already analyzed by real detector (< 30 ms)
        const cached = await getCachedLandmarksCmd(target.absolutePath);
        if (
          token === loadTokenRef.current &&
          cached &&
          cached.faces.length > 0 &&
          !cached.meshModel.includes("_manual")
        ) {
          setFaceAnalysis(cached);
        }
        setStatus(`Đang mở: ${res.entry.fileName} (${res.proxyWidth}×${res.proxyHeight} proxy)`);
      } catch (err) {
        if (token !== loadTokenRef.current) return;
        setLoadingProxy(false);
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [loadLutFromPath, setError, setFaceAnalysis, setLoadedProxy, setLoadingProxy, setStatus, upsertImage]
  );

  // Load proxy whenever activeId or proxyMaxEdge changes
  useEffect(() => {
    if (!activeId) {
      clearActive();
      return;
    }
    void loadActiveImageProxy(activeId, proxyMaxEdge);
  }, [activeId, proxyMaxEdge, loadActiveImageProxy, clearActive]);

  // Keep loaded LUT texture synced when color.lut.filePath changes (e.g. Undo/Reset)
  useEffect(() => {
    const lutPath = sidecar?.color.lut.filePath ?? null;
    if (!lutPath) {
      loadedLutPathRef.current = null;
      setLoadedLut(null);
    } else if (lutPath !== loadedLutPathRef.current) {
      void loadLutFromPath(lutPath);
    }
  }, [sidecar?.color.lut.filePath, loadLutFromPath, setLoadedLut]);

  // Debounced auto-save sidecar JSON when color changes
  useEffect(() => {
    if (!isDirty || !sidecar || !activeId || !isTauriRuntime()) return;
    const active = useProjectStore.getState().images.find((i) => i.id === activeId);
    if (!active) return;

    const timer = window.setTimeout(async () => {
      try {
        setSavingSidecar(true);
        const now = new Date().toISOString();
        const payload = { ...sidecar, updatedAt: now };
        const savedPath = await saveSidecarCmd(active.absolutePath, payload);
        markClean(now);
        upsertImage({ ...active, hasSidecar: true, sidecarPath: savedPath });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSavingSidecar(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [isDirty, sidecar, activeId, markClean, setError, setSavingSidecar, upsertImage]);

  // Global keyboard shortcuts: Space (hold original), Ctrl/Cmd+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT") return;

      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setHoldOriginal(true);
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((mod && e.key.toLowerCase() === "y") || (mod && e.shiftKey && e.key.toLowerCase() === "z")) {
        e.preventDefault();
        redo();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        if (useEditStore.getState().sidecar) {
          setShowExportModal(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setHoldOriginal(false);
    };
    const onBlur = () => setHoldOriginal(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [redo, setHoldOriginal, undo]);

  const handleOpenImage = async () => {
    if (!isTauriRuntime()) {
      setError("Hãy chạy qua ứng dụng desktop Tauri (pnpm tauri dev) để đọc file local.");
      return;
    }
    try {
      const path = await pickImageFile();
      if (!path) return;
      setImporting(true);
      setStatus("Đang nạp ảnh...");
      const entry = await importImageCmd(path);
      addImages([entry], true);
      setActiveId(entry.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleOpenFolder = async () => {
    if (!isTauriRuntime()) {
      setError("Hãy chạy qua ứng dụng desktop Tauri (pnpm tauri dev) để quét thư mục.");
      return;
    }
    try {
      const folder = await pickImageFolder();
      if (!folder) return;
      setImporting(true);
      setStatus("Đang quét thư mục & tạo thumbnail...");
      const entries = await importFolderCmd(folder);
      if (entries.length === 0) {
        setStatus("Không tìm thấy ảnh JPEG/PNG/RAW trong thư mục đã chọn.");
      } else {
        addImages(entries, true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleLoadLutFile = async () => {
    if (!isTauriRuntime() || !sidecar) return;
    try {
      const path = await pickCubeLutFile();
      if (!path) return;
      const text = await readLutFileCmd(path);
      const parsed = parseCubeLut(text, path.split(/[/\\]/).pop());
      loadedLutPathRef.current = path;
      setLoadedLut(parsed);
      useEditStore.getState().updateColor((c) => {
        c.lut.enabled = true;
        c.lut.id = parsed.title;
        c.lut.filePath = path;
        c.lut.intensity = c.lut.intensity > 0 ? c.lut.intensity : 0.7;
      }, true);
      setStatus(`Đã nạp 3D LUT: ${parsed.title} (${parsed.size}³)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmBatchSync = async (groups: SyncColorGroups) => {
    const active = images.find((i) => i.id === activeId);
    if (!active || !sidecar || !isTauriRuntime()) return;
    const targets = images.filter(
      (i) => i.id !== activeId && selectedIds.includes(i.id)
    );
    if (targets.length === 0) return;

    setIsSyncingBatch(true);
    setError(null);
    try {
      const result = await batchSyncColorCmd(
        sidecar.color,
        active.fileName,
        targets.map((t) => t.absolutePath),
        groups
      );
      setLastBatchSyncBackups(result.backups);
      for (const t of targets) {
        upsertImage({ ...t, hasSidecar: true });
      }
      setShowBatchSyncModal(false);
      setStatus(`Đã đồng bộ màu sang ${result.updatedCount} ảnh (có thể Undo)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSyncingBatch(false);
    }
  };

  const handleUndoBatchSync = async () => {
    if (!lastBatchSyncBackups || lastBatchSyncBackups.length === 0 || !isTauriRuntime()) return;
    try {
      const restored = await restoreBatchSyncColorCmd(lastBatchSyncBackups);
      setLastBatchSyncBackups(null);
      setStatus(`Đã hoàn tác Batch Sync cho ${restored} ảnh`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveSidecar = async () => {
    const active = images.find((i) => i.id === activeId);
    if (!active || !sidecar || !isTauriRuntime()) return;
    setSavingSidecar(true);
    setError(null);
    try {
      const updated = { ...sidecar, updatedAt: new Date().toISOString() };
      const savedPath = await saveSidecarCmd(active.absolutePath, updated);
      setSidecar(updated);
      markClean(updated.updatedAt);
      upsertImage({ ...active, hasSidecar: true, sidecarPath: savedPath });
      setStatus(`Đã lưu atomic sidecar: ${savedPath.split(/[/\\]/).pop()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSidecar(false);
    }
  };

  const handleReloadSidecar = async () => {
    const active = images.find((i) => i.id === activeId);
    if (!active || !isTauriRuntime()) return;
    try {
      const loaded = await loadSidecarCmd(active.absolutePath);
      if (loaded) {
        setSidecar(loaded);
        setLastSavedAt(loaded.updatedAt);
        setStatus(`Đã đọc lại sidecar của ${active.fileName}`);
      } else {
        setStatus("Ảnh chưa có file sidecar trên đĩa.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAnalyzeFaces = async (force: boolean) => {
    const active = images.find((i) => i.id === activeId);
    const currentProxyUrl = useEditStore.getState().proxyUrl;
    const forceCpu = useEditStore.getState().visionStatus?.ep.forceCpuOnly ?? false;
    if (!active || !currentProxyUrl || !isTauriRuntime()) return;

    setAnalyzingFaces(true);
    setVisionError(null);
    try {
      // Check deterministic disk/LRU cache first unless force re-analyze
      if (!force) {
        const cached = await getCachedLandmarksCmd(active.absolutePath);
        if (cached && cached.faces.length > 0 && cached.meshModel.includes("mediapipe_facelandmarker")) {
          setFaceAnalysis(cached);
          setStatus(
            `Đã nạp ${cached.faces.length} khuôn mặt từ Cache (${cached.executionProvider})`
          );
          return;
        }
      }

      setStatus("Đang nhận diện khuôn mặt bằng MediaPipe FaceLandmarker (478 điểm)...");
      const detected = await detectFacesLocally(currentProxyUrl, forceCpu);
      if (detected.faces.length === 0) {
        setFaceAnalysis(detected);
        setVisionError(
          "Không tìm thấy khuôn mặt rõ nét trong ảnh. Hãy thử ảnh chân dung chính diện/đủ sáng hoặc tắt/bật chế độ CPU-only."
        );
        return;
      }

      // Persist exact normalized landmarks into Rust atomic disk cache + LRU + sidecar
      const saved = await saveFaceAnalysisCmd(active.absolutePath, detected);
      setFaceAnalysis(saved);
      const vStatus = await getVisionStatusCmd();
      setVisionStatus(vStatus);
      setStatus(
        `Nhận diện thành công ${saved.faces.length} khuôn mặt (${saved.executionProvider} • Đã lưu cache)`
      );
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzingFaces(false);
    }
  };

  const handleSeedDemoFaces = async () => {
    // Re-analyze button hook (keeps props compatible)
    await handleAnalyzeFaces(true);
  };

  const handleToggleForceCpu = async (enabled: boolean) => {
    if (!isTauriRuntime()) return;
    try {
      const status = await setForceCpuOnlyCmd(enabled);
      setVisionStatus(status);
      setStatus(`Execution Provider: ${status.ep.activeLabel}`);
    } catch (err) {
      setVisionError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmExport = async (options: ExportOptions) => {
    const active = images.find((i) => i.id === activeId);
    const editState = useEditStore.getState();
    if (!active || !editState.proxyUrl || !editState.sidecar || !isTauriRuntime()) {
      setError("Không thể xuất ảnh khi chưa mở ảnh trong ứng dụng Tauri.");
      return;
    }

    const extMap = { jpeg: "jpg", png: "png", webp: "webp", tiff: "tif" } as const;
    const dot = active.fileName.lastIndexOf(".");
    const stem = dot > 0 ? active.fileName.slice(0, dot) : active.fileName;
    const defaultName = `${stem}${options.suffix}.${extMap[options.format]}`;

    const outputPath = await pickExportFilePath(defaultName, options.format);
    if (!outputPath) return;

    setIsExporting(true);
    setError(null);
    setStatus(`Đang xuất ${defaultName}...`);

    try {
      const exporter = activePipelineRef.current;
      if (!exporter) {
        throw new Error("Không tìm thấy pipeline WebGL2 đang hoạt động.");
      }

      const rendered = exporter.renderToRgba(
        {
          compareMode: "single",
          splitPosition: 0.5,
          showOriginal: false,
          zoom: 1,
          panX: 0,
          panY: 0,
          color: editState.sidecar.color,
          reshape: editState.sidecar.portrait.reshape,
          faces: editState.faceAnalysis?.faces ?? [],
          selectedFaceId: editState.selectedFaceId,
        },
        options.maxEdge
      );
      if (!rendered) {
        throw new Error("Không thể render ảnh xuất bằng WebGL2.");
      }

      // Restore visible viewport draw after offscreen FBO export
      exporter.render({
        compareMode: editState.compareMode,
        splitPosition: editState.splitPosition,
        showOriginal: editState.holdOriginal,
        zoom: editState.zoom,
        panX: editState.panX,
        panY: editState.panY,
        color: editState.sidecar.color,
        reshape: editState.sidecar.portrait.reshape,
        faces: editState.faceAnalysis?.faces ?? [],
        selectedFaceId: editState.selectedFaceId,
      });

      const result = await exportRenderedImageCmd({
        outputPath,
        width: rendered.width,
        height: rendered.height,
        rgbaBytes: rendered.rgba,
        format: options.format,
        quality: options.quality,
        colorSpace: options.colorSpace,
      });

      const kb = result.bytesWritten / 1024;
      const sizeLabel =
        kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${Math.round(kb)} KB`;
      const outName = result.outputPath.split(/[/\\]/).pop() ?? defaultName;
      setShowExportModal(false);
      setStatus(
        `Đã xuất: ${outName} (${result.width}×${result.height} • ${result.colorSpace} • ${sizeLabel})`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const activeImage = images.find((i) => i.id === activeId) ?? null;
  const targetSyncCount = selectedIds.filter((id) => id !== activeId).length;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-studio-bg text-studio-text">
      {/* Minimal Top Bar */}
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-studio-border bg-studio-panel px-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 pr-2">
            <div className="h-2.5 w-2.5 rounded-full bg-studio-accent" />
            <span className="text-sm font-semibold tracking-tight">QA-Retouch</span>
            <span className="rounded bg-studio-elevated px-1.5 py-0.5 text-[10px] text-sky-300">
              V0.3
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpenImage}
            disabled={isImporting}
            className="flex items-center gap-1.5 rounded-md border border-studio-border bg-studio-elevated px-2.5 py-1 text-xs font-medium transition hover:bg-studio-border disabled:opacity-50"
          >
            <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
            Mở ảnh
          </button>
          <button
            type="button"
            onClick={handleOpenFolder}
            disabled={isImporting}
            className="flex items-center gap-1.5 rounded-md border border-studio-border bg-studio-elevated px-2.5 py-1 text-xs font-medium transition hover:bg-studio-border disabled:opacity-60"
          >
            {isImporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
            ) : (
              <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
            )}
            {isImporting && importProgress
              ? `Đang nạp ${importProgress.done}/${importProgress.total}`
              : "Mở thư mục"}
          </button>
          {images.length > 0 && (
            <button
              type="button"
              onClick={clearImages}
              title="Xóa danh sách hiển thị (không xóa file gốc)"
              className="flex items-center gap-1 rounded-md border border-studio-border/70 px-2 py-1 text-xs text-studio-muted transition hover:bg-studio-border hover:text-studio-text"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Right status & Export action */}
        <div className="flex items-center gap-2">
          <div className="flex max-w-[300px] items-center justify-end gap-1.5 truncate text-right text-[11px] text-studio-muted">
            {isImporting && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-sky-400" />}
            {errorMessage ? (
              <span className="truncate text-red-300" title={errorMessage}>
                {errorMessage}
              </span>
            ) : (
              <span className="truncate" title={statusMessage}>
                {statusMessage}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={!sidecar || !activeImage || isExporting}
            onClick={() => setShowExportModal(true)}
            title="Xuất ảnh (Ctrl+Shift+E)"
            className="flex shrink-0 items-center gap-1.5 rounded-md bg-studio-accent px-2.5 py-1 text-xs font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Xuất ảnh
          </button>
        </div>
      </header>

      {/* Thin live import progress bar */}
      {isImporting && (
        <div className="h-0.5 w-full shrink-0 overflow-hidden bg-studio-bg">
          <div
            className="h-full bg-studio-accent transition-all duration-150"
            style={{
              width:
                importProgress && importProgress.total > 0
                  ? `${Math.max(4, Math.round((importProgress.done / importProgress.total) * 100))}%`
                  : "25%",
            }}
          />
        </div>
      )}

      {/* Main Workspace (Camera Raw layout: left column has Canvas + Control Bar + Filmstrip; right side has full-height Inspector + Tool Rail) */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <CanvasViewport
            onOpenImage={handleOpenImage}
            onOpenFolder={handleOpenFolder}
            onPipelineReady={(p) => {
              activePipelineRef.current = p;
            }}
          />

          {/* Camera Raw-style Canvas Control Strip */}
          <div className="flex h-9 shrink-0 items-center justify-between border-t border-studio-border bg-studio-panel/95 px-3">
            {/* Left: Zoom & Fit */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={resetView}
                title="Đưa ảnh về vừa khung (Reset Zoom/Pan)"
                className="rounded border border-studio-border/80 bg-studio-bg px-2 py-0.5 font-mono text-[11px] text-studio-muted transition hover:border-studio-accent/60 hover:text-studio-text"
              >
                {Math.round(zoom * 100)}%
              </button>
              <span className="hidden text-[10px] text-studio-muted sm:inline">
                Fit
              </span>
            </div>

            {/* Center: Before/After Compare */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCompareMode(compareMode === "split" ? "single" : "split")}
                title="Chuyển chế độ so sánh Trước / Sau (Split)"
                className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition ${
                  compareMode === "split"
                    ? "border-studio-accent bg-studio-accent/20 text-sky-200"
                    : "border-studio-border bg-studio-elevated text-studio-muted hover:text-studio-text"
                }`}
              >
                {compareMode === "split" ? (
                  <Columns2 className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                {compareMode === "split" ? "Split" : "Single"}
              </button>

              <button
                type="button"
                onPointerDown={() => setHoldOriginal(true)}
                onPointerUp={() => setHoldOriginal(false)}
                onPointerLeave={() => setHoldOriginal(false)}
                className="flex items-center gap-1.5 rounded border border-studio-border bg-studio-elevated px-2 py-1 text-[11px] text-studio-text transition hover:bg-studio-border active:border-amber-400/60 active:bg-amber-500/20"
                title="Nhấn giữ để xem ảnh gốc (hoặc giữ phím Space)"
              >
                <Eye className="h-3.5 w-3.5" />
                Gốc
              </button>
            </div>

            {/* Right: Undo / Redo */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={undo}
                disabled={undoStackLen === 0}
                title="Undo (Ctrl+Z)"
                className="rounded border border-studio-border bg-studio-elevated p-1 text-studio-text transition hover:bg-studio-border disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={redoStackLen === 0}
                title="Redo (Ctrl+Y)"
                className="rounded border border-studio-border bg-studio-elevated p-1 text-studio-text transition hover:bg-studio-border disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Bottom Thumbnail Filmstrip (under canvas, left of Inspector) */}
          <Filmstrip onSelectImage={toggleSelectId} />
        </div>

        <Inspector
          onSaveSidecar={handleSaveSidecar}
          onReloadSidecar={handleReloadSidecar}
          onChangeProxyEdge={(edge) => setProxyMaxEdge(edge)}
          onLoadLutFile={handleLoadLutFile}
          onOpenBatchSync={() => setShowBatchSyncModal(true)}
          onUndoBatchSync={handleUndoBatchSync}
          onAnalyzeFaces={handleAnalyzeFaces}
          onSeedDemoFaces={handleSeedDemoFaces}
          onToggleForceCpu={handleToggleForceCpu}
        />
      </main>

      {showBatchSyncModal && activeImage && (
        <BatchSyncModal
          sourceFileName={activeImage.fileName}
          targetCount={targetSyncCount}
          isSyncing={isSyncingBatch}
          onClose={() => setShowBatchSyncModal(false)}
          onConfirm={handleConfirmBatchSync}
        />
      )}

      {showExportModal && activeImage && (
        <ExportModal
          sourceFileName={activeImage.fileName}
          proxyWidth={useEditStore.getState().proxyWidth || activeImage.width}
          proxyHeight={useEditStore.getState().proxyHeight || activeImage.height}
          isExporting={isExporting}
          onClose={() => setShowExportModal(false)}
          onConfirm={handleConfirmExport}
        />
      )}
    </div>
  );
}
