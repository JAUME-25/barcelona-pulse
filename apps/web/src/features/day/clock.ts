import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * El reloj de la escena: en qué instante del día está todo. Vive fuera de React porque al reproducir
 * cambia en cada fotograma: quien pinta (la luz del mapa, el sol de la franja) se suscribe al
 * instante continuo, y los componentes solo se vuelven a pintar cuando cambia el paso del dato.
 */
export interface ClockRange {
  from: number;
  /** Último instante con dato que enseñar. */
  last: number;
  stepMs: number;
}

/** Minutos del día por segundo de reproducción. */
export const SPEEDS = [15, 30, 60] as const;
export type Speed = (typeof SPEEDS)[number];

type Listener = () => void;

export class Clock {
  private ms: number;
  private range: ClockRange;
  private readonly listeners = new Set<Listener>();
  private readonly frames = new Set<(ms: number) => void>();
  private raf = 0;
  private previous = 0;
  private tween: { from: number; to: number; start: number; duration: number } | null = null;
  playing = false;
  speed: Speed = 30;
  /** Se avisa al llegar al final del día reproduciendo. */
  onEnd: (() => void) | null = null;

  constructor(range: ClockRange, ms: number) {
    this.range = range;
    this.ms = this.clamp(ms);
  }

  private clamp(ms: number): number {
    return Math.min(Math.max(ms, this.range.from), this.range.last);
  }

  get now(): number {
    return this.ms;
  }

  /** El paso del dato: el último observado hasta ahora, sin adelantarse nunca. */
  get step(): number {
    return Math.floor((this.ms - this.range.from) / this.range.stepMs + 1e-6);
  }

  get bounds(): ClockRange {
    return this.range;
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** `draw` recibe el instante al suscribirse y cada vez que cambia. */
  onFrame(draw: (ms: number) => void): () => void {
    this.frames.add(draw);
    draw(this.ms);
    return () => this.frames.delete(draw);
  }

  private set(ms: number): void {
    const before = this.step;
    this.ms = this.clamp(ms);
    for (const draw of this.frames) draw(this.ms);
    if (this.step !== before) this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  /** Otro día (u otra fuente): el reloj sigue siendo el mismo para quien está suscrito. */
  reset(range: ClockRange, ms: number): void {
    this.range = range;
    this.tween = null;
    this.ms = this.clamp(ms);
    for (const draw of this.frames) draw(this.ms);
    this.emit();
  }

  seek(ms: number): void {
    this.tween = null;
    this.set(ms);
  }

  seekStep(step: number): void {
    this.seek(this.range.from + step * this.range.stepMs);
  }

  /** Lleva el reloj hasta un instante pasando por los de en medio. */
  glide(ms: number, duration: number): void {
    if (duration <= 0) {
      this.seek(ms);
      return;
    }
    this.pause();
    this.tween = { from: this.ms, to: this.clamp(ms), start: performance.now(), duration };
    this.schedule();
  }

  play(): void {
    if (this.playing) return;
    // Al final del día, vuelve a empezar.
    if (this.ms >= this.range.last) this.set(this.range.from);
    this.tween = null;
    this.playing = true;
    this.previous = performance.now();
    this.emit();
    this.schedule();
  }

  pause(): void {
    this.tween = null;
    if (!this.playing) return;
    this.playing = false;
    this.emit();
  }

  setSpeed(speed: Speed): void {
    this.speed = speed;
    this.emit();
  }

  private schedule(): void {
    if (this.raf !== 0) return;
    this.raf = requestAnimationFrame((now) => {
      this.raf = 0;
      this.tick(now);
    });
  }

  private tick(now: number): void {
    if (this.tween !== null) {
      const { from, to, start, duration } = this.tween;
      const t = Math.min(Math.max((now - start) / duration, 0), 1);
      // Arranca y frena despacio.
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      if (t >= 1) this.tween = null;
      this.set(from + (to - from) * eased);
      if (t < 1) this.schedule();
      return;
    }
    if (!this.playing) return;
    // Una pestaña en segundo plano no se salta el rato que ha estado oculta.
    const elapsed = Math.min(now - this.previous, 100);
    this.previous = now;
    this.set(this.ms + (elapsed / 1000) * this.speed * 60_000);
    if (this.ms >= this.range.last) {
      this.pause();
      this.onEnd?.();
      return;
    }
    this.schedule();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.playing = false;
    this.tween = null;
  }
}

/** El paso del dato: vuelve a pintar el componente solo cuando cambia. */
export function useClockStep(clock: Clock): number {
  return useSyncExternalStore(clock.subscribe, () => clock.step);
}

export function useClockPlaying(clock: Clock): boolean {
  return useSyncExternalStore(clock.subscribe, () => clock.playing);
}

export function useClockSpeed(clock: Clock): Speed {
  return useSyncExternalStore(clock.subscribe, () => clock.speed);
}

/** Llama a `draw` con el instante continuo, fuera del ciclo de React. */
export function useClockFrame(clock: Clock, draw: (ms: number) => void): void {
  const ref = useRef(draw);
  useEffect(() => {
    ref.current = draw;
    draw(clock.now);
  });
  useEffect(
    () =>
      clock.onFrame((ms) => {
        ref.current(ms);
      }),
    [clock],
  );
}
