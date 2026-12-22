import { Fragment, useEffect, useMemo, useRef } from 'react';
import type { SourceSummary, StationItem } from '../../api/client';
import { CloseIcon } from '../../shared/icons';
import { t } from '../../i18n';
import { numberFormat } from '../../i18n/intl';
import { formatDateTime, formatMonths, formatWhole } from '../../shared/format';
import { dayOfMonth, formatLocalDay, formatShortWeekday, weekStart } from '../history/time';
import { lifecycleOf, lifecycles, noLongerListed, notYetListed } from '../stations/lifecycle';
import { stationName } from '../stations/names';
import {
  byDay,
  ingestionTotals,
  reasonLabel,
  rejectionsByReason,
  useIngestions,
  type DayIngestion,
} from './ingestions';
import {
  CODE_URL,
  listDays,
  notSaid,
  origins,
  periodText,
  silenceLabel,
  silentStations,
  type Silence,
  type SilentStation,
} from './limits';
import { hourGrid, qualitySummary, QUALITY_STEP_MINUTES, useQuality, type DayRow } from './quality';
import './about.css';

const SILENCE_ORDER: readonly Silence[] = ['never', 'days', 'hours', 'minutes'];

/** «mayo de 2026», sobre cada mes de la rejilla. */
function monthOf(day: string): string {
  const [y = '', m = '1'] = day.split('-');
  return t().limits.month(Number(y), Number(m));
}

/** Rejilla de huecos: un día por fila, una hora por casilla; pulsar un día lo reproduce. */
function HoleGrid({
  rows,
  onPickDay,
}: {
  rows: readonly DayRow[];
  onPickDay: (day: string) => void;
}) {
  const m = t().limits;
  return (
    <div className="hole-grid">
      <div className="hole-grid__hours" aria-hidden="true">
        {[0, 6, 12, 18].map((h) => (
          <span key={h} style={{ gridColumn: h + 2 }}>
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>
      {rows.map((r, i) => {
        const newMonth = i === 0 || rows[i - 1]?.day.slice(0, 7) !== r.day.slice(0, 7);
        return (
          <div key={r.day}>
            {newMonth && <p className="hole-grid__month">{monthOf(r.day)}</p>}
            <button
              type="button"
              className="hole-grid__row"
              data-week-start={weekStart(r.day) === r.day ? '' : undefined}
              aria-label={m.dayRow(formatLocalDay(r.day), m.coverage[r.worst])}
              onClick={() => {
                onPickDay(r.day);
              }}
            >
              <span className="hole-grid__day">
                {formatShortWeekday(r.day)} {dayOfMonth(r.day)}
              </span>
              {r.hours.map((c, h) => (
                <span key={h} className={`hole-grid__cell hole-grid__cell--${c ?? 'missing'}`} />
              ))}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** «jue 20» o, si una importación cubre varios días, «22–24». */
function periodLabel(days: readonly string[]): string {
  const [first, last] = [days[0], days.at(-1)];
  if (first === undefined || last === undefined) return '';
  if (first === last) return `${formatShortWeekday(first)} ${String(dayOfMonth(first))}`;
  return `${String(dayOfMonth(first))}–${String(dayOfMonth(last))}`;
}

/** Una fila por día importado: lo que entró, lo repetido, lo que chocó y lo rechazado. */
function IngestionTable({ rows }: { rows: readonly DayIngestion[] }) {
  const m = t().limits;
  return (
    <table className="ingestion-table">
      <thead>
        <tr>
          <th scope="col">{m.ingestionDay}</th>
          <th scope="col">{m.ingestionNew}</th>
          <th scope="col">{m.ingestionDuplicate}</th>
          <th scope="col">{m.ingestionConflicting}</th>
          <th scope="col">{m.ingestionRejected}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const day = r.days[0] ?? '';
          const newMonth = i === 0 || rows[i - 1]?.days[0]?.slice(0, 7) !== day.slice(0, 7);
          // Importado más de una vez, fallido o borrado después: junto al día.
          const flags = [
            r.runs > 1 ? m.ingestionTimes(r.runs) : null,
            r.failed ? m.ingestionFailed : null,
            r.purged ? m.ingestionPurged : null,
          ].filter((f): f is string => f !== null);
          return (
            <Fragment key={r.key}>
              {newMonth && (
                <tr className="ingestion-table__month">
                  <th scope="rowgroup" colSpan={5}>
                    {monthOf(day)}
                  </th>
                </tr>
              )}
              <tr data-purged={r.purged ? '' : undefined} data-failed={r.failed ? '' : undefined}>
                <th scope="row">
                  {periodLabel(r.days)}
                  {flags.length > 0 && (
                    <span className="ingestion-table__flag"> {flags.join(', ')}</span>
                  )}
                </th>
                <td>{formatWhole(r.accepted)}</td>
                <td>{formatWhole(r.duplicate)}</td>
                <td>{formatWhole(r.conflicting)}</td>
                <td>{formatWhole(r.rejected)}</td>
              </tr>
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Lo que entró de verdad en cada importación, según el registro de la ingesta. */
function Ingestions({ source }: { source: SourceSummary }) {
  const m = t().limits;
  const { state, retry } = useIngestions(source);
  const items = state.status === 'ready' ? state.data : null;
  const rows = useMemo(() => (items === null ? [] : byDay(items)), [items]);
  const reasons = useMemo(() => (items === null ? [] : rejectionsByReason(items)), [items]);

  if (state.status === 'loading') {
    return (
      <p className="note" role="status">
        {m.ingestionsLoading}
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="note" role="alert">
        <p>
          {m.ingestionsError} {state.error.message}
        </p>
        <button type="button" className="button" onClick={retry}>
          {t().app.retry}
        </button>
      </div>
    );
  }
  if (rows.length === 0) return <p className="note">{m.ingestionsNone}</p>;
  const totals = ingestionTotals(rows);
  return (
    <section className="ingestions" aria-label={m.ingestionsTitle}>
      <p className="about__text">
        {m.ingestionsLead({
          periods: totals.periods,
          runs: totals.runs,
          accepted: formatWhole(totals.accepted),
          duplicate: formatWhole(totals.duplicate),
          conflicting: formatWhole(totals.conflicting),
          rejected: formatWhole(totals.rejected),
          failed: totals.failed,
          purged: totals.purged,
        })}
      </p>
      <details className="ingestions__days">
        <summary>{m.ingestionsTitle}</summary>
        <IngestionTable rows={rows} />
        <p className="note">{m.ingestionsNote}</p>
      </details>
      {reasons.length === 0 ? (
        <p className="about__text">{m.noRejections}</p>
      ) : (
        <>
          <p className="about__text ingestions__reasons-title">{m.rejectionsTitle}</p>
          <ul className="about__list">
            {reasons.map((r) => (
              <li key={`${r.recordKind}:${r.reason}`}>
                {m.rejectionLine(r.count, r.recordKind, reasonLabel(r.reason))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Los huecos de todo lo importado: resumen, rejilla y leyenda. */
function Holes({ source, onPickDay }: { source: SourceSummary; onPickDay: (day: string) => void }) {
  const m = t().limits;
  const { state, retry } = useQuality(source);
  const points = state.status === 'ready' ? state.data : null;
  const rows = useMemo(
    () => (points === null ? [] : hourGrid(points, source.days)),
    [points, source.days],
  );
  const summary = useMemo(
    () => (points === null ? null : qualitySummary(points, source.days)),
    [points, source.days],
  );

  if (state.status === 'loading') {
    return (
      <p className="note" role="status">
        {m.measuring}
      </p>
    );
  }
  if (state.status === 'error' || summary === null) {
    return (
      <div className="note" role="alert">
        <p>
          {m.holesError} {state.status === 'error' && state.error.message}
        </p>
        <button type="button" className="button" onClick={retry}>
          {t().app.retry}
        </button>
      </div>
    );
  }
  const below = summary.incomplete + summary.empty;
  const average = numberFormat({ style: 'percent', maximumFractionDigits: 1 }).format(
    summary.average,
  );
  return (
    <>
      <p className="about__text">
        {m.average(average, QUALITY_STEP_MINUTES)}{' '}
        {below === 0 ? m.noneBelow : m.below(below, summary.steps, listDays(summary.daysWithGaps))}
      </p>
      <HoleGrid rows={rows} onPickDay={onPickDay} />
      <ul className="hole-legend" aria-label={m.legend}>
        <li>
          <span className="hole-grid__cell hole-grid__cell--complete" aria-hidden="true" />
          {m.legendComplete}
        </li>
        <li>
          <span className="hole-grid__cell hole-grid__cell--partial" aria-hidden="true" />
          {m.legendPartial}
        </li>
        <li>
          <span className="hole-grid__cell hole-grid__cell--none" aria-hidden="true" />
          {m.legendNone}
        </li>
      </ul>
      <p className="note">{m.gridNote(QUALITY_STEP_MINUTES)}</p>
    </>
  );
}

interface GroupItem {
  station: StationItem;
  /** Por qué está en el grupo; null si el título ya lo dice todo. */
  why: string | null;
}

/** Un grupo de estaciones con su motivo; cada una abre su detalle si se puede. */
function StationGroup({
  title,
  items,
  onSelectStation,
}: {
  title: string;
  items: readonly GroupItem[];
  onSelectStation: (id: number) => void;
}) {
  return (
    <section className="silent-group">
      <h4 className="silent-group__title">
        {title} <span className="silent-group__count">{items.length}</span>
      </h4>
      <ul className="silent-group__list">
        {items.map(({ station, why }) => {
          const content = (
            <>
              <span className="silent-group__name" lang="ca" translate="no">
                {stationName(station)}
              </span>
              {why !== null && <span className="silent-group__why">{why}</span>}
            </>
          );
          return (
            <li key={station.id}>
              <button
                type="button"
                className="silent-group__item"
                onClick={() => {
                  onSelectStation(station.id);
                }}
              >
                {content}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Por qué una estación no tiene dato: si la fuente aún no la publicaba (o ya no), eso; si no,
 * cuánto lleva callada. Sin ningún dato, el título del grupo ya lo dice todo.
 */
function silenceWhy(s: SilentStation, at: string, days: readonly string[]): string | null {
  const m = t().limits;
  const lifecycle = lifecycleOf(s.station, days);
  const notYet = notYetListed(lifecycle, at);
  if (notYet !== null) return m.notYetListed(notYet.at);
  const noLonger = noLongerListed(lifecycle, at);
  if (noLonger !== null) return m.noLongerListed(noLonger.absentFrom);
  return s.silence === 'never' ? null : silenceLabel(s, at);
}

/** Las estaciones sin dato en el momento mostrado, agrupadas por el motivo. */
function Silent({
  stations,
  at,
  days,
  onSelectStation,
}: {
  stations: readonly StationItem[];
  at: string;
  days: readonly string[];
  onSelectStation: (id: number) => void;
}) {
  const m = t().limits;
  const silent = silentStations(stations, at);
  const total = stations.length;
  if (silent.length === 0) {
    return <p className="about__text">{m.allWithData(formatDateTime(at), total)}</p>;
  }
  const groups = SILENCE_ORDER.map((silence) => ({
    silence,
    items: silent.filter((s) => s.silence === silence),
  })).filter((g) => g.items.length > 0);

  return (
    <>
      <p className="about__text">{m.someSilent(formatDateTime(at), silent.length, total)}</p>
      {groups.map((g) => (
        <StationGroup
          key={g.silence}
          title={m.silenceTitle[g.silence][g.items.length === 1 ? 0 : 1]}
          items={g.items.map((s) => ({
            station: s.station,
            why: silenceWhy(s, at, days),
          }))}
          onSelectStation={onSelectStation}
        />
      ))}
    </>
  );
}

/**
 * Altas y bajas: las estaciones que la fuente empezó o dejó de listar en los días importados.
 * Solo lo que un día importado anterior o posterior demuestra (`lifecycle.ts`).
 */
function Lifecycle({
  stations,
  days,
  onSelectStation,
}: {
  stations: readonly StationItem[];
  days: readonly string[];
  onSelectStation: (id: number) => void;
}) {
  const m = t().limits;
  const { appeared, withdrawn } = useMemo(() => lifecycles(stations, days), [stations, days]);
  if (days.length < 2) return <p className="about__text">{m.lifecycleOneDay}</p>;
  return (
    <>
      <p className="about__text">{m.lifecycleLead(appeared.length, withdrawn.length)}</p>
      {appeared.length > 0 && (
        <StationGroup
          title={m.addedGroup}
          items={appeared.map((a) => ({
            station: a.station,
            why: m.addedWhy(a.appeared.at, a.appeared.absentOn, a.appeared.gap),
          }))}
          onSelectStation={onSelectStation}
        />
      )}
      {withdrawn.length > 0 && (
        <StationGroup
          title={m.removedGroup}
          items={withdrawn.map((w) => ({
            station: w.station,
            why: m.removedWhy(w.withdrawn.lastDay, w.withdrawn.absentFrom, w.withdrawn.gap),
          }))}
          onSelectStation={onSelectStation}
        />
      )}
      <p className="note">{m.lifecycleNote}</p>
    </>
  );
}

/**
 * «Qué muestra y qué no»: la explicación completa de los límites y de dónde sale cada cosa. Se abre
 * sobre el mapa desde la cabecera o desde el pie del panel.
 */
export function AboutSheet({
  source,
  at,
  toleranceMinutes,
  stations,
  onClose,
  onPickDay,
  onSelect,
}: {
  source: SourceSummary;
  /** Momento que se ve en el mapa. */
  at: string;
  toleranceMinutes: number;
  /** Estado de las estaciones en ese momento. */
  stations: readonly StationItem[];
  onClose: () => void;
  onPickDay: (day: string) => void;
  onSelect: (id: number) => void;
}) {
  const m = t().limits;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const months = formatMonths(source.days);
  const period = periodText(source.days);

  useEffect(() => {
    const el = dialog.current;
    if (el === null || el.open) return;
    el.showModal();
    // Sin esto, el navegador enfoca la hoja entera (se puede desplazar) y le dibuja el borde.
    heading.current?.focus();
    return () => {
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="about"
      aria-labelledby="about-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // El propio diálogo es también su fondo: un clic en él, fuera de la hoja, la cierra.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <article className="about__sheet">
        <header className="about__head">
          <h2 id="about-title" tabIndex={-1} ref={heading}>
            {m.title}
          </h2>
          <button type="button" className="icon-button" aria-label={m.back} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <p className="about__lead">{m.lead(source.stationCount, period)}</p>

        <section>
          <h3>{m.notSaidTitle}</h3>
          <ul className="about__list">
            {notSaid(toleranceMinutes).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </section>

        <section>
          <h3>{m.holes}</h3>
          <Holes source={source} onPickDay={onPickDay} />
        </section>

        <section>
          <h3>{m.silent}</h3>
          <Silent stations={stations} at={at} days={source.days} onSelectStation={onSelect} />
        </section>

        <section>
          <h3>{m.lifecycleTitle}</h3>
          <Lifecycle stations={stations} days={source.days} onSelectStation={onSelect} />
        </section>

        <section>
          <h3>{m.data}</h3>
          <dl className="about__facts">
            <dt>{m.period}</dt>
            <dd>{m.periodValue(period, source.days.length)}</dd>
            {source.period !== null && (
              <>
                <dt>{m.lastData}</dt>
                <dd>{formatDateTime(source.period.to)}</dd>
              </>
            )}
            <dt>{m.rhythm}</dt>
            <dd>{m.rhythmValue}</dd>
            <dt>{m.expiry}</dt>
            <dd>{m.expiryValue(source.toleranceMinutes)}</dd>
            <dt>{m.stations}</dt>
            <dd>{source.stationCount}</dd>
            {source.period !== null && (
              <>
                <dt>{m.observations}</dt>
                <dd>{formatWhole(source.period.observationCount)}</dd>
              </>
            )}
            {source.lastIngestion !== null && (
              <>
                <dt>{m.lastIngestion}</dt>
                <dd>
                  {m.lastIngestionValue(
                    formatDateTime(
                      source.lastIngestion.finishedAt ?? source.lastIngestion.startedAt,
                    ),
                    m.ingestionStatus[source.lastIngestion.status],
                    formatWhole(source.lastIngestion.observationsAccepted),
                    formatWhole(source.lastIngestion.observationsDuplicate),
                    formatWhole(source.lastIngestion.observationsConflicting),
                    formatWhole(source.lastIngestion.observationsRejected),
                  )}
                </dd>
              </>
            )}
          </dl>
          <Ingestions source={source} />
        </section>

        <section>
          <h3>{m.originsTitle}</h3>
          <dl className="about__origins">
            {origins(months).map((o) => (
              <div key={o.what}>
                <dt>{o.what}</dt>
                <dd>
                  {o.who}
                  <span className="about__terms">{o.terms}</span>
                </dd>
              </div>
            ))}
          </dl>
          <ul className="about__links">
            {source.url !== null && (
              <li>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {m.dataset}
                </a>
              </li>
            )}
            <li>
              {m.code}{' '}
              <a href={CODE_URL} target="_blank" rel="noreferrer">
                github.com/JAUME-25/barcelona-pulse
              </a>
            </li>
            {/* El contrato de la API, como página legible (/contrato.html), leído de la propia API. */}
            <li>
              <a href="/contrato.html">{t().contract.title}</a>
            </li>
          </ul>
        </section>
      </article>
    </dialog>
  );
}
