import { describe, expect, it } from 'vitest';
import { CHANGE_TONE, COVERAGE_TONE, STATE_TONE } from '../../app/theme';
import { stationFixture } from '../../test/fixtures';
import type { Availability } from '../stations/availability';
import { barsForScenario, targetOf } from '../scenarios/scenarioBars';
import { DEFAULT_SCENARIO } from '../scenarios/scenario';
import { barsForChange, barsForState } from './barsFor';

const none = { bikesAvailable: null, ebikesAvailable: null, docksAvailable: null } as const;
const stations = [
  stationFixture({ id: 1, state: { bikesAvailable: 12, ebikesAvailable: 0, docksAvailable: 8 } }),
  stationFixture({ id: 2, state: { bikesAvailable: 2, ebikesAvailable: 1, docksAvailable: 18 } }),
  stationFixture({ id: 3, state: { bikesAvailable: 0, ebikesAvailable: 0, docksAvailable: 20 } }),
  stationFixture({ id: 4, state: { bikesAvailable: 24, ebikesAvailable: 9, docksAvailable: 0 } }),
  stationFixture({ id: 5, state: { status: 'closed', bikesAvailable: 0, docksAvailable: 0 } }),
  stationFixture({ id: 6, state: { freshness: 'stale', status: 'unknown', ...none } }),
];

describe('las columnas del estado', () => {
  it('cada estado tiene su forma además de su color', () => {
    const bars = barsForState(stations, 'bikes', null);
    expect(bars.map((b) => [b.height, b.ground, b.lid])).toEqual([
      [12, 'none', false],
      [2, 'none', false],
      [0, 'ring', false],
      [24, 'none', true],
      [0, 'slashed', false],
      [0, 'dashed', false],
    ]);
    // Sin dato no es cero: «?» y no «0»; la cerrada no enseña su cero.
    expect(bars.map((b) => b.label)).toEqual(['12', '2', '0', '24', '', '?']);
  });

  it('con eléctricas o anclajes la altura es esa cifra y se atenúa la que no tiene', () => {
    const ebikes = barsForState(stations, 'ebikes', null);
    expect(ebikes.map((b) => b.height)).toEqual([0, 1, 0, 9, 0, 0]);
    expect(ebikes.map((b) => b.dim)).toEqual([true, false, true, false, false, false]);
    const docks = barsForState(stations, 'docks', null);
    expect(docks.map((b) => b.height)).toEqual([8, 18, 20, 0, 0, 0]);
    expect(docks[3]).toMatchObject({ dim: true, ground: 'ring', lid: false });
  });

  it('lo que no cumple el filtro sigue ahí, atenuado', () => {
    const bars = barsForState(stations, 'bikes', new Set([1]));
    expect(bars).toHaveLength(6);
    expect(bars.filter((b) => !b.dim).map((b) => b.id)).toEqual([1]);
  });
});

describe('las columnas de los cambios', () => {
  it('maciza si gana, hueca si pierde, un punto si queda igual y discontinua si no se sabe', () => {
    const delta = new Map<number, number | null>([
      [1, 9],
      [2, -4],
      [3, 0],
      [4, null],
    ]);
    const bars = barsForChange(stations, delta, null);
    expect(bars.slice(0, 5).map((b) => [b.height, b.hollow, b.ground, b.label])).toEqual([
      [9, false, 'none', '+9'],
      [4, true, 'none', '−4'],
      [0, false, 'dot', '0'],
      [0, false, 'dashed', '?'],
      [0, false, 'dashed', '?'],
    ]);
    expect(bars[0]?.day).toBe(CHANGE_TONE.gain.day);
  });
});

describe('las columnas de un escenario', () => {
  const place = { longitude: 2.17, latitude: 41.4 };
  const scenario = {
    ...DEFAULT_SCENARIO,
    added: [{ id: 'h1', ...place }],
    moved: [{ station: 2, ...place }],
    removed: [3],
  };

  it('la red real no enseña estados; lo hipotético va en cian y con otra forma', () => {
    const bars = barsForScenario(stations, scenario, null);
    // Seis reales, el hueco de la movida y la nueva.
    expect(bars).toHaveLength(8);
    const cian: string[] = Object.values(COVERAGE_TONE).map((t) => t.day);
    const states: string[] = (Object.keys(STATE_TONE) as Availability[]).map(
      (k) => STATE_TONE[k].day,
    );
    expect(bars.some((b) => states.includes(b.day))).toBe(false);
    const byId = new Map(bars.map((b) => [b.id, b]));
    expect(byId.get(3)).toMatchObject({ height: 0, ground: 'slashed' });
    expect(byId.get(2)).toMatchObject(place);
    expect(cian).toContain(byId.get(2)?.day);
    expect(byId.get(-1)).toMatchObject({ lid: true, label: '1', ...place });
    expect(bars.find((b) => b.ground === 'dashed')).toMatchObject({ longitude: 2.1699 });
  });

  it('al arrastrar, la columna va con el dedo sin tocar el escenario', () => {
    const drag = { target: { kind: 'station', id: 1 } as const, longitude: 2.2, latitude: 41.41 };
    const bars = barsForScenario(stations, scenario, drag);
    expect(bars.find((b) => b.id === 1)).toMatchObject({ longitude: 2.2, latitude: 41.41 });
    expect(scenario.moved).toHaveLength(1);
  });

  it('una columna pulsada se sabe de quién es; el hueco de una movida no es de nadie', () => {
    expect(targetOf(4)).toEqual({ kind: 'station', id: 4 });
    expect(targetOf(-1)).toEqual({ kind: 'added', id: 'h1' });
    expect(targetOf(null)).toBeNull();
    const ghost = barsForScenario(stations, scenario, null).find((b) => b.ground === 'dashed');
    expect(targetOf(ghost?.id ?? 0)).toBeNull();
  });
});
