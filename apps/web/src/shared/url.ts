// Estado que va en la URL (?fuente=…&estacion=…&modo=…): enlaces que se pueden compartir y
// pruebas deterministas. Lo que cambia a cada paso (la hora al reproducir, el escenario) reemplaza
// la entrada del historial; abrir el detalle o la ficha y cambiar de modo añaden una, para que
// Atrás los cierre en vez de salir de la aplicación.

export function readParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * Añade una entrada al historial con estos cambios de parámetros (null quita uno). `kind` dice qué
 * la abrió: al cerrarlo desde la interfaz se vuelve atrás si la entrada es suya (`historyPushed`),
 * y así Atrás y el botón dejan el mismo historial.
 */
export function pushParams(changes: Record<string, string | null>, kind: string): void {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  try {
    window.history.pushState({ pushed: kind }, '', url);
  } catch {
    replaceUrl(url);
  }
}

/** La entrada actual del historial la añadió `pushParams` con este motivo. */
export function historyPushed(kind: string): boolean {
  const state: unknown = window.history.state;
  return (
    typeof state === 'object' && state !== null && (state as { pushed?: unknown }).pushed === kind
  );
}

/** Cambia varios parámetros de la entrada actual de una vez (null quita uno). */
export function writeParams(changes: Record<string, string | null>): void {
  const url = new URL(window.location.href);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  if (url.href !== window.location.href) replaceUrl(url);
}

export function writeParam(name: string, value: string | null): void {
  writeParams({ [name]: value });
}

/** Como writeParam, pero solo si el valor cambia: sin escrituras de más (Safari limita 100 seguidas). */
export function syncParam(name: string, value: string | null): void {
  if (readParam(name) !== value) writeParam(name, value);
}

/**
 * Cambia la URL sin añadir entrada al historial. Conserva el estado de la entrada (`{pushed}`):
 * pasar a otra estación con el detalle abierto, o la hora al reproducir, no deben hacer que
 * «Volver» deje de volver atrás.
 */
export function replaceUrl(url: URL): void {
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Safari lanza SecurityError con más de 100 cambios seguidos: la URL se queda como estaba,
    // pero la aplicación sigue.
  }
}

/** Lo que se conserva al pasar de una página a otra. */
const KEPT_PARAMS = ['fuente', 'idioma'];

/** La dirección de una página con estos parámetros, la fuente y el idioma de ahora. */
export function pageUrl(params: Record<string, string | null>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== null) search.set(name, value);
  for (const name of KEPT_PARAMS) {
    const value = readParam(name);
    if (value !== null) search.set(name, value);
  }
  const query = search.toString();
  return query === '' ? '/' : `/?${query}`;
}

/** A otra página sin recargar. Quien escucha `popstate` lee la dirección nueva, como con Atrás. */
export function navigate(href: string): void {
  window.history.pushState({ pushed: 'page' }, '', href);
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state as unknown }));
  window.scrollTo(0, 0);
}
