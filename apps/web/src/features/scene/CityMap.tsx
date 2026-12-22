import {
  GPUInitializationError,
  LngLatBounds,
  Map as MapLibreMap,
  setWorkerUrl,
  type PaddingOptions,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import type { Clock } from '../day/clock';
import { SERVICE_AREA, type MapBounds } from '../stations/mapBounds';
import type { Bar } from './bars';
import { ColumnsLayer } from './ColumnsLayer';
import {
  bySchemeExpression,
  colorAt,
  HALO,
  INK,
  lightOf,
  MODEL,
  nightness,
  numberAt,
  schemeOf,
  type Scheme,
} from './light';
import { BUILDING_SHADE, FIRST_TOP_LABEL, modelStyle, TRANSIT_IMAGE } from './style';
import { sunPosition } from './sun';
import { createTransitImage, TRANSIT_PIXEL_RATIO } from './transitImage';
import './CityMap.css';

setWorkerUrl(workerUrl);

export type MapStatus =
  | 'loading'
  | 'ready'
  /** Parte del mapa base no carga, pero el mapa funciona. */
  | 'degraded'
  /** El navegador ha retirado el contexto gráfico (p. ej., al volver de otra app): vuelve solo. */
  | 'lost'
  /** No hay mapa. */
  | 'failed'
  /** El navegador no puede crear un contexto WebGL2. */
  | 'unsupported';

/**
 * Como en los planos clásicos de la ciudad: el mar abajo y la montaña arriba, que es girar el norte
 * unos 45 grados. El Eixample queda recto.
 */
export const CITY_BEARING = -44.6;
export const CITY_PITCH = 52;

interface Place {
  longitude: number;
  latitude: number;
}

export interface CameraTarget extends Place {
  zoom: number;
  pitch?: number;
  bearing?: number;
}

/** Lo que otros componentes pueden pedirle al mapa. */
export interface CityMapHandle {
  map: MapLibreMap;
  zoomBy: (delta: number) => void;
  /** Encuadra estos sitios en la parte del mapa que no tapan los paneles. */
  frame: (places: readonly Place[], options?: { animate?: boolean; maxZoom?: number }) => void;
  flyTo: (target: CameraTarget, duration?: number) => void;
  setTopView: (on: boolean) => void;
  /** La columna bajo un punto del mapa, con un margen en píxeles. */
  pick: (x: number, y: number, reach: number) => number | null;
}

/** Un rótulo fijo sobre la columna de una estación. */
export interface MapPin {
  id: number;
  label: string;
  /** `strong`: lo que se propone; `plain`, lo de siempre. */
  tone: 'strong' | 'plain';
}

export interface CityMapProps {
  clock: Clock;
  bars: readonly Bar[];
  /** Al reproducir, cuánto dura cada paso en pantalla (ms): las columnas no paran entre pasos. */
  pace?: number | null | undefined;
  /** Lo que se encuadra al abrir y al cambiar `frameKey`. */
  frame: readonly Place[];
  frameKey: string;
  /** Lo que tapan los paneles, en píxeles. */
  padding: PaddingOptions;
  selectedId: number | null;
  /** Etiqueta de la estación elegida, anclada a la punta de su columna. */
  flag: ReactNode;
  /** Etiqueta de la estación bajo el ratón. */
  tip: (id: number) => ReactNode;
  me: Place | null;
  onSelect: (id: number | null) => void;
  onStatus: (status: MapStatus) => void;
  onReady: (handle: CityMapHandle | null) => void;
  onBounds?: ((bounds: MapBounds | null) => void) | undefined;
  onTopView?: ((on: boolean) => void) | undefined;
  onScheme?: ((scheme: Scheme) => void) | undefined;
  /** La persona ha movido el mapa. */
  onUserMove?: (() => void) | undefined;
  pins?: readonly MapPin[] | undefined;
  /** Dos sitios unidos con una raya, en línea recta. */
  link?: readonly [Place, Place] | null | undefined;
  /** Hasta dónde se acerca al encuadrar. */
  maxFitZoom?: number | undefined;
  /** La cámara en la URL (`#mapa=…`), para compartir la vista. */
  cameraInUrl?: boolean | undefined;
  /**
   * Una ilustración dentro de una página que se desplaza: el dedo y la rueda mueven la página y no el
   * mapa. Las columnas se siguen pudiendo tocar.
   */
  still?: boolean | undefined;
}

const NO_PINS: readonly MapPin[] = [];
const CAMERA_HASH = 'mapa';
const MAX_FIT_ZOOM = 14;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasCameraInUrl = () => new URLSearchParams(window.location.hash.slice(1)).has(CAMERA_HASH);

const boundsOf = (map: MapLibreMap): MapBounds => {
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
};

/**
 * Encuadra unos sitios en la parte del mapa que no tapan los paneles. fitBounds calcula sin la
 * inclinación de la cámara y deja mucho margen: después se ajusta con dónde caen de verdad en
 * pantalla. Devuelve la cámara, sin moverla.
 */
function cameraFor(
  map: MapLibreMap,
  places: readonly Place[],
  padding: PaddingOptions,
  maxZoom: number,
) {
  const before = { center: map.getCenter(), zoom: map.getZoom() };
  const camera = { pitch: map.getPitch(), bearing: map.getBearing() };
  const bounds = new LngLatBounds();
  for (const p of places) bounds.extend([p.longitude, p.latitude]);
  map.jumpTo({ center: bounds.getCenter(), zoom: 12, ...camera });

  const { clientWidth, clientHeight } = map.getContainer();
  const { top = 0, right = 0, bottom = 0, left = 0 } = padding;
  const width = Math.max(clientWidth - left - right, 80);
  const height = Math.max(clientHeight - top - bottom, 80);
  const middle: [number, number] = [left + width / 2, top + height / 2];
  for (let pass = 0; pass < 4; pass++) {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of places) {
      const at = map.project([p.longitude, p.latitude]);
      minX = Math.min(minX, at.x);
      minY = Math.min(minY, at.y);
      maxX = Math.max(maxX, at.x);
      maxY = Math.max(maxY, at.y);
    }
    map.panBy([(minX + maxX) / 2 - middle[0], (minY + maxY) / 2 - middle[1]], { animate: false });
    const spread = Math.max((maxX - minX) / width, (maxY - minY) / height);
    const zoom = spread > 0 ? map.getZoom() - Math.log2(spread) : maxZoom;
    map.zoomTo(Math.min(zoom, maxZoom), { animate: false, around: map.unproject(middle) });
  }
  const target = { center: map.getCenter(), zoom: map.getZoom(), ...camera };
  map.jumpTo({ ...before, ...camera });
  return target;
}

/**
 * MapLibre quita «#mapa» de la URL al quitar el mapa. Se deja para el siguiente: al cambiar de
 * idioma (la aplicación se vuelve a montar) o al recuperar el contexto gráfico, la cámara sigue
 * donde estaba.
 */
function removeKeepingCamera(map: MapLibreMap): void {
  const { hash } = window.location;
  map.remove();
  if (window.location.hash === hash) return;
  const url = new URL(window.location.href);
  url.hash = hash;
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Safari limita los cambios de URL seguidos: se pierde la cámara, nada más.
  }
}

/** Pone la luz de un instante en el mapa y en las columnas. */
function applyLight(
  map: MapLibreMap,
  columns: ColumnsLayer,
  ms: number,
  last: { light: number; azimuth: number },
): Scheme {
  const sun = sunPosition(ms);
  const light = Math.round(lightOf(sun) * 50) / 50;
  const azimuth = Math.round(sun.azimuth / 2) * 2;
  if (light !== last.light) map.setGlobalStateProperty('light', light);
  if (azimuth !== last.azimuth) map.setGlobalStateProperty('azimuth', azimuth);
  if (light !== last.light || azimuth !== last.azimuth) {
    map.setLight(
      {
        anchor: 'map',
        // De dónde viene la luz es de verdad; cuánto baja, no: a ras de suelo dejaría grises todos
        // los tejados a primera hora.
        position: [1.4, azimuth, Math.min(Math.max(90 - sun.altitude, 25), 46)],
        color: '#ffffff',
        intensity: numberAt(BUILDING_SHADE, light),
      },
      { validate: false },
    );
    const scheme = schemeOf(light);
    columns.setLight({
      night: nightness(light),
      altitude: sun.altitude,
      azimuth: sun.azimuth,
      ground: colorAt(MODEL.land, light),
      ink: INK[scheme],
      halo: HALO[scheme],
    });
  }
  last.light = light;
  last.azimuth = azimuth;
  return schemeOf(light);
}

/**
 * La maqueta: el mapa y sus columnas. Se crea una sola vez por montaje; los datos, la selección y la
 * hora se aplican sobre él sin que React lo reconstruya.
 */
export function CityMap(props: CityMapProps) {
  const { bars, pace = null, frame, frameKey, selectedId, flag, tip, me, pins = NO_PINS } = props;
  const { still = false, link = null } = props;
  const container = useRef<HTMLDivElement>(null);
  const flagBox = useRef<HTMLDivElement>(null);
  const tipBox = useRef<HTMLDivElement>(null);
  const pinsBox = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  const columns = useRef<ColumnsLayer | null>(null);
  const handle = useRef<CityMapHandle | null>(null);
  const framed = useRef<string | null>(null);
  const cameraFromUrl = useRef(props.cameraInUrl !== false && hasCameraInUrl());
  const [ready, setReady] = useState(false);
  // Otro mapa cuando el navegador devuelve el contexto gráfico.
  const [generation, setGeneration] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    live.current = props;
  });

  useEffect(() => {
    const box = container.current;
    if (box === null) return;
    live.current.onStatus('loading');
    const layer = new ColumnsLayer();
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: box,
        style: modelStyle(window.location.origin),
        center: [2.163, 41.398],
        zoom: 12,
        pitch: CITY_PITCH,
        bearing: CITY_BEARING,
        maxBounds: [
          [SERVICE_AREA.west, SERVICE_AREA.south],
          [SERVICE_AREA.east, SERVICE_AREA.north],
        ],
        minZoom: 10,
        maxZoom: 18.5,
        maxPitch: 68,
        attributionControl: { compact: false },
        // La cámara va en la URL (#mapa=zoom/lat/lon/rumbo/inclinación): se comparte la vista.
        hash: live.current.cameraInUrl === false ? false : CAMERA_HASH,
        canvasContextAttributes: { antialias: true },
        pixelRatio: Math.min(window.devicePixelRatio, 2),
        fadeDuration: 200,
        locale: {
          'AttributionControl.ToggleAttribution': t().map.attribution,
          'Map.Title': t().map.title,
        },
      });
    } catch (error) {
      live.current.onStatus(error instanceof GPUInitializationError ? 'unsupported' : 'failed');
      return;
    }

    // Un teleobjetivo: menos fuga, como se mira una maqueta, y las columnas casi paralelas.
    map.setVerticalFieldOfView(22);
    // Los pictogramas los pide el estilo al leer las teselas: se dibujan cuando hacen falta.
    map.setMissingStyleImageResolver((id) => {
      if (id === TRANSIT_IMAGE && !map.hasImage(id)) {
        map.addImage(id, createTransitImage(), { pixelRatio: TRANSIT_PIXEL_RATIO });
      }
    });

    const last = { light: Number.NaN, azimuth: Number.NaN };
    let scheme: Scheme | null = null;
    let offFrame: (() => void) | null = null;
    let degraded = false;
    let failedSinceMove = false;
    let alive = false;
    let hover: number | null = null;
    let pointerFrame = 0;

    const place = (element: HTMLElement | null, id: number | null) => {
      if (element === null) return;
      const at = id === null ? null : layer.screenOf(id);
      if (at === null) {
        element.style.visibility = 'hidden';
        return;
      }
      // Dentro de la pantalla: por los lados se corre y por arriba pasa debajo de la punta.
      const half = element.offsetWidth / 2 + 8;
      const x = Math.min(Math.max(at.topX, half), Math.max(box.clientWidth - half, half));
      const below = at.topY < element.offsetHeight + 24;
      element.style.visibility = 'visible';
      element.style.setProperty('--tail', `${String(at.topX - x)}px`);
      element.dataset.below = String(below);
      element.style.transform = `translate(${x.toFixed(1)}px, ${(below ? at.y + 14 : at.topY - 12).toFixed(1)}px) translate(-50%, ${below ? '0' : '-100%'})`;
    };

    const setHover = (id: number | null) => {
      if (id === hover) return;
      hover = id;
      map.getCanvas().style.cursor = id === null ? '' : 'pointer';
      setHovered(id);
      layer.setMarked(live.current.selectedId, id);
    };

    const api: CityMapHandle = {
      map,
      zoomBy: (delta) => {
        map.easeTo({ zoom: map.getZoom() + delta, duration: reducedMotion() ? 0 : 260 });
      },
      frame: (places, options = {}) => {
        if (places.length === 0) return;
        const camera = cameraFor(
          map,
          places,
          live.current.padding,
          options.maxZoom ?? live.current.maxFitZoom ?? MAX_FIT_ZOOM,
        );
        if (options.animate === false || reducedMotion()) map.jumpTo(camera);
        else map.easeTo({ ...camera, duration: 900 });
      },
      flyTo: (target, duration = 900) => {
        const { top = 0, right = 0, bottom = 0, left = 0 } = live.current.padding;
        map.easeTo({
          center: [target.longitude, target.latitude],
          zoom: target.zoom,
          pitch: target.pitch ?? map.getPitch(),
          bearing: target.bearing ?? map.getBearing(),
          offset: [(left - right) / 2, (top - bottom) / 2],
          duration: reducedMotion() ? 0 : duration,
        });
      },
      setTopView: (on) => {
        map.easeTo({ pitch: on ? 0 : CITY_PITCH, duration: reducedMotion() ? 0 : 700 });
      },
      pick: (x, y, reach) => layer.pick(x, y, reach),
    };

    map.on('style.load', () => {
      alive = true;
      map.addLayer(layer, FIRST_TOP_LABEL);
      layer.setBars(live.current.bars, 700);
      layer.setMarked(live.current.selectedId, null);
      columns.current = layer;
      handle.current = api;
      offFrame = live.current.clock.onFrame((ms) => {
        const next = applyLight(map, layer, ms, last);
        if (next !== scheme) {
          scheme = next;
          live.current.onScheme?.(next);
        }
      });
      live.current.onStatus(degraded ? 'degraded' : 'ready');
      live.current.onReady(api);
      live.current.onBounds?.(boundsOf(map));
      setReady(true);
    });
    map.on('render', () => {
      if (!alive) return;
      place(flagBox.current, live.current.selectedId);
      place(tipBox.current, hover === live.current.selectedId ? null : hover);
      for (const pin of pinsBox.current?.children ?? []) {
        if (pin instanceof HTMLElement) place(pin, Number(pin.dataset.station));
      }
    });
    map.on('moveend', () => {
      if (alive) live.current.onBounds?.(boundsOf(map));
    });
    map.on('pitchend', () => {
      live.current.onTopView?.(map.getPitch() < 5);
    });
    map.on('movestart', (e) => {
      failedSinceMove = false;
      if (e.originalEvent !== undefined) live.current.onUserMove?.();
    });
    map.on('click', (e) => {
      const reach = window.matchMedia('(pointer: coarse)').matches ? 16 : 5;
      live.current.onSelect(layer.pick(e.point.x, e.point.y, reach));
    });
    map.on('mousemove', (e) => {
      if (map.isMoving()) return;
      cancelAnimationFrame(pointerFrame);
      pointerFrame = requestAnimationFrame(() => {
        if (alive) setHover(layer.pick(e.point.x, e.point.y, 3));
      });
    });
    map.on('mouseout', () => {
      cancelAnimationFrame(pointerFrame);
      setHover(null);
    });
    map.on('error', () => {
      failedSinceMove = true;
      degraded = true;
      live.current.onStatus(alive ? 'degraded' : 'failed');
    });
    map.on('idle', () => {
      if (!degraded || failedSinceMove || !alive) return;
      degraded = false;
      live.current.onStatus('ready');
    });
    const stop = () => {
      offFrame?.();
      offFrame = null;
      cancelAnimationFrame(pointerFrame);
      if (alive) {
        live.current.onReady(null);
        live.current.onBounds?.(null);
      }
      alive = false;
      columns.current = null;
      handle.current = null;
      setReady(false);
      setHovered(null);
    };
    map.on('webglcontextlost', () => {
      stop();
      live.current.onStatus('lost');
    });
    // Al volver, otro mapa con lo de ahora y la cámara de la URL.
    map.on('webglcontextrestored', () => {
      // Sin cámara en la URL no hay de dónde recuperarla: se vuelve a encuadrar.
      if (live.current.cameraInUrl === false) framed.current = null;
      setGeneration((g) => g + 1);
    });

    return () => {
      stop();
      removeKeepingCamera(map);
    };
  }, [generation]);

  useEffect(() => {
    if (pace === null) columns.current?.setBars(bars);
    else columns.current?.setBars(bars, pace, true);
    // El ritmo se lee cuando cambian las columnas; por sí solo no las mueve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, ready]);

  useEffect(() => {
    columns.current?.setMarked(selectedId, hovered);
  }, [selectedId, hovered, ready]);

  // Encuadre: al abrir y al cambiar lo que se mira. La primera vez se respeta la cámara del enlace.
  useEffect(() => {
    const api = handle.current;
    if (!ready || api === null || frame.length === 0 || framed.current === frameKey) return;
    const first = framed.current === null;
    framed.current = frameKey;
    if (first && cameraFromUrl.current) return;
    api.frame(frame, { animate: !first });
  }, [ready, frame, frameKey]);

  // Los rótulos se colocan al pintar: si cambian con el mapa quieto, hay que pedir otro fotograma.
  useEffect(() => {
    handle.current?.map.triggerRepaint();
  }, [pins, ready]);

  useEffect(() => {
    const map = handle.current?.map;
    if (!ready || map === undefined) return;
    const gestures = [
      map.dragPan,
      map.dragRotate,
      map.scrollZoom,
      map.doubleClickZoom,
      map.touchZoomRotate,
      map.touchPitch,
      map.keyboard,
      map.boxZoom,
    ];
    for (const gesture of gestures) {
      if (still) gesture.disable();
      else gesture.enable();
    }
  }, [still, ready]);

  const [linkFrom, linkTo] = link ?? [];
  useEffect(() => {
    const map = handle.current?.map;
    if (!ready || map === undefined || linkFrom === undefined || linkTo === undefined) return;
    map.addSource('bp-link', {
      type: 'geojson',
      data: {
        type: 'LineString',
        coordinates: [linkFrom, linkTo].map((p) => [p.longitude, p.latitude]),
      },
    });
    map.addLayer(
      {
        id: 'bp-link',
        type: 'line',
        source: 'bp-link',
        paint: {
          'line-color': bySchemeExpression(INK),
          'line-width': 2.5,
          'line-dasharray': [2, 1.6],
        },
      },
      'bp-columns',
    );
    return () => {
      if (handle.current?.map !== map) return;
      map.removeLayer('bp-link');
      map.removeSource('bp-link');
    };
  }, [linkFrom, linkTo, ready]);

  // Dónde está la persona: un punto con halo, encima de todo.
  useEffect(() => {
    const map = handle.current?.map;
    if (!ready || map === undefined || me === null) return;
    map.addSource('bp-me', {
      type: 'geojson',
      data: { type: 'Point', coordinates: [me.longitude, me.latitude] },
    });
    map.addLayer({
      id: 'bp-me-halo',
      type: 'circle',
      source: 'bp-me',
      paint: { 'circle-radius': 20, 'circle-color': '#0b1a3a', 'circle-opacity': 0.16 },
    });
    map.addLayer({
      id: 'bp-me',
      type: 'circle',
      source: 'bp-me',
      paint: {
        'circle-radius': 6.5,
        'circle-color': '#0b1a3a',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 3,
      },
    });
    return () => {
      // Si el mapa ya no está (se ha perdido el contexto), sus capas tampoco.
      if (handle.current?.map !== map) return;
      map.removeLayer('bp-me');
      map.removeLayer('bp-me-halo');
      map.removeSource('bp-me');
    };
  }, [me, ready]);

  return (
    <div className="city-map">
      <div ref={container} className="city-map__canvas" role="region" aria-label={t().map.region} />
      <div ref={pinsBox} aria-hidden="true">
        {pins.map((pin) => (
          <div key={pin.id} data-station={pin.id} className="city-map__flag">
            <span className="map-pin" data-tone={pin.tone}>
              {pin.label}
            </span>
          </div>
        ))}
      </div>
      <div ref={flagBox} className="city-map__flag" aria-hidden="true">
        {flag}
      </div>
      <div ref={tipBox} className="city-map__flag city-map__flag--tip" aria-hidden="true">
        {hovered !== null && hovered !== selectedId && tip(hovered)}
      </div>
    </div>
  );
}
