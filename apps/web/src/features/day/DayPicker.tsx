import { useEffect, useMemo, useRef, useState } from 'react';
import type { DaysResponse } from '../../api/client';
import { t } from '../../i18n';
import { formatLocalDay, formatShortWeekday, monthName } from '../../i18n/intl';
import { BackIcon, ForwardIcon } from '../../shared/icons';
import { addDays, dayOfMonth, weekStart } from '../history/time';
import type { Remote } from '../stations/useStationData';
import './DayPicker.css';

type DayShape = DaysResponse['days'][number];

const W = 40;
const UP = 15;
const DOWN = 6;

/** La silueta de un día: montes con las vacías y, debajo, las llenas. La misma escala en todos. */
function Silhouette({ shape, max }: { shape: DayShape; max: number }) {
  const x = (h: number) => (h / 24) * W;
  const area = (value: (h: DayShape['hours'][number]) => number, unit: number) => {
    let d = `M0 ${String(UP)}`;
    for (const h of shape.hours) {
      if (h.withData === 0) {
        d += `L${x(h.hour).toFixed(1)} ${String(UP)}L${x(h.hour + 1).toFixed(1)} ${String(UP)}`;
        continue;
      }
      d += `L${x(h.hour + 0.5).toFixed(1)} ${(UP - value(h) * unit).toFixed(1)}`;
    }
    return `${d}L${String(W)} ${String(UP)}Z`;
  };
  const unit = UP / Math.max(max, 1);
  return (
    <svg viewBox={`0 0 ${String(W)} ${String(UP + DOWN)}`} aria-hidden="true" focusable="false">
      <path d={area((h) => h.empty, unit)} fill="var(--empty)" />
      <path d={area((h) => -h.full, unit)} fill="var(--full)" />
    </svg>
  );
}

function Month({
  month,
  days,
  selected,
  shapes,
  max,
  onPick,
}: {
  month: string;
  days: readonly string[];
  selected: string | null;
  shapes: ReadonlyMap<string, DayShape>;
  max: number;
  onPick: (day: string) => void;
}) {
  const [y = '', m = '1'] = month.split('-');
  const first = weekStart(`${month}-01`);
  const weekdays = Array.from({ length: 7 }, (_, i) => formatShortWeekday(addDays(first, i)));
  const known = new Set(days);
  const cells: (string | null)[] = [];
  for (let d = first; d.slice(0, 7) <= month; d = addDays(d, 1)) {
    cells.push(d.slice(0, 7) === month ? d : null);
  }
  return (
    <section className="day-picker__month">
      <h3>
        {monthName(Number(y), Number(m))} {y}
      </h3>
      <div className="day-picker__grid">
        {weekdays.map((w) => (
          <span key={w} className="day-picker__weekday" aria-hidden="true">
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <span key={`vacio-${String(i)}`} />;
          const shape = shapes.get(d);
          if (!known.has(d)) {
            return (
              <span key={d} className="day-picker__none" aria-hidden="true">
                {dayOfMonth(d)}
              </span>
            );
          }
          return (
            <button
              key={d}
              type="button"
              className="day-picker__day"
              data-day={d}
              aria-label={formatLocalDay(d)}
              aria-current={d === selected ? 'date' : undefined}
              onClick={() => {
                onPick(d);
              }}
            >
              <span>{dayOfMonth(d)}</span>
              {shape !== undefined && <Silhouette shape={shape} max={max} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export interface DayPickerProps {
  days: readonly string[];
  day: string | null;
  shapes: Remote<DaysResponse>;
  onPick: (day: string) => void;
}

/**
 * Qué día se ve: con las flechas, el anterior o el siguiente importado; al pulsar la fecha, el
 * calendario con la silueta de cada día, que enseña de un vistazo laborables y fines de semana.
 */
export function DayPicker({ days, day, shapes, onPick }: DayPickerProps) {
  const m = t().day;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const index = day === null ? -1 : days.indexOf(day);
  const before = index > 0 ? days[index - 1] : undefined;
  const after = index >= 0 ? days[index + 1] : undefined;

  const byDay = useMemo(
    () =>
      new Map(shapes.status === 'ready' ? shapes.data.days.map((d) => [d.day, d] as const) : []),
    [shapes],
  );
  const max = useMemo(() => {
    let top = 1;
    for (const d of byDay.values()) for (const h of d.hours) top = Math.max(top, h.empty);
    return top;
  }, [byDay]);
  const months = useMemo(() => [...new Set(days.map((d) => d.slice(0, 7)))], [days]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[aria-current="date"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && root.current?.contains(e.target) !== true) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="day-picker" ref={root}>
      <button
        type="button"
        className="day-picker__step"
        disabled={before === undefined}
        aria-label={
          before === undefined ? m.previousDay : `${m.previousDay}: ${formatLocalDay(before)}`
        }
        onClick={() => {
          if (before !== undefined) onPick(before);
        }}
      >
        <BackIcon size={16} />
      </button>
      <button
        ref={button}
        type="button"
        className="day-picker__open"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((o) => !o);
        }}
      >
        {day === null ? m.pickDay : m.shortDay(day)}
      </button>
      <button
        type="button"
        className="day-picker__step"
        disabled={after === undefined}
        aria-label={after === undefined ? m.nextDay : `${m.nextDay}: ${formatLocalDay(after)}`}
        onClick={() => {
          if (after !== undefined) onPick(after);
        }}
      >
        <ForwardIcon size={16} />
      </button>
      {open && (
        <div className="day-picker__sheet surface chamfer" role="dialog" aria-label={m.pickDay}>
          <p className="day-picker__lead">{m.pickDayLead(days.length)}</p>
          <div className="day-picker__months">
            {months.map((month) => (
              <Month
                key={month}
                month={month}
                days={days}
                selected={day}
                shapes={byDay}
                max={max}
                onPick={(d) => {
                  setOpen(false);
                  button.current?.focus();
                  onPick(d);
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
