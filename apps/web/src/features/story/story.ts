import type { StationItem } from '../../api/client';
import { altitudeBands, computeBalance } from '../balance/balance';
import { instantOfStep, type Day } from '../day/day';
import { localParts } from '../history/time';
import { availabilityOf, type Availability } from '../stations/availability';

/**
 * «El día en un minuto»: unas pocas escenas con lo que de verdad pasó ese día, calculado de los
 * datos. Si un día no tiene con qué contar una escena, esa escena no sale.
 */
export type SceneFacts =
  | { kind: 'night'; bikes: number; empty: number }
  | { kind: 'uphill'; empty: number; above: number; altitude: number }
  | { kind: 'downhill'; full: number; below: number; altitude: number }
  | {
      kind: 'swing';
      station: StationItem;
      /** Los dos extremos del día, en el orden en que pasaron. */
      first: number;
      firstAt: string;
      last: number;
      lastAt: string;
    }
  | { kind: 'street'; missing: number; bikes: number; reference: string }
  | { kind: 'balance'; high: number; low: number; altitude: number };

export interface Scene {
  /** Instante en que se para el reloj. */
  ms: number;
  facts: SceneFacts;
  /** Adónde mira la cámara; null, la ciudad entera. */
  camera: { longitude: number; latitude: number; zoom: number } | null;
}

/** Con menos estaciones informando no se puede decir nada de la ciudad. */
const ENOUGH = 0.9;

const pad = (n: number) => String(n).padStart(2, '0');
const clockOf = (ms: number) => {
  const { hour, minute } = localParts(ms);
  return `${pad(hour)}:${pad(minute)}`;
};

function stepsBetween(day: Day, from: number, to: number): number[] {
  const steps: number[] = [];
  for (let s = 0; s < day.elapsed; s++) {
    const { hour } = localParts(instantOfStep(day, s));
    const totals = day.totals[s];
    if (hour < from || hour >= to || totals === undefined) continue;
    if (totals.known > 0 && totals.withData >= ENOUGH * totals.known) steps.push(s);
  }
  return steps;
}

/** El primer paso donde `value` es máximo. */
function peak(steps: readonly number[], value: (step: number) => number): number | null {
  let best: number | null = null;
  for (const s of steps) if (best === null || value(s) > value(best)) best = s;
  return best;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return [...values].sort((a, b) => a - b)[values.length >> 1] ?? null;
}

/** El centro de donde se amontonan: la mediana, para que una estación suelta no lo mueva. */
function centre(stations: readonly StationItem[]) {
  return {
    longitude: median(stations.map((s) => s.longitude)) ?? 0,
    latitude: median(stations.map((s) => s.latitude)) ?? 0,
  };
}

const inState = (stations: readonly StationItem[], category: Availability) =>
  stations.filter((s) => availabilityOf(s.state) === category);

/** Qué parte está por encima (o por debajo) de la altitud mediana de la red. */
function shareBy(
  stations: readonly StationItem[],
  altitude: number,
  above: boolean,
): number | null {
  const known = stations.flatMap((s) => (s.altitude === null ? [] : [s.altitude]));
  if (known.length < 10) return null;
  return known.filter((a) => (above ? a > altitude : a <= altitude)).length / known.length;
}

/** La estación con más vaivén: de casi nada a casi todo en el mismo día. */
function widestSwing(day: Day): Scene | null {
  const last = day.at(day.elapsed - 1);
  let best: { station: StationItem; least: number; most: number; a: number; b: number } | null =
    null;
  for (const station of last) {
    let [a, b, least, most, known] = [0, 0, Infinity, -Infinity, 0];
    day.series(station.id).forEach((p, i) => {
      if (p.bikes === null) return;
      known += 1;
      if (p.bikes < least) [least, a] = [p.bikes, i];
      if (p.bikes > most) [most, b] = [p.bikes, i];
    });
    if (known < day.elapsed * ENOUGH) continue;
    if (best === null || most - least > best.most - best.least)
      best = { station, least, most, a, b };
  }
  if (best === null || best.most - best.least < 10) return null;
  const { station, least, most, a, b } = best;
  return {
    ms: instantOfStep(day, Math.max(a, b)),
    camera: { longitude: station.longitude, latitude: station.latitude, zoom: 15.6 },
    facts: {
      kind: 'swing',
      station,
      first: a < b ? least : most,
      firstAt: clockOf(instantOfStep(day, Math.min(a, b))),
      last: a < b ? most : least,
      lastAt: clockOf(instantOfStep(day, Math.max(a, b))),
    },
  };
}

export function storyOf(day: Day): Scene[] | null {
  const scenes: Scene[] = [];
  const bikes = (s: number) => day.totals[s]?.bikes ?? 0;
  const middle = median(
    day.at(day.elapsed - 1).flatMap((s) => (s.altitude === null ? [] : [s.altitude])),
  );

  // De madrugada, cuando más bicis hay ancladas.
  const night = peak(stepsBetween(day, 2, 6), bikes);
  if (night !== null) {
    scenes.push({
      ms: instantOfStep(day, night),
      camera: null,
      facts: { kind: 'night', bikes: bikes(night), empty: day.totals[night]?.empty ?? 0 },
    });
  }

  const emptiest = peak(stepsBetween(day, 6, 11), (s) => day.totals[s]?.empty ?? 0);
  if (emptiest !== null && middle !== null) {
    const empty = inState(day.at(emptiest), 'empty');
    const above = shareBy(empty, middle, true);
    if (above !== null && above > 0.55) {
      scenes.push({
        ms: instantOfStep(day, emptiest),
        camera: { ...centre(empty), zoom: 13.5 },
        facts: { kind: 'uphill', empty: empty.length, above, altitude: middle },
      });
    }
  }

  const fullest = peak(stepsBetween(day, 7, 15), (s) => day.totals[s]?.full ?? 0);
  if (fullest !== null && middle !== null) {
    const full = inState(day.at(fullest), 'full');
    const below = shareBy(full, middle, false);
    if (below !== null && below > 0.55) {
      scenes.push({
        ms: instantOfStep(day, fullest),
        camera: { ...centre(full), zoom: 13.8 },
        facts: { kind: 'downhill', full: full.length, below, altitude: middle },
      });
    }
  }

  const swing = widestSwing(day);
  if (swing !== null) scenes.push(swing);

  // Cuando menos bicis ancladas hay: las que faltan están en la calle o en el taller.
  const street = peak(stepsBetween(day, 15, 21), (s) => -bikes(s));
  if (street !== null && night !== null && bikes(night) - bikes(street) > 0) {
    scenes.push({
      ms: instantOfStep(day, street),
      camera: null,
      facts: {
        kind: 'street',
        missing: bikes(night) - bikes(street),
        bikes: bikes(street),
        reference: clockOf(instantOfStep(day, night)),
      },
    });
  }

  const late = stepsBetween(day, 22, 24).at(-1);
  if (late !== undefined && night !== null) {
    const bands = altitudeBands(
      computeBalance({ stations: day.at(night) }, { stations: day.at(late) }).rows,
    );
    const high = bands.find((b) => b.key === 'high');
    const low = bands.find((b) => b.key === 'low');
    if (high?.min != null && low !== undefined && high.net < 0 && low.net > high.net) {
      scenes.push({
        ms: instantOfStep(day, late),
        camera: null,
        facts: { kind: 'balance', high: high.net, low: low.net, altitude: high.min },
      });
    }
  }

  scenes.sort((a, b) => a.ms - b.ms);
  return scenes.length >= 3 ? scenes : null;
}
