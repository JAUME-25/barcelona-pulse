import {
  api,
  ApiError,
  toApiError,
  type NearbyResponse,
  type SourceSummary,
  type StationItem,
} from '../../api/client';
import { useRemote, type Remote } from '../stations/useStationData';

const LOADED = new Map<string, Promise<unknown>>();

/** Para las pruebas. */
export function forgetTrips(): void {
  LOADED.clear();
}

/** Una vez por página; si falla, la siguiente vez se vuelve a pedir. */
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const known = LOADED.get(key) as Promise<T> | undefined;
  if (known !== undefined) return known;
  const pending = load();
  pending.catch(() => LOADED.delete(key));
  LOADED.set(key, pending);
  return pending;
}

async function loadNearby(
  sourceId: string,
  stationId: string,
  days: 'workday' | 'dayOff',
): Promise<NearbyResponse> {
  const { data, error, response } = await api.GET('/api/sources/{id}/stations/{stationId}/nearby', {
    params: {
      path: { id: sourceId, stationId },
      query: { days: days === 'dayOff' ? 'day_off' : 'workday' },
    },
  });
  if (data === undefined) throw toApiError(error, response);
  return data;
}

/** Qué pasó cada día en una estación y en las de alrededor. */
export function useNearby(
  sourceId: string | null,
  stationId: string | null,
  days: 'workday' | 'dayOff',
) {
  const key =
    sourceId === null || stationId === null ? null : `nearby:${sourceId}:${stationId}:${days}`;
  return useRemote<NearbyResponse>(key, () =>
    once(key ?? '', () => loadNearby(sourceId ?? '', stationId ?? '', days)),
  );
}

export const isMissing = (state: Remote<unknown>): boolean =>
  state.status === 'error' && state.error instanceof ApiError && state.error.status === 404;

/** Todas las estaciones de la fuente al final de sus datos: para buscarlas y para el mapa. */
export function useAllStations(source: SourceSummary | undefined): Remote<StationItem[]> {
  const at = source?.period?.to;
  const id = source?.id;
  const key = id === undefined || at === undefined ? null : `stations:${id}:${at}`;
  return useRemote<StationItem[]>(key, () =>
    once(key ?? '', async () => {
      const { data, error, response } = await api.GET('/api/stations', {
        params: { query: { source: id ?? '', at: at ?? '' } },
      });
      if (data === undefined) throw toApiError(error, response);
      return data.stations;
    }),
  ).state;
}
