import { describe, expect, it } from 'vitest';
import { bothWays, planB, planLeg } from './leg';
import { tripTally, type NearbyStation, type Outcome, type TripTally } from './trip';
import { backStepOf, reversed, type TripChoice } from './tripChoice';

const EIGHT = 96;
const STEPS = 312;
const days = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Un día: `before` hasta las 8:00 incluida y, desde ahí, un carácter cada 5 minutos. */
const day = (at8: string, then: string) =>
  (at8.repeat(EIGHT + 1) + then).padEnd(STEPS, then.at(-1) ?? at8);

function station(id: number, meters: number, pickup: string[], dropoff = pickup): NearbyStation {
  return {
    id,
    sourceStationId: String(id),
    name: `E${String(id)}`,
    address: null,
    district: null,
    neighbourhood: null,
    longitude: 2.17,
    latitude: 41.39,
    capacity: 20,
    distanceMeters: meters,
    lastSeenAt: '2026-05-31T22:00:00+00:00',
    pickup,
    dropoff,
  };
}

describe('si falla la de siempre', () => {
  const never = day('0', '0');
  const always = day('1', '1');

  it('mira solo los días que estaba vacía, y a la hora de llegar a la otra', () => {
    // Cuatro días vacía a las 8:00 y uno con bici, que no cuenta.
    const own = station(1, 0, [never, day('0', '01'), day('0', '0001'), never, always]);
    // A 340 m son 6 minutos andando: se mira a las 8:10, y a las 8:05 aún no había.
    const other = station(2, 340, [day('0', '01'), day('0', '01'), day('0', '01'), never, never]);
    const plan = planB([own, other], 'pickup', days(5), EIGHT, 'any');
    expect(plan?.failed).toBe(4);
    expect(plan?.wait.map((w) => w.count.ok)).toEqual([0, 1, 1]);
    expect(plan?.go).toMatchObject({ minutes: 6, count: { ok: 3, known: 4 } });
    expect(plan?.go?.station.id).toBe(2);
    expect(plan?.advice).toBe('go');
  });

  it('si en lo que se tarda en ir ya había llegado una, manda esperar y dice cuánto', () => {
    const own = station(1, 0, [day('0', '01'), day('0', '01'), day('0', '1'), day('0', '01')]);
    const other = station(2, 340, [always, always, always, never]);
    expect(planB([own, other], 'pickup', days(4), EIGHT, 'any')).toMatchObject({
      advice: 'wait',
      waitMinutes: 10,
    });
    // En bici se llega antes: en 2 minutos no había quedado hueco en la de siempre.
    expect(planB([own, other], 'dropoff', days(4), EIGHT, 'any')).toMatchObject({ advice: 'go' });
  });

  it('entre dos que lo resuelven, la más cercana', () => {
    const plan = planB(
      [
        station(1, 0, [never, never, never]),
        station(2, 100, [always, never, never]),
        station(3, 200, [always, always, always]),
        station(4, 300, [always, always, always]),
      ],
      'pickup',
      days(3),
      EIGHT,
      'any',
    );
    expect(plan?.go?.station.id).toBe(3);
  });

  it('dice que no hay arreglo cuando no lo había, y calla si pasó menos de tres veces', () => {
    const own = station(1, 0, [never, never, never]);
    expect(planB([own], 'pickup', days(3), EIGHT, 'any')).toMatchObject({
      advice: 'neither',
      go: null,
    });
    expect(planB([own], 'pickup', days(2), EIGHT, 'any')).toBeNull();
  });

  it('cerrada no es vacía, y sin dato no cuenta', () => {
    const closed = day('x', 'x');
    const own = station(1, 0, [closed, never, never, day('0', '_')]);
    const plan = planB([own], 'pickup', days(4), EIGHT, 'any');
    expect(plan?.failed).toBe(3);
    // Un día no se sabe si llegó alguna.
    expect(plan?.wait[0].count).toEqual({ ok: 0, known: 2 });
    // A una de la que casi nunca hay datos no se manda a nadie, ni a una que ya no está.
    const patchy = station(2, 100, [always, day('_', '_'), always, always]);
    expect(planB([own, patchy], 'pickup', days(4), EIGHT, 'any')?.go).toBeNull();
    const sure = station(3, 100, [always, always, always, always]);
    expect(planB([own, sure], 'pickup', days(4), EIGHT, 'any', (s) => s === sure)?.go).toBeNull();
  });
});

describe('ida y vuelta', () => {
  const tallyOf = (outcomes: Outcome[]): TripTally => ({
    ...tripTally(station(1, 0, []), station(2, 0, []), [], EIGHT, 4, 'any'),
    outcomes,
  });

  it('un día es bueno si lo fueron las dos, y malo en cuanto se sabe que falló una', () => {
    expect(
      bothWays(
        tallyOf(['ok', 'ok', 'noBike', 'unknown', 'ok']),
        tallyOf(['ok', 'noDock', 'unknown', 'ok', 'unknown']),
      ),
    ).toEqual({ ok: 1, known: 3 });
  });

  it('la vuelta usa las mismas estaciones al revés', () => {
    const always = day('1', '1');
    const never = day('0', '0');
    const home = station(1, 0, [never], [always]);
    const work = station(2, 0, [always], [never]);
    const query = {
      days: [0],
      step: EIGHT,
      ride: 20,
      bike: 'any' as const,
      lastDay: '2026-05-31',
    };
    expect(planLeg({ ...query, from: [home], to: [work] })?.usual.outcomes).toEqual(['noBike']);
    expect(planLeg({ ...query, from: [work], to: [home] })?.usual.outcomes).toEqual(['ok']);
    expect(planLeg({ ...query, from: [], to: [home] })).toBeNull();
  });

  it('las horas, ida y vuelta: darle la vuelta dos veces deja lo que había', () => {
    const choice: TripChoice = {
      from: '1',
      to: '2',
      days: 'workday',
      step: EIGHT,
      bike: 'any',
      ride: null,
      back: null,
    };
    expect(backStepOf(choice)).toBe(216);
    expect(backStepOf({ ...choice, step: 216 })).toBe(EIGHT);
    for (const c of [choice, { ...choice, step: 90, back: 210 }, { ...choice, step: 150 }]) {
      const there = { ...c, ...reversed(c) };
      expect(there).toMatchObject({ from: '2', to: '1', step: backStepOf(c) });
      const again = { ...there, ...reversed(there) };
      expect(again.step).toBe(c.step);
      expect(backStepOf(again)).toBe(backStepOf(c));
    }
  });
});
