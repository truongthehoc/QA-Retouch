import { FileJson2 } from "lucide-react";
import { useProjectStore } from "../../store/useProjectStore";
import { resolveLocalImageUrl } from "../../utils/tauriBridge";

interface FilmstripProps {
  onSelectImage: (id: string, multi: boolean) => void;
}

export function Filmstrip({ onSelectImage }: FilmstripProps) {
  const images = useProjectStore((s) => s.images);
  const activeId = useProjectStore((s) => s.activeId);
  const selectedIds = useProjectStore((s) => s.selectedIds);

  return (
    <footer className="flex h-28 shrink-0 items-center border-t border-studio-border bg-studio-panel px-3">
      {images.length === 0 ? (
        <div className="flex w-full items-center justify-center text-xs text-studio-muted">
          Danh sách ảnh trống — bấm &ldquo;Mở ảnh&rdquo; hoặc &ldquo;Mở thư mục&rdquo; để nạp JPEG/PNG.
        </div>
      ) : (
        <div className="flex h-full w-full items-center gap-2.5 overflow-x-auto py-2">
          {images.map((img) => {
            const isActive = img.id === activeId;
            const isSelected = selectedIds.includes(img.id);
            const src = resolveLocalImageUrl(img.thumbPath, img.objectUrl);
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
        </div>
      )}
    </footer>
  );
}
