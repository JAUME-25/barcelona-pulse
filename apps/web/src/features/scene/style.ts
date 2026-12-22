import medium from '@fontsource/archivo/files/archivo-latin-500-normal.woff2?url';
import mediumItalic from '@fontsource/archivo/files/archivo-latin-500-italic.woff2?url';
import bold from '@fontsource/archivo/files/archivo-latin-700-normal.woff2?url';
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import { bySchemeExpression, HALO, INK, lit, MODEL, SOFT_INK } from './light';

/**
 * El mapa base, escrito entero para la maqueta: pocas capas, blancas, que toman el color de la luz
 * de la hora (estado global `light`). Los datos son teselas vectoriales de OpenStreetMap con el
 * esquema de OpenMapTiles (OpenFreeMap) y un relieve propio con las alturas de Barcelona.
 */

export const TILES_URL = 'https://tiles.openfreemap.org/planet';
/** Relieve de Barcelona (scripts/build-relief.mjs), servido con la web. */
const RELIEF_TILES = '/relief/{z}/{x}/{y}.png';
const RELIEF_ATTRIBUTION =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a>';

export const BUILDINGS_LAYER = 'bp-buildings';
export const BIKE_LANES_LAYER = 'bp-bike-lanes';
/** La primera etiqueta de calle: lo que se pinta en el suelo va debajo. */
export const FIRST_LABEL = 'bp-street-minor-name';
/** La primera etiqueta que va por encima de las columnas. */
export const FIRST_TOP_LABEL = 'bp-parks';
export const TRANSIT_IMAGE = 'bp-transit';

const TEXT = ['Archivo Medium'];
const TEXT_BOLD = ['Archivo Bold'];
const TEXT_ITALIC = ['Archivo Medium Italic'];

const LINE = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const inClass = (...classes: string[]) => ['match', ['get', 'class'], classes, true, false];
const all = (...filters: unknown[]) => ['all', ...filters] as FilterSpecification;

const width = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification;
const linear = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], ...stops] as unknown as ExpressionSpecification;

/** El nombre local (el de la placa de la calle), siempre texto. */
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name'], ['get', 'name_en'], ''];

/** Quita el prefijo si el nombre empieza por él (MapLibre no tiene «replace»). */
function withoutPrefixes(
  pairs: readonly (readonly [string, string])[],
  input: ExpressionSpecification,
): ExpressionSpecification {
  const branches = pairs.flatMap(([prefix, replacement]) => [
    ['==', ['index-of', prefix, input], 0],
    ['concat', replacement, ['slice', input, prefix.length]],
  ]);
  return ['case', ...branches, input] as unknown as ExpressionSpecification;
}

/**
 * Nombres de calle como en los planos de Barcelona: «Mallorca», «Av. Diagonal», «Pg. de Gràcia».
 * Con «Carrer de» delante no cabían en las calles cortas. Las abreviaturas son las de las
 * estaciones (`names.ts`).
 */
export const STREET_NAME = withoutPrefixes(
  [
    ['Carrer de les ', ''],
    ['Carrer de la ', ''],
    ["Carrer de l'", ''],
    ['Carrer de l’', ''],
    ['Carrer dels ', ''],
    ['Carrer del ', ''],
    ['Carrer de ', ''],
    ["Carrer d'", ''],
    ['Carrer d’', ''],
    ['Carrer ', ''],
    ['Avinguda ', 'Av. '],
    ['Passeig ', 'Pg. '],
    ['Plaça ', 'Pl. '],
    ['Passatge ', 'Ptge. '],
    ['Travessera ', 'Trav. '],
    ['Carretera ', 'Ctra. '],
  ],
  NAME,
);

const ink = bySchemeExpression(INK);
const softInk = bySchemeExpression(SOFT_INK);
const halo = bySchemeExpression(HALO);

const tiles = (id: string, sourceLayer: string) =>
  ({ id, source: 'openmaptiles', 'source-layer': sourceLayer }) as const;

const label = (size: ExpressionSpecification | number, font = TEXT) => ({
  'text-font': font,
  'text-size': size,
  'text-max-width': 8,
});

/** Los túneles no se ven desde arriba; lo demás, sí. */
const NOT_TUNNEL = ['!=', ['get', 'brunnel'], 'tunnel'];
const MAJOR = inClass('trunk', 'primary', 'secondary');

const GROUND: LayerSpecification[] = [
  { id: 'bp-land', type: 'background', paint: { 'background-color': lit(MODEL.land) } },
  {
    ...tiles('bp-wood', 'landcover'),
    type: 'fill',
    filter: all(inClass('wood')),
    paint: { 'fill-color': lit(MODEL.wood), 'fill-opacity': 0.75, 'fill-antialias': false },
  },
  {
    ...tiles('bp-grass', 'landcover'),
    type: 'fill',
    filter: all(inClass('grass')),
    paint: { 'fill-color': lit(MODEL.park), 'fill-opacity': 0.8 },
  },
  {
    ...tiles('bp-park', 'park'),
    type: 'fill',
    paint: { 'fill-color': lit(MODEL.park), 'fill-opacity': 0.45 },
  },
  {
    ...tiles('bp-landuse-park', 'landuse'),
    type: 'fill',
    filter: all(inClass('cemetery', 'pitch', 'stadium', 'playground')),
    paint: { 'fill-color': lit(MODEL.park), 'fill-opacity': 0.4 },
  },
  {
    id: 'bp-relief',
    type: 'hillshade',
    source: 'relief',
    paint: {
      // El sol del relieve es el de la hora: gira con él y baja con él.
      'hillshade-illumination-direction': [
        'global-state',
        'azimuth',
      ] as unknown as ExpressionSpecification,
      'hillshade-illumination-anchor': 'map',
      'hillshade-shadow-color': lit(MODEL.relief),
      'hillshade-highlight-color': lit(MODEL.reliefLit),
      'hillshade-accent-color': lit(MODEL.relief),
      'hillshade-exaggeration': linear(10, 0.62, 13, 0.5, 15, 0.3),
    },
  },
  {
    ...tiles('bp-water', 'water'),
    type: 'fill',
    filter: all(NOT_TUNNEL),
    paint: { 'fill-color': lit(MODEL.sea) },
  },
  {
    ...tiles('bp-waterway', 'waterway'),
    type: 'line',
    minzoom: 11,
    filter: all(NOT_TUNNEL, inClass('river', 'canal')),
    paint: { 'line-color': lit(MODEL.sea), 'line-width': width(11, 0.8, 16, 8) },
  },
  {
    ...tiles('bp-pier', 'transportation'),
    type: 'fill',
    filter: all(
      ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
      inClass('pier', 'bridge'),
    ),
    paint: { 'fill-color': lit(MODEL.land) },
  },
  {
    ...tiles('bp-aeroway', 'aeroway'),
    type: 'line',
    minzoom: 11,
    filter: all(LINE, inClass('runway', 'taxiway')),
    paint: { 'line-color': lit(MODEL.major), 'line-width': width(11, 2, 15, 18) },
  },
];

const ROADS: LayerSpecification[] = [
  {
    ...tiles('bp-rail', 'transportation'),
    type: 'line',
    minzoom: 12,
    filter: all(LINE, NOT_TUNNEL, inClass('rail', 'transit')),
    paint: { 'line-color': lit(MODEL.rail), 'line-width': width(12, 0.7, 17, 3) },
  },
  {
    ...tiles('bp-path', 'transportation'),
    type: 'line',
    minzoom: 14.5,
    filter: all(LINE, NOT_TUNNEL, inClass('path', 'track'), [
      '!=',
      ['get', 'subclass'],
      'cycleway',
    ]),
    paint: {
      'line-color': lit(MODEL.minor),
      'line-width': width(14.5, 0.6, 18, 5),
      'line-opacity': 0.7,
    },
  },
  {
    ...tiles('bp-minor', 'transportation'),
    type: 'line',
    minzoom: 12,
    filter: all(LINE, NOT_TUNNEL, inClass('minor', 'service', 'busway', 'tertiary')),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lit(MODEL.minor),
      'line-width': width(12, 0.35, 14, 1.8, 16, 7, 18, 20),
      'line-opacity': linear(12, 0.5, 13.5, 1),
    },
  },
  {
    ...tiles('bp-major', 'transportation'),
    type: 'line',
    filter: all(LINE, NOT_TUNNEL, MAJOR),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lit(MODEL.major),
      'line-width': width(10, 0.5, 12, 1.2, 14, 4, 16, 12, 18, 30),
    },
  },
  {
    ...tiles('bp-motorway', 'transportation'),
    type: 'line',
    filter: all(LINE, NOT_TUNNEL, inClass('motorway')),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lit(MODEL.major),
      'line-width': width(9, 0.7, 12, 2, 14, 5, 17, 20),
    },
  },
  {
    // Las plantas, antes de que salgan los volúmenes: el Eixample se reconoce por sus manzanas.
    ...tiles('bp-footprint', 'building'),
    type: 'fill',
    minzoom: 13,
    maxzoom: 14.6,
    paint: {
      'fill-color': lit(MODEL.building),
      'fill-opacity': linear(13, 0, 13.4, 1),
    },
  },
  {
    // Solo los carriles que OpenStreetMap dibuja aparte de la calzada: no están todos, y así se
    // dice en «Qué muestra y qué no».
    ...tiles(BIKE_LANES_LAYER, 'transportation'),
    type: 'line',
    minzoom: 13,
    filter: all(LINE, ['==', ['get', 'subclass'], 'cycleway']),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': lit(MODEL.bikeLane),
      'line-opacity': linear(13, 0, 13.6, 0.7, 15, 0.9),
      'line-width': width(13, 0.7, 15, 1.6, 18, 4),
    },
  },
];

const VOLUMES: LayerSpecification[] = [
  {
    ...tiles(BUILDINGS_LAYER, 'building'),
    type: 'fill-extrusion',
    minzoom: 13.5,
    filter: ['!=', ['get', 'hide_3d'], true] as FilterSpecification,
    paint: {
      'fill-extrusion-color': lit(MODEL.building),
      // Crecen del suelo al acercarse, en vez de aparecer de golpe.
      'fill-extrusion-height': [
        'interpolate',
        ['linear'],
        ['zoom'],
        13.5,
        0,
        14.6,
        ['coalesce', ['get', 'render_height'], 0],
      ],
      'fill-extrusion-base': [
        'interpolate',
        ['linear'],
        ['zoom'],
        13.5,
        0,
        14.6,
        ['coalesce', ['get', 'render_min_height'], 0],
      ],
      'fill-extrusion-opacity': linear(13.5, 0, 13.9, 0.94),
      'fill-extrusion-vertical-gradient': true,
    },
  },
];

const streetLabel = {
  'symbol-placement': 'line',
  'text-field': STREET_NAME,
  'text-pitch-alignment': 'map',
  'text-rotation-alignment': 'map',
  'text-padding': 1,
} as const;

/** Las calles, en el suelo: debajo de las columnas. */
const STREET_LABELS: LayerSpecification[] = [
  {
    ...tiles(FIRST_LABEL, 'transportation_name'),
    type: 'symbol',
    minzoom: 14.2,
    // Pasillos y andenes del metro también tienen nombre en OSM: no son calles.
    filter: all(
      LINE,
      ['!', inClass('motorway', 'trunk', 'primary', 'secondary')],
      ['match', ['get', 'subclass'], ['corridor', 'platform'], false, true],
    ),
    layout: {
      ...streetLabel,
      ...label(linear(14, 10.5, 16, 12.5, 18, 15)),
      'symbol-spacing': 220,
      'text-max-angle': 40,
      'symbol-sort-key': ['match', ['get', 'class'], 'tertiary', 0, 'minor', 1, 'path', 2, 3],
    },
    paint: { 'text-color': softInk, 'text-halo-color': halo, 'text-halo-width': 1.4 },
  },
  {
    ...tiles('bp-street-major-name', 'transportation_name'),
    type: 'symbol',
    minzoom: 12.6,
    filter: all(LINE, MAJOR),
    layout: {
      ...streetLabel,
      ...label(linear(12.6, 10.5, 15, 13.5, 17, 17), TEXT_BOLD),
      'symbol-spacing': 320,
      'text-max-angle': 35,
      'symbol-sort-key': ['match', ['get', 'class'], 'trunk', 0, 'primary', 1, 2],
    },
    paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.6 },
  },
  {
    // Portales: las estaciones se llaman por su dirección («Rosselló, 453»).
    ...tiles('bp-housenumber', 'housenumber'),
    type: 'symbol',
    minzoom: 17,
    layout: { 'text-field': ['to-string', ['get', 'housenumber']], ...label(10.5) },
    paint: { 'text-color': softInk, 'text-halo-color': halo, 'text-halo-width': 1 },
  },
];

const STARTS_WITH_PARC: ExpressionSpecification = ['==', ['index-of', 'Parc ', NAME], 0];

const PLACE_LABELS: LayerSpecification[] = [
  {
    ...tiles(FIRST_TOP_LABEL, 'poi'),
    type: 'symbol',
    minzoom: 14,
    filter: all(inClass('park'), [
      'any',
      STARTS_WITH_PARC,
      ['==', ['index-of', 'Jardins ', NAME], 0],
    ]),
    layout: {
      'text-field': ['step', ['zoom'], ['case', STARTS_WITH_PARC, NAME, ''], 16, NAME],
      ...label(linear(14, 11.5, 17, 13.5), TEXT_ITALIC),
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
    },
    paint: {
      'text-color': bySchemeExpression({ night: '#8fd0a4', day: '#2f6b3d' }),
      'text-halo-color': halo,
      'text-halo-width': 1.4,
    },
  },
  {
    // Metro, tren y tranvía: un pictograma redondo (el octógono es de Bicing) para orientarse.
    ...tiles('bp-transit', 'poi'),
    type: 'symbol',
    minzoom: 15,
    filter: all(inClass('railway'), [
      'match',
      ['get', 'subclass'],
      ['subway', 'station', 'halt', 'tram_stop', 'light_rail'],
      true,
      false,
    ]),
    layout: {
      'icon-image': TRANSIT_IMAGE,
      'icon-size': linear(15, 0.75, 17, 1),
      'icon-padding': 1,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
      'text-field': NAME,
      ...label(linear(14, 11.5, 17, 14), TEXT_ITALIC),
      'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
      'text-radial-offset': 0.95,
      'text-justify': 'auto',
      'text-optional': true,
    },
    paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 1.5 },
  },
  {
    // Los barrios de Barcelona en OSM suelen ser `quarter`.
    ...tiles('bp-neighbourhoods', 'place'),
    type: 'symbol',
    minzoom: 13.2,
    maxzoom: 16.5,
    filter: all(inClass('neighbourhood', 'quarter')),
    layout: { 'text-field': NAME, ...label(linear(13, 11.5, 16, 15)), 'text-padding': 6 },
    paint: {
      'text-color': softInk,
      'text-halo-color': halo,
      'text-halo-width': 1.6,
      'text-opacity': 0.95,
    },
  },
  {
    ...tiles('bp-districts', 'place'),
    type: 'symbol',
    minzoom: 10.5,
    maxzoom: 14,
    filter: all(inClass('suburb')),
    layout: {
      'text-field': NAME,
      ...label(linear(11, 12, 13.5, 17), TEXT_BOLD),
      'text-padding': 4,
    },
    paint: {
      'text-color': ink,
      'text-halo-color': halo,
      'text-halo-width': 1.8,
      'text-opacity': linear(13.4, 0.95, 14, 0),
    },
  },
  {
    ...tiles('bp-towns', 'place'),
    type: 'symbol',
    maxzoom: 14,
    filter: all(inClass('town', 'village', 'city'), ['!=', ['get', 'name'], 'Barcelona']),
    layout: { 'text-field': NAME, ...label(linear(10, 10.5, 13, 13)), 'text-padding': 10 },
    paint: {
      'text-color': softInk,
      'text-halo-color': halo,
      'text-halo-width': 1.4,
      'text-opacity': 0.75,
    },
  },
];

export function modelStyle(origin: string): StyleSpecification {
  return {
    version: 8,
    name: 'Maqueta',
    state: { light: { default: 4 }, azimuth: { default: 140 } },
    sources: {
      openmaptiles: { type: 'vector', url: TILES_URL },
      relief: {
        type: 'raster-dem',
        tiles: [origin + RELIEF_TILES],
        encoding: 'terrarium',
        tileSize: 256,
        minzoom: 8,
        maxzoom: 11,
        // Lo que cubre el relieve recortado; fuera, plano.
        bounds: [1.86, 41.25, 2.41, 41.55],
        attribution: RELIEF_ATTRIBUTION,
      },
    },
    'font-faces': {
      'Archivo Medium': new URL(medium, origin).href,
      'Archivo Bold': new URL(bold, origin).href,
      'Archivo Medium Italic': new URL(mediumItalic, origin).href,
    },
    sky: {
      'sky-color': lit(MODEL.cloud),
      'horizon-color': lit(MODEL.cloud),
      'fog-color': lit(MODEL.cloud),
      'fog-ground-blend': 0.72,
      'horizon-fog-blend': 0.6,
      'sky-horizon-blend': 0.6,
      'atmosphere-blend': 0,
    },
    light: { anchor: 'map', position: [1.4, 140, 45], color: '#ffffff', intensity: 0.3 },
    layers: [...GROUND, ...ROADS, ...VOLUMES, ...STREET_LABELS, ...PLACE_LABELS],
  };
}

/** Cuánto se nota la sombra en los volúmenes: más con el sol bajo, nada de noche. */
export const BUILDING_SHADE = [0.12, 0.2, 0.4, 0.42, 0.34, 0.42, 0.42, 0.2, 0.12] as const;
