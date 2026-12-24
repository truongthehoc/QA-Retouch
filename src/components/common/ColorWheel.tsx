import { useRef } from "react";

interface ColorWheelProps {
  hue: number; // 0..360 deg
  sat: number; // 0..1
  size?: number;
  onChange: (hue: number, sat: number) => void;
  onInteractionStart?: () => void;
  onReset?: () => void;
}

export function ColorWheel({
  hue,
  sat,
  size = 148,
  onChange,
  onInteractionStart,
  onReset,
}: ColorWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = Math.max(rect.width / 2 - 4, 1);

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const nextSat = Math.max(0, Math.min(1, dist / maxR));
    // Standard polar angle: 0° = right (Red), 90° = bottom/counter-clockwise
    let angleDeg = (Math.atan2(-dy, dx) * 180) / Math.PI;
    if (angleDeg < 0) angleDeg += 360;
    onChange(nextSat < 0.01 ? 0 : Math.round(angleDeg), nextSat);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !wheelRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    onInteractionStart?.();
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const rad = (hue * Math.PI) / 180;
  const radius = size / 2 - 4;
  const handleX = size / 2 + Math.cos(rad) * sat * radius;
  const handleY = size / 2 - Math.sin(rad) * sat * radius;
  const swatchColor =
    sat > 0.02
      ? `hsl(${Math.round(hue)}, ${Math.round(50 + sat * 50)}%, ${Math.round(
          92 - sat * 40
        )}%)`
      : "#e4e4e7";

  return (
    <div className="flex justify-center py-0.5">
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => {
          onInteractionStart?.();
          onReset?.();
        }}
        title="Kéo để chọn màu • Double-click để đặt lại"
        className="relative select-none rounded-full shadow-inner ring-1 ring-white/20"
        style={{
          width: size,
          height: size,
          cursor: "crosshair",
          // Align conic-gradient counter-clockwise with standard 0°=right polar math
          background: `radial-gradient(circle, #f4f4f5 0%, rgba(244,244,245,0.55) 28%, rgba(244,244,245,0) 68%), conic-gradient(from 90deg, hsl(0,95%,55%), hsl(300,95%,55%), hsl(240,95%,55%), hsl(180,95%,55%), hsl(120,95%,55%), hsl(60,95%,55%), hsl(0,95%,55%))`,
        }}
      >
        {/* Subtle dark vignette at rim for studio polish */}
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow: "inset 0 0 12px rgba(0, 0, 0, 0.35)",
          }}
        />

        {/* Center crosshair */}
        <div className="pointer-events-none absolute left-1/2 top-2 bottom-2 w-px -translate-x-1/2 bg-black/20" />
        <div className="pointer-events-none absolute top-1/2 left-2 right-2 h-px -translate-y-1/2 bg-black/20" />

        {/* Subtle ring guide at 50% saturation */}
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 rounded-full border border-black/15"
          style={{
            width: radius,
            height: radius,
            transform: "translate(-50%, -50%)",
          }}
        />

        {/* Connector line from center to handle when modified */}
        {sat > 0.03 && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox={`0 0 ${size} ${size}`}
          >
            <line
              x1={size / 2}
              y1={size / 2}
              x2={handleX}
              y2={handleY}
              stroke="rgba(0,0,0,0.45)"
              strokeWidth="1.25"
            />
          </svg>
        )}

        {/* Active handle */}
        <div
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_5px_rgba(0,0,0,0.85)]"
          style={{
            left: handleX,
            top: handleY,
            backgroundColor: swatchColor,
          }}
        />
      </div>
    </div>
  );
}
