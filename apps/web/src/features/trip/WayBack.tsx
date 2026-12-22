import { t } from '../../i18n';
import { stationName } from '../stations/names';
import { AskClock } from './Sentence';
import { gradeOf, type NearbyStation } from './trip';
import type { Trip } from './useTrip';

const name = (station: NearbyStation) => (
  <span lang="ca" translate="no">
    {stationName(station)}
  </span>
);

/** La vuelta en una línea, y los días en que fueron bien las dos. Entera, se ve dándole la vuelta. */
export function WayBack({
  trip,
  onStep,
  onSwap,
}: {
  trip: Trip;
  onStep: (step: number) => void;
  onSwap: () => void;
}) {
  const m = t().trip;
  const { back, sameDay } = trip;
  const { usual, other } = back;
  // Mirando la vuelta, la otra es la ida.
  const outward = back.step < trip.step;
  return (
    <section className="trip-step trip-step--back" data-grade={gradeOf(usual)}>
      <div className="trip-step__head">
        <h3>
          <small>{outward ? m.wayBack.outward : m.wayBack.title}</small>
        </h3>
        <p className="trip-step__clock">
          {m.wayBack.leaving(Math.floor(back.step / 12))}{' '}
          <AskClock label={m.wayBack.time} step={back.step} onStep={onStep} />
        </p>
        <p className="trip-step__count">
          <strong>
            {usual.known === 0 ? m.days.outcome.unknown : m.outOf(usual.ok, usual.known)}
          </strong>{' '}
          <span>{m.wayBack.worked}</span>
        </p>
        <p className="trip-step__where">
          {m.wayBack.usual}
          {other !== null && back.changed !== null && (
            <>
              {' '}
              {m.wayBack.better[back.changed]({
                from: name(back.from.shown),
                to: name(back.to.shown),
                count: m.outOf(other.ok, other.known),
              })}
            </>
          )}
        </p>
        {sameDay.usual.known > 0 && (
          <p className="trip-step__both">
            {m.wayBack.both(
              m.outOf(sameDay.usual.ok, sameDay.usual.known),
              sameDay.other === null ? null : m.outOf(sameDay.other.ok, sameDay.other.known),
            )}
          </p>
        )}
      </div>
      <button type="button" className="link-button" onClick={onSwap}>
        {m.wayBack.whole}
      </button>
    </section>
  );
}
