import { useCallback, useEffect, useMemo, useState } from 'react';
import type { NearbyResponse, SourceSummary } from '../../api/client';
import { distanceMeters } from '../stations/distance';
import { bothWays, planLeg, type Picked } from './leg';
import { estimateRide, mainSeason, seasonsOf } from './trip';
import {
  backStepOf,
  choiceFromUrl,
  choiceToUrl,
  exampleOf,
  isExample,
  storeChoice,
  storedChoice,
  type TripChoice,
} from './tripChoice';
import { useNearby } from './useNearby';

/** El trayecto que se mira: el del enlace, el último propio o, sin ninguno, el de ejemplo. */
export function useTripChoice(sourceId: string | null) {
  const [changed, setChanged] = useState<TripChoice | null>(choiceFromUrl);
  /** Sube al guardar y al olvidar, para volver a leer lo guardado. */
  const [version, setVersion] = useState(0);
  const saved = useMemo(
    () => (sourceId === null || version < 0 ? null : storedChoice(sourceId)),
    [sourceId, version],
  );
  const own = changed ?? saved;
  const choice = useMemo(
    () => own ?? (sourceId === null ? null : exampleOf(sourceId)),
    [own, sourceId],
  );

  useEffect(() => {
    const onPopState = () => {
      setChanged(choiceFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Un poco después del último cambio: al arrastrar la hora serían decenas de escrituras seguidas.
  useEffect(() => {
    if (own === null) return;
    const timer = window.setTimeout(() => {
      choiceToUrl(own);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [own]);

  /** Lo que cambia la persona. Se recuerda en este navegador, menos mientras sea el ejemplo. */
  const update = useCallback(
    (patch: Partial<TripChoice>) => {
      if (choice === null || sourceId === null) return;
      const next = { ...choice, ...patch };
      setChanged(next);
      if (next.from !== null && next.to !== null && !isExample(next, sourceId)) {
        storeChoice(sourceId, next);
        setVersion((v) => v + 1);
      }
    },
    [choice, sourceId],
  );

  /** Olvida el guardado y vuelve al ejemplo. */
  const forget = useCallback(() => {
    if (sourceId === null) return;
    storeChoice(sourceId, null);
    setVersion((v) => v + 1);
    setChanged(null);
    choiceToUrl(null);
  }, [sourceId]);

  /** Otra fuente, otras estaciones: lo elegido en la anterior no vale. */
  const clear = useCallback(() => {
    setChanged(null);
    choiceToUrl(null);
  }, []);

  return {
    choice,
    update,
    forget,
    clear,
    saved: saved !== null,
    example: choice !== null && sourceId !== null && isExample(choice, sourceId),
  };
}

/** Las series de `b` en el orden de los días de `a`; un día que no tenga queda sin dato. */
function alignDays(b: NearbyResponse, days: readonly string[]): NearbyResponse {
  if (b.days.length === days.length && b.days.every((d, i) => d === days[i])) return b;
  const at = days.map((d) => b.days.indexOf(d));
  const pick = (series: readonly string[]) => at.map((i) => series[i] ?? '');
  return {
    ...b,
    days: [...days],
    stations: b.stations.map((s) => ({
      ...s,
      pickup: pick(s.pickup),
      dropoff: pick(s.dropoff),
    })),
  };
}

/** Todo lo que se dice de un trayecto, a partir de lo que pasó cada día. */
export function useTrip(
  source: SourceSummary | undefined,
  choice: TripChoice | null,
  picked: Picked,
  season: string | null,
  /** Mientras se arrastra la hora, la recomendación se queda en la de esta. */
  recommendStep: number | null,
) {
  const sourceId = source?.id ?? null;
  const kind = choice?.days ?? 'workday';
  const from = useNearby(sourceId, choice?.from ?? null, kind);
  const to = useNearby(sourceId, choice?.to ?? null, kind);
  const a = from.state.status === 'ready' ? from.state.data : null;
  const b = to.state.status === 'ready' ? to.state.data : null;

  const data = useMemo(() => {
    if (a === null || b === null) return null;
    const seasons = seasonsOf(a.days);
    return { from: a, to: alignDays(b, a.days), seasons };
  }, [a, b]);

  const trip = useMemo(() => {
    if (data === null || choice === null) return null;
    const [ownFrom, ownTo] = [data.from.stations[0], data.to.stations[0]];
    if (ownFrom === undefined || ownTo === undefined) return null;
    const seasonOf = (days: readonly number[]) => data.from.days[days[0] ?? 0] ?? '';
    const chosenSeason = data.seasons.findIndex((s) => seasonOf(s) === season);
    const days = data.seasons[chosenSeason === -1 ? mainSeason(data.seasons) : chosenSeason] ?? [];
    const ride = choice.ride ?? estimateRide(distanceMeters(ownFrom, ownTo));
    const lastDay = source?.days.at(-1) ?? '';
    const common = { days, ride, bike: choice.bike, lastDay };
    const { step } = choice;
    const out = planLeg({
      ...common,
      from: data.from.stations,
      to: data.to.stations,
      step,
      recommendAt: recommendStep ?? step,
      picked,
    });
    // Las mismas estaciones al revés: no hace falta pedir nada más.
    const back = planLeg({
      ...common,
      from: data.to.stations,
      to: data.from.stations,
      step: backStepOf(choice),
    });
    if (out === null || back === null) return null;
    return {
      ...out,
      days,
      dates: days.map((i) => data.from.days[i] ?? ''),
      back,
      /** Ida y vuelta el mismo día: con las de siempre y, si se proponen otras, con ellas. */
      sameDay: {
        usual: bothWays(out.usual, back.usual),
        other:
          out.other === null && back.other === null
            ? null
            : bothWays(out.other ?? out.usual, back.other ?? back.usual),
      },
    };
  }, [data, choice, season, picked, source, recommendStep]);

  return { from, to, seasons: data?.seasons ?? [], allDays: data?.from.days ?? [], trip };
}

export type Trip = NonNullable<ReturnType<typeof useTrip>['trip']>;
