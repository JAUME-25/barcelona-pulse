import { useEffect, useState } from 'react';
import {
  api,
  toApiError,
  type StationDetailResponse,
  type StationVersionItem,
} from '../../api/client';
import { useRemote } from './useStationData';

/**
 * Lo que el día entero no lleva: cuándo se observó, qué hay averiado y qué cambió en la estación. Se
 * pide al parar en un momento (`GET /api/stations/{id}`), no a cada paso, y se guarda en la página.
 */
const LOADED = new Map<string, StationDetailResponse>();
const VERSIONS = new Map<number, readonly StationVersionItem[]>();
const MAX = 80;
const SETTLE_MS = 250;

/** Para las pruebas: cada una empieza sin detalles guardados. */
export function forgetStationDetails(): void {
  LOADED.clear();
  VERSIONS.clear();
}

async function loadDetail(stationId: number, at: string): Promise<StationDetailResponse> {
  const key = `${String(stationId)}@${at}`;
  const known = LOADED.get(key);
  if (known !== undefined) return known;
  const { data, error, response } = await api.GET('/api/stations/{id}', {
    params: { path: { id: stationId }, query: { at } },
  });
  if (data === undefined) throw toApiError(error, response);
  LOADED.set(key, data);
  VERSIONS.set(stationId, data.versions);
  const oldest = LOADED.keys().next().value;
  if (LOADED.size > MAX && oldest !== undefined) LOADED.delete(oldest);
  return data;
}

export interface StationMoment {
  /** El detalle de ese instante exacto; null mientras se mueve el tiempo o llega. */
  exact: StationDetailResponse | null;
  /** Las versiones de la estación, que valen para cualquier momento. */
  versions: readonly StationVersionItem[] | null;
  failed: boolean;
}

/** `moving`: el tiempo corre; no se pide nada hasta que pare. */
export function useStationMoment(stationId: number, at: string, moving: boolean): StationMoment {
  const wanted = moving ? null : `${String(stationId)}@${at}`;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(wanted);
    }, SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [wanted]);
  const ready = settled !== null && settled === wanted;
  const { state } = useRemote<StationDetailResponse>(ready ? `detail:${settled}` : null, () =>
    loadDetail(stationId, at),
  );
  const exact = ready && state.status === 'ready' ? state.data : null;
  return {
    exact,
    versions: exact?.versions ?? VERSIONS.get(stationId) ?? null,
    failed: ready && state.status === 'error',
  };
}
