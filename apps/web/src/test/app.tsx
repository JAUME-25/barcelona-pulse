import { cleanup, render } from '@testing-library/react';
import { vi } from 'vitest';
import type {
  CoverageRequest,
  CoverageResponse,
  DayResponse,
  DaysResponse,
  IngestionsResponse,
  NearbyResponse,
  RhythmResponse,
  SourceSummary,
  StationItem,
  StationPatternResponse,
  StationVersionItem,
  StudyAreaItem,
  TimelinePoint,
  TimelineResponse,
} from '../api/client';
import { App } from '../app/App';
import { Root } from '../app/Root';
import { forgetDays } from '../features/day/useDay';
import { forgetRhythm } from '../features/rhythm/useRhythm';
import { forgetStationDetails } from '../features/stations/stationDetails';
import { forgetPatterns } from '../features/stations/usePattern';
import { distanceMeters } from '../features/stations/distance';
import { forgetTrips } from '../features/trip/useNearby';
import { setLang } from '../i18n';
import { LanguageRoot } from '../i18n/LanguageRoot';
import { dayResponse, stationFixture, type StateAt } from './fixtures';

// La API de las pruebas de la aplicación: responde a partir de unas estaciones y apunta lo pedido.

/** Las estaciones de la demo: con bicis, sin dato reciente y cerrada. */
export const demoStations = [
  stationFixture({ id: 11, sourceStationId: 'demo-001', name: 'Pl. de Catalunya' }),
  stationFixture({
    id: 12,
    sourceStationId: 'demo-024',
    name: 'Pl. de Lesseps',
    state: {
      freshness: 'stale',
      status: 'unknown',
      lastObservedAt: '2026-03-10T06:45:00+00:00',
      bikesAvailable: null,
      mechanicalBikesAvailable: null,
      ebikesAvailable: null,
      docksAvailable: null,
      bikesDisabled: null,
      docksDisabled: null,
    },
  }),
  stationFixture({
    id: 13,
    sourceStationId: 'demo-013',
    name: 'Pl. de la Barceloneta',
    altitude: 2.4,
    state: { status: 'closed', bikesAvailable: 0, docksAvailable: 0, docksDisabled: 27 },
  }),
];

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

const ref = ({ id, kind, name, attribution, license, url }: SourceSummary) => ({
  id,
  kind,
  name,
  attribution,
  license,
  url,
});

/** Medianoche de Barcelona de un día, en UTC. */
export function midnight(day: string): string {
  const summer = day > '2026-03-29' && day <= '2026-10-25';
  const ms = Date.parse(`${day}T00:00:00Z`) - (summer ? 2 : 1) * 3_600_000;
  return new Date(ms).toISOString().replace('.000Z', '+00:00');
}

export function versionOf(
  station: StationItem,
  extra: Partial<StationVersionItem> = {},
): StationVersionItem {
  const { name, address, district, neighbourhood, longitude, latitude, capacity, altitude } =
    station;
  return {
    name,
    address,
    district,
    neighbourhood,
    longitude,
    latitude,
    capacity,
    altitude,
    validFrom: null,
    validTo: null,
    firstSeenAt: '2026-03-10T06:00:00+00:00',
    ...extra,
  };
}

/** Una línea temporal con todo el día informado menos de 03:00 a 04:00 UTC. */
function timelineFor(source: SourceSummary, url: URL): TimelineResponse {
  const from = Date.parse(url.searchParams.get('from') ?? '');
  const to = Date.parse(url.searchParams.get('to') ?? '');
  const step = Number(url.searchParams.get('step')) * 60_000;
  const points: TimelinePoint[] = [];
  for (let t = from; t < to; t += step) {
    const silent = new Date(t).getUTCHours() === 3;
    points.push({
      at: new Date(t).toISOString(),
      stationsKnown: 3,
      stationsWithData: silent ? 0 : 3,
      stationsCounted: silent ? 0 : 2,
      stationsEmpty: 0,
      stationsFull: 0,
      bikesAvailable: silent ? null : 20,
      docksAvailable: silent ? null : 30,
      stationsCountedEbikes: silent ? 0 : 2,
      ebikesAvailable: silent ? null : 8,
    });
  }
  return {
    source: ref(source),
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    stepMinutes: step / 60_000,
    toleranceMinutes: 30,
    points,
  };
}

/** El 20 de agosto importado dos veces: la primera con todo nuevo y la segunda con todo repetido. */
function ingestionsFor(source: SourceSummary): IngestionsResponse {
  const base = {
    runs: 1,
    startedAt: '2026-10-05T20:00:00+00:00',
    finishedAt: '2026-10-05T20:00:30+00:00',
    coveredFrom: '2026-08-19T22:00:00+00:00',
    coveredTo: '2026-08-20T22:00:00+00:00',
    days: ['2026-08-20'],
    purgedAt: null,
    stationsReceived: 549,
    stationsRejected: 0,
    stationVersionsCreated: 549,
    observationsReceived: 155_364,
  };
  return {
    source: ref(source),
    ingestions: [
      {
        ...base,
        id: 1,
        status: 'succeeded_with_issues',
        observationsAccepted: 154_389,
        observationsDuplicate: 773,
        observationsConflicting: 202,
        observationsRejected: 2,
        rejections: [{ recordKind: 'observation', reason: 'negative_count', count: 2 }],
      },
      {
        ...base,
        id: 2,
        status: 'succeeded',
        observationsAccepted: 0,
        observationsDuplicate: 154_389,
        observationsConflicting: 0,
        observationsRejected: 0,
        rejections: [],
      },
    ],
  };
}

export const barcelona: StudyAreaItem = {
  id: 'barcelona',
  name: 'Barcelona',
  kind: 'municipality',
  areaSquareMeters: 100_000_000,
  source: 'prueba',
  attribution: 'prueba',
  license: null,
  note: null,
};

/** La red base cubre la mitad del área y cada estación quitada resta 100 000 m². */
function coverageFor(source: SourceSummary, network: number, body: CoverageRequest) {
  const removed = body.removed ?? [];
  const lost = removed.length * 100_000;
  const base = 50_000_000;
  return {
    model: { name: 'cobertura-geometrica', version: 1, assumptions: ['No es una isócrona.'] },
    reference: {
      source: ref(source),
      at: '2026-03-10T09:00:00+00:00',
      atBasis: 'now',
      stations: network,
    },
    studyArea: barcelona,
    radiusMeters: body.radiusMeters,
    added: body.added ?? [],
    moved: body.moved ?? [],
    removed,
    base: { stations: network, coveredSquareMeters: base, coveredShare: 0.5 },
    scenario: {
      stations: network - removed.length,
      coveredSquareMeters: base - lost,
      coveredShare: (base - lost) / barcelona.areaSquareMeters,
    },
    difference: { gainedSquareMeters: 0, lostSquareMeters: lost },
    geometries: {
      studyArea: null,
      base: null,
      scenario: null,
      gained: null,
      lost: null,
      reach: [],
    },
  } satisfies CoverageResponse;
}

const every = <T,>(value: T) => Array.from({ length: 24 }, () => value);

/** Un ritmo en que la primera estación se queda sin bicis de 8 a 9 cuatro de cada cinco veces. */
function rhythmFor(source: SourceSummary, stations: readonly StationItem[]): RhythmResponse {
  const hours = (empty: number) => ({
    operating: every(200),
    empty: every(0).map((_, h) => (h === 8 ? empty : 0)),
    few: every(0),
    full: every(0),
    fill: every(50).map((f, h) => (h === 8 && empty > 0 ? 10 : f)),
  });
  return {
    source: ref(source),
    stepMinutes: 15,
    toleranceMinutes: 30,
    weekdays: source.days,
    weekendDays: [],
    stations: stations.map(({ id, sourceStationId, name, longitude, latitude, ...s }, i) => ({
      id,
      sourceStationId,
      name,
      address: s.address,
      district: s.district,
      neighbourhood: s.neighbourhood,
      longitude,
      latitude,
      capacity: s.capacity,
      altitude: s.altitude,
      weekday: hours(i === 0 ? 160 : 0),
      weekend: { ...hours(0), operating: every(0), fill: every(null) },
    })),
  };
}

function patternFor(source: SourceSummary, url: URL): StationPatternResponse {
  const id = Number(url.pathname.split('/')[3]);
  return {
    source: ref(source),
    stationId: id,
    sourceStationId: String(id),
    stepMinutes: 15,
    toleranceMinutes: 30,
    fewBikesMax: 3,
    weekdays: [],
    weekendDays: [],
    hours: [],
  };
}

/** Un día entero con lo mismo a cualquier hora: un carácter por día. */
export type NearbyCodes = Record<string, { pickup: string; dropoff: string }>;

/** Lo que pasó cada día en una estación y en las que tiene a menos de 400 m. */
function nearbyFor(
  source: SourceSummary,
  station: StationItem,
  stations: readonly StationItem[],
  codes: NearbyCodes,
  dayType: NearbyResponse['dayType'],
): NearbyResponse {
  const steps = 312;
  const every24h = (text: string) => Array.from(text, (c) => c.repeat(steps));
  const around = stations
    .map((s) => ({ s, distance: distanceMeters(station, s) }))
    .filter(({ distance }) => distance <= 400)
    .sort((a, b) => a.distance - b.distance);
  return {
    source: ref(source),
    sourceStationId: station.sourceStationId,
    radiusMeters: 400,
    dayType,
    days: source.days,
    stepMinutes: 5,
    steps,
    toleranceMinutes: source.toleranceMinutes,
    stations: around.map(({ s, distance }) => {
      const code = codes[s.sourceStationId];
      const always = '1'.repeat(source.days.length);
      return {
        id: s.id,
        sourceStationId: s.sourceStationId,
        name: s.name,
        address: s.address,
        district: s.district,
        neighbourhood: s.neighbourhood,
        longitude: s.longitude,
        latitude: s.latitude,
        capacity: s.capacity,
        distanceMeters: distance,
        lastSeenAt: source.period?.to ?? s.lastSeenAt,
        pickup: every24h(code?.pickup ?? always),
        dropoff: every24h(code?.dropoff ?? always),
      };
    }),
  };
}

export interface ApiOptions {
  sources: SourceSummary[];
  /** Las mismas en todas las fuentes y días. */
  stations?: readonly StationItem[];
  /** El estado de cada una en cada paso; sin él, siempre el suyo. */
  stateAt?: StateAt;
  day?: Partial<DayResponse>;
  versions?: (station: StationItem) => StationVersionItem[];
  /** Qué pasó cada día en cada estación (por su id en la fuente); sin ella, siempre bien. */
  nearby?: NearbyCodes;
  /** Lo que responde algo distinto a lo de siempre; undefined, lo de siempre. */
  override?: (path: string, url: URL, input: Request) => Response | undefined;
}

export interface FakeApi {
  requests: URL[];
  /** Los escenarios de cobertura que se han pedido. */
  coverage: CoverageRequest[];
}

export function mockApi({
  sources,
  stations = demoStations,
  stateAt,
  day: overrides = {},
  versions = (s) => [versionOf(s)],
  nearby = {},
  override,
}: ApiOptions): FakeApi {
  const log: FakeApi = { requests: [], coverage: [] };
  const answer = async (input: Request): Promise<Response> => {
    const url = new URL(input.url);
    log.requests.push(url);
    const path = url.pathname;
    if (path === '/api/scenarios/coverage') {
      log.coverage.push((await input.clone().json()) as CoverageRequest);
    }
    const special = override?.(path, url, input);
    if (special !== undefined) return special;
    if (path === '/api/sources') return json(sources);
    if (path === '/api/study-areas') return json([barcelona]);
    if (path === '/api/stations') {
      const first = sources.find((s) => s.id === url.searchParams.get('source')) ?? sources[0];
      if (first !== undefined) {
        return json({
          source: ref(first),
          at: url.searchParams.get('at') ?? '',
          atBasis: 'requested',
          toleranceMinutes: first.toleranceMinutes,
          stations,
        });
      }
    }
    const [, , group, id = '', what, day] = path.split('/');
    const source = sources.find((s) => s.id === id) ?? sources[0];
    if (source === undefined) return json({ title: 'Sin fuentes' }, 404);
    if (path === '/api/scenarios/coverage') {
      const body = log.coverage.at(-1);
      if (body !== undefined) return json(coverageFor(source, stations.length, body));
    }
    if (group === 'sources' && what === 'days' && day !== undefined) {
      return json(
        dayResponse(source, day, overrides.from ?? midnight(day), stations, stateAt, overrides),
      );
    }
    if (group === 'sources' && what === 'days') {
      const days = source.days.map((d) => ({
        day: d,
        hours: every(0).map((_, hour) => ({
          hour,
          withData: 3,
          empty: hour === 8 ? 2 : 1,
          full: 0,
          bikes: 20,
        })),
      }));
      return json({ source: ref(source), days } satisfies DaysResponse);
    }
    if (group === 'sources' && what === 'stations' && path.endsWith('/nearby')) {
      const asked = stations.find((s) => s.sourceStationId === decodeURIComponent(day ?? ''));
      if (asked === undefined) return json({ title: 'No existe esa estación' }, 404);
      const kind = url.searchParams.get('days') === 'day_off' ? 'day_off' : 'workday';
      return json(nearbyFor(source, asked, stations, nearby, kind));
    }
    if (group === 'sources' && what === 'rhythm') return json(rhythmFor(source, stations));
    if (group === 'sources' && what === 'timeline') return json(timelineFor(source, url));
    if (group === 'sources' && what === 'ingestions') return json(ingestionsFor(source));
    if (group === 'stations' && what === 'pattern') return json(patternFor(source, url));
    const station = stations.find((s) => s.id === Number(id));
    if (group === 'stations' && what === undefined && station !== undefined) {
      const at = url.searchParams.get('at') ?? '';
      const step = Math.floor((Date.parse(at) - Date.parse(midnight(at.slice(0, 10)))) / 300_000);
      const state = stateAt?.(station, ((step % 288) + 288) % 288) ?? station.state;
      return json({
        source: ref(source),
        at,
        atBasis: 'requested',
        toleranceMinutes: source.toleranceMinutes,
        station: { ...station, state },
        versions: versions(station),
      });
    }
    return json({ title: `Petición inesperada: ${path}` }, 500);
  };
  vi.stubGlobal('fetch', vi.fn(answer));
  // jsdom no dibuja: el rayado de Cobertura solo necesita un lienzo que no falle.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      new Proxy(
        {},
        { get: () => () => ({ data: [] }), set: () => true },
      ) as unknown as CanvasRenderingContext2D,
  );
  return log;
}

export function renderApp(query = '') {
  window.history.replaceState(null, '', `/${query}`);
  return render(<LanguageRoot>{(lang) => <App key={lang} />}</LanguageRoot>);
}

/** La aplicación como la abre el navegador: la portada o la ciudad, según la dirección. */
export function renderRoot(query = '') {
  window.history.replaceState(null, '', `/${query}`);
  return render(<LanguageRoot>{(lang) => <Root key={lang} />}</LanguageRoot>);
}

export const param = (name: string) => new URLSearchParams(window.location.search).get(name);

/** Lo que dice el titular, seguido. */
export const headline = () =>
  document.querySelector('.headline')?.textContent.replace(/\s+/g, ' ').trim() ?? '';

export function resetApp(): void {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setLang('es');
  forgetDays();
  forgetRhythm();
  forgetStationDetails();
  forgetPatterns();
  forgetTrips();
  localStorage.clear();
  // jsdom no trae geolocalización: las pruebas de «Cerca de mí» la ponen y aquí se quita siempre.
  Reflect.deleteProperty(navigator, 'geolocation');
  window.history.replaceState(null, '', '/');
}
