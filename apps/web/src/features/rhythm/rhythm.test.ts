import { describe, expect, it } from 'vitest';
import type { RhythmResponse } from '../../api/client';
import { STATE_TONE } from '../../app/theme';
import { barsForRhythm, byAltitude, ranking, shareAt, typicalDay } from './rhythm';

type Station = RhythmResponse['stations'][number];
type Hours = Station['weekday'];

const every = <T>(value: T) => Array.from({ length: 24 }, () => value);
const hours = (partial: Partial<Hours> = {}): Hours => ({
  operating: every(100),
  empty: every(0),
  few: every(0),
  full: every(0),
  fill: every(50),
  ...partial,
});
const station = (id: number, weekday: Hours, altitude: number | null = null): Station => ({
  id,
  sourceStationId: String(id),
  name: `E${String(id)}`,
  address: null,
  district: null,
  neighbourhood: null,
  longitude: 2.17,
  latitude: 41.39,
  capacity: 20,
  altitude,
  weekday,
  weekend: hours({ operating: every(0), fill: every(null) }),
});
const at8 = (n: number) => every(0).map((_, h) => (h === 8 ? n : 0));
const percent = (share: number) => `${String(Math.round(share * 100))} %`;

const high = station(1, hours({ empty: at8(80) }), 120);
const low = station(2, hours({ full: at8(30), empty: at8(10) }), 4);
const calm = station(3, hours({ empty: at8(2) }), null);
const night = station(4, hours({ operating: at8(0), fill: every(null) }), 60);

describe('el ritmo de la red', () => {
  it('sin pasos con dato no hay proporción: no se sabe, no es cero', () => {
    expect(shareAt(high, 'weekday', 8)).toEqual({ empty: 0.8, full: 0 });
    expect(shareAt(high, 'weekday', 9)).toEqual({ empty: 0, full: 0 });
    expect(shareAt(high, 'weekend', 8)).toBeNull();
    expect(shareAt(night, 'weekday', 8)).toBeNull();
  });

  it('la columna mide cuántos días pasó, del color de lo que más pasa', () => {
    const bars = barsForRhythm([high, low, calm, night], 'weekday', 8, percent);
    expect(bars.map((b) => [Math.round(b.height), b.ground, b.label])).toEqual([
      [32, 'none', '80 %'],
      [12, 'none', '30 %'],
      [0, 'dot', ''],
      [0, 'dashed', '?'],
    ]);
    expect(bars[0]?.day).toBe(STATE_TONE.empty.day);
    expect(bars[1]?.day).toBe(STATE_TONE.full.day);
  });

  it('el día típico es de toda la red, y una hora sin datos se queda sin ellos', () => {
    const day = typicalDay([high, low], 'weekday');
    expect(day[8]).toEqual({ x: 8 / 24, empty: 0.45, full: 0.15, covered: 1 });
    expect(typicalDay([night], 'weekday')[3]?.covered).toBe(0);
  });

  it('de la montaña al mar, y sin altitud al final', () => {
    expect(byAltitude([calm, low, high]).map((s) => s.id)).toEqual([1, 2, 3]);
  });

  it('las listas dejan fuera las que nunca lo están y las que tienen pocos datos', () => {
    const few = station(5, hours({ operating: every(1), empty: every(1) }));
    expect(ranking([high, low, calm, few], 'weekday', 'empty', 5).map((r) => r.station.id)).toEqual(
      [1, 2, 3],
    );
    expect(ranking([high, low, calm], 'weekday', 'full', 5).map((r) => r.station.id)).toEqual([2]);
    const swinging = station(6, hours({ fill: every(50).map((f, h) => (h === 8 ? 5 : f)) }));
    expect(ranking([high, swinging], 'weekday', 'swing', 5)).toEqual([
      { station: swinging, value: 0.45 },
    ]);
  });
});
