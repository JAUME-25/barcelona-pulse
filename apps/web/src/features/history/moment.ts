import type { SourceSummary } from '../../api/client';
import { lastLocalDays, localMidnight, localParts } from './time';

// El momento que se enseña de un histórico si nadie pide otro: el último laborable importado a primera
// hora de la mañana, y no el último dato, que cae de madrugada o en domingo.

/** Hora de reloj del momento representativo, en Barcelona. */
export const DEFAULT_CLOCK = '08:30';

/** Día («2026-05-29») y hora de reloj («08:30») de Barcelona pedidos; null, lo que no se pidió. */
export interface Moment {
  day: string | null;
  time: string | null;
}

const MAX_DAYS = 7;

/**
 * Días que se pueden ver: los que cubren las ingestas de la fuente. Una base anterior a
 * ese dato no los tiene: entonces, los últimos días de su periodo.
 */
export function availableDays(source: SourceSummary | undefined): string[] {
  if (source === undefined) return [];
  if (source.days.length > 0) return source.days;
  const period = source.period;
  return period === null ? [] : lastLocalDays(period.from, period.to, MAX_DAYS);
}

/** Día de la semana de una fecha de Barcelona (0 = domingo). */
function weekdayOf(date: string): number {
  const [y = Number.NaN, m = Number.NaN, d = Number.NaN] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** De lunes a viernes. Los festivos cuentan como laborables: no hay calendario. */
export function isWeekday(date: string): boolean {
  const weekday = weekdayOf(date);
  return weekday >= 1 && weekday <= 5;
}

/** El último laborable de los días importados; si no hay ninguno, el último día. */
export function defaultDay(days: readonly string[]): string | null {
  return days.findLast(isWeekday) ?? days.at(-1) ?? null;
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isClock(value: string | null): value is string {
  return value !== null && CLOCK.test(value);
}

/**
 * Instante (ISO, UTC) de una hora de reloj de un día de Barcelona. En el día de 25 h, la hora
 * repetida es la primera vez que pasa; una hora que no existe (la que se salta en marzo) da el
 * primer instante después.
 */
export function instantOf(day: string, clock: string): string {
  const [h = 0, m = 0] = clock.split(':').map(Number);
  const target = h * 60 + m;
  const naive = localMidnight(day) + target * 60_000;
  // En los días de cambio de hora, contar desde la medianoche se desvía una hora.
  for (const candidate of [naive, naive + 3_600_000, naive - 3_600_000]) {
    const p = localParts(candidate);
    if (p.date === day && p.hour * 60 + p.minute === target) {
      return new Date(candidate).toISOString();
    }
  }
  return new Date(naive).toISOString();
}
