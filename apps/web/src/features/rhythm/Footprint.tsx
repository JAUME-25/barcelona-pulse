import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { STATE_TONE } from '../../app/theme';
import { t } from '../../i18n';
import { hexToRgb, type Scheme } from '../scene/light';
import { districtName, stationName } from '../stations/names';
import { byAltitude, type DayKind, type RhythmStation } from './rhythm';

const HOURS = 24;
const NEUTRAL: Record<Scheme, readonly [number, number, number]> = {
  day: hexToRgb('#e6ecf5'),
  night: hexToRgb('#26376b'),
};

/** De la vacía a la llena pasando por un gris: 0 %, sin bicis; 100 %, sin sitio. */
function colorOf(fill: number, scheme: Scheme): [number, number, number] {
  const end = hexToRgb((fill < 50 ? STATE_TONE.empty : STATE_TONE.full)[scheme]);
  const k = Math.min(Math.abs(fill - 50) / 42, 1) ** 1.15;
  const mid = NEUTRAL[scheme];
  return [0, 1, 2].map((i) => {
    const a = mid[i] ?? 0;
    return Math.round((a + ((end[i] ?? 0) - a) * k) * 255);
  }) as [number, number, number];
}

/** Marcas de altitud a la derecha, donde se cruzan. */
function altitudeMarks(rows: readonly RhythmStation[]): { row: number; metres: number }[] {
  const marks: { row: number; metres: number }[] = [];
  for (const metres of [150, 100, 60, 40, 20, 10, 5]) {
    const row = rows.findIndex((s) => s.altitude !== null && s.altitude < metres);
    if (row > 0 && (marks.at(-1) === undefined || row - (marks.at(-1)?.row ?? 0) > 24)) {
      marks.push({ row, metres });
    }
  }
  return marks;
}

/**
 * La huella de la ciudad: cada fila es una estación, de la más alta a la que está junto al mar, y
 * cada columna una hora. Rojo, casi sin bicis; violeta, casi sin sitio.
 */
export function Footprint({
  stations,
  kind,
  hour,
  scheme,
  selectedId,
  onHour,
  onSelect,
}: {
  stations: readonly RhythmStation[];
  kind: DayKind;
  hour: number;
  scheme: Scheme;
  selectedId: number | null;
  onHour: (hour: number) => void;
  onSelect: (id: number) => void;
}) {
  const m = t().rhythm;
  const canvas = useRef<HTMLCanvasElement>(null);
  const rows = useMemo(() => byAltitude(stations), [stations]);
  const marks = useMemo(() => altitudeMarks(rows), [rows]);
  const [hovered, setHovered] = useState<{ row: number; hour: number } | null>(null);

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context == null) return;
    const image = context.createImageData(HOURS, rows.length);
    rows.forEach((s, r) => {
      for (let h = 0; h < HOURS; h++) {
        const fill = s[kind].fill[h];
        const o = (r * HOURS + h) * 4;
        // Una hora sin dato queda transparente: se ve el rayado del fondo.
        if (fill == null) continue;
        const [red, green, blue] = colorOf(fill, scheme);
        image.data[o] = red;
        image.data[o + 1] = green;
        image.data[o + 2] = blue;
        image.data[o + 3] = 255;
      }
    });
    context.putImageData(image, 0, 0);
  }, [rows, kind, scheme]);

  const cellAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      row: Math.min(
        Math.max(Math.floor(((e.clientY - box.top) / box.height) * rows.length), 0),
        rows.length - 1,
      ),
      hour: Math.min(
        Math.max(Math.floor(((e.clientX - box.left) / box.width) * HOURS), 0),
        HOURS - 1,
      ),
    };
  };
  const shown = hovered === null ? null : rows[hovered.row];
  const selectedRow = selectedId === null ? -1 : rows.findIndex((s) => s.id === selectedId);
  const top = (row: number) => `${String((row / Math.max(rows.length, 1)) * 100)}%`;
  const fill = shown == null ? null : (shown[kind].fill[hovered?.hour ?? 0] ?? null);

  return (
    <figure className="footprint">
      <div className="footprint__plot" style={{ height: Math.max(rows.length, 60) }}>
        <div
          className="footprint__cells"
          role="img"
          aria-label={m.footprintLabel(rows.length, marks.length > 0)}
          onPointerMove={(e) => {
            setHovered(cellAt(e));
          }}
          onPointerLeave={() => {
            setHovered(null);
          }}
          onClick={(e) => {
            const cell = cellAt(e as unknown as PointerEvent<HTMLElement>);
            onHour(cell.hour);
            const station = rows[cell.row];
            if (station !== undefined) onSelect(station.id);
          }}
        >
          <canvas ref={canvas} width={HOURS} height={Math.max(rows.length, 1)} />
          <span
            className="footprint__hour"
            style={{ left: `${String((hour / HOURS) * 100)}%`, width: `${String(100 / HOURS)}%` }}
          />
          {selectedRow >= 0 && (
            <span className="footprint__row" style={{ top: top(selectedRow) }} />
          )}
          {hovered !== null && (
            <span
              className="footprint__row footprint__row--hover"
              style={{ top: top(hovered.row) }}
            />
          )}
        </div>
        <div className="footprint__altitude" aria-hidden="true">
          {marks.map((mark) => (
            <span key={mark.metres} style={{ top: top(mark.row) }}>
              {m.metres(mark.metres)}
            </span>
          ))}
        </div>
        {shown != null && hovered !== null && (
          <p
            className="footprint__tip"
            style={
              hovered.row < rows.length / 2
                ? { top: `calc(${top(hovered.row)} + 14px)` }
                : { bottom: `calc(${String(100 - (hovered.row / rows.length) * 100)}% + 10px)` }
            }
          >
            <strong lang="ca">{stationName(shown)}</strong>
            {shown.district !== null && <span lang="ca">{districtName(shown.district)}</span>}
            <span>{fill === null ? m.noData : m.fillAt(hovered.hour, fill)}</span>
          </p>
        )}
      </div>
      <div className="footprint__hours" aria-hidden="true">
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} style={{ left: `${String((h / HOURS) * 100)}%` }}>
            {h}
          </span>
        ))}
      </div>
      <figcaption>
        <span className="footprint__scale" aria-hidden="true" />
        <span>{m.scaleEmpty}</span>
        <span>{m.scaleFull}</span>
      </figcaption>
    </figure>
  );
}
