import { useMemo, useRef, useState } from "react";
import { evaluateCurveLut, type CurvePoint } from "../../engine/CurveEvaluator";

export type CurveChannel = "master" | "red" | "green" | "blue";

interface CurveEditorProps {
  channel: CurveChannel;
  points: CurvePoint[];
  onChange: (points: CurvePoint[]) => void;
  onInteractionStart?: () => void;
}

const CHANNEL_COLORS: Record<CurveChannel, string> = {
  master: "#e4e4e7",
  red: "#f87171",
  green: "#4ade80",
  blue: "#60a5fa",
};

const SIZE = 200;

export function CurveEditor({
  channel,
  points,
  onChange,
  onInteractionStart,
}: CurveEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const polyline = useMemo(() => {
    const lut = evaluateCurveLut(points, 64);
    const coords: string[] = [];
    for (let i = 0; i < lut.length; i++) {
      const x = (i / (lut.length - 1)) * SIZE;
      const y = (1 - lut[i]) * SIZE;
      coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return coords.join(" ");
  }, [points]);

  const sortedPoints = useMemo(
    () => [...points].sort((a, b) => a[0] - b[0]),
    [points]
  );

  const clientToNormalized = (clientX: number, clientY: number): CurvePoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return [x, y];
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !svgRef.current) return;
    const [nx, ny] = clientToNormalized(e.clientX, e.clientY);

    // Check if near an existing point
    const hitIdx = sortedPoints.findIndex(
      ([px, py]) => Math.hypot(px - nx, py - ny) < 0.06
    );

    onInteractionStart?.();
    svgRef.current.setPointerCapture(e.pointerId);

    if (hitIdx !== -1) {
      setDragIndex(hitIdx);
      return;
    }

    // Add new point and drag it
    const next = [...sortedPoints, [nx, ny] as CurvePoint].sort((a, b) => a[0] - b[0]);
    const newIdx = next.findIndex((p) => p[0] === nx && p[1] === ny);
    onChange(next);
    setDragIndex(newIdx);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIndex === null || !svgRef.current) return;
    const [nx, ny] = clientToNormalized(e.clientX, e.clientY);
    const next = [...sortedPoints];
    // Lock endpoints X slightly or keep ordered inside neighbors
    if (dragIndex === 0) {
      next[0] = [0, ny];
    } else if (dragIndex === next.length - 1) {
      next[next.length - 1] = [1, ny];
    } else {
      const minX = next[dragIndex - 1][0] + 0.02;
      const maxX = next[dragIndex + 1][0] - 0.02;
      next[dragIndex] = [Math.max(minX, Math.min(maxX, nx)), ny];
    }
    onChange(next);
  };

  const handlePointerUp = () => {
    setDragIndex(null);
  };

  const handlePointDoubleClick = (e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    if (idx === 0 || idx === sortedPoints.length - 1) return;
    onInteractionStart?.();
    onChange(sortedPoints.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-1">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="aspect-square w-full cursor-crosshair select-none rounded-md border border-studio-border bg-studio-bg"
      >
        {/* Grid lines */}
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t} stroke="#2a2a33" strokeWidth="1">
            <line x1={t * SIZE} y1={0} x2={t * SIZE} y2={SIZE} />
            <line x1={0} y1={t * SIZE} x2={SIZE} y2={t * SIZE} />
          </g>
        ))}

        {/* Identity diagonal */}
        <line
          x1={0}
          y1={SIZE}
          x2={SIZE}
          y2={0}
          stroke="#3f3f4a"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Monotone spline curve */}
        <polyline
          fill="none"
          stroke={CHANNEL_COLORS[channel]}
          strokeWidth="2"
          points={polyline}
        />

        {/* Control points */}
        {sortedPoints.map(([px, py], idx) => (
          <circle
            key={`${idx}-${px.toFixed(3)}`}
            cx={px * SIZE}
            cy={(1 - py) * SIZE}
            r={dragIndex === idx ? 5.5 : 4.5}
            fill="#19191d"
            stroke={CHANNEL_COLORS[channel]}
            strokeWidth="2"
            className="cursor-pointer"
            onDoubleClick={(e) => handlePointDoubleClick(e, idx)}
          />
        ))}
      </svg>
      <div className="text-[10px] text-studio-muted">
        Click để thêm điểm • Kéo để chỉnh • Double-click điểm giữa để xóa
      </div>
    </div>
  );
}
