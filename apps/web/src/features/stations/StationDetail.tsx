import { useEffect, useMemo, useRef, useState } from 'react';
import type { StationItem, StationVersionItem } from '../../api/client';
import { t } from '../../i18n';
import { formatDateTime, formatDay, formatDuration, formatTime } from '../../shared/format';
import { BackIcon } from '../../shared/icons';
import { PageLink } from '../../shared/PageLink';
import type { Clock } from '../day/clock';
import type { Day } from '../day/day';
import { tripUrl } from '../trip/tripChoice';
import {
  availabilityLabel,
  availabilityOf,
  qualityFlagLabel,
  statusLabel,
  type NumberMode,
} from './availability';
import { ColumnGlyph } from './ColumnGlyph';
import { DayCurve } from './DayCurve';
import { distanceLabel, distanceMeters } from './distance';
import { lifecycleOf, noLongerListed, notYetListed, type Lifecycle } from './lifecycle';
import { districtName, stationName } from './names';
import { Rack } from './Rack';
import { sourceName } from './sources';
import { useStationMoment } from './stationDetails';
import { StationList } from './StationList';
import { StationPatternSection } from './StationPattern';
import { sortVersions, versionSteps, type VersionChange } from './versions';
import './StationDetail.css';

const NEARBY_COUNT = 5;

interface StationDetailProps {
  /** La estación en el paso mostrado, tal como la da el día entero. */
  station: StationItem;
  all: readonly StationItem[];
  day: Day;
  clock: Clock;
  /** El instante del paso mostrado. */
  at: string;
  /** El tiempo corre: lo que solo sabe la API se pide al parar. */
  moving: boolean;
  /** Días importados: para saber si es un alta o una baja. */
  days: readonly string[];
  figures: NumberMode;
  onBack: () => void;
  onSelect: (id: number) => void;
  /** El foco va al nombre al abrirla desde la interfaz; con un enlace, no. */
  focusOnOpen: boolean;
  onFocused: () => void;
}

function changeText(change: VersionChange): string {
  const m = t().detail;
  switch (change.kind) {
    case 'capacity':
      return m.changeCapacity(change.from, change.to);
    case 'name':
      return m.changeName(
        stationName({ name: change.from, address: null }),
        stationName({ name: change.to, address: null }),
      );
    case 'address':
      return m.changeAddress(change.from, change.to);
    case 'moved':
      return m.changeMoved(distanceLabel(change.meters));
    case 'altitude':
      return m.changeAltitude(change.from, change.to);
  }
}

/** Cambios de nombre, sitio o capacidad en los días importados, con su fecha. */
function StationChanges({ versions }: { versions: readonly StationVersionItem[] }) {
  const m = t().detail;
  const sorted = sortVersions(versions);
  const first = sorted[0];
  if (first === undefined) return null;
  const since = formatDay(first.firstSeenAt);
  const steps = versionSteps(sorted);
  if (steps.length === 0) return <p className="note">{m.noChanges(since)}</p>;
  return (
    <details className="station-detail__changes">
      <summary>{m.changes(steps.length)}</summary>
      <p className="note">{m.knownSince(since)}</p>
      <ol>
        {steps.map((step) => (
          <li key={step.at}>
            <time dateTime={step.at}>{formatDateTime(step.at)}</time>:{' '}
            {step.changes.map(changeText).join('; ')}
          </li>
        ))}
      </ol>
    </details>
  );
}

function UnknownExplanation({
  last,
  at,
  tolerance,
  lifecycle,
}: {
  /** Última observación; undefined si aún no se sabe (la dice la API al parar el tiempo). */
  last: string | null | undefined;
  at: string;
  tolerance: number;
  lifecycle: Lifecycle;
}) {
  const m = t().detail;
  // Si la fuente aún no la publicaba en ese momento, es eso, no «no ha informado».
  const notYet = notYetListed(lifecycle, at);
  if (notYet !== null) return <p>{m.notYetListed(notYet.at)}</p>;
  if (last === undefined) return <p>{m.unknownShort(tolerance)}</p>;
  if (last === null) return <p>{m.neverReported}</p>;
  const noLonger = noLongerListed(lifecycle, at);
  const sameDay = formatDay(last) === formatDay(at);
  return (
    <>
      <p>
        {m.lastObservation({
          sameDay,
          when: <time dateTime={last}>{sameDay ? formatTime(last) : formatDateTime(last)}</time>,
          clock: formatTime(last),
          duration: formatDuration(last, at),
          tolerance,
        })}
      </p>
      {noLonger !== null && <p>{m.noLongerListed(noLonger.absentFrom)}</p>}
    </>
  );
}

export function StationDetail({
  station: fromDay,
  all,
  day,
  clock,
  at,
  moving,
  days,
  figures,
  onBack,
  onSelect,
  focusOnOpen,
  onFocused,
}: StationDetailProps) {
  const m = t().detail;
  const heading = useRef<HTMLHeadingElement>(null);
  const { exact, versions, failed } = useStationMoment(fromDay.id, at, moving);
  // Al parar llega lo que falta (averías, préstamo, hora exacta); la categoría es la misma.
  const station = exact?.station ?? fromDay;
  const { state } = station;
  const category = availabilityOf(state);
  const current = state.freshness === 'current';
  const operating = current && category !== 'outOfService';
  const lifecycle = lifecycleOf(fromDay, days);

  useEffect(() => {
    if (!focusOnOpen) return;
    heading.current?.focus();
    onFocused();
  }, [fromDay.id, focusOnOpen, onFocused]);

  const nearby = useMemo(
    () =>
      all
        .filter((s) => s.id !== fromDay.id)
        .map((s) => ({ s, d: distanceMeters(fromDay, s) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, NEARBY_COUNT)
        .map(({ s }) => s),
    [all, fromDay],
  );
  // La historia se lee debajo; el patrón tarda y no hace falta para la primera respuesta.
  const [patternFor, setPatternFor] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPatternFor(fromDay.id);
    }, 200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [fromDay.id]);

  return (
    <article className="station-detail" aria-labelledby="station-detail-name">
      <button type="button" className="station-detail__back" onClick={onBack}>
        <BackIcon size={16} />
        {m.back}
      </button>

      <header>
        {/* Nombres propios en catalán: no se traducen. */}
        <h2 id="station-detail-name" tabIndex={-1} ref={heading} lang="ca" translate="no">
          {stationName(station)}
        </h2>
        {station.neighbourhood !== null && (
          <p className="station-detail__area" lang="ca" translate="no">
            {station.neighbourhood}
            {station.district !== null && `, ${districtName(station.district)}`}
          </p>
        )}
      </header>

      <p className="station-detail__status">
        <ColumnGlyph category={category} size={30} />
        <span>
          <strong>
            {availabilityLabel(category)}
            {category === 'outOfService' && <> ({statusLabel(state.status).toLowerCase()})</>}
          </strong>
          {current && state.lastObservedAt !== null && (
            <time dateTime={state.lastObservedAt}>
              {m.observedAt({
                time: formatTime(state.lastObservedAt),
                day: formatDay(state.lastObservedAt),
                clock: formatTime(state.lastObservedAt),
              })}
            </time>
          )}
        </span>
      </p>

      {current && state.bikesAvailable !== null ? (
        <>
          <dl className="station-detail__figures">
            <div>
              <dt>{m.bikesAvailable}</dt>
              <dd>{state.bikesAvailable}</dd>
            </div>
            <div>
              <dt>{m.docksFree}</dt>
              <dd>{state.docksAvailable ?? '–'}</dd>
            </div>
          </dl>
          <Rack state={state} capacity={station.capacity} />
        </>
      ) : (
        <div className="station-detail__explain">
          <UnknownExplanation
            last={exact === null ? undefined : state.lastObservedAt}
            at={at}
            tolerance={day.toleranceMinutes}
            lifecycle={lifecycle}
          />
        </div>
      )}

      {category === 'outOfService' && <p className="station-detail__explain">{m.outOfService}</p>}
      {operating && state.isRenting === false && (
        <p className="station-detail__explain">{m.notRenting}</p>
      )}
      {operating && state.isReturning === false && (
        <p className="station-detail__explain">{m.notReturning}</p>
      )}

      <p className="station-detail__trip">
        <span>{m.trip}</span>
        {(['from', 'to'] as const).map((end) => (
          <PageLink
            key={end}
            className="button"
            href={tripUrl(day.source.id, end, fromDay.sourceStationId)}
          >
            {end === 'from' ? m.tripFrom : m.tripTo}
          </PageLink>
        ))}
      </p>

      <DayCurve day={day} stationId={fromDay.id} capacity={station.capacity} clock={clock} />

      {patternFor === fromDay.id && <StationPatternSection stationId={fromDay.id} at={at} />}

      {nearby.length > 0 && (
        <section aria-labelledby="station-nearby">
          <h3 id="station-nearby">{m.nearby}</h3>
          <p className="note">{m.nearbyNote}</p>
          <StationList
            stations={nearby}
            at={at}
            selectedId={null}
            onSelect={onSelect}
            figures={figures}
            distanceFrom={fromDay}
          />
        </section>
      )}

      <section aria-labelledby="station-facts">
        <h3 id="station-facts">{m.factsTitle}</h3>
        <dl className="station-detail__facts">
          <dt>{m.capacity}</dt>
          <dd>{station.capacity === null ? m.notPublished : m.docks(station.capacity)}</dd>
          {station.altitude !== null && (
            <>
              <dt>{m.altitude}</dt>
              <dd>{m.metres(station.altitude)}</dd>
            </>
          )}
          {/* Alta y baja: solo cuando un día importado anterior o posterior lo demuestra. */}
          {lifecycle.appeared !== null && (
            <>
              <dt>{m.added}</dt>
              <dd>
                {m.addedValue(
                  lifecycle.appeared.at,
                  lifecycle.appeared.absentOn,
                  lifecycle.appeared.gap,
                )}
              </dd>
            </>
          )}
          {lifecycle.withdrawn !== null && (
            <>
              <dt>{m.removed}</dt>
              <dd>
                {m.removedValue(
                  lifecycle.withdrawn.lastDay,
                  lifecycle.withdrawn.absentFrom,
                  lifecycle.withdrawn.gap,
                )}
              </dd>
            </>
          )}
          <dt>{m.source}</dt>
          <dd>{day.source.kind === 'synthetic' ? m.demoSource : sourceName(day.source)}</dd>
          <dt>{m.idLabel}</dt>
          <dd>{station.sourceStationId}</dd>
        </dl>
        {(state.qualityFlags.length > 0 || station.metadataAssumed) && (
          <ul className="station-detail__notes">
            {state.qualityFlags.map((flag) => (
              <li key={flag}>{qualityFlagLabel(flag)}</li>
            ))}
            {station.metadataAssumed && <li>{m.metadataAssumed}</li>}
          </ul>
        )}
        {versions !== null ? (
          <StationChanges versions={versions} />
        ) : (
          failed && <p className="note">{m.changesFailed}</p>
        )}
      </section>
    </article>
  );
}
