import { useEffect, useState } from 'react';
import { api, toApiError, type DaysResponse } from '../../api/client';
import { useRemote, type Remote } from '../stations/useStationData';
import { decodeDay, type Day } from './day';

/** Días ya descodificados de esta página: ir y volver entre dos no los pide otra vez. */
const LOADED = new Map<string, Day>();
const PENDING = new Map<string, Promise<Day>>();
const MAX_DAYS = 6;

/** Para las pruebas: cada una empieza sin días guardados. */
export function forgetDays(): void {
  LOADED.clear();
  PENDING.clear();
}

function loadDay(sourceId: string, day: string): Promise<Day> {
  const key = `${sourceId}:${day}`;
  const known = LOADED.get(key);
  if (known !== undefined) return Promise.resolve(known);
  let pending = PENDING.get(key);
  if (pending === undefined) {
    pending = (async () => {
      const { data, error, response } = await api.GET('/api/sources/{id}/days/{day}', {
        params: { path: { id: sourceId, day } },
      });
      if (data === undefined) throw toApiError(error, response);
      const decoded = decodeDay(data);
      // Un día en marcha cambia: no se guarda.
      if (decoded.elapsed === decoded.steps) {
        LOADED.set(key, decoded);
        const oldest = LOADED.keys().next().value;
        if (LOADED.size > MAX_DAYS && oldest !== undefined) LOADED.delete(oldest);
      }
      return decoded;
    })().finally(() => {
      PENDING.delete(key);
    });
    PENDING.set(key, pending);
  }
  return pending;
}

/**
 * El día pedido. Mientras llega, `shown` sigue siendo el anterior de la misma fuente: la escena no
 * se vacía al cambiar de día. `next` se adelanta en segundo plano cuando el pedido ya está.
 */
export function useDay(sourceId: string | null, day: string | null, next: string | null) {
  const key = sourceId === null || day === null ? null : `${sourceId}:${day}`;
  const { state, retry } = useRemote<Day>(key, () => loadDay(sourceId ?? '', day ?? ''));
  // El último día bueno, solo para no vaciar la escena.
  const [last, setLast] = useState<Day | null>(null);
  if (state.status === 'ready' && state.data !== last) setLast(state.data);
  const shown = state.status === 'ready' ? state.data : last?.source.id === sourceId ? last : null;
  useEffect(() => {
    if (state.status !== 'ready' || sourceId === null || next === null) return;
    const timer = window.setTimeout(() => {
      loadDay(sourceId, next).catch(() => {
        // Era un adelanto: si falla, se pedirá cuando haga falta.
      });
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state, sourceId, next]);
  return { state, shown, retry };
}

/** Los días importados con sus totales por hora, para el calendario. */
export function useDays(sourceId: string | null): Remote<DaysResponse> {
  return useRemote<DaysResponse>(sourceId === null ? null : `days:${sourceId}`, async (signal) => {
    const { data, error, response } = await api.GET('/api/sources/{id}/days', {
      params: { path: { id: sourceId ?? '' } },
      signal,
    });
    if (data === undefined) throw toApiError(error, response);
    return data;
  }).state;
}
