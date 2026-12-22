import type { StationPoint } from '../day/day';

/** Minutos del día en cada estado, para decirlo con palabras. */
export function daySummary(series: readonly StationPoint[], stepMs: number) {
  const minutes = (kind: StationPoint['category']) =>
    (series.filter((p) => p.category === kind).length * stepMs) / 60_000;
  const known = series.flatMap((p) => (p.bikes === null ? [] : [p.bikes]));
  return {
    empty: minutes('empty'),
    full: minutes('full'),
    least: known.length === 0 ? null : Math.min(...known),
    most: known.length === 0 ? null : Math.max(...known),
  };
}

/** El área de las bicis, en escalones: cortada en los huecos en vez de caer a cero. */
export function areaPath(
  series: readonly StationPoint[],
  x: (step: number) => number,
  y: (bikes: number) => number,
): string {
  const base = y(0).toFixed(1);
  let d = '';
  let open = false;
  for (const [i, { bikes }] of series.entries()) {
    const left = x(i).toFixed(1);
    if (bikes === null) {
      if (open) d += `L${left} ${base}Z`;
      open = false;
      continue;
    }
    const level = y(bikes).toFixed(1);
    if (!open) d += `M${left} ${base}`;
    d += `L${left} ${level}L${x(i + 1).toFixed(1)} ${level}`;
    open = true;
  }
  return open ? `${d}L${x(series.length).toFixed(1)} ${base}Z` : d;
}
