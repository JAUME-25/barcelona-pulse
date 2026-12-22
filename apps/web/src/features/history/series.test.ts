import { describe, expect, it } from 'vitest';
import type { TimelinePoint } from '../../api/client';
import { coverageOf } from './series';

function point(withData: number, known = 46): TimelinePoint {
  return {
    at: '2026-03-10T06:00:00+00:00',
    stationsKnown: known,
    stationsWithData: withData,
    stationsCounted: withData,
    stationsEmpty: 0,
    stationsFull: 0,
    bikesAvailable: withData === 0 ? null : 100,
    docksAvailable: withData === 0 ? null : 100,
    stationsCountedEbikes: withData,
    ebikesAvailable: withData === 0 ? null : 40,
  };
}

describe('cobertura de un paso', () => {
  it('distingue completo, incompleto y sin datos', () => {
    expect(coverageOf(point(46))).toBe('complete');
    expect(coverageOf(point(44))).toBe('complete'); // 95,6 %
    expect(coverageOf(point(43))).toBe('partial'); // 93,5 %
    expect(coverageOf(point(0))).toBe('none');
    expect(coverageOf(point(0, 0))).toBe('none');
  });
});
