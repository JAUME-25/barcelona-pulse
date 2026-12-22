import { useEffect, useMemo } from 'react';
import type { CityMapHandle, CityMapProps } from '../features/scene/CityMap';

type Listener = (event: unknown) => void;

/** Lo justo de MapLibre para poner y quitar capas y recibir toques. */
function createFakeMap() {
  const listeners = new Map<string, Set<Listener>>();
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Mapa');
  /** El centro del mapa: lo que hay bajo la mira al usarlo con el teclado. */
  const center = { lng: 2.17, lat: 41.387 };
  let aim = { x: 0, y: 0 };
  let under: number | null = null;
  const on = (type: string, listener: Listener) => {
    listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
  };
  const off = (type: string, listener: Listener) => listeners.get(type)?.delete(listener);
  const sources = new Set<string>();
  const map = {
    on,
    once: on,
    off,
    addSource: (id: string) => sources.add(id),
    getSource: (id: string) => (sources.has(id) ? { setData: () => undefined } : undefined),
    removeSource: (id: string) => sources.delete(id),
    addLayer: () => undefined,
    removeLayer: () => undefined,
    getStyle: () => ({ layers: [] }),
    hasImage: () => false,
    addImage: () => undefined,
    removeImage: () => undefined,
    getCanvas: () => canvas,
    // Se apunte donde se apunte, eso es el centro.
    unproject: ([x, y]: [number, number]) => {
      aim = { x, y };
      return { ...center };
    },
    project: ([lng, lat]: [number, number]) => ({
      x: aim.x + (lng - center.lng) * 10_000,
      y: aim.y + (center.lat - lat) * 10_000,
    }),
    panBy: ([x, y]: [number, number]) => {
      center.lng += x / 10_000;
      center.lat -= y / 10_000;
      for (const listener of listeners.get('move') ?? []) listener({});
    },
    getZoom: () => 12,
    getPitch: () => 52,
  };
  const handle = {
    map,
    zoomBy: () => undefined,
    frame: () => undefined,
    flyTo: () => undefined,
    setTopView: () => undefined,
    // En el centro, la que diga la prueba en `data-under`.
    pick: () => under ?? (canvas.dataset.under === undefined ? null : Number(canvas.dataset.under)),
  } as unknown as CityMapHandle;
  const tap = (id: number, longitude: number, latitude: number) => {
    under = id;
    for (const listener of listeners.get('click') ?? []) {
      listener({ point: { x: 0, y: 0 }, lngLat: { lng: longitude, lat: latitude } });
    }
    under = null;
  };
  return { handle, tap, canvas };
}

/**
 * MapLibre necesita WebGL2, que jsdom no tiene: en su lugar, un mapa que enseña cada columna como un
 * botón. Pulsarla hace lo mismo que tocarla en el mapa, también en Cobertura.
 */
export function CityMap(props: CityMapProps) {
  const { bars, selectedId, onSelect, onStatus, onReady, onBounds, tip, flag, pins = [] } = props;
  const fake = useMemo(() => createFakeMap(), []);

  useEffect(() => {
    onStatus('ready');
    onReady(fake.handle);
    // Lo que «se ve»: la mitad oeste de la ciudad (hasta 2,17° de longitud).
    onBounds?.({ west: 2.0, south: 41.3, east: 2.17, north: 41.5 });
    // Una vez, como el mapa de verdad al cargar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      role="region"
      aria-label="Mapa de estaciones"
      ref={(box) => {
        // Solo la primera vez: volver a ponerlo le quitaría el foco.
        if (fake.canvas.parentNode === null) box?.append(fake.canvas);
      }}
    >
      {bars.map((b) => (
        <button
          key={b.id}
          type="button"
          aria-label={`Columna ${String(b.id)}`}
          data-height={b.height}
          data-ground={b.ground}
          data-label={b.label}
          data-dim={b.dim}
          data-selected={selectedId === b.id}
          onClick={() => {
            onSelect(b.id);
            fake.tap(b.id, b.longitude, b.latitude);
          }}
        >
          {tip(b.id)}
        </button>
      ))}
      {pins.map((p) => (
        <span key={p.id} data-testid="pin">{`${String(p.id)}: ${p.label}`}</span>
      ))}
      <div data-testid="flag">{flag}</div>
    </div>
  );
}
