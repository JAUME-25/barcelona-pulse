import type { NearbyResponse } from '../../api/client';
import type { Availability } from '../stations/availability';

// «Mi trayecto» (ADR 0020): en cuántos días de los importados se pudo coger la bici en una estación a
// una hora y dejarla en otra al llegar. La API da los hechos, un carácter cada 5 minutos, y aquí se
// cuentan días: nada de probabilidades ni de previsiones. Un día sin dato no cuenta ni a favor ni en
// contra, y una estación cerrada se dice aparte: no es lo mismo que vacía.

export type NearbyStation = NearbyResponse['stations'][number];
export type BikeKind = 'any' | 'electric';
/** Qué se le pide a una estación: una bici al salir o un anclaje al llegar. */
export type End = 'pickup' | 'dropoff';
export type Fact = 'yes' | 'no' | 'closed' | 'unknown';
/** Cómo acabó un día: bien, o por qué no. */
export type Outcome = 'ok' | 'noBike' | 'noDock' | 'closed' | 'unknown';

export const STEP_MINUTES = 5;
export const STEPS_PER_DAY = 288;

/** Los mismos dibujos que en el mapa: con bici, sin ninguna, llena, fuera de servicio y sin dato. */
export const OUTCOME_CATEGORY: Record<Outcome, Availability> = {
  ok: 'available',
  noBike: 'empty',
  noDock: 'full',
  closed: 'outOfService',
  unknown: 'unknown',
};

export function factAt(
  station: NearbyStation,
  end: End,
  day: number,
  step: number,
  bike: BikeKind,
): Fact {
  const code = station[end][day]?.[step];
  if (code === undefined || code === '_') return 'unknown';
  if (code === 'x') return 'closed';
  if (code === '0') return 'no';
  if (end === 'dropoff' || bike === 'any') return 'yes';
  // Una bici que no consta que sea eléctrica no es una que no lo sea.
  return code === '2' ? 'yes' : code === '1' ? 'no' : 'unknown';
}

export interface Tally {
  ok: number;
  /** Días en que se sabe cómo fue. */
  known: number;
}

/** En cuántos de esos días había bici, o anclaje, en una estación a una hora. */
export function tally(
  station: NearbyStation,
  end: End,
  days: readonly number[],
  step: number,
  bike: BikeKind,
): Tally {
  const out = { ok: 0, known: 0 };
  for (const day of days) {
    const fact = factAt(station, end, day, step, bike);
    if (fact === 'unknown') continue;
    out.known++;
    if (fact === 'yes') out.ok++;
  }
  return out;
}

export interface TripTally extends Tally {
  noBike: number;
  noDock: number;
  closed: number;
  /** Cómo acabó cada día, en el orden de `days`. */
  outcomes: Outcome[];
}

export function outcomeOf(pickup: Fact, dropoff: Fact): Outcome {
  // Sin bici no se llega a buscar sitio: el primer tropiezo es el que cuenta.
  if (pickup === 'no') return 'noBike';
  if (pickup === 'closed') return 'closed';
  if (dropoff === 'no') return 'noDock';
  if (dropoff === 'closed') return 'closed';
  return pickup === 'unknown' || dropoff === 'unknown' ? 'unknown' : 'ok';
}

/** Un trayecto entero: bici al salir y sitio al llegar, el mismo día. */
export function tripTally(
  from: NearbyStation,
  to: NearbyStation,
  days: readonly number[],
  step: number,
  rideSteps: number,
  bike: BikeKind,
): TripTally {
  const outcomes = days.map((day) =>
    outcomeOf(
      factAt(from, 'pickup', day, step, bike),
      factAt(to, 'dropoff', day, step + rideSteps, bike),
    ),
  );
  const count = (o: Outcome) => outcomes.filter((x) => x === o).length;
  return {
    ok: count('ok'),
    known: outcomes.length - count('unknown'),
    noBike: count('noBike'),
    noDock: count('noDock'),
    closed: count('closed'),
    outcomes,
  };
}

// --- Qué días --------------------------------------------------------------------------------------

/** Más días sin importar que estos entre dos, y ya son épocas distintas. */
const SEASON_GAP_DAYS = 14;

/**
 * Los índices de los días de cada época seguida. Mayo y agosto no se mezclan: en agosto la ciudad se
 * mueve de otra manera y la media de los dos no sería ninguno.
 */
export function seasonsOf(days: readonly string[]): number[][] {
  const seasons: number[][] = [];
  days.forEach((day, i) => {
    const previous = days[i - 1];
    const gap = previous === undefined ? 0 : (Date.parse(day) - Date.parse(previous)) / 86_400_000;
    const season = seasons.at(-1);
    if (season === undefined || gap > SEASON_GAP_DAYS) seasons.push([i]);
    else season.push(i);
  });
  return seasons;
}

/** La época con más días; a igual número, la más reciente. */
export function mainSeason(seasons: readonly (readonly number[])[]): number {
  let best = 0;
  seasons.forEach((season, i) => {
    if (season.length >= (seasons[best]?.length ?? 0)) best = i;
  });
  return best;
}

// --- Cuánto se tarda -------------------------------------------------------------------------------

/** Lo que se rodea por calle respecto a la línea recta, y metros por minuto (15 km/h). */
const DETOUR = 1.3;
const METRES_PER_MINUTE = 250;
export const MIN_RIDE = 5;
export const MAX_RIDE = 60;

/** Minutos en bici, estimados por la distancia en línea recta y redondeados a 5. */
export function estimateRide(meters: number): number {
  const minutes = Math.round((meters * DETOUR) / METRES_PER_MINUTE / 5) * 5;
  return Math.min(Math.max(minutes, MIN_RIDE), MAX_RIDE);
}

// --- Qué estación ----------------------------------------------------------------------------------

/** Con bici o sitio al menos estos días, la de siempre ya vale. */
const GOOD = 0.95;
/** Lo que tiene que ganar otra estación para que compense andar hasta ella. */
const WORTH_WALKING = 0.05;
/** Se mira también un cuarto de hora antes y después: nadie sale en punto. */
const MARGIN_STEPS = 3;
/** Una estación sin dato más de uno de cada cinco días no se recomienda. */
const MIN_KNOWN = 0.8;

/** Parte de las veces que había lo que se busca alrededor de una hora; null si faltan datos. */
function reliability(
  station: NearbyStation,
  end: End,
  days: readonly number[],
  step: number,
  bike: BikeKind,
): number | null {
  let ok = 0;
  let known = 0;
  let asked = 0;
  for (let s = step - MARGIN_STEPS; s <= step + MARGIN_STEPS; s++) {
    if (s < 0) continue;
    const t = tally(station, end, days, s, bike);
    ok += t.ok;
    known += t.known;
    asked += days.length;
  }
  return asked === 0 || known < asked * MIN_KNOWN ? null : ok / known;
}

/**
 * La estación que conviene en un extremo: la de siempre si suele cumplir; si no, la más cercana que
 * sí; y si ninguna cumple, la mejor, siempre que gane lo bastante para compensar el paseo.
 * `stations[0]` es la de siempre y las demás van de cerca a lejos. Las que la fuente ha dejado de
 * publicar (`gone`) no se recomiendan.
 */
export function bestStation(
  stations: readonly NearbyStation[],
  end: End,
  days: readonly number[],
  step: number,
  bike: BikeKind,
  gone: (station: NearbyStation) => boolean = () => false,
): NearbyStation | undefined {
  const [own, ...others] = stations;
  if (own === undefined) return undefined;
  const ownShare = gone(own) ? 0 : reliability(own, end, days, step, bike);
  // Sin datos de la propia no se sabe si otra la mejora.
  if (ownShare === null || ownShare >= GOOD) return own;
  let best = own;
  let bestShare = ownShare + WORTH_WALKING;
  for (const other of others) {
    const share = gone(other) ? null : reliability(other, end, days, step, bike);
    if (share === null) continue;
    if (share >= GOOD) return other;
    if (share > bestShare) [best, bestShare] = [other, share];
  }
  return best;
}

// --- A qué hora ------------------------------------------------------------------------------------

/** Tres de cada cuatro días: lo que se le pide a una hora para proponerla. */
const FAIR = 0.75;
const HOUR_STEPS = 12;

export type LeaveAdvice =
  | { kind: 'fine' }
  | { kind: 'before' | 'after' | 'at'; step: number }
  | { kind: 'none' }
  | { kind: 'unknown' };

const isFair = (t: Tally) => t.known > 0 && t.ok / t.known >= FAIR;

/**
 * Con las mismas estaciones, cuándo salir, en una hora arriba o abajo: a esa hora ya va bien; solo
 * antes (`before`, la última que va bien); solo después (`after`, la primera); antes y después
 * (`at`, la más próxima); o nunca.
 */
export function whenToLeave(at: (step: number) => Tally, step: number): LeaveAdvice {
  const now = at(step);
  if (now.known === 0) return { kind: 'unknown' };
  if (isFair(now)) return { kind: 'fine' };
  const first = (from: number, to: number, by: 1 | -1) => {
    for (let s = from; by === 1 ? s <= to : s >= to; s += by) if (isFair(at(s))) return s;
    return null;
  };
  const before = first(step - 1, Math.max(step - HOUR_STEPS, 0), -1);
  const after = first(step + 1, Math.min(step + HOUR_STEPS, STEPS_PER_DAY - 1), 1);
  if (before === null) return after === null ? { kind: 'none' } : { kind: 'after', step: after };
  if (after === null) return { kind: 'before', step: before };
  return { kind: 'at', step: step - before <= after - step ? before : after };
}

/** De qué color va una cuenta: bien, a medias o mal. */
export type Grade = 'good' | 'fair' | 'bad' | 'unknown';

export function gradeOf({ ok, known }: Tally): Grade {
  if (known === 0) return 'unknown';
  const share = ok / known;
  return share >= FAIR ? 'good' : share >= 0.4 ? 'fair' : 'bad';
}

// --- El reloj --------------------------------------------------------------------------------------

/** «8:00»: el paso 96. Pasada la medianoche, la hora del día siguiente. */
export function clockOf(step: number): string {
  const minutes = (step % STEPS_PER_DAY) * STEP_MINUTES;
  return `${String(Math.floor(minutes / 60))}:${String(minutes % 60).padStart(2, '0')}`;
}

/** El paso de «08:00» u «8:03» (hacia abajo); null si no es una hora. */
export function stepOfClock(text: string | null): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text ?? '');
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return Math.floor((hours * 60 + minutes) / STEP_MINUTES);
}
