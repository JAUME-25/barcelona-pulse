import { describe, expect, it } from 'vitest';
import type { StationState } from '../../api/client';
import { dayResponse, demoSource, stationFixture } from '../../test/fixtures';
import { decodeCount, decodeDay, instantOfStep, stepOf } from './day';

const FROM = '2026-03-09T23:00:00+00:00';
const DAY = '2026-03-10';

/** Un día de la demo: la estación 1 tiene tantas bicis como el paso; la 2, según el paso. */
const one = stationFixture({ id: 1, sourceStationId: 'demo-001', name: 'A' });
const two = stationFixture({ id: 2, sourceStationId: 'demo-002', name: 'B' });
const none: Partial<StationState> = {
  status: 'unknown',
  bikesAvailable: null,
  ebikesAvailable: null,
  docksAvailable: null,
};

const day = decodeDay(
  dayResponse(demoSource, DAY, FROM, [one, two], (s, step) => {
    if (s.id === 1) return { ...s.state, bikesAvailable: step, docksAvailable: 5 };
    if (step === 0) return null; // La fuente aún no la lista.
    if (step === 1) return { ...s.state, ...none, freshness: 'none' };
    if (step === 2) return { ...s.state, ...none, freshness: 'stale' };
    if (step === 3) return { ...s.state, status: 'closed', bikesAvailable: 0, docksAvailable: 0 };
    if (step === 4) return { ...s.state, isRenting: false, isReturning: false };
    if (step === 5) return { ...s.state, bikesAvailable: 0 };
    return { ...s.state, docksAvailable: 0 };
  }),
);

describe('las series del día', () => {
  it('una cifra por carácter, también por encima de 61; sin cifra es null, no cero', () => {
    expect(decodeCount('0Az', 0)).toBe(0);
    expect(decodeCount('0Az', 1)).toBe(10);
    expect(decodeCount('0Az', 2)).toBe(61);
    expect(decodeCount('\u00c0', 0)).toBe(62);
    expect(decodeCount('_-', 0)).toBeNull();
    expect(decodeCount('_-', 1)).toBeNull();
    expect(decodeCount('0', 5)).toBeNull();
    expect(day.at(0)[0]?.state.bikesAvailable).toBe(0);
    expect(day.at(75)[0]?.state.bikesAvailable).toBe(75);
  });

  it('antes de que la fuente la liste, la estación no está: ni vacía ni sin dato', () => {
    expect(day.at(0).map((s) => s.id)).toEqual([1]);
    expect(day.at(1).map((s) => s.id)).toEqual([1, 2]);
    expect(day.totals[0]).toMatchObject({ known: 1, withData: 1 });
  });

  it('nunca informó, dato caducado, cerrada y sin operar no se confunden con vacía', () => {
    const at = (step: number) => day.at(step).find((s) => s.id === 2)?.state;
    expect(at(1)).toMatchObject({ freshness: 'none', status: 'unknown', bikesAvailable: null });
    expect(at(2)).toMatchObject({ freshness: 'stale', status: 'unknown', bikesAvailable: null });
    expect(at(3)).toMatchObject({ freshness: 'current', status: 'closed', bikesAvailable: 0 });
    expect(at(4)).toMatchObject({ status: 'in_service', isRenting: false, isReturning: false });
    expect(day.totals.slice(1, 7).map((t) => t.empty)).toEqual([0, 0, 0, 0, 1, 0]);
    expect(day.totals.slice(1, 7).map((t) => t.full)).toEqual([0, 0, 0, 0, 0, 1]);
    expect(day.totals.slice(1, 4).map((t) => t.withData)).toEqual([1, 1, 2]);
  });

  it('las bicis de la ciudad son las de las estaciones en servicio; sin ninguna cifra, null', () => {
    // La 1 tiene 6 y la 2, llena, 10.
    expect(day.totals[6]?.bikes).toBe(16);
    const silent = decodeDay(
      dayResponse(demoSource, DAY, FROM, [one], (s) => ({
        ...s.state,
        ...none,
        freshness: 'none',
      })),
    );
    expect(silent.totals[0]).toEqual({ known: 1, withData: 0, empty: 0, full: 0, bikes: null });
  });

  it('la curva de una estación tiene un punto por paso, sin cifra donde no se sabe', () => {
    const series = day.series(2);
    expect(series).toHaveLength(288);
    expect(series.slice(0, 7).map((p) => p.category)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'outOfService',
      'outOfService',
      'empty',
      'full',
    ]);
    expect(series.slice(0, 7).map((p) => p.bikes)).toEqual([null, null, null, null, null, 0, 10]);
  });

  it('si la estación cambió ese día hay dos versiones, y cada paso enseña la suya', () => {
    const response = dayResponse(
      demoSource,
      DAY,
      FROM,
      [
        { ...one, capacity: 20 },
        { ...one, capacity: 30 },
      ],
      (s, step) => (step < 100 === (s.capacity === 20) ? s.state : null),
    );
    const changed = decodeDay(response);
    expect(changed.at(99).map((s) => s.capacity)).toEqual([20]);
    expect(changed.at(100).map((s) => s.capacity)).toEqual([30]);
    expect(changed.series(1).every((p) => p.bikes === 10)).toBe(true);
  });

  it('si el día es hoy no se pasa de lo que ya ha pasado', () => {
    const today = decodeDay(dayResponse(demoSource, DAY, FROM, [one], undefined, { elapsed: 12 }));
    expect(today.totals).toHaveLength(12);
    expect(stepOf(today, today.from + 5 * 3_600_000)).toBe(11);
    expect(stepOf(today, today.from - 1)).toBe(0);
    expect(new Date(instantOfStep(today, 11)).toISOString()).toBe('2026-03-09T23:55:00.000Z');
    expect(today.to - today.from).toBe(24 * 3_600_000);
  });
});
