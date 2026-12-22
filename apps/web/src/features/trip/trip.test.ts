import { describe, expect, it } from 'vitest';
import {
  bestStation,
  clockOf,
  estimateRide,
  factAt,
  gradeOf,
  mainSeason,
  outcomeOf,
  seasonsOf,
  stepOfClock,
  tally,
  tripTally,
  whenToLeave,
  type NearbyStation,
} from './trip';

const STEPS = 312;
const EIGHT = 96;

/** Una estación con lo mismo todo el día; `pickup` y `dropoff`, un carácter por día. */
function station(id: string, pickup: string, dropoff = pickup.replace(/[23]/g, '1')) {
  const all = (codes: string) => Array.from(codes, (c) => c.repeat(STEPS));
  return {
    id: id.length,
    sourceStationId: id,
    name: id,
    address: null,
    district: null,
    neighbourhood: null,
    longitude: 2.17,
    latitude: 41.39,
    capacity: 20,
    distanceMeters: 0,
    lastSeenAt: '2026-05-31T22:00:00+00:00',
    pickup: all(pickup),
    dropoff: all(dropoff),
  } satisfies NearbyStation;
}

const days = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('un día en una estación', () => {
  it('distingue vacía, cerrada y sin dato', () => {
    const s = station('s', '0x_2');
    expect(days(4).map((d) => factAt(s, 'pickup', d, EIGHT, 'any'))).toEqual([
      'no',
      'closed',
      'unknown',
      'yes',
    ]);
  });

  it('solo cuenta una eléctrica si consta, y si no consta no dice que no la haya', () => {
    const s = station('s', '0123');
    expect(days(4).map((d) => factAt(s, 'pickup', d, EIGHT, 'electric'))).toEqual([
      'no',
      'no',
      'yes',
      'unknown',
    ]);
    expect(tally(s, 'pickup', days(4), EIGHT, 'any')).toEqual({ ok: 3, known: 4 });
    expect(tally(s, 'pickup', days(4), EIGHT, 'electric')).toEqual({ ok: 1, known: 3 });
    // Para dejarla da igual cuál sea.
    expect(factAt(s, 'dropoff', 1, EIGHT, 'electric')).toBe('yes');
  });

  it('un paso o un día que no está es sin dato', () => {
    const s = station('s', '1');
    expect(factAt(s, 'pickup', 0, STEPS, 'any')).toBe('unknown');
    expect(factAt(s, 'pickup', 7, EIGHT, 'any')).toBe('unknown');
  });
});

describe('un trayecto', () => {
  it('cuenta los días en que hubo bici y sitio, y por qué falló cada uno de los demás', () => {
    const from = station('a', '110x_1');
    const to = station('b', '111111', '101111');
    const t = tripTally(from, to, days(6), EIGHT, 4, 'any');
    expect(t.outcomes).toEqual(['ok', 'noDock', 'noBike', 'closed', 'unknown', 'ok']);
    expect(t).toMatchObject({ ok: 2, known: 5, noBike: 1, noDock: 1, closed: 1 });
  });

  it('mira el sitio a la hora de llegar, no a la de salir', () => {
    const to = station('b', '1', '1');
    const full = '0'.repeat(EIGHT + 4) + '1' + '0'.repeat(STEPS - EIGHT - 5);
    const only820 = { ...to, dropoff: [full] };
    expect(tripTally(station('a', '1'), only820, [0], EIGHT, 4, 'any').ok).toBe(1);
    expect(tripTally(station('a', '1'), only820, [0], EIGHT, 3, 'any').ok).toBe(0);
  });

  it('un extremo que falla decide aunque del otro no se sepa nada', () => {
    expect(outcomeOf('no', 'unknown')).toBe('noBike');
    expect(outcomeOf('unknown', 'no')).toBe('noDock');
    expect(outcomeOf('yes', 'unknown')).toBe('unknown');
  });
});

describe('qué estación conviene', () => {
  const twenty = days(20);
  const good = '1'.repeat(20);
  const share = (ok: number) => '1'.repeat(ok) + '0'.repeat(20 - ok);
  const best = (...stations: NearbyStation[]) =>
    bestStation(stations, 'pickup', twenty, EIGHT, 'any')?.sourceStationId;

  it('la de siempre, si casi nunca falla', () => {
    expect(best(station('own', share(19)), station('near', good))).toBe('own');
  });

  it('si falla, la más cercana que casi nunca falla y no la mejor de todas', () => {
    expect(
      best(
        station('own', share(6)),
        station('near', share(12)),
        station('fine', share(19)),
        station('far', good),
      ),
    ).toBe('fine');
  });

  it('si ninguna cumple, la mejor, pero solo si compensa el paseo', () => {
    expect(best(station('own', share(6)), station('near', share(9)), station('x', share(12)))).toBe(
      'x',
    );
    expect(best(station('own', share(12)), station('near', share(13)))).toBe('own');
  });

  it('no recomienda una con pocos datos ni una que ya no está', () => {
    const patchy = station('patchy', '1'.repeat(15) + '_'.repeat(5));
    expect(best(station('own', share(6)), patchy)).toBe('own');
    const gone = bestStation(
      [station('own', good), station('near', good)],
      'pickup',
      twenty,
      EIGHT,
      'any',
      (s) => s.sourceStationId === 'own',
    );
    expect(gone?.sourceStationId).toBe('near');
  });
});

describe('a qué hora salir', () => {
  const at = (fair: readonly number[]) => (step: number) => ({
    ok: fair.includes(step) ? 15 : 5,
    known: 20,
  });

  it('la última antes que va bien, la primera después o, si hay de las dos, la más próxima', () => {
    expect(whenToLeave(at([EIGHT]), EIGHT)).toEqual({ kind: 'fine' });
    expect(whenToLeave(at([90, 92]), EIGHT)).toEqual({ kind: 'before', step: 92 });
    expect(whenToLeave(at([92, 98]), EIGHT)).toEqual({ kind: 'at', step: 98 });
    expect(whenToLeave(at([94, 98]), EIGHT)).toEqual({ kind: 'at', step: 94 });
    expect(whenToLeave(at([80, 99, 100]), EIGHT)).toEqual({ kind: 'after', step: 99 });
    expect(whenToLeave(at([80, 120]), EIGHT)).toEqual({ kind: 'none' });
    expect(whenToLeave(() => ({ ok: 0, known: 0 }), EIGHT)).toEqual({ kind: 'unknown' });
  });

  it('el color de una cuenta, y sin datos ninguno', () => {
    expect(gradeOf({ ok: 15, known: 20 })).toBe('good');
    expect(gradeOf({ ok: 8, known: 20 })).toBe('fair');
    expect(gradeOf({ ok: 3, known: 20 })).toBe('bad');
    expect(gradeOf({ ok: 0, known: 0 })).toBe('unknown');
  });
});

describe('los días', () => {
  it('no mezcla épocas: elige la que tiene más días', () => {
    const list = ['2026-05-04', '2026-05-05', '2026-05-08', '2026-08-17', '2026-08-18'];
    const seasons = seasonsOf(list);
    expect(seasons).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
    expect(mainSeason(seasons)).toBe(0);
    expect(mainSeason([[0], [1]])).toBe(1);
    expect(seasonsOf([])).toEqual([]);
  });

  it('el reloj, ida y vuelta', () => {
    expect(clockOf(96)).toBe('8:00');
    expect(clockOf(290)).toBe('0:10');
    expect(stepOfClock('08:00')).toBe(96);
    expect(stepOfClock('8:03')).toBe(96);
    expect(stepOfClock('24:00')).toBeNull();
    expect(stepOfClock(null)).toBeNull();
  });

  it('estima el viaje por la distancia, de 5 en 5 minutos', () => {
    expect(estimateRide(3900)).toBe(20);
    expect(estimateRide(100)).toBe(5);
    expect(estimateRide(40_000)).toBe(60);
  });
});
