import type { StationItem } from '../../api/client';
import { COVERAGE_TONE } from '../../app/theme';
import type { Bar } from '../scene/bars';
import type { Scenario } from './scenario';

/** Lo que se está arrastrando y dónde va. */
export interface DragPreview {
  target: ScenarioTarget;
  longitude: number;
  latitude: number;
}

export type ScenarioTarget = { kind: 'added'; id: string } | { kind: 'station'; id: number };

/** La red real, sin estado: aquí solo importa el sitio. */
const NETWORK_TONE = { day: '#3f4f76', night: '#b9c6ea' };
const REAL_HEIGHT = 3;
const ADDED_HEIGHT = 18;
/** Los huecos de las movidas llevan un identificador que no puede ser de nadie. */
const GHOST_BASE = -1_000_000;

const addedNumber = (id: string) => Number(id.replace(/^h/, ''));

/** A qué corresponde una columna pulsada en el mapa. */
export function targetOf(barId: number | null): ScenarioTarget | null {
  if (barId === null || barId <= GHOST_BASE) return null;
  return barId < 0 ? { kind: 'added', id: `h${String(-barId)}` } : { kind: 'station', id: barId };
}

const flat = { lid: false, hollow: false, dim: false, label: '' } as const;

/**
 * El escenario como columnas: las reales, bajas y grises; las hipotéticas, altas, en cian y con
 * tapa; el hueco de una quitada, tachado, y el de una movida, en discontinuo.
 */
export function barsForScenario(
  stations: readonly StationItem[],
  scenario: Scenario,
  drag: DragPreview | null,
): Bar[] {
  const removed = new Set(scenario.removed);
  const moved = new Map(scenario.moved.map((m) => [m.station, m] as const));
  const bars: Bar[] = [];
  for (const s of stations) {
    const place = { longitude: s.longitude, latitude: s.latitude };
    if (removed.has(s.id)) {
      bars.push({
        id: s.id,
        ...place,
        height: 0,
        ...COVERAGE_TONE.line,
        ground: 'slashed',
        ...flat,
      });
      continue;
    }
    const to = drag?.target.kind === 'station' && drag.target.id === s.id ? drag : moved.get(s.id);
    if (to === undefined) {
      bars.push({
        id: s.id,
        ...place,
        height: REAL_HEIGHT,
        ...NETWORK_TONE,
        ground: 'none',
        ...flat,
      });
      continue;
    }
    bars.push({
      id: s.id,
      longitude: to.longitude,
      latitude: to.latitude,
      height: ADDED_HEIGHT * 0.6,
      ...COVERAGE_TONE.gain,
      ground: 'none',
      ...flat,
    });
    bars.push({
      id: GHOST_BASE - s.id,
      ...place,
      height: 0,
      ...COVERAGE_TONE.line,
      ground: 'dashed',
      ...flat,
    });
  }
  for (const h of scenario.added) {
    const at = drag?.target.kind === 'added' && drag.target.id === h.id ? drag : h;
    bars.push({
      id: -addedNumber(h.id),
      longitude: at.longitude,
      latitude: at.latitude,
      height: ADDED_HEIGHT,
      ...COVERAGE_TONE.gain,
      ground: 'none',
      ...flat,
      lid: true,
      label: String(addedNumber(h.id)),
    });
  }
  return bars;
}
