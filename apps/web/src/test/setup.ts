// Lo que jsdom no trae y la interfaz usa. Solo en pruebas con DOM.

function fill(prototype: object, name: string, value: unknown): void {
  if (Reflect.get(prototype, name) === undefined)
    Object.defineProperty(prototype, name, { value, writable: true });
}

if (typeof Element !== 'undefined') {
  fill(Element.prototype, 'scrollTo', () => undefined);
  fill(Element.prototype, 'scrollIntoView', () => undefined);
}
if (typeof HTMLDialogElement !== 'undefined') {
  fill(HTMLDialogElement.prototype, 'showModal', function (this: HTMLDialogElement) {
    this.open = true;
  });
  fill(HTMLDialogElement.prototype, 'close', function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  });
}

// Con «menos movimiento», la apertura y el relato van directos: las pruebas no esperan animaciones.
if (typeof window !== 'undefined') {
  fill(window, 'matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

export {};
