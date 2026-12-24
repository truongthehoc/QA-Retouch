import { FileJson2, Loader2 } from "lucide-react";
import { useProjectStore } from "../../store/useProjectStore";
import { isRawFormat, resolveLocalImageUrl } from "../../utils/tauriBridge";

interface FilmstripProps {
  onSelectImage: (id: string, multi: boolean) => void;
}

export function Filmstrip({ onSelectImage }: FilmstripProps) {
  const images = useProjectStore((s) => s.images);
  const activeId = useProjectStore((s) => s.activeId);
  const selectedIds = useProjectStore((s) => s.selectedIds);
  const isImporting = useProjectStore((s) => s.isImporting);
  const importProgress = useProjectStore((s) => s.importProgress);

  return (
    <footer className="flex h-28 shrink-0 items-center border-t border-studio-border bg-studio-panel px-3">
      {images.length === 0 ? (
        <div className="flex w-full items-center justify-center gap-2 text-xs text-studio-muted">
          {isImporting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>
                Đang quét &amp; nạp ảnh
                {importProgress && importProgress.total > 0
                  ? ` (${importProgress.done}/${importProgress.total}) — ${importProgress.fileName}`
                  : "..."}
              </span>
            </>
          ) : (
            <span>
              Danh sách ảnh trống — bấm &ldquo;Mở ảnh&rdquo; hoặc &ldquo;Mở thư mục&rdquo; để nạp JPEG/PNG/RAW.
            </span>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full items-center gap-2.5 overflow-x-auto py-2">
          {images.map((img) => {
            const isActive = img.id === activeId;
            const isSelected = selectedIds.includes(img.id);
            const src = resolveLocalImageUrl(img.thumbPath, img.objectUrl);
            const raw = isRawFormat(img.format);
            return (
              <button
                key={img.id}
                type="button"
                onClick={(e) => onSelectImage(img.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                className={`group relative flex h-full w-24 shrink-0 flex-col overflow-hidden rounded-lg border transition ${
                  isActive
                    ? "border-studio-accent ring-1 ring-studio-accent"
                    : isSelected
                    ? "border-sky-400/60"
                    : "border-studio-border hover:border-white/30"
                }`}
              >
                <div className="relative flex-1 overflow-hidden bg-black/50">
                  <img
                    src={src}
                    alt={img.fileName}
                    loading="lazy"
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                  {raw && (
                    <span
                      title={`File RAW (${img.format.toUpperCase()})`}
                      className="absolute left-1 top-1 rounded bg-amber-500/90 px-1 py-0.5 text-[8px] font-bold tracking-wide text-zinc-950 shadow"
                    >
                      {img.format.toUpperCase()}
                    </span>
                  )}
                  {img.hasSidecar && (
                    <span
                      title="Đã có file sidecar .qaretouch.json"
                      className="absolute right-1 top-1 flex items-center gap-0.5 rounded bg-black/75 px-1 py-0.5 text-[9px] font-medium text-emerald-300"
                    >
                      <FileJson2 className="h-2.5 w-2.5" />
                      JSON
                    </span>
                  )}
                </div>
                <div className="truncate bg-studio-elevated px-1.5 py-0.5 text-left text-[10px] text-studio-text/90">
                  {img.fileName}
                </div>
              </button>
            );
          })}

          {isImporting && importProgress && (
            <div className="flex h-full w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-sky-400/50 bg-studio-elevated/50 text-[10px] text-sky-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="font-mono">
                {importProgress.done}/{importProgress.total}
              </span>
            </div>
          )}
        </div>
      )}
    </footer>
  );
}
