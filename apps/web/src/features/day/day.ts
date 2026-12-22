import type { DayResponse, StationItem, StationState } from '../../api/client';
import { availabilityOf, type Availability } from '../stations/availability';

/**
 * Un día entero de una fuente en la memoria del navegador (ADR 0016): el estado de cada estación en
 * cada paso, tal como lo resuelve la API. Moverse por el día, reproducirlo o comparar dos horas no
 * vuelve a pedir nada.
 */

/** Una estación en un paso: lo que hace falta para su curva del día. */
export interface StationPoint {
  category: Availability;
  /** Null sin dato fiable o fuera de servicio. */
  bikes: number | null;
  docks: number | null;
}

/** Totales de la ciudad en un paso. Los recuentos son de estaciones con dato fiable. */
export interface DayTotals {
  /** Estaciones que la fuente lista en ese paso. */
  known: number;
  /** De ellas, las que tienen un dato reciente. */
  withData: number;
  empty: number;
  full: number;
  /** Bicis ancladas en las estaciones en servicio; null si ninguna da la cifra. */
  bikes: number | null;
}

export interface Day {
  source: DayResponse['source'];
  day: string;
  /** Instante (ms) del primer paso: las 00:00 de Barcelona. */
  from: number;
  /** Fin del día: el instante del paso que ya no existe. */
  to: number;
  stepMs: number;
  steps: number;
  /** Pasos que ya han pasado: menos que `steps` solo si el día es hoy. */
  elapsed: number;
  toleranceMinutes: number;
  truncated: boolean;
  totals: readonly DayTotals[];
  /** Las estaciones y su estado en un paso, como las daría GET /api/stations en ese instante. */
  at: (step: number) => readonly StationItem[];
  /** Una estación en cada paso del día. */
  series: (id: number) => readonly StationPoint[];
}

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BEYOND = 0xc0;

/** El recuento de un carácter de la serie; null si no hay cifra (falta de dato no es cero). */
export function decodeCount(series: string, step: number): number | null {
  const char = series.charAt(step);
  if (char === '' || char === '_' || char === '-') return null;
  const digit = DIGITS.indexOf(char);
  return digit >= 0 ? digit : char.charCodeAt(0) - BEYOND + 62;
}

const STATUS: Readonly<Record<string, StationState['status']>> = {
  i: 'in_service',
  x: 'in_service',
  m: 'maintenance',
  c: 'closed',
  p: 'planned',
};

type DayStation = DayResponse['stations'][number];

function stateAt(station: DayStation, step: number): StationState | null {
  const code = station.states.charAt(step);
  if (code === '' || code === '-') return null;
  const bikes = decodeCount(station.bikes, step);
  const ebikes = decodeCount(station.ebikes, step);
  // «x»: en servicio, pero ni presta ni admite devoluciones. Cuál de las dos falla cuando solo es
  // una no viaja en la serie: lo dice el detalle de la estación.
  const operating = code === 'x' ? false : null;
  return {
    freshness: code === 's' ? 'stale' : code === 'n' ? 'none' : 'current',
    lastObservedAt: null,
    status: STATUS[code] ?? 'unknown',
    bikesAvailable: bikes,
    mechanicalBikesAvailable:
      bikes === null || ebikes === null ? null : Math.max(bikes - ebikes, 0),
    ebikesAvailable: ebikes,
    docksAvailable: decodeCount(station.docks, step),
    bikesDisabled: null,
    docksDisabled: null,
    isRenting: operating,
    isReturning: operating,
    qualityFlags: [],
  };
}

function stationsAt(response: DayResponse, from: number, stepMs: number, step: number) {
  const at = from + step * stepMs;
  const items: StationItem[] = [];
  for (const { states, bikes, ebikes, docks, assumedUntil, ...attributes } of response.stations) {
    const state = stateAt({ states, bikes, ebikes, docks, assumedUntil, ...attributes }, step);
    if (state === null) continue;
    items.push({
      ...attributes,
      metadataAssumed: assumedUntil !== null && at < Date.parse(assumedUntil),
      state,
    });
  }
  return items;
}

function totalsOf(stations: readonly StationItem[]): DayTotals {
  const totals: DayTotals = { known: 0, withData: 0, empty: 0, full: 0, bikes: null };
  for (const { state } of stations) {
    totals.known += 1;
    if (state.freshness === 'current') totals.withData += 1;
    const category = availabilityOf(state);
    if (category === 'empty') totals.empty += 1;
    if (category === 'full') totals.full += 1;
    if (category !== 'unknown' && category !== 'outOfService' && state.bikesAvailable !== null) {
      totals.bikes = (totals.bikes ?? 0) + state.bikesAvailable;
    }
  }
  return totals;
}

function pointOf(state: StationState): StationPoint {
  const category = availabilityOf(state);
  const known = category !== 'unknown' && category !== 'outOfService';
  return {
    category,
    bikes: known ? state.bikesAvailable : null,
    docks: known ? state.docksAvailable : null,
  };
}

const NO_POINT: StationPoint = { category: 'unknown', bikes: null, docks: null };

function seriesOf(response: DayResponse, id: number): StationPoint[] {
  const versions = response.stations.filter((s) => s.id === id);
  return Array.from({ length: response.elapsed }, (_, step) => {
    for (const version of versions) {
      const state = stateAt(version, step);
      if (state !== null) return pointOf(state);
    }
    return NO_POINT;
  });
}

export function decodeDay(response: DayResponse): Day {
  const from = Date.parse(response.from);
  const stepMs = response.stepMinutes * 60_000;
  const cache = new Map<number, readonly StationItem[]>();
  const at = (step: number): readonly StationItem[] => {
    const s = Math.min(Math.max(Math.floor(step), 0), Math.max(response.elapsed - 1, 0));
    let items = cache.get(s);
    if (items === undefined) {
      items = stationsAt(response, from, stepMs, s);
      cache.set(s, items);
      // Los últimos pasos bastan: quien se mueve por el día va hacia delante o hacia atrás.
      if (cache.size > 24) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    return items;
  };
  const totals = Array.from({ length: response.elapsed }, (_, step) =>
    totalsOf(stationsAt(response, from, stepMs, step)),
  );
  return {
    source: response.source,
    day: response.day,
    from,
    to: from + response.steps * stepMs,
    stepMs,
    steps: response.steps,
    elapsed: response.elapsed,
    toleranceMinutes: response.toleranceMinutes,
    truncated: response.truncated,
    totals,
    at,
    series: (id) => seriesOf(response, id),
  };
}

/** El paso de un instante dentro del día, sin salirse de lo que ya ha pasado. */
export function stepOf(day: Day, ms: number): number {
  const step = Math.floor((ms - day.from) / day.stepMs);
  return Math.min(Math.max(step, 0), Math.max(day.elapsed - 1, 0));
}

export const instantOfStep = (day: Day, step: number): number => day.from + step * day.stepMs;
