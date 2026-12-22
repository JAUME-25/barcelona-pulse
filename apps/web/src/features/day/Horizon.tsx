import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { t } from '../../i18n';
import { localParts } from '../history/time';
import { colorAt, lightOf, SKY, toCss } from '../scene/light';
import { sunPosition } from '../scene/sun';
import { useClockFrame, useClockStep, type Clock } from './clock';
import { peakLabelLeft, stripShape, type StripPoint } from './strip';
import './Horizon.css';

export interface HorizonProps {
  clock: Clock;
  /** Primer instante y fin del día, en ms. */
  from: number;
  to: number;
  points: readonly StripPoint[];
  /** Cómo se escribe un valor de la serie («136» o «24 %»). */
  format: (value: number) => string;
  /** Lo que dice un lector de pantalla en la hora mostrada. */
  valueText: string;
  /** El valor que llena la franja aunque el máximo del día sea menor. */
  least?: number;
  compact?: boolean;
  /** En «Cambios», la hora de partida: un segundo tirador. */
  start?: { ms: number; onChange: (ms: number) => void } | undefined;
  /** Aviso en lugar de la franja (cargando, sin datos). */
  overlay?: ReactNode;
}

const MINUTE = 60_000;
/** Alturas de la franja en píxeles: el cielo con los montes y, debajo del horizonte, las llenas. */
const SIZE = { UP: 74, DOWN: 34 };
/** En el teléfono, más baja: el mapa necesita el sitio. */
const COMPACT = { UP: 58, DOWN: 26 };
/** Sitio para la cifra encima del pico más alto. */
const ROOM = 22;
/** Lo que ocupa esa cifra, más o menos, mientras no se puede medir. */
const PEAK_LABEL = 116;
/** Media anchura de la hora del tirador. */
const GRIP = 30;

/** El cielo del día: el color de cada media hora, arriba y junto al horizonte. */
function skyOf(from: number, to: number): { top: string; low: string } {
  const stops = 48;
  const at = (ramp: typeof SKY.top) =>
    Array.from({ length: stops + 1 }, (_, i) => {
      const sun = sunPosition(from + ((to - from) * i) / stops);
      return `${toCss(colorAt(ramp, lightOf(sun)))} ${((i / stops) * 100).toFixed(2)}%`;
    }).join(', ');
  return {
    top: `linear-gradient(to right, ${at(SKY.top)})`,
    low: `linear-gradient(to right, ${at(SKY.low)})`,
  };
}

/** Dónde va el sol en la franja: sobre los montes de día y bajo el horizonte de noche. */
function sunY(altitude: number, { UP, DOWN }: typeof SIZE): number {
  return altitude >= 0
    ? UP - 10 - (altitude / 75) * (UP - 24)
    : UP - 10 + (Math.min(-altitude, 50) / 50) * (DOWN + 2);
}

const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const pad = (n: number) => String(n).padStart(2, '0');
const clockText = (ms: number) => {
  const { hour, minute } = localParts(ms);
  return `${pad(hour)}:${pad(minute)}`;
};

/**
 * La línea del día, siempre abajo: el cielo de Barcelona ese día con su sol, los montes que forman
 * las estaciones sin bicis y, bajo el horizonte, las llenas. Se arrastra para moverse por el día.
 */
export function Horizon({
  clock,
  from,
  to,
  points,
  format,
  valueText,
  least = 1,
  compact = false,
  start,
  overlay,
}: HorizonProps) {
  const m = t().day;
  const size = compact ? COMPACT : SIZE;
  const { UP, DOWN } = size;
  const HEIGHT = UP + DOWN;
  const track = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const sun = useRef<HTMLDivElement>(null);
  /** Ancho de cada cifra ya medida: medir en cada fotograma obligaría a recolocar la página. */
  const peakSizes = useRef(new Map<string, number>());
  const between = useRef<HTMLDivElement>(null);
  const hours = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [pointer, setPointer] = useState<number | null>(null);
  const dragging = useRef<'head' | 'start' | null>(null);
  useClockStep(clock);

  useLayoutEffect(() => {
    const el = track.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      setWidth(Math.max(el.clientWidth, 1));
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const sky = useMemo(() => skyOf(from, to), [from, to]);
  const arc = useMemo(
    () =>
      Array.from({ length: 97 }, (_, i) => {
        const y = sunY(sunPosition(from + ((to - from) * i) / 96).altitude, size);
        return `${i === 0 ? 'M' : 'L'}${((i / 96) * width).toFixed(1)} ${y.toFixed(1)}`;
      }).join(''),
    [from, to, width, size],
  );
  const shape = useMemo(
    () => stripShape(points, width, UP - ROOM, DOWN - 16, least),
    [points, width, least, UP, DOWN],
  );

  const xOf = (ms: number) => ((ms - from) / (to - from)) * width;
  const startMs = start?.ms ?? null;
  useClockFrame(clock, (ms) => {
    const x = xOf(ms);
    if (head.current !== null) {
      head.current.style.transform = `translateX(${x.toFixed(1)}px)`;
      // En los extremos del día la hora no se sale de la pantalla.
      const shift = Math.max(GRIP - x, 0) + Math.min(width - GRIP - x, 0);
      head.current.style.setProperty('--shift', `${shift.toFixed(1)}px`);
    }
    if (sun.current !== null) {
      const { altitude } = sunPosition(ms);
      // `translate` y no `transform`: el `scale` de la puesta encogería también la distancia recorrida.
      sun.current.style.translate = `${x.toFixed(1)}px ${sunY(altitude, size).toFixed(1)}px`;
      sun.current.dataset.under = String(altitude < -0.8);
    }
    // La hora en punto que queda debajo de la que se arrastra no se lee: se aparta.
    const tight = startMs !== null && x - xOf(startMs) < 58;
    track.current?.toggleAttribute('data-tight', tight);
    for (const label of hours.current?.children ?? []) {
      const at = (Number(label.textContent) / 24) * width;
      const near = (px: number) => Math.abs(px - at) < (at === width ? 60 : 40);
      (label as HTMLElement).style.visibility =
        near(tight ? x + 28 : x) || (startMs !== null && near(xOf(startMs) - (tight ? 28 : 0)))
          ? 'hidden'
          : '';
    }
    const marks = startMs === null ? [x] : [xOf(startMs), x];
    for (const label of track.current?.querySelectorAll<HTMLElement>('.horizon__peak') ?? []) {
      const text = label.textContent;
      const size = peakSizes.current.get(text) ?? (label.offsetWidth || PEAK_LABEL);
      peakSizes.current.set(text, size);
      const left = peakLabelLeft(Number(label.dataset.at) * width, size, width, marks);
      label.style.visibility = left === null ? 'hidden' : '';
      if (left !== null) label.style.left = `${left.toFixed(1)}px`;
    }
    if (between.current !== null && startMs !== null) {
      const a = xOf(startMs);
      between.current.style.left = `${a.toFixed(1)}px`;
      between.current.style.width = `${Math.max(x - a, 0).toFixed(1)}px`;
    }
  });

  const { stepMs, last } = clock.bounds;
  const timeAt = (clientX: number): number => {
    const box = track.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return from;
    const share = Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
    return from + share * (to - from);
  };
  const snap = (ms: number) => from + Math.round((ms - from) / stepMs) * stepMs;

  const moveTo = (which: 'head' | 'start', ms: number) => {
    if (which === 'start') {
      const limit = clock.now - 30 * MINUTE;
      start?.onChange(Math.max(Math.min(snap(ms), limit), from));
      return;
    }
    const least = startMs === null ? from : startMs + 30 * MINUTE;
    clock.pause();
    // Arrastrando, la luz sigue al dedo; el dato es siempre el del último paso observado.
    clock.seek(Math.min(Math.max(ms, least), last));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const ms = timeAt(e.clientX);
    const nearStart =
      startMs !== null && Math.abs(ms - startMs) < Math.abs(ms - clock.now) ? 'start' : 'head';
    dragging.current = nearStart;
    e.currentTarget.setPointerCapture(e.pointerId);
    moveTo(nearStart, ms);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragging.current !== null) moveTo(dragging.current, timeAt(e.clientX));
    else if (e.pointerType === 'mouse') setPointer(timeAt(e.clientX));
  };
  const stop = () => {
    if (dragging.current === 'head') clock.seek(Math.min(snap(clock.now), last));
    dragging.current = null;
  };

  const onKey = (which: 'head' | 'start') => (e: KeyboardEvent) => {
    const now = which === 'head' ? clock.now : (startMs ?? from);
    const steps: Partial<Record<string, number>> = {
      ArrowRight: now + stepMs,
      ArrowUp: now + stepMs,
      ArrowLeft: now - stepMs,
      ArrowDown: now - stepMs,
      PageUp: now + 60 * MINUTE,
      PageDown: now - 60 * MINUTE,
      Home: from,
      End: last,
    };
    const next = steps[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    moveTo(which, snap(next));
  };

  useEffect(() => {
    if (pointer === null) return;
    const leave = () => {
      setPointer(null);
    };
    window.addEventListener('blur', leave);
    return () => {
      window.removeEventListener('blur', leave);
    };
  }, [pointer]);

  const hovered =
    pointer === null ? null : points.findLast((p) => p.x <= (pointer - from) / (to - from) + 1e-6);

  return (
    <div className="horizon">
      <div
        ref={track}
        className="horizon__track"
        style={{ height: HEIGHT }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        onPointerLeave={() => {
          setPointer(null);
        }}
      >
        <div className="horizon__sky" style={{ background: sky.low, height: UP }}>
          <div style={{ background: sky.top }} />
        </div>
        <svg
          className="horizon__shape"
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${String(width)} ${String(HEIGHT)}`}
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="horizon-empty" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#d5123f" />
              <stop offset="1" stopColor="#d5123f" stopOpacity="0.55" />
            </linearGradient>
            <pattern
              id="horizon-gap"
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="2" height="6" fill="currentColor" />
            </pattern>
          </defs>
          <path d={arc} className="horizon__arc" />
          <g transform={`translate(0 ${String(ROOM)})`}>
            <path d={shape.empty} className="horizon__empty" />
            <path d={shape.full} className="horizon__full" />
          </g>
          {shape.gaps.map((g) => (
            <rect
              key={g.from}
              x={g.from * width}
              width={Math.max((g.to - g.from) * width, 1.5)}
              y={UP - 10}
              height={10}
              className={g.none ? 'horizon__gap horizon__gap--none' : 'horizon__gap'}
              fill="url(#horizon-gap)"
            />
          ))}
        </svg>
        {shape.peakEmpty !== null && (
          <span
            className="horizon__peak"
            data-at={shape.peakEmpty.x}
            style={{ top: shape.peakEmpty.y + ROOM }}
          >
            {format(shape.peakEmpty.value)} {m.emptyShort}
          </span>
        )}
        {shape.peakFull !== null && (
          <span
            className="horizon__peak horizon__peak--full"
            data-at={shape.peakFull.x}
            style={{ top: shape.peakFull.y + ROOM }}
          >
            {format(shape.peakFull.value)} {m.fullShort}
          </span>
        )}
        {start !== undefined && <div ref={between} className="horizon__between" />}
        <div ref={sun} className="horizon__sun" aria-hidden="true" />
        {start !== undefined && startMs !== null && (
          <div
            className="horizon__head horizon__head--start"
            style={{ transform: `translateX(${xOf(startMs).toFixed(1)}px)` }}
          >
            <div
              className="horizon__grip"
              role="slider"
              tabIndex={0}
              aria-label={m.sliderFrom}
              aria-valuemin={0}
              aria-valuemax={Math.round((clock.now - from) / MINUTE)}
              aria-valuenow={Math.round((startMs - from) / MINUTE)}
              aria-valuetext={clockText(startMs)}
              onKeyDown={onKey('start')}
            >
              {clockText(startMs)}
            </div>
          </div>
        )}
        <div ref={head} className="horizon__head">
          <div
            className="horizon__grip"
            role="slider"
            tabIndex={0}
            aria-label={start === undefined ? m.slider : m.sliderTo}
            aria-valuemin={0}
            aria-valuemax={Math.round((last - from) / MINUTE)}
            aria-valuenow={Math.round((clock.now - from) / MINUTE)}
            aria-valuetext={valueText}
            onKeyDown={onKey('head')}
          >
            {clockText(from + Math.floor((clock.now - from) / stepMs + 1e-6) * stepMs)}
          </div>
        </div>
        {pointer !== null && hovered != null && (
          <div
            className="horizon__tip"
            style={{ left: `${String(Math.min(Math.max(xOf(pointer), 80), width - 80))}px` }}
          >
            <strong>{clockText(from + hovered.x * (to - from))}</strong>
            {hovered.covered === 0
              ? m.noData
              : `${format(hovered.empty)} ${m.emptyShort}, ${format(hovered.full)} ${m.fullShort}`}
          </div>
        )}
        {overlay != null && <div className="horizon__overlay">{overlay}</div>}
      </div>
      <div className="horizon__hours" aria-hidden="true" ref={hours}>
        {HOURS.map((h) => (
          <span key={h} style={{ left: `${String((h / 24) * 100)}%` }}>
            {h}
          </span>
        ))}
      </div>
    </div>
  );
}
