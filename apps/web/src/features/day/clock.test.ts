import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clock } from './clock';

const FROM = Date.parse('2026-08-19T22:00:00Z');
const STEP = 300_000;
const HOUR = 3_600_000;
const make = (ms = FROM) => new Clock({ from: FROM, last: FROM + 23 * HOUR, stepMs: STEP }, ms);

describe('el reloj de la escena', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout'],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('el paso es el último observado: nunca se adelanta', () => {
    const clock = make();
    clock.seek(FROM + STEP - 1);
    expect(clock.step).toBe(0);
    clock.seek(FROM + STEP);
    expect(clock.step).toBe(1);
  });

  it('no se sale del día ni pasa del último dato', () => {
    const clock = make();
    clock.seek(FROM - HOUR);
    expect(clock.now).toBe(FROM);
    clock.seek(FROM + 30 * HOUR);
    expect(clock.now).toBe(FROM + 23 * HOUR);
  });

  it('avisa a React solo cuando cambia el paso; a quien pinta, siempre', () => {
    const clock = make();
    const steps = vi.fn();
    const frames = vi.fn();
    clock.subscribe(steps);
    clock.onFrame(frames);
    expect(frames).toHaveBeenCalledTimes(1);
    clock.seek(FROM + 60_000);
    clock.seek(FROM + 120_000);
    expect(steps).not.toHaveBeenCalled();
    expect(frames).toHaveBeenCalledTimes(3);
    clock.seek(FROM + STEP);
    expect(steps).toHaveBeenCalledTimes(1);
  });

  it('reproduce media hora por segundo, y otra velocidad si se pide', () => {
    const clock = make();
    clock.play();
    vi.advanceTimersByTime(1000);
    expect((clock.now - FROM) / 60_000).toBeGreaterThan(28);
    expect((clock.now - FROM) / 60_000).toBeLessThan(31);
    clock.setSpeed(60);
    const before = clock.now;
    vi.advanceTimersByTime(1000);
    expect((clock.now - before) / 60_000).toBeGreaterThan(57);
    clock.pause();
    const stopped = clock.now;
    vi.advanceTimersByTime(1000);
    expect(clock.now).toBe(stopped);
  });

  it('al llegar al final se para, y volver a reproducir empieza el día otra vez', () => {
    const clock = make(FROM + 23 * HOUR - STEP);
    const end = vi.fn();
    clock.onEnd = end;
    clock.play();
    vi.advanceTimersByTime(1000);
    expect(clock.playing).toBe(false);
    expect(clock.now).toBe(FROM + 23 * HOUR);
    expect(end).toHaveBeenCalledOnce();
    clock.play();
    expect(clock.now).toBe(FROM);
  });

  it('el viaje entre dos horas pasa por las de en medio y acaba justo en la pedida', () => {
    const clock = make();
    clock.glide(FROM + 6 * HOUR, 1000);
    vi.advanceTimersByTime(500);
    expect(clock.now).toBeGreaterThan(FROM + 2 * HOUR);
    expect(clock.now).toBeLessThan(FROM + 4 * HOUR);
    vi.advanceTimersByTime(600);
    expect(clock.now).toBe(FROM + 6 * HOUR);
    // Sin animación (movimiento reducido), de golpe.
    clock.glide(FROM, 0);
    expect(clock.now).toBe(FROM);
  });

  it('mover el tiempo a mano corta el viaje', () => {
    const clock = make();
    clock.glide(FROM + 6 * HOUR, 1000);
    vi.advanceTimersByTime(300);
    clock.seek(FROM + HOUR);
    vi.advanceTimersByTime(2000);
    expect(clock.now).toBe(FROM + HOUR);
  });

  it('otro día: el mismo reloj, con sus límites nuevos, y quien estaba suscrito se entera', () => {
    const clock = make();
    const steps = vi.fn();
    clock.subscribe(steps);
    const next = FROM + 24 * HOUR;
    clock.reset({ from: next, last: next + HOUR, stepMs: STEP }, next + 5 * HOUR);
    expect(clock.now).toBe(next + HOUR);
    expect(steps).toHaveBeenCalledTimes(1);
  });
});
