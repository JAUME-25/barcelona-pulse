import type { Availability } from '../features/stations/availability';

/**
 * «Maqueta»: Barcelona como la maqueta blanca de un arquitecto bajo el sol de cada hora, con las
 * estaciones como columnas de colores primarios. Decisiones en docs/design.md; la luz del mapa, en
 * `features/scene/light.ts`. Los mismos nombres de color, con sus pasos de día y de noche, están en
 * `styles/tokens.css` para la interfaz.
 */
export type Tone = { day: string; night: string };

export const STATE_TONE: Record<Availability, Tone> = {
  available: { day: '#ffb400', night: '#ffd04d' },
  few: { day: '#f0600e', night: '#ff7f2b' },
  empty: { day: '#c4103c', night: '#f4366f' },
  full: { day: '#6d3be8', night: '#9f86ff' },
  outOfService: { day: '#6b7890', night: '#7f8db0' },
  unknown: { day: '#8694ad', night: '#8c9ac2' },
};

/** Ganar y perder bicis: los colores de «llena» y «sin bicis», que es hacia donde van. */
export const CHANGE_TONE = {
  gain: STATE_TONE.full,
  loss: STATE_TONE.empty,
  same: { day: '#5c6b8a', night: '#a3b1d8' },
} as const satisfies Record<string, Tone>;

/** Cian: solo cobertura y escenarios. Ningún estado lo usa. */
export const COVERAGE_TONE = {
  area: { day: '#0f8fa3', night: '#26a9b8' },
  gain: { day: '#00b8cc', night: '#7fe3ea' },
  line: { day: '#0b6f80', night: '#7fe3ea' },
} as const satisfies Record<string, Tone>;
