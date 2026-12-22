import { readParam, writeParams } from '../../shared/url';
import { clockOf, MAX_RIDE, MIN_RIDE, stepOfClock, type BikeKind } from './trip';

/** El trayecto que se pregunta: de dónde a dónde, qué días, a qué hora y en qué bici. */
export interface TripChoice {
  /** Identificador de la estación en la fuente; null, sin elegir. */
  from: string | null;
  to: string | null;
  days: 'workday' | 'dayOff';
  step: number;
  bike: BikeKind;
  /** Minutos en bici, si se han cambiado a mano; null, los estimados por la distancia. */
  ride: number | null;
}

export const TRIP_PARAMS = {
  from: 'de',
  to: 'a',
  days: 'dias',
  time: 'sale',
  bike: 'bici',
  ride: 'viaje',
} as const;

const EIGHT = 96;

/**
 * Un trayecto real de cada fuente para enseñar de qué va antes de poner el propio. El de Bicing es
 * de los que cambian mucho por andar 340 metros.
 */
const EXAMPLES: Readonly<Record<string, readonly [string, string]>> = {
  'bicing-bcn': ['539', '211'],
  demo: ['demo-001', 'demo-015'],
};

export function exampleOf(sourceId: string): TripChoice {
  const [from, to] = EXAMPLES[sourceId] ?? [null, null];
  return { from, to, days: 'workday', step: EIGHT, bike: 'any', ride: null };
}

export function isExample(choice: TripChoice, sourceId: string): boolean {
  const pair = EXAMPLES[sourceId];
  // La vuelta del ejemplo sigue siendo el ejemplo.
  return (
    pair !== undefined &&
    choice.from !== null &&
    choice.to !== null &&
    pair.includes(choice.from) &&
    pair.includes(choice.to)
  );
}

/** El reloj como va en la URL y en lo guardado: «08:00». */
const clockParam = (step: number) => clockOf(step).padStart(5, '0');

function rideFrom(text: string | null): number | null {
  if (text === null || text === '') return null;
  const minutes = Math.round(Number(text) / 5) * 5;
  return minutes >= MIN_RIDE && minutes <= MAX_RIDE ? minutes : null;
}

type Raw = Record<keyof typeof TRIP_PARAMS, string | null>;

function toRaw(c: TripChoice): Raw {
  return {
    from: c.from,
    to: c.to,
    days: c.days === 'dayOff' ? 'finde' : null,
    time: clockParam(c.step),
    bike: c.bike === 'electric' ? 'electrica' : null,
    ride: c.ride === null ? null : String(c.ride),
  };
}

function fromRaw(raw: Raw): TripChoice {
  return {
    from: raw.from === '' ? null : raw.from,
    to: raw.to === '' ? null : raw.to,
    days: raw.days === 'finde' ? 'dayOff' : 'workday',
    step: stepOfClock(raw.time) ?? EIGHT,
    bike: raw.bike === 'electrica' ? 'electric' : 'any',
    ride: rideFrom(raw.ride),
  };
}

// --- En la URL ---------------------------------------------------------------------------------------

/** El trayecto del enlace, si trae alguna de las dos estaciones. */
export function choiceFromUrl(): TripChoice | null {
  const raw = Object.fromEntries(
    Object.entries(TRIP_PARAMS).map(([key, name]) => [key, readParam(name)]),
  ) as Raw;
  return raw.from === null && raw.to === null ? null : fromRaw(raw);
}

/** null deja la dirección limpia. */
export function choiceToUrl(choice: TripChoice | null): void {
  const raw = choice === null ? null : toRaw(choice);
  writeParams(
    Object.fromEntries(
      Object.entries(TRIP_PARAMS).map(([key, name]) => [name, raw?.[key as keyof Raw] ?? null]),
    ),
  );
}

// --- En el navegador ---------------------------------------------------------------------------------

const STORAGE_KEY = 'bp.trip';

/** El último trayecto propio, guardado solo en este navegador. */
export function storedChoice(sourceId: string): TripChoice | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const saved = value as Partial<Raw> & { source?: unknown };
    if (saved.source !== sourceId) return null;
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    const choice = fromRaw({
      from: text(saved.from),
      to: text(saved.to),
      days: text(saved.days),
      time: text(saved.time),
      bike: text(saved.bike),
      ride: text(saved.ride),
    });
    return choice.from === null || choice.to === null ? null : choice;
  } catch {
    return null;
  }
}

export function storeChoice(sourceId: string, choice: TripChoice | null): void {
  try {
    if (choice === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify({ source: sourceId, ...toRaw(choice) }));
  } catch {
    // Sin almacenamiento, el trayecto vive en la URL.
  }
}
