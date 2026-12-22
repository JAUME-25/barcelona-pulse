import type { RhythmResponse } from '../../api/client';
import { STATE_TONE } from '../../app/theme';
import type { StripPoint } from '../day/strip';
import type { Bar } from '../scene/bars';

/**
 * Cómo suele estar cada estación a cada hora, en laborables y en fin de semana, contado sobre los
 * días importados. Es lo que pasó, no una previsión.
 */
export type DayKind = 'weekday' | 'weekend';
export type RhythmStation = RhythmResponse['stations'][number];

export interface HourShare {
  /** Parte del tiempo operativa y sin bicis. */
  empty: number;
  /** Parte del tiempo operativa y sin anclajes libres. */
  full: number;
}

/** Null si a esa hora nunca operó con dato: no se sabe, no es cero. */
export function shareAt(station: RhythmStation, kind: DayKind, hour: number): HourShare | null {
  const hours = station[kind];
  const operating = hours.operating[hour] ?? 0;
  if (operating === 0) return null;
  return {
    empty: (hours.empty[hour] ?? 0) / operating,
    full: (hours.full[hour] ?? 0) / operating,
  };
}

/** Altura de una columna que estuvo así siempre: la de una estación con 40 bicis. */
const FULL_HEIGHT = 40;
/** Por debajo, la columna no se distinguiría del suelo. */
const NOTABLE = 0.05;

/**
 * Una columna por estación: tan alta como la parte de los días en que a esa hora estuvo sin bicis
 * (roja) o llena (violeta), lo que pase más. Las que casi siempre tienen de todo, un punto.
 */
export function barsForRhythm(
  stations: readonly RhythmStation[],
  kind: DayKind,
  hour: number,
  percent: (share: number) => string,
): Bar[] {
  return stations.map((s) => {
    const share = shareAt(s, kind, hour);
    const base = {
      id: s.id,
      longitude: s.longitude,
      latitude: s.latitude,
      lid: false,
      hollow: false,
      dim: false,
    };
    if (share === null) {
      return { ...base, height: 0, ...STATE_TONE.unknown, ground: 'dashed' as const, label: '?' };
    }
    const top = Math.max(share.empty, share.full);
    if (top < NOTABLE) {
      return {
        ...base,
        height: 0,
        ...STATE_TONE.outOfService,
        ground: 'dot' as const,
        label: '',
      };
    }
    const tone = share.empty >= share.full ? STATE_TONE.empty : STATE_TONE.full;
    return {
      ...base,
      height: top * FULL_HEIGHT,
      ...tone,
      ground: 'none' as const,
      label: percent(top),
    };
  });
}

/** El perfil de un día tipo: qué parte de las estaciones está vacía o llena a cada hora. */
export function typicalDay(stations: readonly RhythmStation[], kind: DayKind): StripPoint[] {
  return Array.from({ length: 24 }, (_, hour) => {
    let operating = 0;
    let empty = 0;
    let full = 0;
    for (const s of stations) {
      operating += s[kind].operating[hour] ?? 0;
      empty += s[kind].empty[hour] ?? 0;
      full += s[kind].full[hour] ?? 0;
    }
    return operating === 0
      ? { x: hour / 24, empty: 0, full: 0, covered: 0 }
      : { x: hour / 24, empty: empty / operating, full: full / operating, covered: 1 };
  });
}

/** De la montaña al mar: por altitud, de más a menos. Sin altitud publicada, al final. */
export function byAltitude(stations: readonly RhythmStation[]): RhythmStation[] {
  return [...stations].sort((a, b) => (b.altitude ?? -1) - (a.altitude ?? -1));
}

export interface Ranked {
  station: RhythmStation;
  value: number;
}

/** Con menos datos que estos (en pasos de la consulta), una estación no entra en las listas. */
const MIN_STEPS = 200;

function overDay(station: RhythmStation, kind: DayKind, part: 'empty' | 'full'): number | null {
  const steps = station[kind].operating.reduce((a, b) => a + b, 0);
  if (steps < MIN_STEPS) return null;
  return station[kind][part].reduce((a, b) => a + b, 0) / steps;
}

/** Cuánto cambia la ocupación media entre su mejor y su peor hora, en puntos. */
function swing(station: RhythmStation, kind: DayKind): number | null {
  const steps = station[kind].operating.reduce((a, b) => a + b, 0);
  const fill = station[kind].fill.filter((f): f is number => f !== null);
  if (steps < MIN_STEPS || fill.length < 24) return null;
  return (Math.max(...fill) - Math.min(...fill)) / 100;
}

export type RankingKind = 'empty' | 'full' | 'swing';

export function ranking(
  stations: readonly RhythmStation[],
  kind: DayKind,
  by: RankingKind,
  count: number,
): Ranked[] {
  return stations
    .flatMap((station) => {
      const value = by === 'swing' ? swing(station, kind) : overDay(station, kind, by);
      return value === null || value === 0 ? [] : [{ station, value }];
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, count);
}
