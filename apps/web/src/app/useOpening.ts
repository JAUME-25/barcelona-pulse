import { useEffect, useRef } from 'react';
import type { Clock } from '../features/day/clock';
import { DEFAULT_CLOCK, instantOf } from '../features/history/moment';
import type { Day } from '../features/day/day';

/** Hora a la que empieza el amanecer. */
export const DAWN_CLOCK = '05:35';
const DAWN_MS = 5200;
const SEEN_KEY = 'bp.opened';

function firstVisit(): boolean {
  if (typeof window.matchMedia !== 'function') return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  // Quien llega con un enlace a algo concreto lo ve tal cual.
  const params = new URLSearchParams(window.location.search);
  params.delete('idioma');
  if (params.get('modo') === 'estado') params.delete('modo');
  if (params.size > 0 || window.location.hash !== '') return false;
  try {
    return sessionStorage.getItem(SEEN_KEY) === null;
  } catch {
    return false;
  }
}

/** Se decide una vez, antes de pintar nada: el reloj ya nace de noche. */
let pending: boolean | null = null;
export function opensAtDawn(): boolean {
  pending ??= firstVisit();
  return pending;
}

/**
 * La primera vez, la maqueta se abre antes de amanecer y el sol sale hasta las 08:30: enseña de un
 * vistazo que la luz es la hora y que la ciudad se mueve. Cualquier gesto lo salta.
 */
export function useOpening({
  clock,
  day,
  ready,
}: {
  clock: Clock;
  day: Day | null;
  ready: boolean;
}): void {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !opensAtDawn() || day === null || !ready) return;
    const target = Date.parse(instantOf(day.day, DEFAULT_CLOCK));
    const finish = () => {
      if (done.current) return;
      done.current = true;
      pending = false;
      remove();
      try {
        sessionStorage.setItem(SEEN_KEY, '1');
      } catch {
        // Sin almacenamiento, la próxima vez amanece otra vez.
      }
    };
    const skip = () => {
      if (!done.current && !clock.playing) clock.seek(target);
      finish();
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    const remove = () => {
      for (const name of events) window.removeEventListener(name, skip, true);
    };
    for (const name of events) window.addEventListener(name, skip, true);
    // Un momento para que lleguen las teselas y se vea la ciudad antes de que se mueva.
    const start = window.setTimeout(() => {
      clock.glide(target, DAWN_MS);
    }, 900);
    const end = window.setTimeout(finish, 900 + DAWN_MS + 100);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(end);
      remove();
    };
  }, [clock, day, ready]);
}
