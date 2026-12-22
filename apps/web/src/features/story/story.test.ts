import { describe, expect, it } from 'vitest';
import type { StationItem, StationState } from '../../api/client';
import { dayResponse, observedSource, stationFixture } from '../../test/fixtures';
import { decodeDay } from '../day/day';
import { localClock } from '../history/time';
import { storyOf } from './story';

const FROM = '2026-08-19T22:00:00+00:00';
const DOCKS = 20;

/** Veinte estaciones arriba y veinte abajo: por la mañana, las de arriba se vacían en las de abajo. */
const stations = Array.from({ length: 40 }, (_, i) =>
  stationFixture({
    id: i + 1,
    sourceStationId: String(i + 1),
    altitude: i < 20 ? 100 + i : 5 + i / 10,
    capacity: DOCKS,
  }),
);

function bikesAt(station: StationItem, step: number): number {
  const up = station.id <= 20;
  const hour = step / 12;
  if (hour < 7) return 10;
  // Una hace más que nadie: de 18 a 0.
  if (station.id === 1) return hour < 9 ? 18 : 0;
  if (hour < 9) return up ? 5 : 15;
  if (hour < 17) return up ? 0 : DOCKS;
  if (hour < 20) return up ? 2 : 8;
  return up ? 6 : 13;
}

const withBikes = (s: StationItem, bikes: number): StationState => ({
  ...s.state,
  bikesAvailable: bikes,
  docksAvailable: DOCKS - bikes,
});
const day = decodeDay(
  dayResponse(observedSource, '2026-08-20', FROM, stations, (s, step) =>
    withBikes(s, bikesAt(s, step)),
  ),
);

describe('el día en un minuto', () => {
  const story = storyOf(day) ?? [];
  const scene = (kind: string) => story.find((s) => s.facts.kind === kind);

  it('cuenta lo que pasó, en el orden en que pasó', () => {
    expect(story.map((s) => s.facts.kind)).toEqual([
      'night',
      'uphill',
      'downhill',
      'swing',
      'street',
      'balance',
    ]);
    const times = story.map((s) => s.ms);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('las cifras son las de los datos de ese día', () => {
    expect(scene('night')?.facts).toMatchObject({ bikes: 400, empty: 0 });
    expect(scene('uphill')?.facts).toMatchObject({ empty: 20, above: 0.95 });
    expect(scene('downhill')?.facts).toMatchObject({ full: 20, below: 1 });
    expect(scene('street')?.facts).toMatchObject({ missing: 202, bikes: 198 });
    // Arriba acaban con 4 menos por estación; abajo, con 3 más.
    expect(scene('balance')?.facts).toMatchObject({
      high: expect.toSatisfy((n: number) => n < 0) as number,
    });
    expect(scene('balance')?.facts).toMatchObject({
      low: expect.toSatisfy((n: number) => n > 0) as number,
    });
  });

  it('la estación del vaivén lleva las dos horas en su orden', () => {
    const facts = scene('swing')?.facts;
    if (facts?.kind !== 'swing') throw new Error('Falta la escena.');
    expect(facts.station.id).toBe(1);
    expect([facts.first, facts.last]).toEqual([18, 0]);
    expect([facts.firstAt, facts.lastAt]).toEqual(['07:00', '09:00']);
    expect(localClock(new Date(scene('swing')?.ms ?? 0).toISOString())).toBe('09:00');
  });

  it('sin altitud no habla de la cuesta; con pocos datos, no cuenta nada', () => {
    const flat = decodeDay(
      dayResponse(
        observedSource,
        '2026-08-20',
        FROM,
        stations.map((s) => ({ ...s, altitude: null })),
        (s, step) => withBikes(s, bikesAt(s, step)),
      ),
    );
    expect(storyOf(flat)?.map((s) => s.facts.kind)).toEqual(['night', 'swing', 'street']);
    const silent = decodeDay(
      dayResponse(observedSource, '2026-08-20', FROM, stations, (s) =>
        s.id % 2 === 0
          ? s.state
          : { ...s.state, freshness: 'stale', status: 'unknown', bikesAvailable: null },
      ),
    );
    expect(storyOf(silent)).toBeNull();
  });
});
