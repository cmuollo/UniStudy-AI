import React, { useCallback, useRef, useState } from 'react';

export const GRADE_VALUES = [
  '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '30L',
] as const;

export function getGradeLabel(grade: string): string {
  if (grade === '30L' || grade === '30') return 'Ottimo';
  const n = Number(grade);
  if (n >= 27) return 'Distinto';
  if (n >= 24) return 'Buono';
  if (n >= 21) return 'Discreto';
  return 'Sufficiente';
}

interface GradeDialProps {
  value: string;
  onChange: (nextGrade: string) => void;
}

const START_ANGLE = -135; // gradi rispetto alle ore 12 (in senso orario da ore 7:30 a ore 4:30)
const SWEEP_ANGLE = 270;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const GradeDial: React.FC<GradeDialProps> = ({ value, onChange }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);

  const currentIdx = Math.max(
    0,
    GRADE_VALUES.findIndex((g) => g === value)
  );
  const fraction = currentIdx / (GRADE_VALUES.length - 1);
  const currentAngle = START_ANGLE + fraction * SWEEP_ANGLE;

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;

      // Angolo in gradi con 0° in alto (ore 12), crescente in senso orario [-180, 180]
      let angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
      if (angle > 135 && angle <= 180) angle = 135;
      if (angle < -135 && angle >= -180) angle = -135;

      const clamped = Math.max(START_ANGLE, Math.min(START_ANGLE + SWEEP_ANGLE, angle));
      const ratio = (clamped - START_ANGLE) / SWEEP_ANGLE;
      const idx = Math.round(ratio * (GRADE_VALUES.length - 1));
      const next = GRADE_VALUES[Math.max(0, Math.min(GRADE_VALUES.length - 1, idx))];
      if (next !== value) {
        onChange(next);
      }
    },
    [onChange, value]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1;
    const nextIdx = Math.max(0, Math.min(GRADE_VALUES.length - 1, currentIdx + delta));
    onChange(GRADE_VALUES[nextIdx]);
  };

  const stepGrade = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(GRADE_VALUES.length - 1, currentIdx + delta));
    onChange(GRADE_VALUES[nextIdx]);
  };

  const cx = 130;
  const cy = 130;
  const radius = 94;
  const knobPos = polarToCartesian(cx, cy, radius, currentAngle);
  const activeArc =
    currentIdx > 0 ? describeArc(cx, cy, radius, START_ANGLE, currentAngle) : '';
  const trackArc = describeArc(cx, cy, radius, START_ANGLE, START_ANGLE + SWEEP_ANGLE);

  return (
    <div className="flex flex-col items-center select-none space-y-4">
      <div className="relative flex items-center justify-center">
        <svg
          ref={svgRef}
          width={260}
          height={240}
          viewBox="0 0 260 245"
          role="slider"
          aria-label="Obiettivo voto universitario"
          aria-valuemin={18}
          aria-valuemax={31}
          aria-valuenow={currentIdx + 18}
          aria-valuetext={value}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              stepGrade(1);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              stepGrade(-1);
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="touch-none cursor-grab active:cursor-grabbing"
        >
          {/* Traccia di sfondo */}
          <path
            d={trackArc}
            fill="none"
            stroke="currentColor"
            className="text-muted/70"
            strokeWidth={16}
            strokeLinecap="round"
          />

          {/* Arco attivo */}
          {activeArc && (
            <path
              d={activeArc}
              fill="none"
              stroke="currentColor"
              className="text-primary transition-all duration-75"
              strokeWidth={16}
              strokeLinecap="round"
            />
          )}

          {/* Tick tacche cliccabili */}
          {GRADE_VALUES.map((g, i) => {
            const ang = START_ANGLE + (i / (GRADE_VALUES.length - 1)) * SWEEP_ANGLE;
            const inner = polarToCartesian(cx, cy, radius - 22, ang);
            const outer = polarToCartesian(cx, cy, radius - 16, ang);
            const isActive = i <= currentIdx;
            return (
              <line
                key={g}
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke="currentColor"
                strokeWidth={i === currentIdx ? 3 : 2}
                strokeLinecap="round"
                className={isActive ? 'text-primary' : 'text-muted-foreground/40'}
              />
            );
          })}

          {/* Manopola */}
          <circle
            cx={knobPos.x}
            cy={knobPos.y}
            r={13}
            className="fill-background stroke-primary drop-shadow-md"
            strokeWidth={4}
          />
          <circle cx={knobPos.x} cy={knobPos.y} r={4} className="fill-primary" />

          {/* Valore centrale */}
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            className="fill-foreground font-heading font-bold text-5xl"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {value}
          </text>
          <text
            x={cx}
            y={cy + 26}
            textAnchor="middle"
            className={`font-bold text-sm uppercase tracking-wider ${
              value === '30L' || Number(value) >= 28
                ? 'fill-emerald-500'
                : Number(value) >= 24
                ? 'fill-blue-500'
                : 'fill-amber-500'
            }`}
          >
            {getGradeLabel(value)}
          </text>
        </svg>
      </div>

      {/* Controlli rapidi - / + e tacche */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => stepGrade(-1)}
          disabled={currentIdx === 0}
          className="w-10 h-10 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-lg disabled:opacity-40 cursor-pointer transition-all"
          aria-label="Riduci voto"
        >
          −
        </button>
        <span className="text-xs font-semibold text-muted-foreground min-w-[130px] text-center">
          Ruota la manopola (18 – 30L)
        </span>
        <button
          type="button"
          onClick={() => stepGrade(1)}
          disabled={currentIdx === GRADE_VALUES.length - 1}
          className="w-10 h-10 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-lg disabled:opacity-40 cursor-pointer transition-all"
          aria-label="Aumenta voto"
        >
          +
        </button>
      </div>
    </div>
  );
};
