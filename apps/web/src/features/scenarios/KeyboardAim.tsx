import type { PaddingOptions } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import type { StationItem } from '../../api/client';
import { t } from '../../i18n';
import type { CityMapHandle } from '../scene/CityMap';
import { stationName } from '../stations/names';
import { hypotheticalName, insideServiceArea, type Scenario } from './scenario';
import { targetOf, type DragPreview, type ScenarioTarget } from './scenarioBars';
import type { ScenarioActions } from './ScenarioLayers';
import type { Tool } from './scenarioView';

/** Lo que se mueve el mapa por pulsación, en píxeles; con la tecla mantenida, el doble. */
const STEP = 14;
const ARROWS: Partial<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Para coger o quitar vale la columna más cercana a la mira, hasta estos píxeles. */
const REACH = 22;
/** Para añadir solo estorba una nueva puesta justo ahí. */
const SAME_SPOT = 6;

const same = (a: ScenarioTarget | null, b: ScenarioTarget | null) =>
  a?.kind === b?.kind && a?.id === b?.id;

/**
 * Cobertura sin ratón: con una herramienta activa y el foco en el mapa, una mira fija en el centro de
 * lo que se ve. Las flechas mueven la ciudad por debajo, Intro hace lo mismo que tocar ahí y Escape
 * suelta lo cogido o devuelve el foco a la herramienta.
 */
export function KeyboardAim({
  handle,
  tool,
  padding,
  scenario,
  stations,
  onDrag,
  actions,
}: {
  handle: CityMapHandle | null;
  tool: Tool;
  /** Lo que tapan los paneles, en píxeles. */
  padding: PaddingOptions;
  scenario: Scenario;
  stations: readonly StationItem[];
  onDrag: (drag: DragPreview | null) => void;
  actions: ScenarioActions;
}) {
  const [focused, setFocused] = useState(false);
  const [target, setTarget] = useState<ScenarioTarget | null>(null);
  const [held, setHeld] = useState<ScenarioTarget | null>(null);
  const [outside, setOutside] = useState(false);
  const holding = useRef<ScenarioTarget | null>(null);
  /** La herramienta elegida con el teclado; con el ratón o el dedo, ninguna. */
  const opener = useRef<HTMLElement | null>(null);
  const look = useRef<() => void>(() => undefined);
  const live = useRef({ tool, padding, scenario, onDrag, actions });
  useEffect(() => {
    live.current = { tool, padding, scenario, onDrag, actions };
  });

  // Elegir la herramienta con el teclado lleva al mapa, que es donde se usa. Un clic sin puntero
  // tiene `detail` 0.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const button = e.target instanceof Element ? e.target.closest('.tool-button') : null;
      if (button instanceof HTMLElement) opener.current = e.detail === 0 ? button : null;
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
    };
  }, []);
  useEffect(() => {
    if (handle === null || tool === null || opener.current === null) return;
    handle.map.getCanvas().focus({ preventScroll: true });
  }, [handle, tool]);

  useEffect(() => {
    if (handle === null) return;
    const { map } = handle;
    const canvas = map.getCanvas();

    const aim = () => {
      const { top = 0, right = 0, bottom = 0, left = 0 } = live.current.padding;
      const x = left + (canvas.clientWidth - left - right) / 2;
      const y = top + (canvas.clientHeight - top - bottom) / 2;
      const { lng, lat } = map.unproject([x, y]);
      return { x, y, lng, lat };
    };
    const under = (x: number, y: number): ScenarioTarget | null => {
      if (live.current.tool !== 'add') return targetOf(handle.pick(x, y, REACH));
      const placed = live.current.scenario.added.find((h) => {
        const at = map.project([h.longitude, h.latitude]);
        return Math.hypot(at.x - x, at.y - y) <= SAME_SPOT;
      });
      return placed === undefined ? null : { kind: 'added', id: placed.id };
    };
    const see = () => {
      const { x, y, lng, lat } = aim();
      setOutside(!insideServiceArea(lng, lat));
      if (holding.current !== null) {
        live.current.onDrag({ target: holding.current, longitude: lng, latitude: lat });
        return;
      }
      const next = under(x, y);
      setTarget((now) => (same(now, next) ? now : next));
    };
    look.current = see;

    const release = () => {
      if (holding.current === null) return;
      holding.current = null;
      setHeld(null);
      live.current.onDrag(null);
    };

    const act = () => {
      const { tool: now, actions: to } = live.current;
      const { x, y, lng, lat } = aim();
      const holdingNow = holding.current;
      if (holdingNow !== null) {
        if (!insideServiceArea(lng, lat)) return;
        if (holdingNow.kind === 'added') to.moveHypothetical(holdingNow.id, lng, lat);
        else to.moveStation(holdingNow.id, lng, lat);
        release();
        return;
      }
      const found = under(x, y);
      if (now === 'add') {
        if (found === null) to.add(lng, lat);
      } else if (found !== null && now === 'move') {
        holding.current = found;
        setHeld(found);
        see();
      } else if (found?.kind === 'added') to.removeHypothetical(found.id);
      else if (found?.kind === 'station') to.removeStation(found.id);
    };

    // Va antes que el teclado de MapLibre, que salta de 100 en 100 píxeles: con eso no se apunta.
    const onKey = (e: KeyboardEvent) => {
      if (live.current.tool === null || e.ctrlKey || e.metaKey || e.altKey) return;
      setFocused(true);
      const arrow = e.shiftKey ? undefined : ARROWS[e.key];
      if (arrow !== undefined) {
        const step = e.repeat ? STEP * 2 : STEP;
        map.panBy([arrow[0] * step, arrow[1] * step], { duration: 0 }, { originalEvent: e });
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) act();
      } else if (e.key === 'Escape') {
        if (holding.current !== null) release();
        else if (opener.current?.isConnected === true) opener.current.focus();
        else return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onFocus = () => {
      setFocused(opener.current !== null || canvas.matches(':focus-visible'));
      see();
    };
    const onPointer = () => {
      opener.current = null;
      leave();
    };
    const leave = () => {
      release();
      setFocused(false);
    };

    map.on('move', see);
    canvas.addEventListener('keydown', onKey);
    canvas.addEventListener('focus', onFocus);
    canvas.addEventListener('blur', leave);
    canvas.addEventListener('pointerdown', onPointer);
    return () => {
      map.off('move', see);
      canvas.removeEventListener('keydown', onKey);
      canvas.removeEventListener('focus', onFocus);
      canvas.removeEventListener('blur', leave);
      canvas.removeEventListener('pointerdown', onPointer);
      look.current = () => undefined;
      release();
    };
  }, [handle]);

  // Lo que hay bajo la mira cambia también al poner o quitar algo sin mover el mapa.
  useEffect(() => {
    if (focused) look.current();
  }, [focused, tool, scenario]);

  if (!focused || tool === null) return null;

  const m = t().scenario.aim;
  const nameOf = (what: ScenarioTarget) => {
    if (what.kind === 'added') return hypotheticalName(what.id);
    const station = stations.find((s) => s.id === what.id);
    return station === undefined ? '' : stationName(station);
  };
  const message = () => {
    if (outside && (held !== null || tool === 'add')) return m.outside;
    if (held !== null) return m.drop(nameOf(held));
    if (tool === 'add') return target?.kind === 'added' ? m.placed(nameOf(target)) : m.add;
    if (target === null) return m.nothing;
    if (tool === 'move') return m.grab(nameOf(target));
    return target.kind === 'station' && scenario.removed.includes(target.id)
      ? m.gone(nameOf(target))
      : m.remove(nameOf(target));
  };

  const { top = 0, right = 0, bottom = 0, left = 0 } = padding;
  return (
    <div
      className="keyboard-aim"
      style={{
        left: `calc(${String(left)}px + (100% - ${String(left + right)}px) / 2)`,
        top: `calc(${String(top)}px + (100% - ${String(top + bottom)}px) / 2)`,
      }}
    >
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <path className="keyboard-aim__halo" d="M22 2v13M22 29v13M2 22h13M29 22h13" />
        <path className="keyboard-aim__cross" d="M22 2v13M22 29v13M2 22h13M29 22h13" />
        <circle className="keyboard-aim__dot" cx="22" cy="22" r="2.4" />
      </svg>
      <div className="keyboard-aim__label">
        <p role="status">{message()}</p>
        <p className="keyboard-aim__keys">{held === null ? m.keys : m.keysHeld}</p>
      </div>
    </div>
  );
}
