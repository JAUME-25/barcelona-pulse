import type { ReactNode } from 'react';
import type { DaysResponse } from '../../api/client';
import { t } from '../../i18n';
import { PauseIcon, PlayIcon } from '../../shared/icons';
import type { Remote } from '../stations/useStationData';
import { SPEEDS, useClockPlaying, useClockSpeed, type Clock } from './clock';
import { DayPicker } from './DayPicker';
import './DayBar.css';

interface DayBarProps {
  clock: Clock;
  days: readonly string[];
  day: string | null;
  shapes: Remote<DaysResponse>;
  onPickDay: (day: string) => void;
  /** Sin selector de día (en «Ritmos» la franja es un día tipo). */
  picker?: ReactNode;
  children: ReactNode;
}

/** El mando del tiempo: reproducir, velocidad y día, junto a la franja del horizonte. */
export function DayBar({ clock, days, day, shapes, onPickDay, picker, children }: DayBarProps) {
  const m = t().day;
  const playing = useClockPlaying(clock);
  const speed = useClockSpeed(clock);
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? SPEEDS[0];
  return (
    <section className="day-bar" aria-label={m.label}>
      <div className="day-bar__controls">
        <button
          type="button"
          className="day-bar__play"
          aria-label={playing ? m.pause : m.play}
          onClick={() => {
            if (playing) clock.pause();
            else clock.play();
          }}
        >
          {playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
        </button>
        <div className="day-bar__when">
          {picker ?? <DayPicker days={days} day={day} shapes={shapes} onPick={onPickDay} />}
          <button
            type="button"
            className="day-bar__speed"
            aria-label={m.speed(speed)}
            onClick={() => {
              clock.setSpeed(nextSpeed);
            }}
          >
            {m.speedShort(speed)}
          </button>
        </div>
      </div>
      {children}
    </section>
  );
}
