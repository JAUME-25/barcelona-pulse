import { describe, expect, it } from 'vitest';
import { peakLabelLeft, stripShape, type StripPoint } from './strip';

const point = (i: number, empty: number, full: number, covered = 1): StripPoint => ({
  x: i / 4,
  empty,
  full,
  covered,
});

describe('la franja del día', () => {
  it('los dos lados van a la misma escala: una estación mide lo mismo arriba y abajo', () => {
    const shape = stripShape([point(0, 10, 0), point(1, 40, 20)], 400, 80, 40);
    // 40 vacías caben en 80 px y 20 llenas en 40: dos píxeles por estación.
    expect(shape.peakEmpty).toMatchObject({ value: 40, y: 0, x: 0.25 });
    expect(shape.peakFull).toMatchObject({ value: 20, y: 120, x: 0.25 });
    const tall = stripShape([point(0, 10, 40)], 400, 80, 40);
    expect(tall.peakFull?.y).toBe(120);
    expect(tall.peakEmpty?.y).toBe(70);
  });

  it('un tramo sin ningún dato corta la figura: no baja a cero', () => {
    const shape = stripShape(
      [point(0, 5, 0), point(1, 0, 0, 0), point(2, 5, 0), point(3, 5, 0)],
      400,
      80,
      40,
    );
    expect(shape.empty.match(/M/g)).toHaveLength(2);
    expect(shape.gaps).toEqual([{ from: 0.25, to: 0.5, none: true }]);
  });

  it('marca los tramos con menos del 95 % de las estaciones, juntos si van seguidos', () => {
    const shape = stripShape(
      [point(0, 5, 0), point(1, 5, 0, 0.9), point(2, 5, 0, 0.5), point(3, 5, 0, 0.96)],
      400,
      80,
      40,
    );
    expect(shape.gaps).toEqual([{ from: 0.25, to: 0.75, none: false }]);
  });

  it('una sola estación vacía no hace una montaña', () => {
    const shape = stripShape([point(0, 1, 0)], 400, 80, 40, 8);
    expect(shape.peakEmpty?.y).toBe(75);
    expect(stripShape([point(0, 0, 0)], 400, 80, 40).peakEmpty).toBeNull();
  });
});

describe('la cifra de un pico', () => {
  it('va centrada en su pico si no estorba nada', () => {
    expect(peakLabelLeft(500, 100, 1000, [800])).toBe(450);
  });

  it('no se sale de la franja', () => {
    expect(peakLabelLeft(10, 100, 320, [250])).toBe(0);
    expect(peakLabelLeft(318, 100, 320, [50])).toBe(220);
  });

  it('se aparta de la hora marcada hacia el lado más cercano', () => {
    expect(peakLabelLeft(500, 100, 1000, [510])).toBe(400);
    expect(peakLabelLeft(500, 100, 1000, [490])).toBe(500);
  });

  it('entre dos horas marcadas busca un hueco donde quepa', () => {
    expect(peakLabelLeft(500, 100, 1000, [495, 560])).toBe(385);
  });

  it('si no cabe cerca de su pico, no sale', () => {
    expect(peakLabelLeft(60, 100, 120, [60])).toBeNull();
    expect(peakLabelLeft(44, 100, 320, [92, 132])).toBeNull();
  });
});
