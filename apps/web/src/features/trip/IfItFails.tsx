import type { ReactNode } from 'react';
import { t } from '../../i18n';
import { distanceLabel } from '../stations/distance';
import { stationName } from '../stations/names';
import type { Leg, LegEnd, PlanB } from './leg';
import { clockOf, gradeOf, type NearbyStation, type Tally } from './trip';

const name = (station: NearbyStation) => (
  <span lang="ca" translate="no">
    {stationName(station)}
  </span>
);

function Row({
  children,
  count,
  end,
  chosen,
}: {
  children: ReactNode;
  count: Tally;
  end: 'pickup' | 'dropoff';
  chosen: boolean;
}) {
  const m = t().trip;
  const share = count.known === 0 ? 0 : count.ok / count.known;
  return (
    <li data-chosen={chosen ? '' : undefined}>
      <span>{children}</span>
      <span
        className="trip-step__bar"
        data-grade={gradeOf(count)}
        data-end={end}
        aria-hidden="true"
      >
        <i style={{ width: `${String(share * 100)}%` }} />
      </span>
      <span className="trip-step__n">
        {count.known === 0 ? m.days.outcome.unknown : m.outOf(count.ok, count.known)}
      </span>
    </li>
  );
}

function Plan({ at, plan, electric }: { at: LegEnd; plan: PlanB; electric: boolean }) {
  const m = t().trip.fails;
  const { end } = at;
  const { go, advice } = plan;
  return (
    <div className="plan-b">
      <h3>
        {advice === 'go' && go !== null
          ? m.go[end](name(go.station))
          : advice === 'wait'
            ? m.wait[end](plan.waitMinutes)
            : m.neither[end]}
      </h3>
      <p>
        {m.when[end]({
          days: plan.failed,
          clock: clockOf(at.step),
          station: name(at.own),
          electric,
        })}
      </p>
      <ul>
        {plan.wait.map(({ minutes, count }) => (
          <Row
            key={minutes}
            count={count}
            end={end}
            chosen={advice === 'wait' && minutes === plan.waitMinutes}
          >
            {m.waiting(minutes)}
          </Row>
        ))}
        {go !== null && (
          <Row count={go.count} end={end} chosen={advice === 'go'}>
            {m.going(name(go.station))}
            <small>{m.trek[end](distanceLabel(go.station.distanceMeters), go.minutes)}</small>
          </Row>
        )}
      </ul>
    </div>
  );
}

/**
 * Llegar y que no haya: si compensaba esperar o irse a otra, con lo que pasó esos mismos días. No
 * sale si falló menos de tres veces: de uno o dos días no se saca un consejo.
 */
export function IfItFails({ leg, electric }: { leg: Leg; electric: boolean }) {
  const m = t().trip.fails;
  const ends = [leg.from, leg.to].filter((end) => end.planB !== null);
  if (ends.length === 0) return null;
  return (
    <section className="trip__block">
      <h2>{m.title}</h2>
      {ends.map(
        (end) =>
          end.planB !== null && (
            <Plan key={end.end} at={end} plan={end.planB} electric={electric} />
          ),
      )}
      <p className="note">{m.note}</p>
    </section>
  );
}
