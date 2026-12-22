import type { StationItem } from '../../api/client';
import { t } from '../../i18n';
import { availabilityLabel, availabilityOf } from './availability';
import { stationName } from './names';
import './StationFlag.css';

/** La etiqueta de una estación sobre su columna: el nombre y lo que hay. */
export function StationFlag({
  station,
  detail,
}: {
  station: Pick<StationItem, 'name' | 'address'> & Partial<Pick<StationItem, 'state'>>;
  /** Lo que se dice en otras lentes (el cambio, el ritmo); sin él, bicis y anclajes. */
  detail?: string | undefined;
}) {
  const m = t().list;
  let text = detail;
  if (text === undefined && station.state !== undefined) {
    const { state } = station;
    const category = availabilityOf(state);
    const known = category !== 'unknown' && category !== 'outOfService';
    text =
      known && state.bikesAvailable !== null
        ? state.docksAvailable === null
          ? m.srBikes(state.bikesAvailable)
          : `${m.srBikes(state.bikesAvailable)}, ${m.srDocks(state.docksAvailable)}`
        : availabilityLabel(category);
  }
  return (
    <div className="station-flag">
      <strong lang="ca" translate="no">
        {stationName(station)}
      </strong>
      {text !== undefined && <span>{text}</span>}
    </div>
  );
}
