import { useMemo } from 'react';
import type { RhythmResponse } from '../../api/client';
import { t } from '../../i18n';
import { formatMonths, percentText } from '../../shared/format';
import type { Scheme } from '../scene/light';
import { stationName } from '../stations/names';
import { Footprint } from './Footprint';
import { ranking, type DayKind, type RankingKind, type RhythmStation } from './rhythm';
import './rhythm.css';

const RANKINGS: readonly RankingKind[] = ['empty', 'full', 'swing'];
const TOP = 5;

/** La ocupación media de una estación a lo largo del día. */
function Spark({ station, kind }: { station: RhythmStation; kind: DayKind }) {
  const points = station[kind].fill.map((f, h) =>
    f === null ? null : `${String((h / 23) * 58 + 1)} ${String(21 - (f / 100) * 20)}`,
  );
  let d = '';
  points.forEach((p, i) => {
    if (p !== null) d += `${i === 0 || points[i - 1] === null ? 'M' : 'L'}${p}`;
  });
  return (
    <svg width="60" height="22" viewBox="0 0 60 22" aria-hidden="true" focusable="false">
      <path d="M0 21.5H60M0 0.5H60" stroke="var(--line)" />
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

export function RhythmPanel({
  rhythm,
  kind,
  onKind,
  hour,
  scheme,
  selectedId,
  onHour,
  onSelect,
}: {
  rhythm: RhythmResponse;
  kind: DayKind;
  onKind: (kind: DayKind) => void;
  hour: number;
  scheme: Scheme;
  selectedId: number | null;
  onHour: (hour: number) => void;
  onSelect: (id: number) => void;
}) {
  const m = t().rhythm;
  const days = kind === 'weekday' ? rhythm.weekdays : rhythm.weekendDays;
  const lists = useMemo(
    () => RANKINGS.map((by) => ({ by, rows: ranking(rhythm.stations, kind, by, TOP) })),
    [rhythm, kind],
  );
  return (
    <div className="rhythm">
      <h2 className="visually-hidden">{t().lens.rhythm.name}</h2>
      <div className="segments" role="group" aria-label={m.kindLabel}>
        {(['weekday', 'weekend'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            disabled={(value === 'weekday' ? rhythm.weekdays : rhythm.weekendDays).length === 0}
            onClick={() => {
              onKind(value);
            }}
          >
            {t().pattern[value === 'weekday' ? 'weekdays' : 'weekend']}
          </button>
        ))}
      </div>
      <div className="rhythm__key">
        <span className="rhythm__swatch rhythm__swatch--empty">{m.keyEmpty}</span>
        <span className="rhythm__swatch rhythm__swatch--full">{m.keyFull}</span>
        <p className="note">
          {m.keyNote} {m.basis(days.length, formatMonths(days) ?? '')}
        </p>
      </div>

      <section>
        <h3>{m.footprintTitle}</h3>
        <p className="note">{m.footprintNote(rhythm.stations.some((s) => s.altitude !== null))}</p>
        <Footprint
          stations={rhythm.stations}
          kind={kind}
          hour={hour}
          scheme={scheme}
          selectedId={selectedId}
          onHour={onHour}
          onSelect={onSelect}
        />
      </section>

      {lists.map(
        ({ by, rows }) =>
          rows.length > 0 && (
            <section key={by}>
              <h3>{m.rankings[by]}</h3>
              <ol className="rhythm__ranking">
                {rows.map(({ station, value }) => (
                  <li key={station.id}>
                    <button
                      type="button"
                      data-station-id={station.id}
                      aria-current={station.id === selectedId ? 'true' : undefined}
                      onClick={() => {
                        onSelect(station.id);
                      }}
                    >
                      <span>
                        <span className="rhythm__name" lang="ca" translate="no">
                          {stationName(station)}
                        </span>
                        <span className="rhythm__place" lang="ca" translate="no">
                          {station.neighbourhood}
                        </span>
                      </span>
                      <Spark station={station} kind={kind} />
                      <strong>
                        {by === 'swing' ? m.points(Math.round(value * 100)) : percentText(value)}
                      </strong>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          ),
      )}
      {lists.some(({ rows }) => rows.length > 0) && <p className="note">{m.sparkNote}</p>}
      <p className="note">{t().pattern.holidays}</p>
    </div>
  );
}
