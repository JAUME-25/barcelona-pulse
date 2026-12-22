import type { StationItem } from '../../api/client';
import { CHANGE_TONE, STATE_TONE } from '../../app/theme';
import {
  availabilityOf,
  lacksDocks,
  lacksEbikes,
  type Availability,
  type NumberMode,
} from '../stations/availability';
import type { Bar, Ground } from './bars';

const GROUND: Record<Availability, Ground> = {
  available: 'none',
  few: 'none',
  empty: 'ring',
  full: 'none',
  outOfService: 'slashed',
  unknown: 'dashed',
};

/** La cifra que da la altura; null si no hay o no se enseña. */
function valueOf(station: StationItem, category: Availability, mode: NumberMode): number | null {
  if (category === 'unknown' || category === 'outOfService') return null;
  const { bikesAvailable, ebikesAvailable, docksAvailable } = station.state;
  return mode === 'ebikes' ? ebikesAvailable : mode === 'docks' ? docksAvailable : bikesAvailable;
}

/**
 * El estado de la red: una columna tan alta como bicis (o eléctricas, o anclajes libres) hay. Lo que
 * no tiene altura se dibuja en el suelo: un anillo si está vacía, discontinuo si no hay dato y
 * tachado si no opera. `matches` son las que cumplen los filtros; las demás quedan atenuadas.
 */
export function barsForState(
  stations: readonly StationItem[],
  mode: NumberMode,
  matches: ReadonlySet<number> | null,
): Bar[] {
  return stations.map((s) => {
    const category = availabilityOf(s.state);
    const value = valueOf(s, category, mode);
    const dim =
      (matches !== null && !matches.has(s.id)) ||
      (mode === 'ebikes' && lacksEbikes(s)) ||
      (mode === 'docks' && lacksDocks(s));
    return {
      id: s.id,
      longitude: s.longitude,
      latitude: s.latitude,
      height: value ?? 0,
      ...STATE_TONE[category],
      ground: value === 0 && GROUND[category] === 'none' ? 'ring' : GROUND[category],
      lid: category === 'full' && mode !== 'docks',
      hollow: false,
      dim,
      label: category === 'unknown' ? '?' : value === null ? '' : String(value),
    };
  });
}

/**
 * El cambio entre dos horas: una columna maciza por lo que gana y una hueca por lo que pierde. Donde
 * no se sabe alguno de los dos estados, el anillo discontinuo de «sin dato»: nunca cero.
 */
export function barsForChange(
  stations: readonly StationItem[],
  deltaById: ReadonlyMap<number, number | null>,
  matches: ReadonlySet<number> | null,
): Bar[] {
  return stations.map((s) => {
    const delta = deltaById.get(s.id) ?? null;
    const tone =
      delta === null
        ? STATE_TONE.unknown
        : delta > 0
          ? CHANGE_TONE.gain
          : delta < 0
            ? CHANGE_TONE.loss
            : CHANGE_TONE.same;
    return {
      id: s.id,
      longitude: s.longitude,
      latitude: s.latitude,
      height: Math.abs(delta ?? 0),
      ...tone,
      ground: delta === null ? 'dashed' : delta === 0 ? 'dot' : 'none',
      lid: false,
      hollow: delta !== null && delta < 0,
      dim: matches !== null && !matches.has(s.id),
      label:
        delta === null
          ? '?'
          : delta > 0
            ? `+${String(delta)}`
            : delta < 0
              ? `−${String(-delta)}`
              : '0',
    };
  });
}
