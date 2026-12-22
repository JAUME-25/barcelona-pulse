import { useCallback, useRef, useState, type PointerEvent } from 'react';

/**
 * En el teléfono, el mando es una hoja que sube desde abajo con tres alturas. Se arrastra por la
 * barra de arriba y con el teclado o un toque pasa a la siguiente.
 */
export type Detent = 'low' | 'half' | 'high';

/** Alto de la hoja baja: la barra, la franja del día y las lentes. */
export const LOW_HEIGHT = 242;

export function detentHeight(detent: Detent, viewport: number): number {
  if (detent === 'low') return LOW_HEIGHT;
  return Math.round(viewport * (detent === 'half' ? 0.62 : 0.92));
}

interface Drag {
  y: number;
  height: number;
  /** Alto al que va el dedo; null hasta que se mueve de verdad. */
  now: number | null;
}

export function useDeck(initial: Detent) {
  const [detent, setDetent] = useState<Detent>(initial);
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<Drag | null>(null);
  const justDragged = useRef(false);
  const height = dragged ?? detentHeight(detent, window.innerHeight);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      justDragged.current = false;
      drag.current = { y: e.clientY, height: detentHeight(detent, window.innerHeight), now: null };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [detent],
  );
  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d === null || (d.now === null && Math.abs(d.y - e.clientY) < 5)) return;
    d.now = Math.min(
      Math.max(d.height + d.y - e.clientY, LOW_HEIGHT - 20),
      window.innerHeight * 0.94,
    );
    setDragged(d.now);
  }, []);
  const onPointerUp = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    setDragged(null);
    if (d?.now == null) return;
    justDragged.current = true;
    // Hacia donde se movía: basta un tirón corto para cambiar de altura.
    const lean = d.now + (d.now - d.height) * 0.6;
    const distance = (option: Detent) => Math.abs(detentHeight(option, window.innerHeight) - lean);
    setDetent(
      (['low', 'half', 'high'] as const).reduce((a, b) => (distance(a) <= distance(b) ? a : b)),
    );
  }, []);
  /** Un toque (o Intro) en la barra; soltar tras arrastrar no cuenta. */
  const onClick = useCallback(() => {
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    setDetent((d) => (d === 'low' ? 'half' : 'low'));
  }, []);

  return {
    detent,
    setDetent,
    height,
    dragging: dragged !== null,
    handle: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClick },
  };
}
