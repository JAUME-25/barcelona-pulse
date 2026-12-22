import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import type { CoverageResponse, StationItem } from '../../api/client';
import { COVERAGE_TONE } from '../../app/theme';
import type { CityMapHandle } from '../scene/CityMap';
import { bySchemeExpression, SOFT_INK } from '../scene/light';
import { BUILDINGS_LAYER, FIRST_LABEL } from '../scene/style';
import type { Scenario } from './scenario';
import { targetOf, type DragPreview, type ScenarioTarget } from './scenarioBars';
import { asFeature, EMPTY_GEOJSON as EMPTY, reachData, type Tool } from './scenarioView';

export interface ScenarioActions {
  add: (longitude: number, latitude: number) => void;
  moveHypothetical: (id: string, longitude: number, latitude: number) => void;
  removeHypothetical: (id: string) => void;
  moveStation: (station: number, longitude: number, latitude: number) => void;
  removeStation: (station: number) => void;
  restoreStation: (station: number) => void;
}

interface ScenarioLayersProps {
  handle: CityMapHandle | null;
  /** Último cálculo (puede ser el anterior mientras llega el nuevo). */
  result: CoverageResponse | undefined;
  scenario: Scenario;
  /** Red base en su sitio real: de ella salen las líneas de las movidas. */
  stations: readonly StationItem[];
  tool: Tool;
  drag: DragPreview | null;
  onDrag: (drag: DragPreview | null) => void;
  actions: ScenarioActions;
}

const S = {
  area: 'bp-scn-area',
  base: 'bp-scn-base',
  gained: 'bp-scn-gained',
  lost: 'bp-scn-lost',
  scenario: 'bp-scn-scenario',
  reach: 'bp-scn-reach',
  links: 'bp-scn-links',
} as const;

const HATCH = 'bp-scn-hatch';
const HATCH_RATIO = 2;

/** Rayado para la cobertura que el escenario pierde. */
function createHatchImage(): ImageData {
  const size = 10 * HATCH_RATIO;
  const el = document.createElement('canvas');
  el.width = size;
  el.height = size;
  const ctx = el.getContext('2d');
  if (ctx === null) throw new Error('Canvas 2D no disponible');
  ctx.strokeStyle = COVERAGE_TONE.line.day;
  ctx.lineWidth = 3;
  ctx.beginPath();
  // Diagonales que empalman entre teselas.
  for (const offset of [-size, 0, size]) {
    ctx.moveTo(offset, size);
    ctx.lineTo(offset + size, 0);
  }
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

/** Las capas del escenario, de abajo arriba; la cobertura se pinta en el suelo. */
function install(map: MapLibreMap): void {
  map.addImage(HATCH, createHatchImage(), { pixelRatio: HATCH_RATIO });
  for (const id of Object.values(S)) map.addSource(id, { type: 'geojson', data: EMPTY });
  const area = bySchemeExpression(COVERAGE_TONE.area);
  const gain = bySchemeExpression(COVERAGE_TONE.gain);
  const line = bySchemeExpression(COVERAGE_TONE.line);
  map.addLayer(
    {
      id: 'bp-scn-base-fill',
      type: 'fill',
      source: S.base,
      paint: { 'fill-color': area, 'fill-opacity': 0.26 },
    },
    BUILDINGS_LAYER,
  );
  map.addLayer(
    {
      id: 'bp-scn-gained-fill',
      type: 'fill',
      source: S.gained,
      paint: { 'fill-color': gain, 'fill-opacity': 0.78 },
    },
    BUILDINGS_LAYER,
  );
  map.addLayer(
    {
      id: 'bp-scn-lost-fill',
      type: 'fill',
      source: S.lost,
      paint: { 'fill-pattern': HATCH, 'fill-opacity': 0.9 },
    },
    BUILDINGS_LAYER,
  );
  map.addLayer(
    {
      id: 'bp-scn-scenario-line',
      type: 'line',
      source: S.scenario,
      paint: { 'line-color': line, 'line-width': 1.1, 'line-opacity': 0.8 },
    },
    BUILDINGS_LAYER,
  );
  map.addLayer(
    {
      id: 'bp-scn-area-line',
      type: 'line',
      source: S.area,
      paint: {
        'line-color': bySchemeExpression(SOFT_INK),
        'line-width': 1.8,
        'line-dasharray': [3, 2],
      },
    },
    BUILDINGS_LAYER,
  );
  // El alcance de cada nueva o movida, entero, aunque no gane nada.
  map.addLayer(
    {
      id: 'bp-scn-reach-line',
      type: 'line',
      source: S.reach,
      paint: { 'line-color': line, 'line-width': 2.4, 'line-dasharray': [2, 1.5] },
    },
    FIRST_LABEL,
  );
  map.addLayer(
    {
      id: 'bp-scn-links-line',
      type: 'line',
      source: S.links,
      paint: { 'line-color': line, 'line-width': 2, 'line-dasharray': [1.5, 1.5] },
    },
    FIRST_LABEL,
  );
}

function uninstall(map: MapLibreMap): void {
  try {
    for (const layer of map.getStyle().layers) {
      if (layer.id.startsWith('bp-scn-')) map.removeLayer(layer.id);
    }
    for (const id of Object.values(S)) if (map.getSource(id) !== undefined) map.removeSource(id);
    if (map.hasImage(HATCH)) map.removeImage(HATCH);
  } catch {
    // El mapa ya se ha destruido (se desmonta todo a la vez): no queda nada que quitar.
  }
}

function setData(map: MapLibreMap, source: string, data: GeoJSON.GeoJSON): void {
  void map.getSource<GeoJSONSource>(source)?.setData(data);
}

function linkData(
  scenario: Scenario,
  stations: readonly StationItem[],
  drag: DragPreview | null,
): GeoJSON.FeatureCollection {
  const byId = new Map(stations.map((s) => [s.id, s]));
  const to = new Map(
    scenario.moved.map((m) => [m.station, [m.longitude, m.latitude] as [number, number]]),
  );
  if (drag?.target.kind === 'station') to.set(drag.target.id, [drag.longitude, drag.latitude]);
  return {
    type: 'FeatureCollection',
    features: [...to].flatMap(([id, end]) => {
      const s = byId.get(id);
      return s === undefined
        ? []
        : [
            {
              type: 'Feature' as const,
              geometry: {
                type: 'LineString' as const,
                coordinates: [[s.longitude, s.latitude], end],
              },
              properties: {},
            },
          ];
    }),
  };
}

const keyOf = (target: ScenarioTarget) =>
  target.kind === 'added' ? `a-${target.id}` : `m-${String(target.id)}`;

/**
 * La cobertura sobre el suelo de la maqueta (la de la red real, lo que se gana y lo que se pierde) y
 * los gestos: añadir con un toque, arrastrar para mover y tocar para quitar. Las estaciones las
 * dibujan las columnas (`scenarioBars.ts`).
 */
export function ScenarioLayers({
  handle,
  result,
  scenario,
  stations,
  tool,
  drag,
  onDrag,
  actions,
}: ScenarioLayersProps) {
  const live = useRef({ tool, actions, onDrag });
  useEffect(() => {
    live.current = { tool, actions, onDrag };
  });

  // Capas y gestos: se instalan con el mapa y se quitan al salir de la lente.
  useEffect(() => {
    if (handle === null) return;
    const { map } = handle;
    install(map);
    let dragged: ScenarioTarget | null = null;

    const reach = () => (window.matchMedia('(pointer: coarse)').matches ? 16 : 6);
    const targetAt = (e: MapMouseEvent | MapTouchEvent) =>
      targetOf(handle.pick(e.point.x, e.point.y, reach()));

    const onMove = (e: MapMouseEvent | MapTouchEvent) => {
      if (dragged === null) return;
      live.current.onDrag({ target: dragged, longitude: e.lngLat.lng, latitude: e.lngLat.lat });
    };
    // Fin del arrastre, se suelte donde se suelte. Si el sitio no vale (fuera de la zona) o se
    // cancela, la estación vuelve a donde estaba.
    const stop = () => {
      map.off('mousemove', onMove);
      map.off('touchmove', onMove);
      map.off('mouseup', onEnd);
      map.off('touchend', onEnd);
      window.removeEventListener('mouseup', cancel);
      window.removeEventListener('touchcancel', cancel);
      window.removeEventListener('keydown', onKey);
      map.getCanvas().style.cursor = '';
      dragged = null;
      live.current.onDrag(null);
    };
    function onEnd(e: MapMouseEvent | MapTouchEvent) {
      const { lng, lat } = e.lngLat;
      if (dragged?.kind === 'added') live.current.actions.moveHypothetical(dragged.id, lng, lat);
      if (dragged?.kind === 'station') live.current.actions.moveStation(dragged.id, lng, lat);
      stop();
    }
    // MapLibre avisa antes de un «mouseup» sobre el mapa: si llega aquí arrastrando, fue fuera.
    function cancel() {
      if (dragged !== null) stop();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') cancel();
    }

    const onDown = (e: MapMouseEvent | MapTouchEvent) => {
      if ('points' in e && e.points.length !== 1) return;
      const target = targetAt(e);
      if (target === null || live.current.tool === 'remove') return;
      // Las reales solo con «Mover»; las nuevas se arrastran siempre.
      if (target.kind === 'station' && live.current.tool !== 'move') return;
      e.preventDefault();
      dragged = target;
      map.getCanvas().style.cursor = 'grabbing';
      onMove(e);
      if (e.type === 'touchstart') {
        map.on('touchmove', onMove);
        map.once('touchend', onEnd);
        window.addEventListener('touchcancel', cancel);
      } else {
        map.on('mousemove', onMove);
        map.once('mouseup', onEnd);
        window.addEventListener('mouseup', cancel);
      }
      window.addEventListener('keydown', onKey);
    };

    // Añadir vale también encima de una estación real (en el Eixample casi siempre hay una); sobre
    // una nueva no, para poder arrastrarla.
    const onClick = (e: MapMouseEvent) => {
      const target = targetAt(e);
      const { tool: now, actions: act } = live.current;
      if (now === 'remove' && target?.kind === 'added') act.removeHypothetical(target.id);
      if (now === 'remove' && target?.kind === 'station') act.removeStation(target.id);
      if (now === 'add' && target?.kind !== 'added') act.add(e.lngLat.lng, e.lngLat.lat);
    };

    map.on('mousedown', onDown);
    map.on('touchstart', onDown);
    map.on('click', onClick);
    return () => {
      map.off('mousedown', onDown);
      map.off('touchstart', onDown);
      map.off('click', onClick);
      stop();
      uninstall(map);
    };
  }, [handle]);

  useEffect(() => {
    if (handle === null) return;
    const g = result?.geometries;
    setData(handle.map, S.area, asFeature(g?.studyArea));
    setData(handle.map, S.base, asFeature(g?.base));
    setData(handle.map, S.scenario, asFeature(g?.scenario));
    setData(handle.map, S.gained, asFeature(g?.gained));
    setData(handle.map, S.lost, asFeature(g?.lost));
  }, [handle, result]);

  // Alcance de las nuevas y movidas: solo el que sigue valiendo, y no el de la que se arrastra.
  useEffect(() => {
    if (handle === null) return;
    const data = reachData(result, scenario);
    const moving = drag === null ? null : keyOf(drag.target);
    setData(handle.map, S.reach, {
      ...data,
      features: data.features.filter((f) => f.properties.key !== moving),
    });
    setData(handle.map, S.links, linkData(scenario, stations, drag));
  }, [handle, result, scenario, stations, drag]);

  return null;
}
