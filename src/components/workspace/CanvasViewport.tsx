import { useEffect, useRef, useState } from "react";
import { ImagePlus, Loader2, MoveHorizontal } from "lucide-react";
import { analyzeImageHistogram } from "../../engine/autoAnalyze";
import { createIdentityLut3D } from "../../engine/LutLoader";
import { WebGLPipeline } from "../../engine/WebGLPipeline";
import { useEditStore } from "../../store/useEditStore";
import { useProjectStore } from "../../store/useProjectStore";

interface CanvasViewportProps {
  onOpenImage: () => void;
  onOpenFolder: () => void;
  onPipelineReady?: (pipeline: WebGLPipeline | null) => void;
}

export function CanvasViewport({
  onOpenImage,
  onOpenFolder,
  onPipelineReady,
}: CanvasViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipelineRef = useRef<WebGLPipeline | null>(null);

  const isImporting = useProjectStore((s) => s.isImporting);
  const importProgress = useProjectStore((s) => s.importProgress);
  const proxyUrl = useEditStore((s) => s.proxyUrl);
  const proxyWidth = useEditStore((s) => s.proxyWidth);
  const proxyHeight = useEditStore((s) => s.proxyHeight);
  const isLoadingProxy = useEditStore((s) => s.isLoadingProxy);
  const compareMode = useEditStore((s) => s.compareMode);
  const splitPosition = useEditStore((s) => s.splitPosition);
  const holdOriginal = useEditStore((s) => s.holdOriginal);
  const zoom = useEditStore((s) => s.zoom);
  const panX = useEditStore((s) => s.panX);
  const panY = useEditStore((s) => s.panY);
  const color = useEditStore((s) => s.sidecar?.color ?? null);
  const reshape = useEditStore((s) => s.sidecar?.portrait.reshape ?? null);
  const faceAnalysis = useEditStore((s) => s.faceAnalysis);
  const selectedFaceId = useEditStore((s) => s.selectedFaceId);
  const showLandmarksOverlay = useEditStore((s) => s.showLandmarksOverlay);
  const loadedLut = useEditStore((s) => s.loadedLut);

  const setZoom = useEditStore((s) => s.setZoom);
  const setPan = useEditStore((s) => s.setPan);
  const setSplitPosition = useEditStore((s) => s.setSplitPosition);
  const setSelectedFaceId = useEditStore((s) => s.setSelectedFaceId);
  const setHistogram = useEditStore((s) => s.setHistogram);
  const setSuggestions = useEditStore((s) => s.setSuggestions);
  const resetView = useEditStore((s) => s.resetView);

  const [webglError, setWebglError] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [vpSize, setVpSize] = useState({ w: 1, h: 1 });
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const histTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const pipeline = new WebGLPipeline(canvas);
      pipelineRef.current = pipeline;
      onPipelineReady?.(pipeline);
      setWebglError(null);
      return () => {
        if (histTimerRef.current !== null) {
          window.clearTimeout(histTimerRef.current);
          histTimerRef.current = null;
        }
        onPipelineReady?.(null);
        pipeline.dispose();
        pipelineRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : "Không thể khởi tạo WebGL2.");
    }
  }, []);

  const getRenderParams = () => {
    const state = useEditStore.getState();
    return {
      compareMode: state.compareMode,
      splitPosition: state.splitPosition,
      showOriginal: state.holdOriginal,
      zoom: state.zoom,
      panX: state.panX,
      panY: state.panY,
      color: state.sidecar?.color ?? null,
      reshape: state.sidecar?.portrait.reshape ?? null,
      faces: state.faceAnalysis?.faces ?? [],
      selectedFaceId: state.selectedFaceId,
    };
  };

  const updateHistogramNow = () => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    const data = pipeline.computeHistogram(getRenderParams());
    setHistogram(data);
  };

  const scheduleHistogram = (immediate = false) => {
    if (immediate) {
      if (histTimerRef.current !== null) {
        window.clearTimeout(histTimerRef.current);
        histTimerRef.current = null;
      }
      updateHistogramNow();
      return;
    }
    if (histTimerRef.current !== null) return;
    histTimerRef.current = window.setTimeout(() => {
      histTimerRef.current = null;
      updateHistogramNow();
    }, 50);
  };

  const renderCurrent = () => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    pipeline.render(getRenderParams());
  };

  useEffect(() => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    if (!proxyUrl) {
      pipeline.clearTexture();
      setHistogram(null);
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled || !pipelineRef.current) return;
      pipelineRef.current.setImage(img);
      renderCurrent();

      // Run histogram + auto-suggestions in the next animation frame so the image
      // paints immediately without blocking on FBO readPixels, then ensure the
      // visible framebuffer is freshly drawn.
      rafId = window.requestAnimationFrame(() => {
        if (cancelled || !pipelineRef.current) return;
        const origHist = pipelineRef.current.computeHistogram({
          ...getRenderParams(),
          showOriginal: true,
        });
        setSuggestions(analyzeImageHistogram(origHist));
        setHistogram(origHist);
        renderCurrent();
      });
    };
    img.onerror = () => {
      if (!cancelled) {
        setWebglError("Không thể tải ảnh proxy vào WebGL2 texture.");
      }
    };
    img.src = proxyUrl;

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [proxyUrl]);

  useEffect(() => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    pipeline.setLut3D(loadedLut ?? createIdentityLut3D());
    renderCurrent();
    if (proxyUrl) scheduleHistogram();
  }, [loadedLut]);

  useEffect(() => {
    renderCurrent();
  }, [
    compareMode,
    splitPosition,
    holdOriginal,
    zoom,
    panX,
    panY,
    color,
    reshape,
    faceAnalysis,
    selectedFaceId,
  ]);

  useEffect(() => {
    if (!proxyUrl) return;
    scheduleHistogram();
  }, [color, holdOriginal, reshape, faceAnalysis, selectedFaceId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setVpSize({ w: Math.max(el.clientWidth, 1), h: Math.max(el.clientHeight, 1) });
      renderCurrent();
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Compute exact CSS pixel rectangle of the fitted WebGL2 image for SVG landmark overlay
  const imageRect = (() => {
    if (!proxyUrl || proxyWidth <= 0 || proxyHeight <= 0) return null;
    const imgAspect = proxyWidth / proxyHeight;
    const vpAspect = vpSize.w / vpSize.h;
    const pad = 0.94;
    let drawW = vpSize.w * pad;
    let drawH = vpSize.h * pad;
    if (imgAspect > vpAspect) {
      drawH = drawW / imgAspect;
    } else {
      drawW = drawH * imgAspect;
    }
    drawW *= zoom;
    drawH *= zoom;
    const left = (vpSize.w - drawW) / 2 + panX;
    const top = (vpSize.h - drawH) / 2 + panY;
    return { left, top, width: drawW, height: drawH };
  })();

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!proxyUrl) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setZoom(zoom * factor);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!proxyUrl || e.button !== 0 || isDraggingSplit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, panX, panY };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingSplit && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const next = (e.clientX - rect.left) / Math.max(rect.width, 1);
      setSplitPosition(next);
      return;
    }
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPan(panStartRef.current.panX + dx, panStartRef.current.panY + dy);
  };

  const handlePointerUp = () => {
    setIsPanning(false);
    setIsDraggingSplit(false);
  };

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    containerRef.current?.setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={resetView}
      className={`relative flex-1 overflow-hidden bg-studio-bg ${
        proxyUrl ? (isPanning ? "cursor-grabbing" : "cursor-grab") : ""
      }`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Face bounding boxes & key landmark anchors overlay */}
      {proxyUrl &&
        showLandmarksOverlay &&
        !holdOriginal &&
        imageRect &&
        faceAnalysis &&
        faceAnalysis.faces.length > 0 && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 ${vpSize.w} ${vpSize.h}`}
          >
            {faceAnalysis.faces.map((face) => {
              const isSelected = face.faceId === selectedFaceId;
              const [bx, by, bw, bh] = face.bboxNorm;
              const x = imageRect.left + bx * imageRect.width;
              const y = imageRect.top + by * imageRect.height;
              const w = bw * imageRect.width;
              const h = bh * imageRect.height;
              const lm = face.landmarksSampleNorm;
              const pts = [
                lm.leftEyeCenter,
                lm.rightEyeCenter,
                lm.noseTip,
                lm.leftNoseWing,
                lm.rightNoseWing,
                lm.leftCheek,
                lm.rightCheek,
                lm.leftJaw,
                lm.rightJaw,
                lm.mouthLeft,
                lm.mouthRight,
                lm.chinBottom,
              ];
              return (
                <g key={face.faceId}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={6}
                    fill="none"
                    stroke={isSelected ? "#38bdf8" : "rgba(255,255,255,0.45)"}
                    strokeWidth={isSelected ? 1.5 : 1}
                    strokeDasharray={isSelected ? undefined : "4 3"}
                    className="pointer-events-auto cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFaceId(face.faceId);
                    }}
                  />
                  <text
                    x={x + 4}
                    y={Math.max(12, y - 5)}
                    fill={isSelected ? "#7dd3fc" : "#d4d4d8"}
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    Face #{face.faceId}
                  </text>
                  {pts.map(([px, py], idx) => (
                    <circle
                      key={idx}
                      cx={imageRect.left + px * imageRect.width}
                      cy={imageRect.top + py * imageRect.height}
                      r={isSelected ? 3 : 2}
                      fill={isSelected ? "#38bdf8" : "#e4e4e7"}
                      fillOpacity={0.9}
                      stroke="#09090b"
                      strokeWidth="0.8"
                    />
                  ))}
                </g>
              );
            })}
          </svg>
        )}

      {!proxyUrl && !isLoadingProxy && !webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center">
          {isImporting ? (
            <div className="w-80 rounded-2xl border border-studio-border bg-studio-panel/95 p-6 shadow-2xl">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-studio-accent/15">
                <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
              </div>
              <h2 className="text-sm font-semibold text-studio-text">
                Đang nạp ảnh vào studio...
              </h2>
              <p className="mt-1 truncate text-[11px] text-studio-muted">
                {importProgress
                  ? `${importProgress.done} / ${importProgress.total} — ${importProgress.fileName}`
                  : "Đang quét thư mục..."}
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-studio-bg">
                <div
                  className="h-full rounded-full bg-studio-accent transition-all duration-150"
                  style={{
                    width:
                      importProgress && importProgress.total > 0
                        ? `${Math.max(4, Math.round((importProgress.done / importProgress.total) * 100))}%`
                        : "18%",
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-studio-border bg-studio-panel/90 p-8 shadow-2xl">
              <ImagePlus className="mx-auto mb-3 h-10 w-10 text-studio-accent" />
              <h2 className="text-lg font-semibold text-studio-text">
                QA-Retouch Studio (V0.3)
              </h2>
              <p className="mt-1 max-w-sm text-xs text-studio-muted">
                100% Local-first • Color Pipeline • Face Mesh &amp; Real-time Reshape
              </p>
              <div className="mt-5 flex items-center justify-center gap-3">
                <button
                  onClick={onOpenImage}
                  className="rounded-lg bg-studio-accent px-4 py-2 text-xs font-medium text-white transition hover:brightness-110"
                >
                  Mở 1 ảnh
                </button>
                <button
                  onClick={onOpenFolder}
                  className="rounded-lg border border-studio-border bg-studio-elevated px-4 py-2 text-xs font-medium text-studio-text transition hover:bg-studio-border"
                >
                  Mở thư mục ảnh
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {isLoadingProxy && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="rounded-lg border border-studio-border bg-studio-panel px-4 py-2 text-xs text-studio-text shadow-lg">
            Đang tạo/nạp proxy WebGL2...
          </div>
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-studio-bg p-6">
          <div className="max-w-md rounded-xl border border-red-500/40 bg-red-950/30 p-5 text-center text-xs text-red-200">
            {webglError}
          </div>
        </div>
      )}

      {proxyUrl && !holdOriginal && compareMode === "split" && (
        <>
          <div className="pointer-events-none absolute left-3 top-3 rounded bg-black/60 px-2 py-1 text-[10px] font-semibold tracking-wider text-white/90">
            BEFORE (Gốc)
          </div>
          <div className="pointer-events-none absolute right-3 top-3 rounded bg-black/60 px-2 py-1 text-[10px] font-semibold tracking-wider text-sky-300">
            AFTER (Reshape + Color)
          </div>

          <div
            className="pointer-events-none absolute bottom-0 top-0 w-px bg-white/80 shadow-[0_0_8px_rgba(0,0,0,0.8)]"
            style={{ left: `${splitPosition * 100}%` }}
          >
            <button
              type="button"
              onPointerDown={handleSplitPointerDown}
              title="Kéo để so sánh Before / After"
              className="pointer-events-auto absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-white/80 bg-black/75 text-white shadow-lg transition hover:bg-studio-accent"
            >
              <MoveHorizontal className="h-4 w-4" />
            </button>
          </div>
        </>
      )}

      {proxyUrl && holdOriginal && (
        <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-[11px] font-semibold text-amber-200">
          ĐANG XEM ẢNH GỐC (Nhả Space/chuột để quay lại)
        </div>
      )}

      {proxyUrl && (
        <div className="pointer-events-none absolute bottom-2 left-3 rounded bg-black/50 px-2 py-0.5 text-[10px] text-white/60">
          Cuộn zoom • Kéo pan • Double-click vừa khung • Giữ Space xem gốc • Ctrl+Z Undo
        </div>
      )}
    </div>
  );
}
