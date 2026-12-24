import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Sparkles, Wand2 } from "lucide-react";
import { useEditStore } from "../../store/useEditStore";

export function AutoSuggestionsCard() {
  const suggestions = useEditStore((s) => s.suggestions);
  const appliedIds = useEditStore((s) => s.appliedSuggestionIds);
  const applySuggestion = useEditStore((s) => s.applySuggestion);
  const applyAllSuggestions = useEditStore((s) => s.applyAllSuggestions);
  const [expanded, setExpanded] = useState(true);

  if (suggestions.length === 0) return null;

  const pendingCount = suggestions.filter((s) => !appliedIds.includes(s.id)).length;
  const allApplied = pendingCount === 0;

  return (
    <section className="rounded-lg border border-sky-500/35 bg-gradient-to-br from-sky-950/35 via-studio-elevated/70 to-indigo-950/25 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 items-center gap-1.5 text-left text-[11px] font-semibold text-sky-200 hover:text-white"
        >
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          )}
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="truncate">Gợi ý chỉnh sửa</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[9px] font-mono ${
              allApplied
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-sky-500/25 text-sky-200"
            }`}
          >
            {allApplied ? "Xong" : pendingCount}
          </span>
        </button>

        {!allApplied && (
          <button
            type="button"
            onClick={applyAllSuggestions}
            title="Tự động áp dụng toàn bộ gợi ý (có thể Undo bằng Ctrl+Z)"
            className="flex shrink-0 items-center gap-1 rounded-md bg-sky-500/90 px-2 py-1 text-[10px] font-medium text-white shadow transition hover:bg-sky-400"
          >
            <Wand2 className="h-3 w-3" />
            Tự chỉnh hết
          </button>
        )}
      </div>

      {expanded && (
        <div className="mt-2 space-y-1">
          {suggestions.map((item) => {
            const isApplied = appliedIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => applySuggestion(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-[10.5px] transition ${
                  isApplied
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                    : item.severity === "warn"
                    ? "border-amber-400/40 bg-amber-500/10 text-amber-100 hover:border-amber-300 hover:bg-amber-500/20"
                    : "border-studio-border bg-studio-panel/80 text-studio-text hover:border-sky-400/60 hover:bg-studio-panel"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {isApplied ? (
                    <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                  ) : (
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        item.severity === "warn" ? "bg-amber-300" : "bg-sky-400"
                      }`}
                    />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] ${
                    isApplied
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-black/30 text-sky-200"
                  }`}
                >
                  {isApplied ? "Đã chỉnh" : item.actionText}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
