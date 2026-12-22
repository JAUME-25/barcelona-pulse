import { api, toApiError, type StationPatternResponse } from '../../api/client';
import { useRemote, type Remote } from './useStationData';

/**
 * Patrones ya pedidos en esta página, y los que están llegando: al reproducir, el detalle se
 * vuelve a montar al llegar otro día y no hace falta pedirlo otra vez (la API admite 120
 * peticiones por minuto). La petición no se cancela al desmontarse: si no, cada montaje la
 * empezaba de nuevo.
 */
const LOADED = new Map<number, StationPatternResponse>();
const PENDING = new Map<number, Promise<StationPatternResponse>>();

/** Para las pruebas. */
export function forgetPatterns(): void {
  LOADED.clear();
  PENDING.clear();
}

function loadPattern(stationId: number): Promise<StationPatternResponse> {
  const pending = PENDING.get(stationId);
  if (pending !== undefined) return pending;
  const request = (async () => {
    const { data, error, response } = await api.GET('/api/stations/{id}/pattern', {
      params: { path: { id: stationId } },
    });
    if (data === undefined) throw toApiError(error, response);
    LOADED.set(stationId, data);
    return data;
  })().finally(() => {
    PENDING.delete(stationId);
  });
  PENDING.set(stationId, request);
  return request;
}

export function usePattern(stationId: number): {
  state: Remote<StationPatternResponse>;
  retry: () => void;
} {
  const cached = LOADED.get(stationId);
  const remote = useRemote<StationPatternResponse>(
    cached === undefined ? `pattern:${String(stationId)}` : null,
    () => loadPattern(stationId),
  );
  return cached === undefined
    ? remote
    : { state: { status: 'ready', data: cached }, retry: remote.retry };
}
