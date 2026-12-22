import { useCallback, useEffect, useRef, useState } from 'react';
import { FROM_PARAM } from '../features/balance/balance';
import type { NetworkView } from '../features/network/NetworkPanel';
import type { DayKind } from '../features/rhythm/rhythm';
import {
  DISTRICT_PARAM,
  HIDE_PARAM,
  hiddenParam,
  LIST_PARAM,
  listFollowsMapFromParam,
  listFollowsMapParam,
  NUMBER_PARAM,
  numberModeFromParam,
  numberModeParam,
  ORDER_PARAM,
  orderFromParam,
  orderParam,
  SEARCH_PARAM,
  searchParam,
  visibleFromParam,
} from '../features/stations/viewParams';
import { historyPushed, pushParams, readParam, syncParam, writeParam } from '../shared/url';

/** Las cuatro lentes sobre la misma maqueta. */
export type Lens = 'state' | 'change' | 'rhythm' | 'coverage';
export const LENSES: readonly Lens[] = ['state', 'change', 'rhythm', 'coverage'];

const LENS_PARAM = 'modo';
const STATION_PARAM = 'estacion';
const VIEW_PARAM = 'vista';
const VIEW_ABOUT = 'limites';
const KIND_PARAM = 'dias';

/** «Estado» también se dice: sin `modo`, la dirección es la de la portada (`Root.tsx`). */
const LENS_IN_URL: Record<Lens, string> = {
  state: 'estado',
  change: 'balance',
  rhythm: 'ritmos',
  coverage: 'experimentar',
};

/** «modo=reproducir» era una pantalla aparte: ahora se reproduce en cualquiera. */
function lensFromUrl(): Lens {
  const value = readParam(LENS_PARAM);
  return LENSES.find((l) => LENS_IN_URL[l] === value) ?? 'state';
}

const readNetwork = (): NetworkView => ({
  query: readParam(SEARCH_PARAM) ?? '',
  visible: visibleFromParam(readParam(HIDE_PARAM)),
  district: readParam(DISTRICT_PARAM),
  order: orderFromParam(readParam(ORDER_PARAM)),
  numberMode: numberModeFromParam(readParam(NUMBER_PARAM)),
  followMap: listFollowsMapFromParam(readParam(LIST_PARAM)),
});

const readKind = (): DayKind => (readParam(KIND_PARAM) === 'finde' ? 'weekend' : 'weekday');

/**
 * Qué se mira y cómo, a la vez en memoria y en la URL. Cambiar de lente, abrir una estación o la
 * ficha «Qué muestra y qué no» añade una entrada al historial, para que Atrás los deshaga; los
 * ajustes (filtros, orden, búsqueda) cambian la entrada actual.
 */
export function useView(onRestore: () => void) {
  const [lens, setLensState] = useState<Lens>(lensFromUrl);
  const [stationKey, setStationKey] = useState<string | null>(() => readParam(STATION_PARAM));
  const [about, setAbout] = useState(() => readParam(VIEW_PARAM) === VIEW_ABOUT);
  const [network, setNetwork] = useState<NetworkView>(readNetwork);
  const [from, setFromState] = useState<string | null>(() => readParam(FROM_PARAM));
  const [kind, setKindState] = useState<DayKind>(readKind);

  const restore = useRef(onRestore);
  useEffect(() => {
    restore.current = onRestore;
  });

  const setLens = useCallback((next: Lens) => {
    setLensState(next);
    pushParams({ [LENS_PARAM]: LENS_IN_URL[next] }, 'lens');
  }, []);

  const openStation = useCallback(
    (key: string) => {
      setStationKey(key);
      if (stationKey === null) pushParams({ [STATION_PARAM]: key }, 'station');
      else writeParam(STATION_PARAM, key);
    },
    [stationKey],
  );
  // Si abrirla añadió una entrada, cerrarla es volver atrás; si venía en el enlace, se quita.
  const closeStation = useCallback(() => {
    if (historyPushed('station')) {
      window.history.back();
      return;
    }
    setStationKey(null);
    writeParam(STATION_PARAM, null);
  }, []);

  const openAbout = useCallback(() => {
    setAbout(true);
    pushParams({ [VIEW_PARAM]: VIEW_ABOUT }, 'about');
  }, []);
  /** `inPlace`: lo que sigue (un día, una estación) usa esta misma entrada del historial. */
  const closeAbout = useCallback((inPlace = false) => {
    if (!inPlace && historyPushed('about')) {
      window.history.back();
      return;
    }
    setAbout(false);
    writeParam(VIEW_PARAM, null);
  }, []);

  const patchNetwork = useCallback((patch: Partial<NetworkView>) => {
    setNetwork((v) => ({ ...v, ...patch }));
  }, []);
  const setFrom = useCallback((clock: string | null) => {
    setFromState(clock);
  }, []);
  const setKind = useCallback((next: DayKind) => {
    setKindState(next);
    writeParam(KIND_PARAM, next === 'weekend' ? 'finde' : null);
  }, []);

  const { query, visible, district, order, numberMode, followMap } = network;
  useEffect(() => {
    syncParam(HIDE_PARAM, hiddenParam(visible));
    syncParam(DISTRICT_PARAM, district);
    syncParam(ORDER_PARAM, orderParam(order));
    syncParam(NUMBER_PARAM, numberModeParam(numberMode));
    syncParam(LIST_PARAM, listFollowsMapParam(followMap));
  }, [visible, district, order, numberMode, followMap]);
  // Lo que se mueve o se escribe seguido, al parar; si la aplicación se vuelve a montar antes (otro
  // idioma), no se pierde.
  const pending = useRef<Record<string, string | null> | null>(null);
  useEffect(() => {
    pending.current = { [SEARCH_PARAM]: searchParam(query), [FROM_PARAM]: from };
    const flush = () => {
      for (const [name, value] of Object.entries(pending.current ?? {})) syncParam(name, value);
      pending.current = null;
    };
    const timer = window.setTimeout(flush, 400);
    return () => {
      window.clearTimeout(timer);
    };
  }, [query, from]);
  useEffect(
    () => () => {
      for (const [name, value] of Object.entries(pending.current ?? {})) syncParam(name, value);
    },
    [],
  );

  // Un enlace de antes («/?estacion=539») no dice la lente: se añade, para que siga siendo suyo.
  useEffect(() => {
    syncParam(LENS_PARAM, LENS_IN_URL[lens]);
  }, [lens]);

  // Atrás y Adelante: todo vuelve a ser lo de la URL de esa entrada.
  useEffect(() => {
    const onPopState = () => {
      setLensState(lensFromUrl());
      setStationKey(readParam(STATION_PARAM));
      setAbout(readParam(VIEW_PARAM) === VIEW_ABOUT);
      setFromState(readParam(FROM_PARAM));
      setKindState(readKind());
      setNetwork((v) => {
        const next = readNetwork();
        // La distancia no va en la URL: mientras se sepa dónde está la persona, Atrás no la quita.
        return v.order === 'distance' ? { ...next, order: 'distance' } : next;
      });
      restore.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  return {
    lens,
    setLens,
    stationKey,
    openStation,
    closeStation,
    about,
    openAbout,
    closeAbout,
    network,
    patchNetwork,
    from,
    setFrom,
    kind,
    setKind,
  };
}

export type View = ReturnType<typeof useView>;
