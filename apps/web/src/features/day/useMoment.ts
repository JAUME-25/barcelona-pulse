import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SourceSummary } from '../../api/client';
import { readParam, writeParams } from '../../shared/url';
import {
  availableDays,
  DEFAULT_CLOCK,
  defaultDay,
  instantOf,
  isClock,
  type Moment,
} from '../history/moment';
import { addDays, localClock, localParts } from '../history/time';
import { Clock } from './clock';
import { instantOfStep, stepOf, type Day } from './day';
import { useDay } from './useDay';
import { DAWN_CLOCK, opensAtDawn } from '../../app/useOpening';

export const DAY_PARAM = 'dia';
export const TIME_PARAM = 'hora';

const readMoment = (): Moment => ({ day: readParam(DAY_PARAM), time: readParam(TIME_PARAM) });

/** Antes de que llegue nada, el reloj ya marca la hora del enlace: la luz no da un salto al cargar. */
function openingClock(): Clock {
  const { day, time } = readMoment();
  const date = day !== null && /^\d{4}-\d\d-\d\d$/.test(day) ? day : localParts(Date.now()).date;
  const opening = opensAtDawn() ? DAWN_CLOCK : DEFAULT_CLOCK;
  const ms = Date.parse(instantOf(date, isClock(time) ? time : opening));
  return new Clock({ from: ms, last: ms, stepMs: 300_000 }, ms);
}

/** La fuente ha informado hace menos de lo que tarda en caducar un dato. */
export function isFresh(source: SourceSummary | undefined, now: number): boolean {
  if (source?.kind !== 'observed' || source.period === null) return false;
  return now - Date.parse(source.period.to) <= source.toleranceMinutes * 60_000;
}

/** El último instante del día con algo que enseñar: el último paso, sin pasar del último dato. */
function lastInstant(day: Day, source: SourceSummary): number {
  const end = instantOfStep(day, Math.max(day.elapsed - 1, 0));
  const period = source.period === null ? end : Date.parse(source.period.to);
  return Math.max(Math.min(end, instantOfStep(day, stepOf(day, period))), day.from);
}

function openingInstant(day: Day, source: SourceSummary, moment: Moment, fresh: boolean): number {
  if (isClock(moment.time)) return Date.parse(instantOf(day.day, moment.time));
  const last = lastInstant(day, source);
  // La demo dura unas horas y una fuente al día se abre en lo último que se sabe.
  if (source.kind === 'synthetic' || fresh) return last;
  return Date.parse(instantOf(day.day, opensAtDawn() ? DAWN_CLOCK : DEFAULT_CLOCK));
}

/**
 * Qué día y qué hora se ven. El día se pide entero (ADR 0016) y la hora la lleva el reloj, que es el
 * mismo toda la vida de la página. Parado, el momento va en la URL (`dia`, `hora`).
 */
export function useMoment(source: SourceSummary | undefined, now: number) {
  const [clock] = useState(openingClock);
  const [moment, setMoment] = useState<Moment>(readMoment);
  const days = availableDays(source);
  const fresh = isFresh(source, now);
  const wanted = moment.day !== null && days.includes(moment.day) ? moment.day : null;
  const day = wanted ?? (fresh ? (days.at(-1) ?? null) : defaultDay(days));
  const following = day === null ? null : addDays(day, 1);
  const next = following !== null && days.includes(following) ? following : null;
  const { state, shown, retry } = useDay(source?.id ?? null, day, next);
  const loaded = state.status === 'ready' ? state.data : null;

  /** La hora con la que se abre: mientras siga ahí, la URL no la repite. */
  const openingTime = useRef<string | null>(null);
  const sourceRef = useRef(source);
  useLayoutEffect(() => {
    sourceRef.current = source;
  });
  useLayoutEffect(() => {
    const current = sourceRef.current;
    if (loaded === null || current === undefined) return;
    clock.reset(
      { from: loaded.from, last: lastInstant(loaded, current), stepMs: loaded.stepMs },
      openingInstant(loaded, current, moment, fresh),
    );
    openingTime.current = opensAtDawn()
      ? DEFAULT_CLOCK
      : localClock(new Date(loaded.from + clock.step * loaded.stepMs).toISOString());
  }, [clock, loaded, moment, fresh]);

  useEffect(
    () => () => {
      clock.dispose();
    },
    [clock],
  );

  // El momento, a la URL un poco después del último cambio y nunca reproduciendo: Safari limita los
  // cambios seguidos. Al abrir no se escribe nada: la dirección limpia sigue limpia.
  const loadedDay = loaded?.day ?? null;
  useEffect(() => {
    if (loadedDay === null) return;
    let timer = 0;
    const write = () => {
      window.clearTimeout(timer);
      if (clock.playing) return;
      timer = window.setTimeout(() => {
        if (clock.playing) return;
        const time = localClock(
          new Date(clock.bounds.from + clock.step * clock.bounds.stepMs).toISOString(),
        );
        if (readParam(TIME_PARAM) === null && time === openingTime.current) return;
        writeParams({ [DAY_PARAM]: loadedDay, [TIME_PARAM]: time });
      }, 350);
    };
    const stop = clock.subscribe(write);
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [clock, loadedDay]);

  /** Otro día, a la misma hora si no se dice otra. */
  const goTo = useCallback(
    (nextDay: string, time?: string) => {
      const at = time ?? localClock(new Date(clock.now).toISOString());
      clock.pause();
      setMoment({ day: nextDay, time: at });
      writeParams({ [DAY_PARAM]: nextDay, [TIME_PARAM]: at });
    },
    [clock],
  );

  /** Atrás y Adelante: el momento de esa entrada del historial. */
  const restore = useCallback(() => {
    clock.pause();
    setMoment(readMoment());
  }, [clock]);

  return {
    clock,
    days,
    /** El día pedido, haya llegado o no. */
    day,
    /** El que se ve: el pedido o, mientras llega, el anterior. */
    shown,
    state,
    retry,
    goTo,
    restore,
    fresh,
    /** El enlace pedía un día que no está importado. */
    missingDay:
      source !== undefined && moment.day !== null && !days.includes(moment.day) ? moment.day : null,
  };
}
