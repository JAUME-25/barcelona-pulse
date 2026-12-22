import { useLayoutEffect } from 'react';
import type { Scheme } from '../features/scene/light';

/**
 * La interfaz sigue a la luz del mapa: de noche, oscura. También la barra del navegador, o la de la
 * aplicación instalada, que toma el color de lo que tiene debajo (`bar`, un token).
 */
export function useScheme(scheme: Scheme, bar: '--paper' | '--halo'): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.scheme = scheme;
    const color = getComputedStyle(root).getPropertyValue(bar).trim();
    if (color === '') return;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }, [scheme, bar]);
}
