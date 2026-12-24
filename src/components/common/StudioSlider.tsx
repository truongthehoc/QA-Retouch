interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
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
  format,
  onChange,
  onInteractionStart,
}: StudioSliderProps) {
  const display = format ? format(value) : Math.round(value * 100).toString();
  const isModified = Math.abs(value - defaultValue) > 0.0005;
  const pct = ((value - min) / Math.max(max - min, 1e-6)) * 100;
  const originPct = ((defaultValue - min) / Math.max(max - min, 1e-6)) * 100;
  const fillLeft = Math.min(pct, originPct);
  const fillWidth = Math.abs(pct - originPct);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <button
          type="button"
          onDoubleClick={() => {
            onInteractionStart?.();
            onChange(defaultValue);
          }}
          title="Double-click để đặt lại về 0"
          className={`text-left transition hover:text-white ${
            isModified ? "text-studio-text" : "text-studio-muted"
          }`}
        >
          {label}
        </button>
        <span
          className={`font-mono text-[10px] tabular-nums ${
            isModified ? "text-sky-300" : "text-studio-muted"
          }`}
        >
          {value > 0 && min < 0 ? `+${display}` : display}
        </span>
      </div>

      <div className="relative flex h-4 items-center">
        <div className="h-1 w-full rounded-full bg-studio-bg">
          <div
            className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-studio-accent"
            style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
          />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => onInteractionStart?.()}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onDoubleClick={() => onChange(defaultValue)}
          className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white/90 [&::-webkit-slider-thumb]:bg-studio-panel [&::-webkit-slider-thumb]:shadow"
        />
      </div>
    </div>
  );
}
