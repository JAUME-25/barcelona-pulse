import { useEffect, useMemo, useRef, useState } from 'react';
import type { StationItem } from '../../api/client';
import { t } from '../../i18n';
import { CloseIcon, LocateIcon } from '../../shared/icons';
import { AVAILABILITY_ORDER, filterStations } from '../stations/availability';
import { distanceLabel, distanceMeters } from '../stations/distance';
import { stationName } from '../stations/names';
import { missingNumber, searchRank } from '../stations/search';
import { ROUGH_ACCURACY_M, type NearMe } from '../stations/useNearMe';
import type { Remote } from '../stations/useStationData';

const SHOWN = 40;
const EVERY = new Set(AVAILABILITY_ORDER);

/** Por qué no se sabe dónde está la persona, o con cuánto error. */
function locationText(near: NearMe): string | null {
  const m = t().app;
  if (near.locating) return m.locating;
  switch (near.notice?.kind) {
    case undefined:
      return null;
    case 'located': {
      const { accuracy } = near.notice;
      return accuracy !== null && accuracy > ROUGH_ACCURACY_M
        ? t().trip.picker.rough(distanceLabel(accuracy))
        : null;
    }
    case 'outside':
      return t().trip.picker.outside;
    case 'denied':
      return m.locationDenied;
    case 'timeout':
      return m.locationTimeout;
    case 'unsupported':
      return m.locationUnsupported;
    case 'unavailable':
      return m.locationUnavailable;
  }
}

/** Buscar una estación por su nombre, su calle o su barrio, o las que hay cerca. */
export function StationPicker({
  end,
  stations,
  near,
  onPick,
  onClose,
}: {
  end: 'from' | 'to';
  stations: Remote<readonly StationItem[]>;
  near: NearMe;
  onPick: (station: StationItem) => void;
  onClose: () => void;
}) {
  const m = t().trip.picker;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
    // El cuadro se abre para escribir; por su cuenta, el foco iría al botón de cerrar.
    input.current?.focus();
  }, []);

  const { me } = near;
  const all = stations.status === 'ready' ? stations.data : null;
  const matches = useMemo(() => {
    const found = filterStations(all ?? [], query, EVERY).map((station) => ({
      station,
      rank: searchRank(station, query) ?? 0,
      meters: me === null ? null : distanceMeters(me, station),
    }));
    // A igual acierto, la más cercana; sin saber dónde está la persona, por nombre, como vienen.
    return found.sort((a, b) => a.rank - b.rank || (a.meters ?? 0) - (b.meters ?? 0));
  }, [all, query, me]);
  const notice = locationText(near);
  const number = missingNumber(matches[0]?.station, query);
  const title = end === 'from' ? m.from : m.to;

  return (
    <dialog
      ref={dialog}
      className="station-picker"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        // Fuera del cuadro, en el fondo.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="station-picker__box">
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={m.close}
            onClick={() => dialog.current?.close()}
          >
            <CloseIcon size={20} />
          </button>
        </header>
        <form
          onSubmit={(e) => {
            // Intro elige la primera.
            e.preventDefault();
            const first = matches[0];
            if (query.trim() !== '' && first !== undefined) onPick(first.station);
          }}
        >
          <input
            ref={input}
            className="field"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            aria-label={m.search}
            placeholder={m.search}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
          <button
            type="button"
            className="button"
            disabled={near.locating}
            aria-pressed={me !== null}
            onClick={near.locate}
          >
            <LocateIcon size={18} />
            {m.near}
          </button>
        </form>
        {notice !== null && (
          <p className="note" role="status">
            {notice}
          </p>
        )}
        {number !== null && (
          <p className="note" role="status">
            {m.closestNumber(number)}
          </p>
        )}
        <div className="station-picker__list">
          {stations.status === 'error' ? (
            <p role="alert">{stations.error.message}</p>
          ) : all === null ? (
            <p role="status">{m.loading}</p>
          ) : matches.length === 0 ? (
            <p role="status">{m.none}</p>
          ) : (
            <ul>
              {matches.slice(0, SHOWN).map(({ station, meters }) => (
                <li key={station.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick(station);
                    }}
                  >
                    <strong lang="ca" translate="no">
                      {stationName(station)}
                    </strong>
                    <span>{station.neighbourhood ?? ''}</span>
                    {meters !== null && <em>{distanceLabel(meters)}</em>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {matches.length > SHOWN && <p className="note">{m.more}</p>}
        </div>
      </div>
    </dialog>
  );
}
