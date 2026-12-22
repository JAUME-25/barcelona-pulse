import type { ExpressionSpecification } from 'maplibre-gl';
import type { SunPosition } from './sun';

/**
 * La luz del día en un solo número, de 0 a 8: noche, alba, salida del sol, primera hora, día,
 * última hora, puesta, crepúsculo y noche otra vez. El mapa interpola sus colores con él (estado
 * global `light` de MapLibre), y las columnas y la interfaz usan la misma tabla: todo cambia a la vez.
 */
export const LIGHT_STOPS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

/** Alturas del sol (grados) que corresponden a los pasos 0 a 4; por la tarde, en espejo. */
const ALTITUDES = [-13, -6.5, -0.5, 8, 22] as const;

export function lightOf(sun: Pick<SunPosition, 'altitude' | 'rising'>): number {
  let l: number = 4;
  for (let i = 0; i < ALTITUDES.length; i++) {
    const at = ALTITUDES[i] ?? 0;
    if (sun.altitude > at) continue;
    const below = ALTITUDES[i - 1];
    l = below === undefined ? 0 : i - 1 + (sun.altitude - below) / (at - below);
    break;
  }
  return sun.rising ? l : 8 - l;
}

/** Bajo esta luz la interfaz va en oscuro: el suelo del mapa deja de ser claro. */
const NIGHT_BELOW = 1.45;

export type Scheme = 'day' | 'night';

export const schemeOf = (light: number): Scheme =>
  light < NIGHT_BELOW || light > 8 - NIGHT_BELOW ? 'night' : 'day';

/** Un color para cada paso de la luz. */
type Ramp = readonly [string, string, string, string, string, string, string, string, string];

const ramp = (
  night: string,
  dawn: string,
  sunrise: string,
  morning: string,
  day: string,
  evening: string,
  sunset: string,
  dusk: string,
): Ramp => [night, dawn, sunrise, morning, day, evening, sunset, dusk, night];

/**
 * La maqueta: yeso blanco que toma el color de la luz, mar azul y verde de los parques. De noche se
 * encienden las avenidas.
 */
export const MODEL = {
  land: ramp(
    '#0f1c40',
    '#3a4a80',
    '#ecd6d6',
    '#f3ebe4',
    '#edf1f6',
    '#f7ecdc',
    '#f6d9c6',
    '#4a4884',
  ),
  sea: ramp('#070f28', '#1a2c74', '#8a94d2', '#5a8be0', '#3a74dc', '#3f74d4', '#5a68bf', '#222d70'),
  park: ramp(
    '#10303a',
    '#2a5564',
    '#bacbb2',
    '#c6dfb8',
    '#c3e2b1',
    '#cfdcab',
    '#c8bd99',
    '#3c5778',
  ),
  wood: ramp(
    '#0c2532',
    '#24485d',
    '#a8bca9',
    '#afd0a6',
    '#acd49e',
    '#b8cb95',
    '#b0a88a',
    '#33496c',
  ),
  minor: ramp(
    '#1f3060',
    '#4e6096',
    '#dac0c4',
    '#e1d9d3',
    '#d9e1ea',
    '#ead9c3',
    '#e6bda6',
    '#605c9c',
  ),
  major: ramp(
    '#7d6440',
    '#a88a62',
    '#cfadb3',
    '#d5cac2',
    '#c5d0dd',
    '#dfc8aa',
    '#dba98f',
    '#c09866',
  ),
  rail: ramp(
    '#1a2954',
    '#3d4f86',
    '#cdb0b8',
    '#d8cfca',
    '#cfd8e3',
    '#dfc9ae',
    '#d5a089',
    '#4d4a8a',
  ),
  building: ramp(
    '#203266',
    '#465790',
    '#f3dee0',
    '#fdf6f3',
    '#f3f7ff',
    '#fdf3e4',
    '#fbdccb',
    '#57559a',
  ),
  bikeLane: ramp(
    '#3f8f77',
    '#4f9f86',
    '#4f9a76',
    '#3f9e68',
    '#2f9e5f',
    '#4f9a55',
    '#5f8f62',
    '#4f9384',
  ),
  cloud: ramp(
    '#0a1430',
    '#24346c',
    '#f0dadb',
    '#f7f0ea',
    '#f7f9fc',
    '#faf0e2',
    '#f6d2bc',
    '#302f68',
  ),
  relief: ramp(
    '#050c22',
    '#1c2a5c',
    '#a07f92',
    '#a99a9a',
    '#93a5bd',
    '#b0906c',
    '#a8705f',
    '#242560',
  ),
  reliefLit: ramp(
    '#22346e',
    '#5b6ca8',
    '#fbeae6',
    '#ffffff',
    '#ffffff',
    '#fffaf0',
    '#ffe3cf',
    '#6a66ab',
  ),
} as const satisfies Record<string, Ramp>;

/** Las letras cambian de golpe: a medio camino entre claro y oscuro no se leerían. */
export const INK = { night: '#dfe7ff', day: '#0b1a3a' } as const;
export const SOFT_INK = { night: '#a9b8e4', day: '#45557c' } as const;
export const HALO = { night: '#0d1836', day: '#ffffff' } as const;

const LIGHT: ExpressionSpecification = ['global-state', 'light'];

/** El color de una rampa, interpolado con la luz por MapLibre. */
export function lit(colors: Ramp): ExpressionSpecification {
  return [
    'interpolate-lab',
    ['linear'],
    LIGHT,
    ...LIGHT_STOPS.flatMap((stop, i) => [stop, colors[i]]),
  ] as unknown as ExpressionSpecification;
}

/** Un valor u otro según la interfaz esté en claro o en oscuro. */
export function bySchemeExpression(pair: { night: string; day: string }): ExpressionSpecification {
  return ['step', LIGHT, pair.night, NIGHT_BELOW, pair.day, 8 - NIGHT_BELOW, pair.night];
}

/** Un valor de una tabla de nueve pasos para una luz, lineal entre pasos. */
export function numberAt(values: readonly number[], light: number): number {
  const l = Math.min(Math.max(light, 0), 8);
  const i = Math.min(Math.floor(l), 7);
  const a = values[i] ?? 0;
  return a + ((values[i + 1] ?? a) - a) * (l - i);
}

/** Cuánto de noche es, de 0 (día) a 1: enciende las columnas y sus halos. */
export function nightness(light: number): number {
  const l = Math.min(light, 8 - light);
  return Math.min(Math.max((2.2 - l) / 1.7, 0), 1);
}

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** El color de una rampa para una luz: lineal entre pasos, para lo que no pinta MapLibre. */
export function colorAt(colors: Ramp, light: number): Rgb {
  const l = Math.min(Math.max(light, 0), 8);
  const i = Math.min(Math.floor(l), 7);
  const a = hexToRgb(colors[i] ?? colors[0]);
  const b = hexToRgb(colors[i + 1] ?? colors[0]);
  const f = l - i;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** El cielo de la franja del día: de arriba abajo, dos colores por paso de luz. */
export const SKY = {
  top: ramp('#0a1430', '#20306e', '#7f8fd0', '#8dbcf0', '#6fb0f5', '#7faee6', '#6a6bb8', '#2a2a66'),
  low: ramp('#152350', '#6d6fae', '#f4b9a6', '#f3e0c4', '#cfe6fb', '#f8d9a4', '#f58a5b', '#8a5a94'),
} as const satisfies Record<string, Ramp>;

export const toCss = ([r, g, b]: Rgb): string =>
  `rgb(${String(Math.round(r * 255))} ${String(Math.round(g * 255))} ${String(Math.round(b * 255))})`;
