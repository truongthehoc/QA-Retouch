import { useEffect, useRef, useState } from "react";

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  trackGradient?: string;
  format?: (value: number) => string;
  onChange: (value: number) => void;
  onInteractionStart?: () => void;
}

export function StudioSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  trackGradient,
  format,
  onChange,
  onInteractionStart,
}: StudioSliderProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const usesRawScale = Boolean(format);
  const display = format ? format(value) : Math.round(value * 100).toString();
  const isModified = Math.abs(value - defaultValue) > 0.0005;
  const range = Math.max(max - min, 1e-6);
  const pct = ((value - min) / range) * 100;
  const originPct = ((defaultValue - min) / range) * 100;
  const fillLeft = Math.min(pct, originPct);
  const fillWidth = Math.abs(pct - originPct);
  const hasOriginTick = defaultValue > min + 1e-4 && defaultValue < max - 1e-4;

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const toEditableText = (v: number): string => {
    if (usesRawScale) {
      return Number(v.toFixed(2)).toString();
    }
    return Math.round(v * 100).toString();
  };

  const startEditing = () => {
    setDraft(toEditableText(value));
    setIsEditing(true);
  };

  const commitValue = () => {
    setIsEditing(false);
    const cleaned = draft.trim().replace(",", ".").replace(/[^0-9eE.+-]/g, "");
    if (!cleaned) return;
    const parsed = parseFloat(cleaned);
    if (!Number.isFinite(parsed)) return;

    const rawNext = usesRawScale ? parsed : parsed / 100;
    const clamped = Math.max(min, Math.min(max, rawNext));
    if (Math.abs(clamped - value) > 1e-6) {
      onInteractionStart?.();
      onChange(clamped);
    }
  };

  const cancelEditing = () => {
    setIsEditing(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitValue();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? 1 : -1;
      const mult = e.shiftKey ? 10 : 1;
      const next = Math.max(min, Math.min(max, value + dir * step * mult));
      if (Math.abs(next - value) > 1e-6) {
        onInteractionStart?.();
        onChange(next);
        setDraft(toEditableText(next));
      }
    }
  };

  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight">
        <button
          type="button"
          onDoubleClick={() => {
            onInteractionStart?.();
            onChange(defaultValue);
          }}
          title="Double-click để đặt lại về mặc định"
          className={`truncate text-left transition hover:text-white ${
            isModified ? "font-medium text-studio-text" : "text-studio-muted"
          }`}
        >
          {label}
        </button>

        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitValue}
            onKeyDown={handleInputKeyDown}
            aria-label={`Nhập chỉ số ${label}`}
            className="w-12 shrink-0 rounded border border-sky-400/80 bg-studio-bg px-1 py-0 text-right font-mono text-[9.5px] tabular-nums text-white outline-none ring-1 ring-sky-400/30"
          />
        ) : (
          <button
            type="button"
            onClick={startEditing}
            title="Click để nhập chỉ số • Enter để áp dụng • Esc để hủy"
            className={`shrink-0 cursor-text rounded px-1 py-0 font-mono text-[9.5px] tabular-nums transition hover:bg-studio-panel hover:text-white hover:ring-1 hover:ring-white/20 ${
              isModified ? "text-sky-300" : "text-studio-muted"
            }`}
          >
            {value > 0 && min < 0 ? `+${display}` : display}
          </button>
        )}
      </div>

      <div className="relative flex h-3 items-center">
        {/* Track */}
        <div
          className={`relative w-full overflow-hidden rounded-full ring-1 ring-white/15 ${
            trackGradient ? "h-1.5 shadow-inner" : "h-1 bg-zinc-700/80"
          }`}
          style={trackGradient ? { background: trackGradient } : undefined}
        >
          {/* Active range fill */}
          {trackGradient ? (
            isModified && (
              <div
                className="absolute bottom-0 top-0 bg-white/25 ring-1 ring-white/50"
                style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
              />
            )
          ) : (
            <div
              className="absolute bottom-0 top-0 rounded-full bg-gradient-to-r from-sky-500 to-blue-400"
              style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
            />
          )}

          {/* Origin / neutral tick */}
          {hasOriginTick && (
            <div
              className="pointer-events-none absolute bottom-0 top-0 w-[1.5px] -translate-x-1/2 bg-white/85 shadow-[0_0_2px_rgba(0,0,0,0.9)]"
              style={{ left: `${originPct}%` }}
            />
          )}
        </div>

        {/* Native range input with high-contrast thumb */}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => onInteractionStart?.()}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onDoubleClick={() => onChange(defaultValue)}
          className="studio-range absolute inset-0 h-full w-full cursor-pointer"
        />
      </div>
    </div>
  );
}
