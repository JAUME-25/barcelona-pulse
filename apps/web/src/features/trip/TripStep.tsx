import { t } from '../../i18n';
import { distanceLabel } from '../stations/distance';
import { stationName } from '../stations/names';
import { clockOf, gradeOf, type NearbyStation } from './trip';
import type { LegEnd } from './leg';
import type { ReactNode } from 'react';

function Name({ station }: { station: NearbyStation }) {
  return (
    <span lang="ca" translate="no">
      {stationName(station)}
    </span>
  );
}

/** Un extremo del trayecto: qué estación usar y, si se despliega, las que hay cerca para elegir. */
export function TripStep({
  end,
  electric,
  onPick,
  children,
}: {
  end: LegEnd;
  electric: boolean;
  /** null, la recomendada. */
  onPick: (id: number | null) => void;
  children?: ReactNode;
}) {
  const m = t().trip;
  const { own, best, shown, stations } = end;
  const count = end.tally(shown);
  const ownCount = end.tally(own);
  const around = stations.length - 1;
  const unit = end.end === 'dropoff' ? m.withDock : electric ? m.withEbike : m.withBike;
  return (
    <section className="trip-step">
      <div className="trip-step__head">
        <h3>
          <small>{end.end === 'pickup' ? m.pickup : m.dropoff}</small> <Name station={shown} />
        </h3>
        <p className="trip-step__count">
          <strong>
            {count.known === 0 ? m.days.outcome.unknown : m.outOf(count.ok, count.known)}
          </strong>{' '}
          <span>{unit}</span>
        </p>
        <p className="trip-step__where">
          {shown === own ? m.sameAsUsual : m.away(distanceLabel(shown.distanceMeters))}
          {shown !== own && ownCount.known > 0 && <> ({m.yours(ownCount.ok)})</>}
          {end.gone && <> {m.gone}</>}
        </p>
        {children}
      </div>
      {around === 0 ? (
        <p className="note">{m.alone}</p>
      ) : (
        <details className="trip-step__around">
          <summary>{m.around(around)}</summary>
          {best !== own && <p className="note">{m.recommendedWhy(clockOf(end.step))}</p>}
          <ul>
            {stations.map((s) => {
              const n = end.tally(s);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={s === shown}
                    onClick={() => {
                      onPick(s === best ? null : s.id);
                    }}
                  >
                    <span className="trip-step__name">
                      <Name station={s} />
                      <small>
                        {s === own ? m.own : distanceLabel(s.distanceMeters)}
                        {s === best && s !== own && <>, {m.recommended}</>}
                      </small>
                    </span>
                    <span
                      className="trip-step__bar"
                      data-grade={gradeOf(n)}
                      data-end={end.end}
                      aria-hidden="true"
                    >
                      <i
                        style={{ width: `${String(n.known === 0 ? 0 : (n.ok / n.known) * 100)}%` }}
                      />
                    </span>
                    <span className="trip-step__n">
                      {n.known === 0 ? m.days.outcome.unknown : m.outOf(n.ok, n.known)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}
