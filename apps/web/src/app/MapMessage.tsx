import type { MapStatus } from '../features/scene/CityMap';
import { t } from '../i18n';
import './MapMessage.css';

/** Qué le pasa al mapa, si le pasa algo. */
export function MapMessage({ status }: { status: MapStatus }) {
  const m = t().map;
  const text =
    status === 'failed'
      ? m.failed
      : status === 'unsupported'
        ? m.unsupported
        : status === 'lost'
          ? m.lost
          : status === 'degraded'
            ? m.degraded
            : null;
  return text === null ? null : (
    <p className="map-message surface" role="status">
      {text}
    </p>
  );
}
