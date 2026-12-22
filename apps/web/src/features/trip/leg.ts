import { localDayOf } from '../stations/lifecycle';
import {
  bestStation,
  factAt,
  STEP_MINUTES,
  tally,
  tripTally,
  type BikeKind,
  type End,
  type NearbyStation,
  type Tally,
  type TripTally,
} from './trip';

export interface Picked {
  /** Estaciones elegidas a mano entre las cercanas; null, la recomendada. */
  from: number | null;
  to: number | null;
}

const NONE: Picked = { from: null, to: null };
const shareOf = ({ ok, known }: Tally) => (known === 0 ? 0 : ok / known);

/**
 * Un sentido del trayecto: cómo fue con las de siempre y con las que conviene usar. La vuelta es lo
 * mismo con las estaciones cambiadas de sitio: de cada una se sabe si había bici y si había hueco.
 */
export function planLeg({
  from,
  to,
  days,
  step,
  ride,
  bike,
  lastDay,
  recommendAt = step,
  picked = NONE,
}: {
  /** La de siempre y las que tiene cerca, de cerca a lejos. */
  from: readonly NearbyStation[];
  to: readonly NearbyStation[];
  days: readonly number[];
  step: number;
  /** Minutos en bici. */
  ride: number;
  bike: BikeKind;
  /** El último día importado: una estación que ya no salía ese día no se recomienda. */
  lastDay: string;
  /** La hora con la que se recomienda, si no es la de salida: mientras se arrastra, la de antes. */
  recommendAt?: number;
  picked?: Picked;
}) {
  const [ownFrom, ownTo] = [from[0], to[0]];
  if (ownFrom === undefined || ownTo === undefined) return null;
  const rideSteps = ride / STEP_MINUTES;
  const gone = (s: NearbyStation) => localDayOf(s.lastSeenAt) < lastDay;
  const count = (f: NearbyStation, d: NearbyStation) => (s: number) =>
    tripTally(f, d, days, s, rideSteps, bike);

  const usualAt = count(ownFrom, ownTo);
  const candidates = [
    bestStation(from, 'pickup', days, recommendAt, bike, gone) ?? ownFrom,
    bestStation(to, 'dropoff', days, recommendAt + rideSteps, bike, gone) ?? ownTo,
  ] as const;
  // Cada una mejora su extremo; si juntas no dan más días buenos, no se propone andar para nada.
  const worth = shareOf(count(...candidates)(recommendAt)) > shareOf(usualAt(recommendAt));
  const [bestFrom, bestTo] = worth || gone(ownFrom) || gone(ownTo) ? candidates : [ownFrom, ownTo];
  const otherFrom = from.find((s) => s.id === picked.from) ?? bestFrom;
  const otherTo = to.find((s) => s.id === picked.to) ?? bestTo;

  const otherAt = count(otherFrom, otherTo);
  const changed: 'both' | 'from' | 'to' | null =
    otherFrom !== ownFrom && otherTo !== ownTo
      ? 'both'
      : otherFrom !== ownFrom
        ? 'from'
        : otherTo !== ownTo
          ? 'to'
          : null;
  return {
    step,
    ride,
    arrive: step + rideSteps,
    from: {
      end: 'pickup' as const,
      stations: from,
      own: ownFrom,
      best: bestFrom,
      shown: otherFrom,
      step,
      gone: gone(ownFrom),
      tally: (s: NearbyStation) => tally(s, 'pickup', days, step, bike),
      planB: planB(from, 'pickup', days, step, bike, gone),
    },
    to: {
      end: 'dropoff' as const,
      stations: to,
      own: ownTo,
      best: bestTo,
      shown: otherTo,
      step: step + rideSteps,
      gone: gone(ownTo),
      tally: (s: NearbyStation) => tally(s, 'dropoff', days, step + rideSteps, bike),
      planB: planB(to, 'dropoff', days, step + rideSteps, bike, gone),
    },
    usualAt,
    otherAt,
    usual: usualAt(step),
    /** null: con las de siempre, no hay otra que comparar. */
    other: changed === null ? null : otherAt(step),
    changed,
  };
}

export type Leg = NonNullable<ReturnType<typeof planLeg>>;
export type LegEnd = Leg['from'] | Leg['to'];

/** Los días en que fueron bien la ida y la vuelta. En cuanto falla una, el día se sabe malo. */
export function bothWays(out: TripTally, back: TripTally): Tally {
  const count = { ok: 0, known: 0 };
  out.outcomes.forEach((there, i) => {
    const home = back.outcomes[i] ?? 'unknown';
    if (there === 'ok' && home === 'ok') count.ok++;
    else if ([there, home].every((o) => o === 'ok' || o === 'unknown')) return;
    count.known++;
  });
  return count;
}

// --- Si falla la de siempre --------------------------------------------------------------------------

/** Con menos días que estos sin bici, o sin hueco, no hay de dónde sacar un consejo. */
const MIN_FAILURES = 3;
/** Lo que se rodea por calle respecto a la línea recta, y metros por minuto: a pie y en bici. */
const DETOUR = 1.3;
const PACE = { pickup: 75, dropoff: 250 } as const;
/** Una que resolvía nueve de cada diez veces ya vale, aunque otra más lejos las resolviera todas. */
const SURE = 0.9;
/** Si ni así sale bien la mitad de las veces, no es un plan. */
const WORTH_A_TRY = 0.5;

/** Contar solo donde se sabe: hubo (`true`), no hubo (`false`) o falta algún dato (`null`). */
function countKnown(days: readonly number[], fact: (day: number) => boolean | null): Tally {
  const known = days.map(fact).filter((x) => x !== null);
  return { ok: known.filter(Boolean).length, known: known.length };
}

/**
 * Los días que en la de siempre no quedaba bici (o hueco) a esa hora, qué habría salido mejor:
 * esperar, o irse a otra de las cercanas. Una estación cerrada no entra: esperar en ella no es lo
 * mismo que esperar en una vacía. null, si no pasó bastantes veces para decir nada.
 */
export function planB(
  stations: readonly NearbyStation[],
  end: End,
  days: readonly number[],
  step: number,
  bike: BikeKind,
  gone: (station: NearbyStation) => boolean = () => false,
) {
  const [own, ...others] = stations;
  if (own === undefined) return null;
  const had = (s: NearbyStation, day: number, at: number) => {
    const fact = factAt(s, end, day, at, bike);
    return fact === 'unknown' ? null : fact === 'yes';
  };
  const failed = days.filter((day) => factAt(own, end, day, step, bike) === 'no');
  if (failed.length < MIN_FAILURES) return null;

  const waitFor = (minutes: number) =>
    countKnown(failed, (day) => {
      const seen = Array.from({ length: minutes / STEP_MINUTES }, (_, i) =>
        had(own, day, step + i + 1),
      );
      return seen.includes(true) ? true : seen.includes(null) ? null : false;
    });
  const wait = [
    { minutes: 5, count: waitFor(5) },
    { minutes: 10, count: waitFor(10) },
    { minutes: 15, count: waitFor(15) },
  ] as const;

  let go: { station: NearbyStation; minutes: number; count: Tally } | null = null;
  for (const station of others) {
    if (gone(station)) continue;
    const minutes = Math.max(Math.round((station.distanceMeters * DETOUR) / PACE[end]), 1);
    const count = countKnown(failed, (day) =>
      had(station, day, step + Math.ceil(minutes / STEP_MINUTES)),
    );
    // Con más de un día de cada cinco sin dato, no se manda a nadie hasta allí.
    if (count.known < failed.length * 0.8) continue;
    if (go === null || shareOf(count) > shareOf(go.count)) go = { station, minutes, count };
    if (shareOf(count) >= SURE) break;
  }

  // En lo que se tarda en ir, ¿habría bastado con quedarse?
  const meanwhile =
    go === null ? null : waitFor(Math.ceil(go.minutes / STEP_MINUTES) * STEP_MINUTES);
  const goShare = go === null ? 0 : shareOf(go.count);
  const goes = meanwhile !== null && goShare > shareOf(meanwhile);
  // Lo menos que hay que esperar para que salga bien tres de cada cuatro veces; si no, lo más.
  const patience = wait.find((w) => shareOf(w.count) >= 0.75) ?? wait[2];
  const advice: 'go' | 'wait' | 'neither' =
    (goes ? goShare : shareOf(patience.count)) < WORTH_A_TRY ? 'neither' : goes ? 'go' : 'wait';
  return { failed: failed.length, wait, go, advice, waitMinutes: patience.minutes };
}

export type PlanB = NonNullable<ReturnType<typeof planB>>;
