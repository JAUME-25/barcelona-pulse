import { describe, expect, it } from 'vitest';
import type { StationPoint } from '../day/day';
import { areaPath, daySummary } from './daySummary';

const known = (bikes: number, category: StationPoint['category'] = 'available'): StationPoint => ({
  category,
  bikes,
  docks: 10,
});
const gap: StationPoint = { category: 'unknown', bikes: null, docks: null };

describe('la curva del día de una estación', () => {
  it('suma los minutos vacía y llena, y el mínimo y el máximo son de los pasos con dato', () => {
    const series = [known(0, 'empty'), known(0, 'empty'), known(7), gap, known(20, 'full')];
    expect(daySummary(series, 300_000)).toEqual({ empty: 10, full: 5, least: 0, most: 20 });
    expect(daySummary([gap, gap], 300_000)).toEqual({ empty: 0, full: 0, least: null, most: null });
  });

  it('un hueco corta el área: no cae a cero', () => {
    const x = (i: number) => i * 10;
    const y = (b: number) => 100 - b;
    expect(areaPath([known(5), gap, known(8)], x, y)).toBe(
      'M0.0 100.0L0.0 95.0L10.0 95.0L10.0 100.0Z' + 'M20.0 100.0L20.0 92.0L30.0 92.0L30.0 100.0Z',
    );
    expect(areaPath([gap], x, y)).toBe('');
  });
});
