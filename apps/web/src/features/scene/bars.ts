/**
 * Lo que se dibuja en el lugar de una estación, sin saber qué significa: lo decide cada vista
 * (`barsForState`, `barsForChange`…) y lo pinta `ColumnsLayer`.
 */

/** El dibujo del suelo, para lo que no tiene altura: ninguna forma depende solo del color. */
export type Ground = 'none' | 'ring' | 'dashed' | 'slashed' | 'dot';

export interface Bar {
  id: number;
  longitude: number;
  latitude: number;
  /** Altura, en bicis. Cero: solo el suelo. */
  height: number;
  /** Color de día y de noche (hexadecimal). */
  day: string;
  night: string;
  ground: Ground;
  /** Tapa ancha encima: la estación está llena. */
  lid: boolean;
  /** Solo las aristas, sin relleno: pierde bicis. */
  hollow: boolean;
  /** Atenuada: sigue ahí, pero no es lo que se busca. */
  dim: boolean;
  /** Lo que se escribe encima a escala de calle. */
  label: string;
}

const GROUND_INDEX: Record<Ground, number> = { none: 0, ring: 1, dashed: 2, slashed: 3, dot: 4 };

export const groundIndex = (ground: Ground): number => GROUND_INDEX[ground];

/** Interpolación lineal por tramos, como las expresiones de zoom de MapLibre. */
export function byZoom(stops: readonly (readonly [number, number])[], zoom: number): number {
  const first = stops[0];
  const last = stops.at(-1);
  if (first === undefined || last === undefined) return 0;
  if (zoom <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1];
    const b = stops[i];
    if (a !== undefined && b !== undefined && zoom <= b[0]) {
      return a[1] + ((zoom - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
  }
  return last[1];
}

/** Radio de la columna en píxeles: fina a escala de ciudad, con sitio para el número en la calle. */
const RADIUS_PX = [
  [10.5, 2.4],
  [12, 4],
  [13, 6],
  [14, 9.5],
  [15, 12.5],
  [16, 16],
  [18, 22],
] as const;

/** Píxeles de altura por bici. */
const UNIT_PX = [
  [10.5, 0.7],
  [12, 1.6],
  [13, 1.95],
  [14, 2.3],
  [16, 2.8],
  [18, 3.4],
] as const;

export const radiusPx = (zoom: number): number => byZoom(RADIUS_PX, zoom);
export const unitPx = (zoom: number): number => byZoom(UNIT_PX, zoom);

/**
 * Desde qué zoom llevan número, y cómo aparece. El tramo es corto a propósito: la vista de entrada
 * depende del tamaño de la ventana, y si cae a medias las cifras se quedan en un fantasma ilegible.
 */
export const labelOpacity = (zoom: number): number => Math.min(Math.max((zoom - 13.6) / 0.1, 0), 1);
