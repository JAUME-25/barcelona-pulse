import type { ReactNode, Ref } from 'react';
import { t } from '../../i18n';
import { clockOf, stepOfClock } from './trip';
import type { TripChoice } from './tripChoice';

/** Un hueco de la frase que se rellena eligiendo de una lista: el selector nativo, sin su caja. */
function AskSelect({
  label,
  value,
  text,
  options,
  onChange,
}: {
  label: string;
  value: string;
  text: string;
  options: readonly (readonly [value: string, text: string])[];
  onChange: (value: string) => void;
}) {
  return (
    <span className="ask ask--select">
      <span aria-hidden="true">{text}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      >
        {options.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Un hueco que abre el buscador. No es un <button> porque un botón no se parte entre dos líneas. */
function AskStation({
  label,
  name,
  onOpen,
  ref,
}: {
  label: string;
  name: string | null;
  onOpen: () => void;
  ref: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={ref}
      className="ask"
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={`${label}: ${name ?? t().trip.sentence.pick}`}
      data-empty={name === null ? '' : undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onOpen();
      }}
    >
      {name === null ? (
        t().trip.sentence.pick
      ) : (
        <span lang="ca" translate="no">
          {name}
        </span>
      )}
    </span>
  );
}

const QUARTER = 3;
const DAY_QUARTERS = Array.from({ length: 96 }, (_, i) => i * QUARTER);

/** Una hora, de cuarto en cuarto; si la que hay no lo es, también ella. */
export function AskClock({
  label,
  step,
  onStep,
}: {
  label: string;
  step: number;
  onStep: (step: number) => void;
}) {
  const steps = DAY_QUARTERS.includes(step)
    ? DAY_QUARTERS
    : [...DAY_QUARTERS, step].sort((a, b) => a - b);
  return (
    <AskSelect
      label={label}
      value={clockOf(step)}
      text={clockOf(step)}
      options={steps.map((s) => [clockOf(s), clockOf(s)] as const)}
      onChange={(clock) => {
        onStep(stepOfClock(clock) ?? step);
      }}
    />
  );
}

/** «Voy de França Xica, 4 a Sancho de Ávila, 60-64 los laborables a las 8:00 en cualquier bici». */
export function Sentence({
  choice,
  names,
  onOpen,
  onChange,
  fromRef,
  toRef,
  children,
}: {
  choice: TripChoice;
  names: { from: string | null; to: string | null };
  onOpen: (end: 'from' | 'to') => void;
  onChange: (patch: Partial<TripChoice>) => void;
  fromRef: Ref<HTMLSpanElement>;
  toRef: Ref<HTMLSpanElement>;
  children?: ReactNode;
}) {
  const m = t().trip;
  return (
    <div className="sentence">
      <p>
        {m.sentence.from}{' '}
        <AskStation
          ref={fromRef}
          label={m.labels.from}
          name={names.from}
          onOpen={() => {
            onOpen('from');
          }}
        />{' '}
        {m.sentence.to}{' '}
        <AskStation
          ref={toRef}
          label={m.labels.to}
          name={names.to}
          onOpen={() => {
            onOpen('to');
          }}
        />{' '}
        {m.sentence.days}{' '}
        <AskSelect
          label={m.labels.days}
          value={choice.days}
          text={m.kinds[choice.days]}
          options={[
            ['workday', m.kinds.workday],
            ['dayOff', m.kinds.dayOff],
          ]}
          onChange={(days) => {
            onChange({ days: days === 'dayOff' ? 'dayOff' : 'workday' });
          }}
        />{' '}
        {m.sentence.time(Math.floor(choice.step / 12))}{' '}
        <AskClock
          label={m.labels.time}
          step={choice.step}
          onStep={(step) => {
            onChange({ step });
          }}
        />{' '}
        {m.sentence.bike}{' '}
        <AskSelect
          label={m.labels.bike}
          value={choice.bike}
          text={m.bikes[choice.bike]}
          options={[
            ['any', m.bikes.any],
            ['electric', m.bikes.electric],
          ]}
          onChange={(bike) => {
            onChange({ bike: bike === 'electric' ? 'electric' : 'any' });
          }}
        />
        .
      </p>
      {children}
    </div>
  );
}
