import type { TimelinePoint } from '../../api/client';

/** Cobertura de un paso: todas (o casi) las estaciones con dato, solo parte o ninguna. */
export type Coverage = 'complete' | 'partial' | 'none';

/** Por debajo de esta proporción de estaciones con dato, el paso se marca como incompleto. */
export const COMPLETE_SHARE = 0.95;

export function coverageOf(p: TimelinePoint): Coverage {
  if (p.stationsWithData === 0 || p.stationsKnown === 0) return 'none';
  return p.stationsWithData >= COMPLETE_SHARE * p.stationsKnown ? 'complete' : 'partial';
}
