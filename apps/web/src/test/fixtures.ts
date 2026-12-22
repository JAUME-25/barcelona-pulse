import type {
  DayResponse,
  SourceSummary,
  StationItem,
  StationsResponse,
  StationState,
} from '../api/client';

type StationOverrides = Partial<Omit<StationItem, 'state'>> & { state?: Partial<StationState> };

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const count = (n: number | null) =>
  n === null ? '_' : n < 62 ? DIGITS.charAt(n) : String.fromCharCode(0xc0 + n - 62);

function code(s: StationState): string {
  if (s.freshness === 'stale') return 's';
  if (s.freshness === 'none') return 'n';
  if (s.status === 'maintenance') return 'm';
  if (s.status === 'closed') return 'c';
  if (s.status === 'planned') return 'p';
  if (s.status === 'unknown') return 'u';
  return s.isRenting === false || s.isReturning === false ? 'x' : 'i';
}

/** El estado de una estación en un paso; null si a esa hora la fuente no la lista. */
export type StateAt = (station: StationItem, step: number) => StationState | null;

/** Un día entero como lo da la API, a partir de estaciones y de su estado en cada paso. */
export function dayResponse(
  source: SourceSummary,
  day: string,
  from: string,
  stations: readonly StationItem[],
  stateAt: StateAt = (s) => s.state,
  overrides: Partial<DayResponse> = {},
): DayResponse {
  const steps = overrides.steps ?? 288;
  const elapsed = overrides.elapsed ?? steps;
  const { id, kind, name, attribution, license, url } = source;
  return {
    source: { id, kind, name, attribution, license, url },
    day,
    from,
    stepMinutes: 5,
    steps,
    elapsed,
    toleranceMinutes: source.toleranceMinutes,
    truncated: false,
    stations: stations.map((station) => {
      const attributes: Partial<StationItem> = { ...station };
      delete attributes.state;
      delete attributes.metadataAssumed;
      const series = Array.from({ length: elapsed }, (_, step) => stateAt(station, step));
      const join = (value: (s: StationState) => string) =>
        series.map((s) => (s === null ? '-' : value(s))).join('');
      return {
        ...(attributes as Omit<StationItem, 'state' | 'metadataAssumed'>),
        assumedUntil: station.metadataAssumed ? '2100-01-01T00:00:00+00:00' : null,
        states: join(code),
        bikes: join((s) => count(s.bikesAvailable)),
        ebikes: join((s) => count(s.ebikesAvailable)),
        docks: join((s) => count(s.docksAvailable)),
      };
    }),
    ...overrides,
  };
}

export function stationFixture(overrides: StationOverrides = {}): StationItem {
  const { state, ...rest } = overrides;
  return {
    id: 1,
    sourceStationId: 'demo-001',
    name: 'Pl. de Catalunya',
    address: null,
    district: null,
    neighbourhood: null,
    longitude: 2.1699,
    latitude: 41.387,
    capacity: 27,
    altitude: null,
    metadataAssumed: false,
    // Publicada por la fuente todo 2026: ni alta ni baja, sean cuales sean los días importados.
    firstSeenAt: '2026-01-01T00:00:00+00:00',
    lastSeenAt: '2026-12-31T00:00:00+00:00',
    ...rest,
    state: {
      freshness: 'current',
      lastObservedAt: '2026-03-10T09:00:00+00:00',
      status: 'in_service',
      bikesAvailable: 10,
      mechanicalBikesAvailable: 6,
      ebikesAvailable: 4,
      docksAvailable: 15,
      bikesDisabled: 0,
      docksDisabled: 1,
      isRenting: true,
      isReturning: true,
      qualityFlags: [],
      ...state,
    },
  };
}

export const demoSource: SourceSummary = {
  id: 'demo',
  kind: 'synthetic',
  name: 'Demo sintética',
  attribution: 'Datos sintéticos de Barcelona Pulse.',
  license: null,
  url: null,
  toleranceMinutes: 30,
  stationCount: 3,
  period: {
    from: '2026-03-10T06:00:00+00:00',
    to: '2026-03-10T09:00:00+00:00',
    observationCount: 30,
  },
  days: ['2026-03-10'],
  lastIngestion: null,
};

export const observedSource: SourceSummary = {
  id: 'bicing-bcn',
  kind: 'observed',
  name: 'Bicing, histórico del Ajuntament de Barcelona',
  attribution: 'Fuente de los datos: Ayuntamiento de Barcelona.',
  license: 'CC BY 4.0',
  url: 'https://opendata-ajuntament.barcelona.cat/data/es/dataset/estat-estacions-bicing',
  toleranceMinutes: 15,
  stationCount: 3,
  period: {
    from: '2026-08-19T22:00:00+00:00',
    to: '2026-08-20T21:55:02+00:00',
    observationCount: 300,
  },
  days: ['2026-08-20'],
  lastIngestion: null,
};

export function stationsResponse(
  stations: StationItem[],
  overrides: Partial<StationsResponse> = {},
): StationsResponse {
  return {
    source: {
      id: 'demo',
      kind: 'synthetic',
      name: 'Demo sintética',
      attribution: 'Datos sintéticos de Barcelona Pulse.',
      license: null,
      url: null,
    },
    at: '2026-03-10T09:00:00+00:00',
    atBasis: 'latest_observation',
    toleranceMinutes: 30,
    count: stations.length,
    truncated: false,
    stations,
    ...overrides,
  };
}
