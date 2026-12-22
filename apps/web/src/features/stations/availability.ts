import type { StationItem, StationState } from '../../api/client';
import { t } from '../../i18n';
import { distanceMeters } from './distance';
import { stationName } from './names';
import { rankStations } from './search';

/**
 * Categoría que se dibuja en el mapa y en la lista. Es presentación: la decide el
 * cliente a partir del estado que da la API, que ya trae «unknown» si el dato no vale.
 */
export type Availability = 'available' | 'few' | 'empty' | 'full' | 'outOfService' | 'unknown';

export const FEW_BIKES_MAX = 3;

/** Orden de la leyenda y de los filtros. */
export const AVAILABILITY_ORDER: readonly Availability[] = [
  'available',
  'few',
  'empty',
  'full',
  'outOfService',
  'unknown',
];

/** «Con bicis», «Sin dato reciente»… en el idioma de la interfaz. */
export function availabilityLabel(category: Availability): string {
  return t().availability.label[category];
}

/** «4 o más», «no es cero»… */
export function availabilityHint(category: Availability): string {
  return t().availability.hint(category, FEW_BIKES_MAX);
}

/**
 * Precedencia: sin dato fiable → desconocido; estación no operativa → fuera de servicio
 * (aunque sus recuentos sean cero, cerrada no es vacía); después, bicis y anclajes.
 * La línea temporal de la API cuenta vacías y llenas con la misma regla
 * (apps/api/Features/History/TimelineQuery.cs): si cambia aquí, cambia allí.
 */
export function availabilityOf(state: StationState): Availability {
  if (state.freshness !== 'current' || state.status === 'unknown') return 'unknown';
  if (state.status !== 'in_service') return 'outOfService';
  // En servicio pero sin prestar ni admitir devoluciones: en la práctica no opera.
  if (state.isRenting === false && state.isReturning === false) return 'outOfService';
  if (state.bikesAvailable === null) return 'unknown';
  if (state.bikesAvailable === 0) return 'empty';
  if (state.docksAvailable === 0) return 'full';
  if (state.bikesAvailable <= FEW_BIKES_MAX) return 'few';
  return 'available';
}

export function statusLabel(status: StationState['status']): string {
  return t().availability.status[status];
}

/** Explicación de una marca de calidad; si no se conoce, la marca tal cual. */
export function qualityFlagLabel(flag: string): string {
  return t().availability.quality[flag] ?? flag;
}

export function countByAvailability(
  stations: readonly StationItem[],
): Record<Availability, number> {
  const counts: Record<Availability, number> = {
    available: 0,
    few: 0,
    empty: 0,
    full: 0,
    outOfService: 0,
    unknown: 0,
  };
  for (const s of stations) counts[availabilityOf(s.state)]++;
  return counts;
}

/** Comparación de nombres en español: «Pl. d'Espanya» junto a «Pl. de…», acentos sin peso. */
const collator = new Intl.Collator('es', { sensitivity: 'base', ignorePunctuation: true });

/**
 * Las estaciones que se ven en la lista y en el mapa: las de las categorías activas, las que
 * casan con la búsqueda y, si se ha elegido uno, las del distrito (`''` son las que no tienen).
 * Primero las que mejor casan (el número más próximo, la calle, el barrio) y, a igual acierto, por nombre.
 */
export function filterStations(
  stations: readonly StationItem[],
  query: string,
  visible: ReadonlySet<Availability>,
  district: string | null = null,
): StationItem[] {
  const shown = stations
    .filter((s) => visible.has(availabilityOf(s.state)))
    .filter((s) => district === null || (s.district ?? '') === district);
  return rankStations(shown, query)
    .map(({ station, rank }) => ({ station, rank, name: stationName(station) }))
    .sort((a, b) => a.rank - b.rank || collator.compare(a.name, b.name))
    .map(({ station }) => station);
}

/**
 * Operativa, con dato y sin ninguna eléctrica publicada: la que se atenúa en el mapa cuando el
 * número es el de eléctricas. Sin desglose (null) no se sabe, y no se atenúa.
 */
export function lacksEbikes(station: StationItem): boolean {
  const category = availabilityOf(station.state);
  if (category === 'unknown' || category === 'outOfService') return false;
  return station.state.ebikesAvailable === 0;
}

/**
 * Operativa, con dato y sin ningún anclaje libre: la que se atenúa en el mapa cuando el número
 * es el de anclajes. Sin la cifra (null) no se sabe, y no se atenúa.
 */
export function lacksDocks(station: StationItem): boolean {
  const category = availabilityOf(station.state);
  if (category === 'unknown' || category === 'outOfService') return false;
  return station.state.docksAvailable === 0;
}

/** Qué número llevan los marcadores y la primera cifra de la lista: bicis, eléctricas o anclajes libres. */
export type NumberMode = 'bikes' | 'ebikes' | 'docks';

/**
 * Qué se busca. Cada opción deja a la vista solo las estaciones que sirven y pone como altura la
 * cifra que importa; las categorías no cambian.
 */
export type Goal = 'all' | 'bike' | 'ebike' | 'park';
export const GOALS: readonly Goal[] = ['all', 'bike', 'ebike', 'park'];
export const GOAL_VIEW: Record<
  Goal,
  { visible: ReadonlySet<Availability>; numberMode: NumberMode }
> = {
  all: { visible: new Set(AVAILABILITY_ORDER), numberMode: 'bikes' },
  // Una bici: las que tienen alguna, también las llenas. Fuera las vacías, las que no operan y
  // las que no tienen dato.
  bike: { visible: new Set<Availability>(['available', 'few', 'full']), numberMode: 'bikes' },
  ebike: { visible: new Set<Availability>(['available', 'few', 'full']), numberMode: 'ebikes' },
  // Aparcar: las que tienen anclajes libres, también las vacías; la altura, los anclajes.
  park: { visible: new Set<Availability>(['available', 'few', 'empty']), numberMode: 'docks' },
};

/** Lo que coincide exactamente con lo que se ve y con la altura elegida; null si nada. */
export function activeGoal(
  visible: ReadonlySet<Availability>,
  numberMode: NumberMode,
): Goal | null {
  return (
    GOALS.find((goal) => {
      const view = GOAL_VIEW[goal];
      return (
        view.numberMode === numberMode &&
        view.visible.size === visible.size &&
        [...view.visible].every((category) => visible.has(category))
      );
    }) ?? null
  );
}

/**
 * Orden de la lista: por nombre; de más a menos, por bicis, anclajes libres o eléctricas; o de
 * más cerca a más lejos de donde está la persona («distance», solo cuando se sabe dónde está).
 */
export type ListOrder = 'name' | 'bikes' | 'docks' | 'ebikes' | 'distance';
export const LIST_ORDERS: readonly ListOrder[] = ['name', 'bikes', 'docks', 'ebikes'];

export interface Point {
  longitude: number;
  latitude: number;
}

/** La cifra por la que se ordena; null si no se enseña (sin dato o fuera de servicio). */
function orderValue(station: StationItem, order: ListOrder): number | null {
  const category = availabilityOf(station.state);
  if (category === 'unknown' || category === 'outOfService') return null;
  switch (order) {
    case 'bikes':
      return station.state.bikesAvailable;
    case 'docks':
      return station.state.docksAvailable;
    case 'ebikes':
      return station.state.ebikesAvailable;
    case 'name':
    case 'distance':
      return null;
  }
}

/**
 * Ordena una lista que ya viene por nombre. Por cifras va de más a menos; las estaciones sin la
 * cifra (sin dato, fuera de servicio o una fuente que no la publica) quedan al final, y a igual
 * cifra se conserva el orden por nombre.
 */
export function sortStations(
  stations: readonly StationItem[],
  order: ListOrder,
  from: Point | null = null,
): StationItem[] {
  if (order === 'name' || (order === 'distance' && from === null)) return [...stations];
  if (order === 'distance' && from !== null) {
    // De más cerca a más lejos, en metros (EPSG:25831), sin dejar fuera a las que no tienen dato.
    return stations
      .map((s) => ({ s, d: distanceMeters(from, s) }))
      .sort((a, b) => a.d - b.d)
      .map(({ s }) => s);
  }
  return stations
    .map((s) => ({ s, value: orderValue(s, order) }))
    .sort((a, b) => {
      if (a.value === null) return b.value === null ? 0 : 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    })
    .map(({ s }) => s);
}
