import type { Tally } from './trip';

/** Radio de la planta y cuánto se aplasta al verla desde arriba. */
const R = 40;
const SQUASH = 0.4;
const outerX = Math.cos(Math.PI / 8) * R;
const innerX = Math.cos((3 * Math.PI) / 8) * R;
const nearY = Math.sin(Math.PI / 8) * R * SQUASH;
const farY = Math.sin((3 * Math.PI) / 8) * R * SQUASH;
/** Lo que mide la torre entera, y un piso como mucho cuando hay pocos días. */
const FULL = 138;
const MAX_FLOOR = 14;
const CX = 42;

const p = (n: number) => n.toFixed(1);

/** El borde de delante de un piso, de izquierda a derecha. */
const edge = (y: number) =>
  `${p(CX - outerX)} ${p(y + nearY)}L${p(CX - innerX)} ${p(y + farY)}H${p(CX + innerX)}L${p(CX + outerX)} ${p(y + nearY)}`;
const cap = (y: number) =>
  `M${p(CX - outerX)} ${p(y + nearY)}L${p(CX - innerX)} ${p(y + farY)}H${p(CX + innerX)}L${p(CX + outerX)} ${p(y + nearY)}V${p(y - nearY)}L${p(CX + innerX)} ${p(y - farY)}H${p(CX - innerX)}L${p(CX - outerX)} ${p(y - nearY)}z`;
const face = (x0: number, y0: number, x1: number, y1: number, top: number, bottom: number) =>
  `M${p(CX + x0)} ${p(top + y0)}V${p(bottom + y0)}L${p(CX + x1)} ${p(bottom + y1)}V${p(top + y1)}z`;

/** Las tres caras que se ven entre dos alturas. */
const faces = (top: number, bottom: number) => ({
  left: face(-outerX, nearY, -innerX, farY, top, bottom),
  front: face(-innerX, farY, innerX, farY, top, bottom),
  right: face(innerX, farY, outerX, nearY, top, bottom),
});

/**
 * Los días, apilados: una columna como las del mapa con un piso por día. Los macizos, abajo, son los
 * que salieron bien; el resto queda en hueco, así que se ve de cuántos.
 */
export function DayTower({ ok, known, color }: Tally & { color: string }) {
  const unit = known === 0 ? MAX_FLOOR : Math.min(FULL / known, MAX_FLOOR);
  const base = FULL + farY + 2;
  const top = base - Math.max(known, 1) * unit;
  const split = base - ok * unit;
  const solid = faces(split, base);
  const empty = faces(top, split);
  const joints = (from: number, to: number) =>
    Array.from(
      { length: Math.max(to - from - 1, 0) },
      (_, i) => `M${edge(base - (from + i + 1) * unit)}`,
    ).join('');
  return (
    <svg
      className="day-tower"
      viewBox={`0 0 ${String(CX * 2)} ${p(base + farY + 2)}`}
      aria-hidden="true"
      focusable="false"
    >
      {ok < known && (
        <g className="day-tower__rest">
          <path d={empty.left} />
          <path d={empty.front} />
          <path d={empty.right} />
          <path d={cap(top)} />
          <path className="day-tower__joints" d={joints(ok, known)} />
        </g>
      )}
      {ok > 0 && (
        <g fill={color}>
          <path d={solid.left} style={{ filter: 'brightness(0.86)' }} />
          <path d={solid.front} />
          <path d={solid.right} style={{ filter: 'brightness(0.74)' }} />
          <path className="day-tower__seams" d={joints(0, ok)} />
          <path d={cap(split)} className="day-tower__cap" />
        </g>
      )}
      {known === 0 && <path className="day-tower__none" d={cap(base)} />}
    </svg>
  );
}
