import { COMPLETE_SHARE } from '../history/series';

/** Un punto de la franja del día: estaciones sin bicis y llenas, o su parte en un día típico. */
export interface StripPoint {
  /** Fracción del día, de 0 a 1, donde empieza el tramo. */
  x: number;
  empty: number;
  full: number;
  /** Parte de las estaciones con dato; con menos del 95 % el tramo se marca. */
  covered: number;
}

export interface StripShape {
  empty: string;
  full: string;
  /** Tramos con datos incompletos o sin ellos, en fracción del día. */
  gaps: { from: number; to: number; none: boolean }[];
  peakEmpty: { x: number; value: number; y: number } | null;
  peakFull: { x: number; value: number; y: number } | null;
}

const f = (n: number) => String(Math.round(n * 100) / 100);

/**
 * El perfil del día: montes hacia arriba con las estaciones sin bicis y, debajo del horizonte, las
 * llenas. Las dos con la misma escala: un píxel vale lo mismo a los dos lados. Los tramos sin
 * ningún dato se cortan: no caen a cero.
 */
export function stripShape(
  points: readonly StripPoint[],
  width: number,
  up: number,
  down: number,
  /** El valor que llena el alto si los del día son menores: una estación sola no hace una montaña. */
  least = 1,
): StripShape {
  let maxEmpty = 0;
  let maxFull = 0;
  for (const p of points) {
    if (p.covered === 0) continue;
    maxEmpty = Math.max(maxEmpty, p.empty);
    maxFull = Math.max(maxFull, p.full);
  }
  const unit = Math.min(up / Math.max(maxEmpty, least), down / Math.max(maxFull, least));
  const xOf = (i: number) => (points[i]?.x ?? 1) * width;

  const area = (value: (p: StripPoint) => number, sign: 1 | -1): string => {
    let d = '';
    let open = false;
    points.forEach((p, i) => {
      const next = i + 1 < points.length ? xOf(i + 1) : width;
      if (p.covered === 0) {
        if (open) d += `L${f(xOf(i))} ${f(up)}Z`;
        open = false;
        return;
      }
      const y = up - sign * value(p) * unit;
      if (!open) d += `M${f(xOf(i))} ${f(up)}`;
      open = true;
      d += `L${f(xOf(i))} ${f(y)}`;
      if (i === points.length - 1) d += `L${f(next)} ${f(y)}L${f(next)} ${f(up)}Z`;
    });
    return d;
  };

  const peak = (value: (p: StripPoint) => number, max: number, sign: 1 | -1) => {
    if (max === 0) return null;
    const i = points.findIndex((p) => p.covered > 0 && value(p) === max);
    const x = points[i]?.x;
    return x === undefined ? null : { x, value: max, y: up - sign * max * unit };
  };

  const gaps: StripShape['gaps'] = [];
  points.forEach((p, i) => {
    if (p.covered >= COMPLETE_SHARE) return;
    const none = p.covered === 0;
    const to = points[i + 1]?.x ?? 1;
    const last = gaps.at(-1);
    if (last !== undefined && last.none === none && last.to === p.x) last.to = to;
    else gaps.push({ from: p.x, to, none });
  });

  return {
    empty: area((p) => p.empty, 1),
    full: area((p) => p.full, -1),
    gaps,
    peakEmpty: peak((p) => p.empty, maxEmpty, 1),
    peakFull: peak((p) => p.full, maxFull, -1),
  };
}

/**
 * Dónde empieza la cifra de un pico: centrada en él y, si ahí se sale o la tapa una de las horas
 * marcadas, en el hueco libre más cercano. Null si no cabe cerca: junto a otra hora diría algo que no
 * es.
 */
export function peakLabelLeft(
  at: number,
  size: number,
  width: number,
  marks: readonly number[],
): number | null {
  const inside = (left: number) => Math.min(Math.max(left, 0), Math.max(width - size, 0));
  const wanted = inside(at - size / 2);
  const free = [wanted, ...marks.flatMap((x) => [x + 10, x - 10 - size])].filter(
    (left) => left === inside(left) && marks.every((x) => x < left - 8 || x > left + size + 8),
  );
  const nearest = free.reduce<number | null>(
    (a, b) => (a === null || Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a),
    null,
  );
  return nearest !== null && Math.abs(nearest - wanted) < size ? nearest : null;
}
