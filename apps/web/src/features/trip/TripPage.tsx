import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { StationItem } from '../../api/client';
import { BrandMark } from '../../app/BrandMark';
import { LanguageSwitch } from '../../app/LanguageSwitch';
import { MapBoundary } from '../../app/MapBoundary';
import { MapMessage } from '../../app/MapMessage';
import { Provenance } from '../../app/Provenance';
import { useScheme } from '../../app/useScheme';
import { t } from '../../i18n';
import { formatMonths } from '../../shared/format';
import { MinusIcon, PlusIcon } from '../../shared/icons';
import { PageLink } from '../../shared/PageLink';
import { navigate, pageUrl, readParam, writeParam } from '../../shared/url';
import { MOBILE_QUERY, useMediaQuery } from '../../shared/useMediaQuery';
import { Clock } from '../day/clock';
import { localMidnight } from '../history/time';
import type { CityMapHandle, MapPin, MapStatus } from '../scene/CityMap';
import { lightOf, schemeOf } from '../scene/light';
import { sunPosition } from '../scene/sun';
import { stationName } from '../stations/names';
import { ShareLink } from '../stations/ShareLink';
import { StationFlag } from '../stations/StationFlag';
import { useNearMe } from '../stations/useNearMe';
import { pickDefaultSource, useSources } from '../stations/useStationData';
import { DayCalendar } from './DayCalendar';
import { DayTower } from './DayTower';
import { Departures } from './Departures';
import { IfItFails } from './IfItFails';
import type { Picked } from './leg';
import { Sentence } from './Sentence';
import { StationPicker } from './StationPicker';
import { TripStep } from './TripStep';
import {
  clockOf,
  gradeOf,
  MAX_RIDE,
  MIN_RIDE,
  STEP_MINUTES,
  STEPS_PER_DAY,
  whenToLeave,
  type Grade,
  type TripTally,
} from './trip';
import { barsForTrip } from './tripBars';
import { isMissing, useAllStations } from './useNearby';
import { backStepOf, reversed } from './tripChoice';
import { useTrip, useTripChoice, type Trip } from './useTrip';
import { WayBack } from './WayBack';
import './trip.css';

const CityMap = lazy(() => import('../scene/CityMap').then((m) => ({ default: m.CityMap })));

const NONE: Picked = { from: null, to: null };
const NO_STATIONS: readonly StationItem[] = [];
const MINUTE = 60_000;

const GRADE_COLOR: Record<Grade, string> = {
  good: 'var(--available)',
  fair: 'var(--few)',
  bad: 'var(--empty)',
  unknown: 'var(--unknown)',
};

type MapView = 'from' | 'to' | 'whole';

/** Una cuenta de días: la torre, la cifra grande y qué cuenta. */
function Score({ count, children }: { count: TripTally; children: ReactNode }) {
  return (
    <div className="score">
      <DayTower ok={count.ok} known={count.known} color={GRADE_COLOR[gradeOf(count)]} />
      <p>
        <strong>{count.ok}</strong> <span>{children}</span>
      </p>
    </div>
  );
}

function Verdict({ trip, electric }: { trip: Trip; electric: boolean }) {
  const m = t().trip;
  const { usual, other, changed } = trip;
  const fine = usual.ok >= usual.known * 0.9;
  return (
    <section className="verdict" aria-label={m.result}>
      <div className="verdict__scores" data-single={other === null ? '' : undefined}>
        <Score count={usual}>{m.usual(usual.known)}</Score>
        {other !== null && changed !== null && (
          <Score count={other}>{m.other(other.known, changed)}</Score>
        )}
      </div>
      <p className="verdict__why">
        {other === null && <strong>{fine ? m.keepUsual : m.noBetter} </strong>}
        {m.why({
          failed: usual.known - usual.ok,
          noBike: usual.noBike,
          noDock: usual.noDock,
          closed: usual.closed,
          electric,
        })}
      </p>
    </section>
  );
}

/**
 * La portada: para quien hace siempre el mismo trayecto, en cuántos días habría encontrado bici y
 * sitio, qué estaciones de cerca le van mejor y a qué hora salir. Cuenta lo que pasó en los días
 * importados; no predice (ADR 0020).
 */
export function TripPage() {
  const m = t().trip;
  const { state: sourcesState, retry: retrySources } = useSources();
  const [sourceParam, setSourceParam] = useState(() => readParam('fuente'));
  const sources = sourcesState.status === 'ready' ? sourcesState.data : [];
  const source = sources.find((s) => s.id === sourceParam) ?? pickDefaultSource(sources);
  const sourceId = source?.id ?? null;

  const { choice, update, forget, clear, saved, example } = useTripChoice(sourceId);
  const [picked, setPicked] = useState<Picked>(NONE);
  const [season, setSeason] = useState<string | null>(null);
  /** La hora a la que empezó el arrastre: mientras dura, no cambian las estaciones propuestas. */
  const [heldStep, setHeldStep] = useState<number | null>(null);
  const { from, to, seasons, allDays, trip } = useTrip(source, choice, picked, season, heldStep);
  const everyStation = useAllStations(source);
  const network = everyStation.status === 'ready' ? everyStation.data : NO_STATIONS;

  const change = (patch: Parameters<typeof update>[0]) => {
    if ('from' in patch || 'to' in patch) setPicked(NONE);
    update(patch);
  };

  const swap = () => {
    if (choice === null) return;
    change(reversed(choice));
    setView('from');
  };

  // --- Buscar estación --------------------------------------------------------------------------
  const [asking, setAsking] = useState<'from' | 'to' | null>(null);
  /** «Poner el mío» pregunta las dos, una detrás de otra. */
  const [askBoth, setAskBoth] = useState(false);
  const near = useNearMe(() => undefined);
  // Al cerrar el buscador, el foco vuelve al hueco de la frase que lo abrió.
  const asked = useRef<'from' | 'to' | null>(null);
  useEffect(() => {
    if (asking === null && asked.current !== null) {
      (asked.current === 'from' ? fromButton : toButton).current?.focus();
    }
    asked.current = asking;
  }, [asking]);
  const fromButton = useRef<HTMLSpanElement>(null);
  const toButton = useRef<HTMLSpanElement>(null);
  const pick = (station: StationItem) => {
    if (asking === null || choice === null) return;
    const id = station.sourceStationId;
    const other = asking === 'from' ? 'to' : 'from';
    // Elegir la del otro extremo les da la vuelta: de una estación a ella misma no hay trayecto.
    change(choice[other] === id ? { [asking]: id, [other]: choice[asking] } : { [asking]: id });
    setView(askBoth ? 'from' : asking);
    if (asking === 'from' && askBoth) setAsking('to');
    else setAsking(null);
    setAskBoth(askBoth && asking === 'from');
  };

  // --- La luz de la hora ------------------------------------------------------------------------
  const step = choice?.step ?? 96;
  const lastDay = trip?.dates.at(-1) ?? source?.days.at(-1) ?? null;
  const dayStart = useMemo(() => (lastDay === null ? null : localMidnight(lastDay)), [lastDay]);
  const [clock] = useState(() => {
    const now = Date.now();
    return new Clock({ from: now, last: now, stepMs: STEP_MINUTES * MINUTE }, now);
  });
  const ms = dayStart === null ? null : dayStart + step * STEP_MINUTES * MINUTE;
  useLayoutEffect(() => {
    if (dayStart === null || ms === null) return;
    const range = {
      from: dayStart,
      last: dayStart + STEPS_PER_DAY * STEP_MINUTES * MINUTE,
      stepMs: STEP_MINUTES * MINUTE,
    };
    if (clock.bounds.from !== range.from) clock.reset(range, ms);
    else if (heldStep !== null) clock.seek(ms);
    else clock.glide(ms, 500);
  }, [clock, dayStart, ms, heldStep]);
  useEffect(
    () => () => {
      clock.dispose();
    },
    [clock],
  );
  const scheme = ms === null ? 'day' : schemeOf(lightOf(sunPosition(ms)));
  useScheme(scheme, '--paper');
  useEffect(() => {
    document.title = `Barcelona Pulse: ${t().trip.name.toLowerCase()}`;
  }, []);

  // --- El mapa ----------------------------------------------------------------------------------
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [view, setView] = useState<MapView>('from');
  const [mapStatus, setMapStatus] = useState<MapStatus>('loading');
  const mapless = mapStatus === 'unsupported' || mapStatus === 'failed';
  const [, setHandle] = useState<CityMapHandle | null>(null);
  const bike = choice?.bike ?? 'any';
  const bars = useMemo(
    () =>
      trip === null
        ? barsForTrip(network, [], [], bike)
        : barsForTrip(network, [trip.from, trip.to], trip.days, bike),
    [trip, network, bike],
  );
  /** Falta un extremo por elegir: se enseña dónde está el otro. */
  const alone = useMemo(() => {
    if (choice === null || (choice.from === null) === (choice.to === null)) return null;
    const station = network.find((s) => s.sourceStationId === (choice.from ?? choice.to));
    return station === undefined
      ? null
      : { station, label: choice.from === null ? m.pinEnd : m.pinStart };
  }, [choice, network, m]);
  const frame = useMemo(() => {
    if (trip === null) return alone === null ? [] : [alone.station];
    if (view === 'whole') return [trip.from.shown, trip.to.shown, trip.from.own, trip.to.own];
    const end = trip[view];
    // Con las tres más cercanas: si no hay otra que proponer, se ve igual qué hay alrededor.
    return [end.own, end.shown, ...end.stations.slice(1, 4)];
  }, [trip, view, alone]);
  const frameKey = `${view}|${[...new Set(frame.map((s) => s.id))].join()}`;
  const pins = useMemo<readonly MapPin[]>(() => {
    if (trip === null) {
      return alone === null ? [] : [{ id: alone.station.id, label: alone.label, tone: 'strong' }];
    }
    if (view === 'whole') {
      return [
        { id: trip.from.shown.id, label: m.pinStart, tone: 'strong' },
        { id: trip.to.shown.id, label: m.pinEnd, tone: 'strong' },
      ];
    }
    const end = trip[view];
    if (end.shown === end.own) {
      return [{ id: end.own.id, label: view === 'from' ? m.pinStart : m.pinEnd, tone: 'strong' }];
    }
    return [
      { id: end.own.id, label: m.own, tone: 'plain' },
      {
        id: end.shown.id,
        label: end.shown === end.best ? m.pinBest : m.pinOther,
        tone: 'strong',
      },
    ];
  }, [trip, view, alone, m]);
  const link = useMemo(
    () => (trip === null ? null : ([trip.from.shown, trip.to.shown] as const)),
    [trip],
  );
  /** De qué extremo es una columna del mapa. */
  const endOf = (id: number) =>
    trip === null
      ? null
      : ([trip.from, trip.to].find((end) => end.stations.some((s) => s.id === id)) ?? null);
  const pickNearby = useCallback((which: 'from' | 'to', id: number | null) => {
    setPicked((p) => ({ ...p, [which]: id }));
  }, []);
  const tip = (id: number): ReactNode => {
    const end = endOf(id);
    const station = end?.stations.find((s) => s.id === id) ?? network.find((s) => s.id === id);
    if (station === undefined) return null;
    const count = end === null || !('pickup' in station) ? null : end.tally(station);
    const unit =
      end?.end === 'dropoff' ? m.withDock : bike === 'electric' ? m.withEbike : m.withBike;
    return (
      <StationFlag
        station={{ name: station.name, address: station.address }}
        detail={
          count === null
            ? undefined
            : count.known === 0
              ? m.days.outcome.unknown
              : `${m.outOf(count.ok, count.known)} ${unit}`
        }
      />
    );
  };

  // --- Textos que dependen de los datos ---------------------------------------------------------
  const nameOf = (which: 'from' | 'to') => {
    const id = choice?.[which] ?? null;
    if (id === null) return null;
    const nearby = which === 'from' ? from.state : to.state;
    const station =
      (nearby.status === 'ready' ? nearby.data.stations[0] : undefined) ??
      network.find((s) => s.sourceStationId === id);
    return station === undefined
      ? everyStation.status === 'loading'
        ? '…'
        : id
      : stationName(station);
  };
  const advice = trip === null ? null : whenToLeave(trip.usualAt, step);
  const leaveTitle =
    advice === null
      ? ''
      : advice.kind === 'fine'
        ? m.leave.fine(clockOf(step))
        : advice.kind === 'before' || advice.kind === 'after' || advice.kind === 'at'
          ? m.leave[advice.kind](clockOf(advice.step))
          : m.leave[advice.kind];

  const [daysOf, setDaysOf] = useState<'usual' | 'other'>('usual');
  const shownDays = trip?.other != null && daysOf === 'other' ? 'other' : 'usual';
  const shownTally = trip === null ? null : shownDays === 'other' ? trip.other : trip.usual;
  const dayHref = (day: string) => {
    if (trip === null || shownTally === null) return '/';
    // Un día que falló al llegar se abre en la llegada; los demás, en la salida.
    const atEnd = shownTally.outcomes[trip.dates.indexOf(day)] === 'noDock';
    const end = atEnd ? trip.to : trip.from;
    return pageUrl({
      modo: 'estado',
      dia: day,
      hora: clockOf(end.step).padStart(5, '0'),
      estacion: (shownDays === 'other' ? end.shown : end.own).sourceStationId,
    });
  };

  const cityUrl = pageUrl({ modo: 'estado' });
  const aboutUrl = pageUrl({ modo: 'estado', vista: 'limites' });
  const observed = source?.kind === 'observed';
  const real = source?.kind !== 'synthetic';

  // --- El resultado -----------------------------------------------------------------------------
  let result: ReactNode;
  if (sourcesState.status === 'error') {
    result = (
      <Problem
        text={`${t().app.sourcesError} ${sourcesState.error.message}`}
        onRetry={retrySources}
      />
    );
  } else if (sourcesState.status === 'ready' && (source === undefined || source.period === null)) {
    result = (
      <div className="trip__status">
        <p>{t().app.noData}</p>
        <p className="note">
          {t().app.noDataHint(<code>docker compose run --rm api ingest demo</code>)}
        </p>
      </div>
    );
  } else if (choice !== null && (choice.from === null || choice.to === null)) {
    const missing = choice.from === null ? 'from' : 'to';
    result = (
      <div className="trip__status">
        <p>{m.choose}</p>
        <button
          type="button"
          className="button button--strong"
          onClick={() => {
            setAskBoth(choice.from === null && choice.to === null);
            setAsking(missing);
          }}
        >
          {m.pickMissing[missing]}
        </button>
      </div>
    );
  } else if (isMissing(from.state) || isMissing(to.state)) {
    result = (
      <p className="trip__status" role="alert">
        {m.missing}
      </p>
    );
  } else if (from.state.status === 'error' || to.state.status === 'error') {
    const failed = from.state.status === 'error' ? from : to;
    const { state } = failed;
    result = (
      <Problem
        text={`${m.failed} ${state.status === 'error' ? state.error.message : ''}`}
        onRetry={() => {
          from.retry();
          to.retry();
        }}
      />
    );
  } else if (trip === null) {
    result = (
      <p className="trip__status trip__status--loading" role="status">
        {m.loading}
      </p>
    );
  } else {
    const dates = trip.dates;
    const missingDays = trip.usual.outcomes.length - trip.usual.known;
    result = (
      <>
        {trip.usual.known === 0 ? (
          <p className="trip__status">{m.noData}</p>
        ) : (
          <Verdict trip={trip} electric={bike === 'electric'} />
        )}

        <div className="trip__steps">
          <TripStep
            end={trip.from}
            electric={bike === 'electric'}
            onPick={(id) => {
              pickNearby('from', id);
              setView('from');
            }}
          />
          <TripStep
            end={trip.to}
            electric={bike === 'electric'}
            onPick={(id) => {
              pickNearby('to', id);
              setView('to');
            }}
          >
            <p className="trip-step__ride">
              {m.arrive(clockOf(trip.arrive), trip.ride)}
              <span>
                <button
                  type="button"
                  aria-label={m.shorter}
                  disabled={trip.ride <= MIN_RIDE}
                  onClick={() => {
                    change({ ride: trip.ride - STEP_MINUTES });
                  }}
                >
                  <MinusIcon size={16} />
                </button>
                <button
                  type="button"
                  aria-label={m.longer}
                  disabled={trip.ride >= MAX_RIDE}
                  onClick={() => {
                    change({ ride: trip.ride + STEP_MINUTES });
                  }}
                >
                  <PlusIcon size={16} />
                </button>
              </span>
            </p>
          </TripStep>
          {trip.other !== null && (
            <p className="trip__adopt">
              {!example && (
                <button
                  type="button"
                  className="button button--strong"
                  onClick={() => {
                    change({
                      from: trip.from.shown.sourceStationId,
                      to: trip.to.shown.sourceStationId,
                    });
                  }}
                >
                  {m.adopt}
                </button>
              )}
              {(picked.from !== null || picked.to !== null) && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setPicked(NONE);
                  }}
                >
                  {m.reset}
                </button>
              )}
            </p>
          )}
          <WayBack
            trip={trip}
            onStep={(back) => {
              change({ back });
            }}
            onSwap={() => {
              swap();
              window.scrollTo({ top: 0 });
            }}
          />
        </div>

        <section className="trip__block">
          <h2>{leaveTitle}</h2>
          <Departures
            step={step}
            days={trip.usual.known}
            usual={trip.usualAt}
            other={trip.other === null ? null : trip.otherAt}
            onStep={(next) => {
              change({ step: next });
            }}
            onDrag={(dragging) => {
              setHeldStep(dragging ? step : null);
            }}
          />
        </section>

        <IfItFails leg={trip} electric={bike === 'electric'} />

        <section className="trip__block">
          <h2>{m.days.open}</h2>
          {trip.other !== null && (
            <div className="segments">
              {(['usual', 'other'] as const).map((which) => (
                <button
                  key={which}
                  type="button"
                  aria-pressed={shownDays === which}
                  onClick={() => {
                    setDaysOf(which);
                  }}
                >
                  {m.days[which]}
                </button>
              ))}
            </div>
          )}
          {shownTally !== null && (
            <DayCalendar
              days={dates}
              kind={choice?.days ?? 'workday'}
              imported={source?.days ?? []}
              outcomes={shownTally.outcomes}
              hrefOf={dayHref}
            />
          )}
          <p className="trip__basis">
            {m.basis(
              trip.usual.known,
              choice?.days ?? 'workday',
              dates[0] ?? '',
              dates.at(-1) ?? '',
            )}
            {missingDays > 0 && <> {m.unknownDays(missingDays)}</>}
          </p>
          {seasons.length > 1 && (
            <label className="trip__season">
              {m.season}
              <select
                className="field"
                value={dates[0] ?? ''}
                onChange={(e) => {
                  setSeason(e.target.value);
                }}
              >
                {seasons.map((s) => {
                  const list = s.map((i) => allDays[i] ?? '');
                  return (
                    <option key={list[0]} value={list[0]}>
                      {m.seasonDays(formatMonths(list) ?? '', list.length)}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
        </section>
      </>
    );
  }

  return (
    <div className="trip" data-mapless={mapless ? '' : undefined}>
      <header className="trip__bar">
        <p className="trip__brand">
          <BrandMark />
          <span>Barcelona Pulse</span>
        </p>
        <div className="trip__tools">
          <ShareLink />
          <LanguageSwitch />
        </div>
      </header>

      <main className="trip__main">
        <h1>{m.lead}</h1>
        {choice !== null && (
          <Sentence
            choice={choice}
            names={{ from: nameOf('from'), to: nameOf('to') }}
            fromRef={fromButton}
            toRef={toButton}
            onOpen={(end) => {
              setAskBoth(false);
              setAsking(end);
            }}
            onChange={change}
          >
            <p className="sentence__more">
              {(example || !real) && (
                <span>
                  {!real && <strong>{m.demo}</strong>} {example && m.example}
                </span>
              )}
              {example && (
                <button
                  type="button"
                  className="button button--strong"
                  onClick={() => {
                    setAskBoth(true);
                    setAsking('from');
                  }}
                >
                  {m.putMine}
                </button>
              )}
              {choice.from !== null && choice.to !== null && (
                <button type="button" className="link-button" onClick={swap}>
                  {backStepOf(choice) < step ? m.wayBack.seeOutward : m.back}
                </button>
              )}
            </p>
          </Sentence>
        )}

        <div className="trip__map">
          <MapBoundary
            onError={() => {
              setMapStatus('failed');
            }}
          >
            <Suspense fallback={null}>
              <CityMap
                clock={clock}
                bars={bars}
                frame={frame}
                frameKey={frameKey}
                padding={
                  mobile
                    ? { top: 58, right: 36, bottom: 62, left: 36 }
                    : { top: 130, right: 90, bottom: 130, left: 90 }
                }
                selectedId={null}
                flag={null}
                tip={tip}
                me={near.me}
                pins={pins}
                link={link}
                maxFitZoom={mobile ? 15.4 : 16}
                cameraInUrl={false}
                still={mobile}
                onSelect={(id) => {
                  const end = id === null ? null : endOf(id);
                  if (id === null || end === null || trip === null) return;
                  const which = end === trip.from ? 'from' : 'to';
                  pickNearby(which, id === end.best.id ? null : id);
                  if (view !== 'whole') setView(which);
                }}
                onStatus={setMapStatus}
                onReady={setHandle}
              />
            </Suspense>
          </MapBoundary>
          <MapMessage status={mapStatus} />
          {!mapless && (
            <PageLink className="button trip__city" href={cityUrl}>
              {m.explore}
            </PageLink>
          )}
          {trip !== null && !mapless && (
            <div className="segments trip__views" role="group" aria-label={m.map.label}>
              {(['from', 'to', 'whole'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => {
                    setView(v);
                  }}
                >
                  {m.map[v]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="trip__result">{result}</div>

        <section className="trip__explore">
          <h2>{m.explore}</h2>
          <p>{m.exploreText}</p>
          <PageLink className="button button--strong" href={cityUrl}>
            {m.explore}
          </PageLink>
        </section>

        {source !== undefined && (
          <Provenance
            source={source}
            sources={sources}
            onPick={(id) => {
              setSourceParam(id);
              clear();
              setPicked(NONE);
              setSeason(null);
              writeParam('fuente', id);
            }}
            onAbout={
              observed
                ? () => {
                    navigate(aboutUrl);
                  }
                : null
            }
          >
            {saved && (
              <p>
                {m.stored}{' '}
                <button type="button" className="link-button" onClick={forget}>
                  {m.forget}
                </button>
              </p>
            )}
          </Provenance>
        )}
      </main>

      {asking !== null && (
        <StationPicker
          key={asking}
          end={asking}
          stations={everyStation}
          near={near}
          onPick={pick}
          onClose={() => {
            setAsking(null);
            setAskBoth(false);
          }}
        />
      )}
    </div>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="trip__status" role="alert">
      <p>{text}</p>
      <button type="button" className="button" onClick={onRetry}>
        {t().app.retry}
      </button>
    </div>
  );
}
