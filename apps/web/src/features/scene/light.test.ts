import { describe, expect, it } from 'vitest';
import { byZoom, labelOpacity } from './bars';
import { colorAt, lightOf, MODEL, nightness, numberAt, schemeOf } from './light';
import { sunPosition } from './sun';

const at = (iso: string) => lightOf(sunPosition(Date.parse(iso)));

describe('la luz de la maqueta', () => {
  it('va de noche a noche pasando por el día, sin saltos', () => {
    const start = Date.parse('2026-08-19T22:00:00Z');
    const day = Array.from({ length: 288 }, (_, i) => lightOf(sunPosition(start + i * 300_000)));
    expect(day[0]).toBe(8);
    expect(Math.max(...day.slice(130, 160))).toBeCloseTo(4, 0);
    for (let i = 1; i < day.length; i++) {
      const step = Math.abs((day[i] ?? 0) - (day[i - 1] ?? 0));
      // De 8 a 0 es la misma noche: solo cambia de lado a medianoche solar.
      expect(step < 0.25 || step === 8).toBe(true);
    }
  });

  it('la interfaz va en claro a las 08:30 de todo el año y en oscuro de madrugada', () => {
    expect(schemeOf(at('2026-08-20T06:30:00Z'))).toBe('day');
    expect(schemeOf(at('2026-12-22T07:30:00Z'))).toBe('day');
    expect(schemeOf(at('2026-08-20T01:00:00Z'))).toBe('night');
    expect(schemeOf(at('2026-12-22T17:30:00Z'))).toBe('night');
  });

  it('los colores y los valores se interpolan entre pasos', () => {
    expect(numberAt([0, 10, 20, 30, 40, 50, 60, 70, 80], 2.5)).toBe(25);
    expect(numberAt([0, 10, 20, 30, 40, 50, 60, 70, 80], 9)).toBe(80);
    const noon = colorAt(MODEL.land, 4);
    expect(noon.map((c) => Math.round(c * 255))).toEqual([0xed, 0xf1, 0xf6]);
    expect(nightness(4)).toBe(0);
    expect(nightness(0)).toBe(1);
    expect(nightness(8)).toBe(1);
  });
});

describe('los tamaños por zoom', () => {
  it('son lineales entre pasos y fijos fuera', () => {
    const stops = [
      [10, 1],
      [12, 3],
    ] as const;
    expect([9, 10, 11, 12, 15].map((z) => byZoom(stops, z))).toEqual([1, 1, 2, 3, 3]);
  });

  it('los números aparecen a escala de barrio', () => {
    expect(labelOpacity(13)).toBe(0);
    expect(labelOpacity(13.4)).toBe(0);
    expect(labelOpacity(14)).toBe(1);
  });
});
