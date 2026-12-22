import { api, toApiError, type RhythmResponse } from '../../api/client';
import { useRemote } from '../stations/useStationData';

const LOADED = new Map<string, Promise<RhythmResponse>>();

/** Para las pruebas. */
export function forgetRhythm(): void {
  LOADED.clear();
}

async function load(sourceId: string): Promise<RhythmResponse> {
  const { data, error, response } = await api.GET('/api/sources/{id}/rhythm', {
    params: { path: { id: sourceId } },
  });
  if (data === undefined) throw toApiError(error, response);
  return data;
}

/** Una vez por página: no cambia hasta la siguiente ingesta. */
export function useRhythm(sourceId: string | null) {
  return useRemote<RhythmResponse>(sourceId === null ? null : `rhythm:${sourceId}`, () => {
    const id = sourceId ?? '';
    let pending = LOADED.get(id);
    if (pending === undefined) {
      pending = load(id);
      pending.catch(() => LOADED.delete(id));
      LOADED.set(id, pending);
    }
    return pending;
  });
}
