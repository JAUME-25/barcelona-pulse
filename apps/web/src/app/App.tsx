import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { StationItem } from '../api/client';
import {
  computeBalance,
  DEFAULT_TO,
  fromClock,
  signed,
  storyDistricts,
} from '../features/balance/balance';
import { BalancePanel } from '../features/balance/BalancePanel';
import { useClockPlaying, useClockSpeed, useClockStep } from '../features/day/clock';
import { stepOf, type Day } from '../features/day/day';
import { DayBar } from '../features/day/DayBar';
import { Horizon } from '../features/day/Horizon';
import type { StripPoint } from '../features/day/strip';
import { useDays } from '../features/day/useDay';
import { useMoment } from '../features/day/useMoment';
import { instantOf } from '../features/history/moment';
import { formatLocalDay, localClock, localParts } from '../features/history/time';
import { AboutSheet } from '../features/limits/AboutSheet';
import { NetworkPanel } from '../features/network/NetworkPanel';
import { barsForRhythm, typicalDay } from '../features/rhythm/rhythm';
import { figuresOf } from '../features/scenarios/figures';
import { RhythmPanel } from '../features/rhythm/RhythmPanel';
import { useRhythm } from '../features/rhythm/useRhythm';
import { CoverageHeadline, CoveragePanel } from '../features/scenarios/CoveragePanel';
import { barsForScenario, type DragPreview } from '../features/scenarios/scenarioBars';
import { KeyboardAim } from '../features/scenarios/KeyboardAim';
import { ScenarioLayers } from '../features/scenarios/ScenarioLayers';
import type { Tool } from '../features/scenarios/scenarioView';
import { useScenario, useStudyAreas } from '../features/scenarios/useScenario';
import { barsForChange, barsForState } from '../features/scene/barsFor';
import type { CityMapHandle, MapStatus } from '../features/scene/CityMap';
import type { Scheme } from '../features/scene/light';
import { AVAILABILITY_ORDER, filterStations } from '../features/stations/availability';
import type { MapBounds } from '../features/stations/mapBounds';
import { stationName } from '../features/stations/names';
import { StationDetail } from '../features/stations/StationDetail';
import { StationFlag } from '../features/stations/StationFlag';
import { useNearMe } from '../features/stations/useNearMe';
import { pickDefaultSource, useSources } from '../features/stations/useStationData';
import { StoryPlayer } from '../features/story/StoryPlayer';
import { storyOf } from '../features/story/story';
import { t } from '../i18n';
import { formatWhole, percentText } from '../shared/format';
import { PlayIcon } from '../shared/icons';
import { readParam, writeParam } from '../shared/url';
import { MOBILE_QUERY, useMediaQuery } from '../shared/useMediaQuery';
import { BigClock, Headline } from './Headline';
import { MapBoundary } from './MapBoundary';
import { MapMessage } from './MapMessage';
import { MapTools } from './MapTools';
import { LensTabs, Masthead } from './Masthead';
import { Provenance } from './Provenance';
import { useDeck } from './useDeck';
import { useOpening } from './useOpening';
import { useScheme } from './useScheme';
import { useView } from './useView';
import './App.css';

// MapLibre es casi todo el JavaScript: el mapa llega en su propio fragmento y el resto no lo espera.
const CityMap = lazy(() =>
  import('../features/scene/CityMap').then((m) => ({ default: m.CityMap })),
);

const SOURCE_PARAM = 'fuente';
const NO_STATIONS: readonly StationItem[] = [];
const NO_POINTS: readonly StripPoint[] = [];
const MINUTE = 60_000;
/** Desde aquí se ven calles y números: ya no se mira la ciudad entera. */
const CLOSE_ZOOM = 13.6;

/** En un teléfono no cabe la ciudad entera con detalle: se abre por el centro de la red. */
function centralStations(stations: readonly StationItem[]): readonly StationItem[] {
  if (stations.length < 100) return stations;
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
  const lon = middle(stations.map((s) => s.longitude));
  const lat = middle(stations.map((s) => s.latitude));
  // Solo para elegir cuáles se encuadran: basta comparar, no se miden metros sobre grados.
  const far = (s: StationItem) => ((s.longitude - lon) * 0.75) ** 2 + (s.latitude - lat) ** 2;
  return [...stations].sort((a, b) => far(a) - far(b)).slice(0, Math.round(stations.length * 0.4));
}

export function App() {
  const m = t().app;
  const { state: sourcesState, retry: retrySources } = useSources();
  const [sourceParam, setSourceParam] = useState(() => readParam(SOURCE_PARAM));
  const [now] = useState(() => Date.now());
  const sources = sourcesState.status === 'ready' ? sourcesState.data : [];
  const source = sources.find((s) => s.id === sourceParam) ?? pickDefaultSource(sources);
  const sourceId = source?.id ?? null;

  const moment = useMoment(source, now);
  const { clock, shown: day } = moment;
  const view = useView(moment.restore);
  const { lens, network } = view;
  const mobile = useMediaQuery(MOBILE_QUERY);
  const deck = useDeck(view.stationKey !== null || view.lens !== 'state' ? 'half' : 'low');

  const step = useClockStep(clock);
  const playing = useClockPlaying(clock);
  const speed = useClockSpeed(clock);
  const shapes = useDays(sourceId);

  // El reloj puede ir ya por el día nuevo mientras el anterior sigue en pantalla: manda el día.
  const nowMs = clock.bounds.from + step * clock.bounds.stepMs;
  const dayStep = day === null ? 0 : stepOf(day, nowMs);
  const stations = useMemo(() => (day === null ? NO_STATIONS : day.at(dayStep)), [day, dayStep]);
  const at = new Date(day === null ? nowMs : day.from + dayStep * day.stepMs).toISOString();
  // El panel puede ir un paso por detrás del mapa al reproducir: la animación no espera a la lista.
  const lateStep = useDeferredValue(dayStep);
  const lateStations = useMemo(
    () => (day === null ? NO_STATIONS : day.at(lateStep)),
    [day, lateStep],
  );

  const [handle, setHandle] = useState<CityMapHandle | null>(null);
  const [mapStatus, setMapStatus] = useState<MapStatus>('loading');
  /** No hay mapa ni lo habrá: manda la lista. */
  const mapless = mapStatus === 'unsupported' || mapStatus === 'failed';
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [topView, setTopView] = useState(false);
  const [scheme, setScheme] = useState<Scheme>('day');
  /** De cerca, las cifras de la ciudad estorban: el titular se queda en la hora. */
  const [close, setClose] = useState(false);
  const [focusStation, setFocusStation] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const storyButton = useRef<HTMLButtonElement>(null);
  const storyClosed = useRef(false);
  useEffect(() => {
    if (storyOpen || !storyClosed.current) return;
    storyClosed.current = false;
    storyButton.current?.focus();
  }, [storyOpen]);
  /** La estación de la que habla la escena del relato, si habla de una. */
  const [storyStation, setStoryStation] = useState<number | null>(null);
  useScheme(scheme, '--halo');

  const { patchNetwork } = view;
  const nearMe = useNearMe(() => {
    patchNetwork({ order: 'distance' });
  });
  const { me } = nearMe;
  useEffect(() => {
    if (me === null || handle === null) return;
    handle.flyTo({ ...me, zoom: 15 });
  }, [me, handle]);

  // --- Estado -----------------------------------------------------------------------------------
  const { query, visible, district, numberMode } = network;
  const districtKnown = useMemo(
    () => district !== null && stations.some((s) => (s.district ?? '') === district),
    [stations, district],
  );
  const activeDistrict = districtKnown ? district : null;
  const filtering =
    query.trim() !== '' || activeDistrict !== null || visible.size < AVAILABILITY_ORDER.length;
  const matches = useMemo(
    () => (filtering ? filterStations(stations, query, visible, activeDistrict) : null),
    [filtering, stations, query, visible, activeDistrict],
  );
  const matchIds = useMemo(
    () => (matches === null ? null : new Set(matches.map((s) => s.id))),
    [matches],
  );
  const listed = useMemo(
    () => filterStations(lateStations, query, visible, activeDistrict),
    [lateStations, query, visible, activeDistrict],
  );

  // --- Cambios ----------------------------------------------------------------------------------
  const changing = lens === 'change' && day !== null;
  const toClock = localClock(at);
  const fromTime = fromClock(view.from, toClock);
  const startMs = day === null ? 0 : Date.parse(instantOf(day.day, fromTime));
  const startStep = day === null ? 0 : stepOf(day, startMs);
  const balance = useBalance(lens === 'change' ? day : null, startStep, dayStep);

  // --- Ritmos -----------------------------------------------------------------------------------
  const rhythm = useRhythm(lens === 'rhythm' ? sourceId : null);
  const rhythmData =
    lens === 'rhythm' && rhythm.state.status === 'ready' ? rhythm.state.data : null;
  const hour = localParts(Date.parse(at)).hour;

  // --- Cobertura --------------------------------------------------------------------------------
  const covering = lens === 'coverage' && sourceId !== null;
  // La red del momento en que se abre la lente: mover el tiempo no cambia dónde están.
  const [coverageAt, setCoverageAt] = useState<string | null>(null);
  if (covering && day !== null && coverageAt === null) setCoverageAt(at);
  if (!covering && coverageAt !== null) setCoverageAt(null);
  const scenario = useScenario(
    covering && coverageAt !== null ? sourceId : null,
    source?.kind === 'synthetic' ? undefined : (coverageAt ?? undefined),
    stations,
  );
  const { state: areasState } = useStudyAreas(covering);
  const areas = areasState.status === 'ready' ? areasState.data : [];
  const [tool, setTool] = useState<Tool>(null);
  const [drag, setDrag] = useState<DragPreview | null>(null);

  // --- Lo que dibuja el mapa --------------------------------------------------------------------
  const bars = useMemo(() => {
    if (lens === 'coverage') return barsForScenario(stations, scenario.scenario, drag);
    if (lens === 'rhythm') {
      return rhythmData === null
        ? []
        : barsForRhythm(rhythmData.stations, view.kind, hour, percentText);
    }
    if (lens === 'change' && balance !== null) {
      return barsForChange(stations, balance.deltaById, null);
    }
    return barsForState(stations, numberMode, matchIds);
  }, [
    lens,
    stations,
    scenario.scenario,
    drag,
    rhythmData,
    view.kind,
    hour,
    balance,
    numberMode,
    matchIds,
  ]);

  const selected =
    view.stationKey === null || lens === 'coverage'
      ? undefined
      : stations.find((s) => s.sourceStationId === view.stationKey);
  const selectedId = selected?.id ?? null;
  const missingStation =
    day !== null && view.stationKey !== null && lens !== 'coverage' && selected === undefined
      ? view.stationKey
      : null;

  const { openStation, closeStation } = view;
  const { setDetent } = deck;
  const select = useCallback(
    (id: number, from: 'map' | 'panel') => {
      const station = stations.find((s) => s.id === id);
      if (station === undefined) return;
      setFocusStation(true);
      setDetent('half');
      openStation(station.sourceStationId);
      if (from === 'panel') {
        handle?.flyTo({
          longitude: station.longitude,
          latitude: station.latitude,
          zoom: Math.max(handle.map.getZoom(), 14.6),
        });
      }
    },
    [stations, openStation, handle, setDetent, setFocusStation],
  );
  const selectInPanel = useCallback(
    (id: number) => {
      select(id, 'panel');
    },
    [select],
  );
  // Un enlace a una estación abre el mapa sobre ella, si no trae ya su propia cámara.
  const linked = useRef(view.stationKey !== null && !window.location.hash.includes('mapa='));
  useEffect(() => {
    if (!linked.current || handle === null || selected === undefined) return;
    linked.current = false;
    handle.flyTo({ longitude: selected.longitude, latitude: selected.latitude, zoom: 15 }, 0);
  }, [handle, selected]);

  // Al volver a la lista, el foco regresa a la estación que se estaba viendo.
  const panel = useRef<HTMLDivElement>(null);
  const lastSelected = useRef<number | null>(null);
  const restoreFocus = useRef(false);
  const backToList = useCallback(() => {
    restoreFocus.current = true;
    closeStation();
  }, [closeStation]);
  useEffect(() => {
    if (selectedId !== null) {
      lastSelected.current = selectedId;
      panel.current?.scrollTo({ top: 0 });
      return;
    }
    if (!restoreFocus.current || lastSelected.current === null) return;
    restoreFocus.current = false;
    panel.current
      ?.querySelector<HTMLElement>(`[data-station-id="${String(lastSelected.current)}"]`)
      ?.focus();
  }, [selectedId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape' && view.stationKey !== null && !view.about) backToList();
      if (e.key === ' ' && e.target === document.body && lens !== 'coverage') {
        e.preventDefault();
        if (clock.playing) clock.pause();
        else clock.play();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [backToList, clock, lens, view.stationKey, view.about]);

  // --- Encuadre ---------------------------------------------------------------------------------
  const searching = query.trim();
  const noStations = stations.length === 0;
  const frame = useMemo(() => {
    if (matches !== null && matches.length > 0 && (searching !== '' || activeDistrict !== null)) {
      return matches;
    }
    return mobile ? centralStations(stations) : stations;
    // El encuadre cambia con lo que se busca, no con cada paso del tiempo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noStations, searching, activeDistrict, mobile, sourceId]);
  const frameKey = `${sourceId ?? ''}|${searching}|${activeDistrict ?? ''}`;
  const padding = mobile
    ? {
        top: storyOpen ? 316 : deck.detent === 'low' ? 196 : 104,
        right: 14,
        bottom: Math.min(deck.height, window.innerHeight * 0.62) + 10,
        left: 14,
      }
    : storyOpen
      ? { top: 92, right: 60, bottom: 172, left: 360 }
      : { top: 92, right: 424, bottom: covering ? 40 : 172, left: 36 };

  // --- El relato y la apertura ------------------------------------------------------------------
  const story = useMemo(() => (day === null ? null : storyOf(day)), [day]);
  const openStory = () => {
    if (view.stationKey !== null) closeStation();
    if (lens !== 'state') view.setLens('state');
    patchNetwork({
      query: '',
      district: null,
      visible: new Set(AVAILABILITY_ORDER),
      numberMode: 'bikes',
    });
    setDetent('low');
    setStoryOpen(true);
  };
  useOpening({ clock, day, ready: handle !== null });

  const points = useMemo<readonly StripPoint[]>(() => {
    if (rhythmData !== null) return typicalDay(rhythmData.stations, view.kind);
    if (day === null) return NO_POINTS;
    // Un punto por cada tres pasos (15 min): más no se distinguen en la pantalla.
    return day.totals.flatMap((p, i) =>
      i % 3 !== 0
        ? []
        : [
            {
              x: i / day.steps,
              empty: p.empty,
              full: p.full,
              covered: p.known === 0 ? 0 : p.withData / p.known,
            },
          ],
    );
  }, [day, rhythmData, view.kind]);

  // --- Título de la pestaña ---------------------------------------------------------------------
  useEffect(() => {
    const what =
      selected !== undefined
        ? stationName(selected)
        : view.about
          ? t().source.limits
          : lens === 'state'
            ? null
            : t().lens[lens].name;
    document.title = what === null ? 'Barcelona Pulse' : `${what} · Barcelona Pulse`;
  }, [selected, view.about, lens]);

  const totals = day?.totals[dayStep];
  /** En Ritmos, la hora que se ve de un día típico; sin ella si a esa hora no hay dato. */
  const typicalHour = rhythmData === null ? undefined : points[hour];
  const typicalNow =
    typicalHour === undefined || typicalHour.covered === 0 ? undefined : typicalHour;
  const openAbout = source?.kind === 'observed' ? view.openAbout : null;
  const pace = playing ? ((5 * MINUTE) / (speed * MINUTE)) * 1000 * 1.05 : null;

  const dayLine =
    day === null ? null : (
      <p className="headline__day">
        {formatLocalDay(day.day)}
        <span>
          {day.source.kind === 'synthetic'
            ? t().headline.demo
            : moment.fresh
              ? t().headline.recent
              : t().headline.past}
        </span>
      </p>
    );

  let headline: ReactNode = null;
  if (storyOpen && story !== null) {
    headline = null;
  } else if (lens === 'coverage') {
    headline = (
      <Headline big={scenario.shown === undefined ? ' ' : figuresOf(scenario.shown).scenarioShare}>
        <CoverageHeadline state={scenario} />
      </Headline>
    );
  } else if (lens === 'rhythm') {
    headline = (
      <Headline big={<BigHour hour={hour} />}>
        <p className="headline__day">
          {t().rhythm.typical[view.kind]}
          <span>{source?.kind === 'synthetic' ? t().headline.demo : t().headline.past}</span>
        </p>
        {!close && typicalNow !== undefined && (
          <p className="headline__text">
            {t().rhythm.now(percentText(typicalNow.empty), percentText(typicalNow.full))}
          </p>
        )}
      </Headline>
    );
  } else if (day !== null) {
    const districts = balance === null ? null : storyDistricts(balance.districts);
    headline = (
      <Headline
        big={
          lens === 'change' ? (
            <span className="headline__range">
              {fromTime}
              <small>{t().balance.to}</small>
              {toClock}
            </span>
          ) : (
            <BigClock clock={clock} />
          )
        }
        action={
          lens === 'state' &&
          !close &&
          !mapless &&
          story !== null && (
            <button
              ref={storyButton}
              type="button"
              className="button button--strong headline__story"
              onClick={openStory}
            >
              <PlayIcon size={16} />
              {t().story.open}
            </button>
          )
        }
      >
        {dayLine}
        {!close && (
          <p className="headline__text">
            {lens === 'change' && balance !== null
              ? districts !== null && (districts.gainers.length > 0 || districts.losers.length > 0)
                ? t().balance.story(districts.gainers, districts.losers)
                : t().balance.none
              : totals === undefined || totals.withData === 0
                ? t().headline.noData
                : t().headline.state(
                    totals.empty,
                    totals.full,
                    totals.bikes === null ? null : formatWhole(totals.bikes),
                  )}
          </p>
        )}
      </Headline>
    );
  }

  const tip = (id: number): ReactNode => {
    if (lens === 'coverage') {
      const s = stations.find((x) => x.id === id);
      return s === undefined ? null : (
        <StationFlag station={{ name: s.name, address: s.address }} />
      );
    }
    if (rhythmData !== null) {
      const s = rhythmData.stations.find((x) => x.id === id);
      if (s === undefined) return null;
      const operating = s[view.kind].operating[hour] ?? 0;
      return (
        <StationFlag
          station={{ name: s.name, address: s.address }}
          detail={
            operating === 0
              ? t().rhythm.noData
              : t().rhythm.tip(
                  percentText((s[view.kind].empty[hour] ?? 0) / operating),
                  percentText((s[view.kind].full[hour] ?? 0) / operating),
                )
          }
        />
      );
    }
    const s = stations.find((x) => x.id === id);
    if (s === undefined) return null;
    const delta = balance?.deltaById.get(id);
    return (
      <StationFlag
        station={s}
        detail={
          balance === null
            ? undefined
            : delta == null
              ? t().balance.key.nodata
              : t().balance.tip(signed(delta))
        }
      />
    );
  };

  // --- El panel ---------------------------------------------------------------------------------
  let body: ReactNode;
  if (sourcesState.status === 'error') {
    body = (
      <Problem text={`${m.sourcesError} ${sourcesState.error.message}`} onRetry={retrySources} />
    );
  } else if (sourcesState.status === 'ready' && (source === undefined || moment.day === null)) {
    body = (
      <div className="panel__status">
        <p>{m.noData}</p>
        <p className="note">{m.noDataHint(<code>docker compose run --rm api ingest demo</code>)}</p>
      </div>
    );
  } else if (moment.state.status === 'error') {
    body = (
      <Problem text={`${m.stationsError} ${moment.state.error.message}`} onRetry={moment.retry} />
    );
  } else if (day === null || source === undefined) {
    body = (
      <p className="panel__status" role="status">
        {m.loading}
      </p>
    );
  } else if (selected !== undefined) {
    body = (
      <StationDetail
        station={selected}
        all={stations}
        day={day}
        clock={clock}
        at={at}
        moving={playing}
        days={moment.days}
        figures={numberMode}
        onBack={backToList}
        onSelect={selectInPanel}
        focusOnOpen={focusStation}
        onFocused={() => {
          setFocusStation(false);
        }}
      />
    );
  } else if (lens === 'coverage') {
    body = (
      <CoveragePanel
        state={scenario}
        areas={areas}
        stations={stations}
        tool={tool}
        onTool={setTool}
      />
    );
  } else if (lens === 'rhythm') {
    body =
      rhythm.state.status === 'error' ? (
        <Problem
          text={`${t().rhythm.failed} ${rhythm.state.error.message}`}
          onRetry={rhythm.retry}
        />
      ) : rhythmData === null ? (
        <p className="panel__status" role="status">
          {t().rhythm.loading}
        </p>
      ) : (
        <RhythmPanel
          rhythm={rhythmData}
          kind={view.kind}
          onKind={view.setKind}
          hour={hour}
          scheme={scheme}
          selectedId={selectedId}
          onHour={(h) => {
            clock.pause();
            clock.seek(Date.parse(instantOf(day.day, `${String(h).padStart(2, '0')}:00`)));
          }}
          onSelect={selectInPanel}
        />
      );
  } else if (lens === 'change' && balance !== null) {
    body = (
      <BalancePanel
        from={fromTime}
        to={toClock}
        onFrom={view.setFrom}
        onTo={(time) => {
          clock.pause();
          clock.seek(Date.parse(instantOf(day.day, time)));
        }}
        balance={balance}
        selectedId={selectedId}
        onSelect={selectInPanel}
      />
    );
  } else {
    body = (
      <NetworkPanel
        stations={lateStations}
        matches={listed}
        at={at}
        view={{ ...network, district: activeDistrict }}
        onView={patchNetwork}
        bounds={bounds}
        mapless={mapless}
        nearMe={nearMe}
        selectedId={selectedId}
        onSelect={selectInPanel}
        notices={
          (missingStation !== null || moment.missingDay !== null || day.truncated) && (
            <div className="network__link-notice" role="status">
              {missingStation !== null && <p>{m.linkStationMissing(missingStation)}</p>}
              {moment.missingDay !== null && (
                <p>
                  {m.linkDayMissing(
                    /^\d{4}-\d\d-\d\d$/.test(moment.missingDay)
                      ? formatLocalDay(moment.missingDay)
                      : moment.missingDay,
                  )}
                </p>
              )}
              {day.truncated && <p>{m.truncated}</p>}
            </div>
          )
        }
      />
    );
  }

  const changeLens = (next: typeof lens) => {
    setStoryOpen(false);
    setTool(null);
    setDrag(null);
    if (next === 'change' && day !== null) {
      // De la hora que se ve hacia atrás no siempre hay sitio: se parte de la punta de la mañana.
      if (Date.parse(at) - day.from < 60 * MINUTE) {
        clock.seek(Date.parse(instantOf(day.day, DEFAULT_TO)));
      }
    }
    if (mobile) setDetent(next === 'state' ? deck.detent : 'half');
    view.setLens(next);
    panel.current?.scrollTo({ top: 0 });
  };

  const marked = storyOpen ? storyStation : selectedId;
  const onMapStatus = (status: MapStatus) => {
    setMapStatus(status);
    // Sin mapa, en el teléfono la hoja baja no dejaría ver nada.
    if (status === 'unsupported' || status === 'failed') setDetent('half');
  };

  return (
    <div
      className="app"
      data-lens={lens}
      data-detent={mobile ? deck.detent : undefined}
      data-story={storyOpen ? '' : undefined}
      style={{ '--deck': `${String(deck.height)}px` } as React.CSSProperties}
    >
      <MapBoundary
        onError={() => {
          onMapStatus('failed');
        }}
      >
        <Suspense fallback={null}>
          <CityMap
            clock={clock}
            bars={bars}
            pace={pace}
            frame={frame}
            frameKey={frameKey}
            padding={padding}
            selectedId={marked}
            flag={
              // Con el relato, o en el teléfono con la ficha abierta debajo, repetiría lo mismo.
              marked === null || storyOpen || (mobile && deck.detent !== 'low') ? null : tip(marked)
            }
            tip={tip}
            me={me}
            onSelect={(id) => {
              if (lens === 'coverage') return;
              if (id !== null) select(id, 'map');
              else if (view.stationKey !== null) closeStation();
            }}
            onStatus={onMapStatus}
            onReady={setHandle}
            onBounds={(next) => {
              setBounds(next);
              setClose((handle?.map.getZoom() ?? 0) > CLOSE_ZOOM);
            }}
            onTopView={setTopView}
            onScheme={setScheme}
          />
        </Suspense>
      </MapBoundary>
      {covering && (
        <ScenarioLayers
          handle={handle}
          result={scenario.shown}
          scenario={scenario.scenario}
          stations={stations}
          tool={tool}
          drag={drag}
          onDrag={setDrag}
          actions={scenario}
        />
      )}
      {covering && (
        <KeyboardAim
          handle={handle}
          tool={tool}
          padding={padding}
          scenario={scenario.scenario}
          stations={stations}
          onDrag={setDrag}
          actions={scenario}
        />
      )}
      <MapMessage status={mapStatus} />

      <Masthead onAbout={openAbout} shareWithoutCamera={me !== null} />
      {!mobile && <LensTabs lens={lens} onLens={changeLens} />}
      {headline}
      {storyOpen && story !== null && day !== null && (
        <StoryPlayer
          story={story}
          day={day}
          clock={clock}
          handle={handle}
          onStation={setStoryStation}
          onClose={() => {
            storyClosed.current = true;
            setStoryOpen(false);
          }}
          onWholeCity={() => {
            handle?.frame(frame);
          }}
        />
      )}
      {handle !== null && (
        <MapTools
          handle={handle}
          topView={topView}
          onFrame={() => {
            handle.frame(mobile ? centralStations(stations) : stations);
          }}
        />
      )}

      <div
        className="deck"
        data-dragging={deck.dragging ? '' : undefined}
        data-detent={deck.detent}
      >
        {mobile && (
          <button
            type="button"
            className="deck__handle"
            aria-expanded={deck.detent !== 'low'}
            aria-label={deck.detent === 'low' ? t().deck.open : t().deck.close}
            {...deck.handle}
          />
        )}
        {lens !== 'coverage' && (
          <DayBar
            clock={clock}
            days={moment.days}
            day={moment.day}
            shapes={shapes}
            onPickDay={(d) => {
              moment.goTo(d);
            }}
            picker={
              lens === 'rhythm' ? (
                <span className="day-bar__typical">{t().rhythm.typicalShort[view.kind]}</span>
              ) : undefined
            }
          >
            <Horizon
              clock={clock}
              from={day?.from ?? clock.bounds.from}
              to={day?.to ?? clock.bounds.from + 24 * 60 * MINUTE}
              points={points}
              format={(v) => (rhythmData === null ? formatWhole(v) : percentText(v))}
              compact={mobile}
              least={rhythmData === null ? 8 : 0.08}
              valueText={
                typicalNow !== undefined
                  ? `${toClock}. ${t().rhythm.now(percentText(typicalNow.empty), percentText(typicalNow.full))}`
                  : totals === undefined || totals.withData === 0
                    ? `${toClock}. ${t().day.noData}`
                    : t().day.value(toClock, totals.empty, totals.full)
              }
              start={
                changing
                  ? {
                      ms: startMs,
                      onChange: (ms) => {
                        view.setFrom(localClock(new Date(ms).toISOString()));
                      },
                    }
                  : undefined
              }
              overlay={
                moment.state.status === 'loading' && moment.day !== null ? t().day.loading : null
              }
            />
          </DayBar>
        )}
        {mobile && <LensTabs lens={lens} onLens={changeLens} />}
        <main className="panel surface" ref={panel} aria-label={t().lens[lens].name}>
          {body}
          {source !== undefined && (
            <Provenance
              source={source}
              sources={sources}
              onPick={(id) => {
                setSourceParam(id);
                writeParam(SOURCE_PARAM, id);
              }}
              onAbout={openAbout}
            />
          )}
        </main>
      </div>

      {view.about && source?.kind === 'observed' && day !== null && (
        <AboutSheet
          source={source}
          at={at}
          toleranceMinutes={day.toleranceMinutes}
          stations={stations}
          onClose={() => {
            view.closeAbout();
          }}
          onPickDay={(d) => {
            view.closeAbout(true);
            moment.goTo(d);
          }}
          onSelect={(id) => {
            view.closeAbout(true);
            select(id, 'panel');
          }}
        />
      )}
    </div>
  );
}

/** El cambio entre dos pasos del día, sin repetirlo en cada fotograma. */
function useBalance(day: Day | null, from: number, to: number) {
  return useMemo(
    () =>
      day === null ? null : computeBalance({ stations: day.at(from) }, { stations: day.at(to) }),
    [day, from, to],
  );
}

function BigHour({ hour }: { hour: number }) {
  return <span className="headline__clock">{t().rhythm.bigHour(hour)}</span>;
}

function Problem({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="panel__status" role="alert">
      <p>{text}</p>
      <button type="button" className="button" onClick={onRetry}>
        {t().app.retry}
      </button>
    </div>
  );
}
