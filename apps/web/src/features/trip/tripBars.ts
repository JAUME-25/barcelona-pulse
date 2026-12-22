import { CHANGE_TONE, STATE_TONE } from '../../app/theme';
import type { Bar } from '../scene/bars';
import type { StationItem } from '../../api/client';
import { gradeOf, tally, type BikeKind, type End, type Grade, type NearbyStation } from './trip';

/** Con todos los días bien, la columna mide lo que una de estas bicis en el mapa de la ciudad. */
const FULL_HEIGHT = 26;

/** Bien, ámbar; a medias, naranja; mal, el rojo de «vacía» al salir y el morado de «llena» al llegar. */
export function toneOf(grade: Grade, end: End) {
  if (grade === 'good') return STATE_TONE.available;
  if (grade === 'fair') return STATE_TONE.few;
  if (grade === 'unknown') return STATE_TONE.unknown;
  return end === 'pickup' ? STATE_TONE.empty : STATE_TONE.full;
}

/**
 * El mapa del trayecto: en cada estación al alcance de los dos extremos, una columna tan alta como
 * días hubo bici (o sitio) a esa hora. El resto de la red, un punto.
 */
export function barsForTrip(
  network: readonly StationItem[],
  ends: readonly { end: End; stations: readonly NearbyStation[]; step: number }[],
  days: readonly number[],
  bike: BikeKind,
): Bar[] {
  const bars = new Map<number, Bar>();
  for (const { end, stations, step } of ends) {
    for (const s of stations) {
      // En un trayecto corto una estación puede estar cerca de los dos extremos: manda la salida.
      if (bars.has(s.id)) continue;
      const count = tally(s, end, days, step, bike);
      bars.set(s.id, {
        id: s.id,
        longitude: s.longitude,
        latitude: s.latitude,
        height: count.known === 0 ? 0 : (count.ok / count.known) * FULL_HEIGHT,
        ...toneOf(gradeOf(count), end),
        ground: count.known === 0 ? 'dashed' : count.ok === 0 ? 'ring' : 'none',
        lid: false,
        hollow: false,
        dim: false,
        label: count.known === 0 ? '?' : String(count.ok),
      });
    }
  }
  for (const s of network) {
    if (bars.has(s.id)) continue;
    bars.set(s.id, {
      id: s.id,
      longitude: s.longitude,
      latitude: s.latitude,
      height: 0,
      ...CHANGE_TONE.same,
      ground: 'dot',
      lid: false,
      hollow: false,
      dim: true,
      label: '',
    });
  }
  return [...bars.values()];
}
