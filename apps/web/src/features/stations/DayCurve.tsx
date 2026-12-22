import { useMemo, useRef, type PointerEvent } from 'react';
import { t } from '../../i18n';
import { useClockFrame, type Clock } from '../day/clock';
import type { Day, StationPoint } from '../day/day';
import { areaPath, daySummary } from './daySummary';

const W = 336;
const H = 92;
const TOP = 6;

interface Run {
  kind: 'empty' | 'full' | 'gap';
  from: number;
  to: number;
}

/** Tramos seguidos sin bicis, llena o sin dato. */
function runsOf(series: readonly StationPoint[]): Run[] {
  const runs: Run[] = [];
  series.forEach((p, i) => {
    const kind =
      p.category === 'empty'
        ? 'empty'
        : p.category === 'full'
          ? 'full'
          : p.bikes === null
            ? 'gap'
            : null;
    if (kind === null) return;
    const last = runs.at(-1);
    if (last !== undefined && last.kind === kind && last.to === i) last.to = i + 1;
    else runs.push({ kind, from: i, to: i + 1 });
  });
  return runs;
}

/** Las bicis de la estación a lo largo del día. Se pulsa para ir a esa hora. */
export function DayCurve({
  day,
  stationId,
  capacity,
  clock,
}: {
  day: Day;
  stationId: number;
  capacity: number | null;
  clock: Clock;
}) {
  const m = t().detail;
  const series = useMemo(() => day.series(stationId), [day, stationId]);
  const summary = useMemo(() => daySummary(series, day.stepMs), [series, day.stepMs]);
  const runs = useMemo(() => runsOf(series), [series]);
  const max = Math.max(capacity ?? 0, summary.most ?? 0, 1);
  const x = (step: number) => (step / day.steps) * W;
  const area = useMemo(
    () =>
      areaPath(
        series,
        (step) => (step / day.steps) * W,
        (bikes) => H - (bikes / max) * (H - TOP),
      ),
    [series, max, day.steps],
  );

  const cursor = useRef<SVGLineElement>(null);
  useClockFrame(clock, (ms) => {
    const at = (((ms - day.from) / (day.to - day.from)) * W).toFixed(1);
    cursor.current?.setAttribute('x1', at);
    cursor.current?.setAttribute('x2', at);
  });

  const seek = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const share = Math.min(Math.max((e.clientX - box.left) / box.width, 0), 1);
    clock.pause();
    clock.seekStep(Math.floor(share * (day.steps - 1)));
  };

  return (
    <section className="day-curve" aria-labelledby="day-curve-title">
      <h3 id="day-curve-title">{m.curveTitle}</h3>
      <p>
        {summary.least === null || summary.most === null
          ? m.curveNoData
          : m.curveSummary(summary.least, summary.most, summary.empty, summary.full)}
      </p>
      <svg
        viewBox={`0 0 ${String(W)} ${String(H + 16)}`}
        aria-hidden="true"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) seek(e);
        }}
      >
        <defs>
          <pattern
            id="curve-gap"
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="1.6" height="5" fill="var(--unknown)" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="var(--paper-2)" />
        {runs.map((r) => (
          <rect
            key={`${r.kind}-${String(r.from)}`}
            x={x(r.from)}
            width={Math.max(x(r.to) - x(r.from), 1)}
            y={0}
            height={H}
            fill={r.kind === 'gap' ? 'url(#curve-gap)' : `var(--${r.kind})`}
            opacity={r.kind === 'gap' ? 0.7 : 0.2}
          />
        ))}
        <path d={area} fill="var(--available)" />
        {runs
          .filter((r) => r.kind !== 'gap')
          .map((r) => (
            <rect
              key={`borde-${r.kind}-${String(r.from)}`}
              x={x(r.from)}
              width={Math.max(x(r.to) - x(r.from), 1.5)}
              y={r.kind === 'empty' ? H - 4 : 0}
              height={4}
              fill={`var(--${r.kind})`}
            />
          ))}
        <line ref={cursor} y1={0} y2={H} stroke="var(--ink)" strokeWidth={2} />
        {[0, 6, 12, 18, 24].map((h) => (
          <text
            key={h}
            x={(h / 24) * W}
            y={H + 13}
            textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}
          >
            {h}
          </text>
        ))}
      </svg>
    </section>
  );
}
