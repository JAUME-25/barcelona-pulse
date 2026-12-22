import { t } from '../../i18n';
import { PageLink } from '../../shared/PageLink';
import {
  addDays,
  dayOfMonth,
  formatLocalDay,
  formatShortWeekday,
  weekStart,
} from '../history/time';
import { ColumnGlyph } from '../stations/ColumnGlyph';
import { OUTCOME_CATEGORY, type Outcome } from './trip';

const ORDER: readonly Outcome[] = ['ok', 'noBike', 'noDock', 'closed', 'unknown'];

/** Cómo acabó cada día, en su sitio del calendario. Pulsar uno lo abre en el mapa de la ciudad. */
export function DayCalendar({
  days,
  kind,
  outcomes,
  imported,
  hrefOf,
}: {
  days: readonly string[];
  kind: 'workday' | 'dayOff';
  outcomes: readonly Outcome[];
  /** Todos los importados: un lunes con datos que no se cuenta es fiesta. */
  imported: readonly string[];
  hrefOf: (day: string) => string;
}) {
  const m = t().trip.days;
  const [first, last] = [days[0], days.at(-1)];
  if (first === undefined || last === undefined) return null;
  const byDay = new Map(days.map((d, i) => [d, outcomes[i] ?? 'unknown'] as const));
  const start = weekStart(first);
  // Solo las columnas que hacen falta: en los laborables, de lunes a viernes.
  const columns = Array.from({ length: 7 }, (_, i) => i).filter((i) =>
    days.some((d) => addDays(weekStart(d), i) === d),
  );
  const weeks: string[] = [];
  for (let week = start; week <= last; week = addDays(week, 7)) weeks.push(week);
  return (
    <div className="day-calendar">
      <div className="day-calendar__grid" data-columns={columns.length}>
        {columns.map((c) => (
          <span key={c} className="day-calendar__weekday" aria-hidden="true">
            {formatShortWeekday(addDays(start, c))}
          </span>
        ))}
        {weeks.flatMap((week) =>
          columns.map((c) => {
            const day = addDays(week, c);
            const outcome = byDay.get(day);
            if (outcome === undefined) {
              return (
                <span key={day} className="day-calendar__none">
                  {day >= first && day <= last && (
                    <>
                      <small>{imported.includes(day) && m.notCounted[kind]}</small>
                      <span>{dayOfMonth(day)}</span>
                    </>
                  )}
                </span>
              );
            }
            return (
              <PageLink
                key={day}
                href={hrefOf(day)}
                className="day-calendar__day"
                aria-label={`${formatLocalDay(day)}: ${m.outcome[outcome]}`}
                title={m.outcome[outcome]}
              >
                <ColumnGlyph category={OUTCOME_CATEGORY[outcome]} size={26} />
                <span>{dayOfMonth(day)}</span>
              </PageLink>
            );
          }),
        )}
      </div>
      <ul className="day-calendar__key">
        {ORDER.map((o) => {
          const n = outcomes.filter((x) => x === o).length;
          return n === 0 ? null : (
            <li key={o}>
              <ColumnGlyph category={OUTCOME_CATEGORY[o]} size={22} />
              <span>
                {m.outcome[o]} <b>{n}</b>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
