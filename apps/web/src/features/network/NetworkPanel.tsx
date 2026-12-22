import { useMemo, useState, type ReactNode } from 'react';
import type { StationItem } from '../../api/client';
import { t } from '../../i18n';
import { LocateIcon, SearchIcon } from '../../shared/icons';
import {
  activeGoal,
  AVAILABILITY_ORDER,
  availabilityHint,
  availabilityLabel,
  countByAvailability,
  GOAL_VIEW,
  GOALS,
  LIST_ORDERS,
  sortStations,
  type Availability,
  type Goal,
  type ListOrder,
  type NumberMode,
} from '../stations/availability';
import { ColumnGlyph } from '../stations/ColumnGlyph';
import { distanceLabel } from '../stations/distance';
import { districtKey, summarizeByDistrict } from '../stations/districts';
import { inBounds, type MapBounds } from '../stations/mapBounds';
import { StationList } from '../stations/StationList';
import { ROUGH_ACCURACY_M, type LocationNotice, type NearMe } from '../stations/useNearMe';
import { Districts } from './Districts';
import './network.css';

/** Filas que se enseñan de entrada; un botón trae el resto. */
const LIST_LIMIT = 40;

export interface NetworkView {
  query: string;
  visible: ReadonlySet<Availability>;
  district: string | null;
  order: ListOrder;
  numberMode: NumberMode;
  followMap: boolean;
}

/** Qué pasó al pulsar «Cerca de mí», con su motivo: cada fallo se arregla de una manera. */
function locationNoticeText(notice: LocationNotice): string {
  const m = t().app;
  switch (notice.kind) {
    case 'located':
      return notice.accuracy !== null && notice.accuracy > ROUGH_ACCURACY_M
        ? m.locatedRough(distanceLabel(notice.accuracy))
        : m.located;
    case 'outside':
      return m.locationOutside;
    case 'denied':
      return m.locationDenied;
    case 'unavailable':
      return m.locationUnavailable;
    case 'timeout':
      return m.locationTimeout;
    case 'unsupported':
      return m.locationUnsupported;
  }
}

/** La leyenda es también el filtro: cada estado se quita o se pone en el mapa y en la lista. */
function Legend({
  counts,
  visible,
  onToggle,
}: {
  counts: Record<Availability, number>;
  visible: ReadonlySet<Availability>;
  onToggle: (category: Availability) => void;
}) {
  const m = t().availability;
  return (
    <ul className="legend" aria-label={m.legend}>
      {AVAILABILITY_ORDER.map((category) => (
        <li key={category}>
          <button
            type="button"
            className="legend__item"
            aria-pressed={visible.has(category)}
            onClick={() => {
              onToggle(category);
            }}
          >
            <ColumnGlyph category={category} size={28} />
            <span className="legend__count">{counts[category]}</span>
            <span className="legend__text">
              {availabilityLabel(category)}
              <span className="legend__hint">{availabilityHint(category)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export interface NetworkPanelProps {
  /** Todas las del momento mostrado. */
  stations: readonly StationItem[];
  /** Las que cumplen búsqueda, estados y distrito, por nombre. */
  matches: readonly StationItem[];
  at: string;
  view: NetworkView;
  onView: (patch: Partial<NetworkView>) => void;
  bounds: MapBounds | null;
  /** Sin mapa, la lista no puede seguirlo. */
  mapless?: boolean;
  nearMe: NearMe;
  selectedId: number | null;
  onSelect: (id: number) => void;
  notices?: ReactNode;
}

export function NetworkPanel({
  stations,
  matches,
  at,
  view,
  onView,
  bounds,
  mapless = false,
  nearMe,
  selectedId,
  onSelect,
  notices,
}: NetworkPanelProps) {
  const m = t().app;
  const { query, visible, district, order, numberMode, followMap } = view;
  const rows = useMemo(() => summarizeByDistrict(stations), [stations]);
  // Con un distrito elegido, los recuentos de la leyenda son los suyos.
  const counts = useMemo(
    () =>
      countByAvailability(
        district === null || rows.length === 0
          ? stations
          : stations.filter((s) => districtKey(s) === district),
      ),
    [stations, district, rows.length],
  );
  const listed = useMemo(
    () =>
      sortStations(
        followMap && bounds !== null ? matches.filter((s) => inBounds(s, bounds)) : matches,
        order,
        nearMe.me,
      ),
    [matches, followMap, bounds, order, nearMe.me],
  );
  const listKey = `${query}|${district ?? ''}|${order}|${String(followMap)}`;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const shown = expandedFor === listKey ? listed : listed.slice(0, LIST_LIMIT);
  const goal = activeGoal(visible, numberMode);
  const untouched = query === '' && district === null && visible.size === AVAILABILITY_ORDER.length;

  const pickGoal = (next: Goal) => {
    onView({ visible: new Set(GOAL_VIEW[next].visible), numberMode: GOAL_VIEW[next].numberMode });
  };

  return (
    <div className="network">
      <h2 className="visually-hidden">{t().lens.state.name}</h2>
      {notices}
      <div className="network__search">
        <label className="search">
          <SearchIcon size={18} />
          <span className="visually-hidden">{m.search}</span>
          <input
            type="search"
            value={query}
            placeholder={m.searchPlaceholder}
            autoComplete="off"
            onChange={(e) => {
              onView({ query: e.target.value });
            }}
            onKeyDown={(e) => {
              const first = shown[0];
              if (e.key === 'Enter' && query.trim() !== '' && first !== undefined) {
                onSelect(first.id);
              }
            }}
          />
        </label>
        <button
          type="button"
          className="button network__near"
          disabled={nearMe.locating}
          aria-label={m.nearMe}
          title={m.nearMe}
          onClick={nearMe.locate}
        >
          <LocateIcon />
        </button>
      </div>
      <p className="network__notice" role="status">
        {nearMe.locating
          ? m.locating
          : nearMe.notice !== null
            ? locationNoticeText(nearMe.notice)
            : ''}
      </p>

      <fieldset className="goals">
        <legend>{t().network.goalLabel}</legend>
        <div className="segments">
          {GOALS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={goal === value}
              onClick={() => {
                pickGoal(value);
              }}
            >
              {t().network.goals[value]}
            </button>
          ))}
        </div>
        <p className="note">{t().network.heightIs[numberMode]}</p>
      </fieldset>

      <Legend
        counts={counts}
        visible={visible}
        onToggle={(category) => {
          const next = new Set(visible);
          if (next.has(category)) next.delete(category);
          else next.add(category);
          onView({ visible: next });
        }}
      />

      {rows.length > 0 && (
        <Districts
          rows={rows}
          selected={district}
          onPick={(key) => {
            onView({ district: key });
          }}
        />
      )}

      <section aria-labelledby="stations-title">
        <div className="network__list-head">
          {/* Con role="status" dejaría de ser un encabezado para quien navega por ellos. */}
          <h3 id="stations-title" aria-live="polite">
            {m.count(listed.length, stations.length)}
          </h3>
          <label className="network__order">
            <span className="visually-hidden">{m.order}</span>
            <select
              value={order}
              onChange={(e) => {
                nearMe.dismiss();
                onView({ order: e.target.value as ListOrder });
              }}
            >
              {LIST_ORDERS.map((o) => (
                <option key={o} value={o}>
                  {/* Con una búsqueda, por nombre es a igual acierto. */}
                  {o === 'name' && query.trim() !== '' ? m.bestMatch : m.orders[o]}
                </option>
              ))}
              {nearMe.me !== null && <option value="distance">{m.orders.distance}</option>}
            </select>
          </label>
        </div>
        {!mapless && (
          <label className="check">
            <input
              type="checkbox"
              checked={followMap}
              onChange={(e) => {
                onView({ followMap: e.target.checked });
              }}
            />
            {m.onlyOnMap}
          </label>
        )}
        {listed.length === 0 ? (
          <div className="network__empty">
            <p>{matches.length > 0 ? m.noneOnMap : m.noMatch}</p>
            <button
              type="button"
              className="button"
              onClick={() => {
                onView(
                  matches.length > 0
                    ? { followMap: false }
                    : {
                        query: '',
                        district: null,
                        visible: new Set(AVAILABILITY_ORDER),
                        numberMode: 'bikes',
                      },
                );
              }}
            >
              {matches.length > 0 ? m.wholeList : m.showAll}
            </button>
          </div>
        ) : (
          <>
            <StationList
              stations={shown}
              at={at}
              selectedId={selectedId}
              onSelect={onSelect}
              figures={numberMode}
              distanceFrom={order === 'distance' ? nearMe.me : null}
            />
            {listed.length > shown.length && (
              <button
                type="button"
                className="button network__more"
                onClick={() => {
                  setExpandedFor(listKey);
                }}
              >
                {m.showMore(listed.length - shown.length)}
              </button>
            )}
            {!untouched && (
              <button
                type="button"
                className="link-button network__reset"
                onClick={() => {
                  onView({
                    query: '',
                    district: null,
                    visible: new Set(AVAILABILITY_ORDER),
                    numberMode: 'bikes',
                  });
                }}
              >
                {t().network.clear}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
