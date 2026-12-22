import { expect, test, type Page } from '@playwright/test';

// Flujo principal en un navegador de verdad, contra la API y PostGIS. Sin depender de teselas
// públicas: se bloquean, y la maqueta tiene que seguir siendo usable. Siempre la demo: sus datos son
// fijos; los reales dependen de lo importado en cada copia.
async function openTrip(page: Page, query = '') {
  await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
  await page.goto(`/?fuente=demo${query}`);
}

/** «Explorar la ciudad»: el mapa entero y sus cuatro vistas. */
async function open(page: Page, query = '') {
  await openTrip(page, query.includes('modo=') ? query : `&modo=estado${query}`);
}

/** El navegador, sin WebGL. */
async function withoutWebGL(page: Page) {
  await page.addInitScript(() => {
    const original = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
      return kind.startsWith('webgl') ? null : original.call(this, kind);
    } as HTMLCanvasElement['getContext'];
  });
}

/** Lo que se sale de la pantalla a lo ancho: el desplazamiento y cada control o texto cortado. */
async function overflow(page: Page, root: string) {
  return page.evaluate((selector) => {
    const width = document.documentElement.clientWidth;
    // Todo lo que se toca o lleva texto: una cifra cortada es una cifra falsa.
    const hasText = (el: Element) =>
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    return {
      scroll: Math.max(document.documentElement.scrollWidth - width, 0),
      out: [...document.querySelectorAll<HTMLElement>(`${selector} *`)]
        .filter((el) => el.matches('button, select, input, table') || hasText(el))
        .filter((el) => el.closest('.maplibregl-map') === null)
        .filter((el) => el.checkVisibility() && el.closest('.visually-hidden') === null)
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 1 && (box.left < -1 || box.right > width + 1);
        })
        .map((el) => el.outerHTML.slice(0, 120)),
    };
  }, root);
}

/** En el teléfono el panel es una hoja recogida: se abre tocando el asa. */
async function openPanel(page: Page) {
  const handle = page.getByRole('button', { name: 'Abrir el panel' });
  await page.locator('.headline__clock').waitFor();
  if (await handle.isVisible()) await handle.click();
}

const param = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const clock = (page: Page) => page.locator('.headline__clock');
const verdict = (page: Page) => page.getByRole('region', { name: 'Cuántos días salió bien' });

test('la portada: un trayecto de ejemplo, con lo que pasó y sin pasar por real', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openTrip(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '¿Habrá bici, y sitio donde dejarla?',
  );
  await expect(page.locator('.sentence')).toContainText('Datos inventados');
  await expect(page.locator('.sentence')).toContainText('Es un ejemplo');
  await expect(verdict(page)).toContainText(/[01] de 1 día/);
  await expect(page.getByText(/No es una previsión/)).toBeVisible();
  // El ejemplo no ensucia la dirección.
  expect(param(page, 'de')).toBeNull();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('la portada: poner el trayecto propio, que se recuerda y se puede olvidar', async ({
  page,
}) => {
  await openTrip(page);
  await page.getByRole('button', { name: 'Poner el mío' }).click();
  const from = page.getByRole('dialog', { name: '¿Dónde coges la bici?' });
  // El foco ya está en el campo: se escribe sin tocar nada.
  await expect(from.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('lesseps');
  await from.getByRole('button', { name: /Lesseps/ }).click();
  const to = page.getByRole('dialog', { name: '¿Dónde la dejas?' });
  await expect(to.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('liceu');
  await expect(to.getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dónde la dejas: Liceu' })).toBeFocused();
  await expect.poll(() => param(page, 'de')).toBe('demo-024');
  await expect.poll(() => param(page, 'a')).toBe('demo-008');
  // En mantenimiento no se puede dejar: no cuenta como lleno ni como hueco.
  await expect(verdict(page)).toContainText('la estación no funcionaba');

  await page.goto('/?fuente=demo');
  await expect(page.getByRole('button', { name: 'Dónde la dejas: Liceu' })).toBeVisible();
  await page.getByRole('button', { name: 'Olvidarlo' }).click();
  await expect(page.locator('.sentence')).toContainText('Es un ejemplo');
});

test('la portada: la hora se arrastra y va en la dirección', async ({ page }) => {
  await openTrip(page, '&de=demo-001&a=demo-015&sale=08:30');
  const slider = page.getByRole('slider', { name: 'Hora de salida' });
  await expect(slider).toHaveAttribute('aria-valuetext', /^8:30: /);
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (box === null) throw new Error('Sin gráfico');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 2, y, { steps: 6 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute('aria-valuetext', /^7:30: /);
  await expect.poll(() => param(page, 'sale')).toBe('07:30');
  await expect(page.getByLabel('Hora de salida').first()).toHaveValue('7:30');
});

test('de la portada a la ciudad y vuelta, también con Atrás; los enlaces de antes valen', async ({
  page,
}) => {
  await openTrip(page, '&de=demo-015&a=demo-001&sale=08:30');
  await expect(verdict(page)).toBeVisible();
  await page.locator('.trip__explore').getByRole('link', { name: 'Explorar la ciudad' }).click();
  await expect(page.getByRole('button', { name: 'Cobertura' })).toBeVisible();
  expect(param(page, 'fuente')).toBe('demo');
  await page.goBack();
  await expect(verdict(page)).toBeVisible();
  expect(param(page, 'de')).toBe('demo-015');
  await page.goForward();
  await page.getByRole('link', { name: 'Mi trayecto' }).click();
  await expect(verdict(page)).toBeVisible();

  // Sin `modo`, como se compartían antes de que hubiera portada.
  await page.goto('/?fuente=demo&estacion=demo-008');
  await expect(page.getByRole('heading', { level: 2, name: 'Liceu' })).toBeVisible();
});

test('la portada sin WebGL2 responde igual, y no se sale de la pantalla', async ({ page }) => {
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.setViewportSize({ width: 320, height: 640 });
  }
  await withoutWebGL(page);
  for (const lang of ['es', 'ca', 'en']) {
    await openTrip(page, `&idioma=${lang}`);
    await expect(page.locator('.verdict')).toBeVisible();
    await expect(page.locator('.departures')).toBeVisible();
    expect(await overflow(page, '.trip'), lang).toEqual({ scroll: 0, out: [] });
  }
});

test('la demo se presenta como inventada, con su momento en hora de Barcelona', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);

  await expect(page.locator('.headline')).toContainText('Datos inventados: es la demo');
  // 09:00 UTC = 10:00 en Barcelona (CET), aunque el navegador esté en Nueva York.
  await expect(clock(page)).toHaveText('10:00');
  await expect(page.locator('.headline')).toContainText('martes, 10 de marzo de 2026');
  await openPanel(page);
  await expect(page.getByRole('heading', { name: '46 estaciones' })).toBeVisible();
  // La maqueta se dibuja aunque no llegue ni una tesela.
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('sin WebGL2 lo dice y la lista sigue funcionando', async ({ page }) => {
  await withoutWebGL(page);
  await open(page);
  await expect(page.getByText(/no puede dibujar el mapa porque no tiene WebGL2/)).toBeVisible();
  await page.getByRole('button', { name: /^Liceu/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Liceu' })).toBeVisible();
});

test('una estación: ficha, URL, título, Atrás, Adelante y el foco al volver', async ({ page }) => {
  await open(page);
  await openPanel(page);

  await page.getByRole('button', { name: /^Liceu/ }).click();
  const heading = page.getByRole('heading', { level: 2, name: 'Liceu' });
  await expect(heading).toBeFocused();
  await expect(page.getByText('Fuera de servicio (en mantenimiento)')).toBeVisible();
  expect(param(page, 'estacion')).toBe('demo-008');
  await expect(page).toHaveTitle('Liceu · Barcelona Pulse');

  await page.getByRole('button', { name: 'Volver a la lista' }).click();
  await expect(page.getByRole('button', { name: /^Liceu/ })).toBeFocused();
  expect(param(page, 'estacion')).toBeNull();
  await expect(page).toHaveTitle('Barcelona Pulse');

  await page.goForward();
  await expect(heading).toBeVisible();
  await page.goBack();
  await expect(heading).toHaveCount(0);
});

test('un enlace a una estación sin dato reciente explica por qué es desconocida', async ({
  page,
}) => {
  await open(page, '&estacion=demo-024');
  await expect(page.getByRole('heading', { level: 2, name: 'Pl. de Lesseps' })).toBeVisible();
  await expect(page.locator('.station-detail__status')).toHaveText('Sin dato reciente');
  await expect(page.locator('.station-detail__explain')).toContainText(
    /La última observación es de las 07:45, 2 h 15 min antes/,
  );
  await expect(page.getByText('Bicis disponibles')).toHaveCount(0);
});

test('la leyenda y la búsqueda acotan la lista y van en la URL', async ({ page }) => {
  await open(page);
  await openPanel(page);
  const unknown = page.locator('.legend').getByRole('button', { name: /Sin dato reciente/ });
  await unknown.click();
  await expect(unknown).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: '44 de 46 estaciones' })).toBeVisible();
  expect(param(page, 'ocultar')).toBe('sin-dato');

  const search = page.getByLabel('Buscar estación');
  await search.fill('sants');
  await expect(page.getByRole('heading', { name: '2 de 46 estaciones' })).toBeVisible();
  await expect.poll(() => param(page, 'buscar')).toBe('sants');
  await search.fill('zzz');
  await page.getByRole('button', { name: 'Mostrar todas' }).click();
  await expect(page.getByRole('heading', { name: '46 estaciones' })).toBeVisible();
  await expect.poll(() => param(page, 'buscar')).toBeNull();
  expect(param(page, 'ocultar')).toBeNull();
});

test('tocar una columna del mapa abre su ficha', async ({ page }) => {
  // Con la cámara encima de la estación, está justo en el centro de la parte libre del mapa.
  await open(page, '&estacion=demo-001');
  await expect(page.getByRole('article')).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.getByRole('button', { name: 'Recoger el panel' }).click();
  }
  // Al abrir y al recoger la hoja, la cámara se recoloca: hasta que pare no se sabe dónde está.
  const flag = page.locator('.station-flag').first();
  let box = await flag.boundingBox();
  await expect(async () => {
    const previous = box;
    await page.waitForTimeout(250);
    box = await flag.boundingBox();
    expect(box).not.toBeNull();
    expect(box).toEqual(previous);
  }).toPass();
  if (box === null) throw new Error('Sin etiqueta');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height + 14);
  await expect.poll(() => param(page, 'estacion')).toBe('demo-001');
});

test('el tiempo: pasos de 5 minutos, horas sin datos, y en marcha se mueve solo', async ({
  page,
}) => {
  await open(page, '&hora=08:30');
  const slider = page.getByRole('slider', { name: 'Hora del día' });
  // 07:30 UTC son las 08:30 en Barcelona, aunque el navegador esté en Nueva York.
  await expect(slider).toHaveAttribute('aria-valuetext', /^08:30\. \d+ sin bicis, \d+ llenas\.$/);
  await slider.press('ArrowRight');
  await expect(clock(page)).toHaveText('08:35');
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', '00:00. Sin datos');
  await expect(page.locator('.headline')).toContainText('Ninguna estación tiene dato');
  await expect.poll(() => param(page, 'hora')).toBe('00:00');

  await page.getByRole('button', { name: 'Poner el día en marcha' }).click();
  await expect(clock(page)).not.toHaveText('00:00');
  await page.getByRole('button', { name: 'Parar' }).click();
  const shown = (await clock(page).textContent()) ?? '';
  await expect.poll(() => param(page, 'hora')).toBe(shown);
});

test('arrastrar la franja mueve la hora', async ({ page }) => {
  await open(page, '&hora=08:00');
  await expect(clock(page)).toHaveText('08:00');
  const track = await page.locator('.horizon__track').boundingBox();
  if (track === null) throw new Error('Sin franja');
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width / 3, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * (9 / 24), y, { steps: 6 });
  await page.mouse.up();
  await expect(clock(page)).toHaveText('09:00');
});

test('Cambios: dos horas del mismo día, totales, URL y Atrás desde una ficha', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Cambios' }).click();
  const panel = page.getByRole('region', { name: 'Balance entre dos horas' });
  await expect(panel).toBeVisible();
  await page.locator('.balance__from').selectOption('08:00');
  await expect(page.locator('.headline__range')).toHaveText('08:00a10:00');
  await expect.poll(() => param(page, 'desde')).toBe('08:00');
  await page.locator('.balance__to').selectOption('09:30');
  await expect(page.locator('.headline__range')).toHaveText('08:00a09:30');
  await expect.poll(() => param(page, 'hora')).toBe('09:30');
  await expect(page.locator('.balance__big').first()).toHaveText(/^\+[1-9]\d*$/);
  await expect(page.locator('.balance__big').last()).toHaveText(/^−[1-9]\d*$/);

  await page.locator('.balance .station-list__item').first().click();
  await expect(page.getByRole('article')).toBeVisible();
  await page.goBack();
  await expect(panel).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Estado' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('Ritmos: un laborable típico, con la huella y las listas', async ({ page }) => {
  await open(page, '&modo=ritmos');
  await expect(page.getByRole('heading', { name: 'La huella de la ciudad' })).toBeVisible();
  await expect(page.locator('.headline')).toContainText('Un laborable cualquiera');
  await expect(page.locator('.headline')).toContainText('Datos inventados: es la demo');
  await expect(page.getByText(/Es lo que pasó, no una previsión/).first()).toBeAttached();
  // Tocar la huella lleva a esa hora y abre esa estación.
  const footprint = page.getByRole('img', { name: /^Ocupación media de \d+ estaciones/ });
  await footprint.scrollIntoViewIfNeeded();
  await footprint.click();
  await expect(page.getByRole('article')).toBeVisible();
  expect(param(page, 'estacion')).toMatch(/^demo-/);
});

test('Cobertura: red real y escenario comparados, y el escenario en la URL', async ({ page }) => {
  // Una estación nueva en la Sagrada Família, que llega por la URL.
  await open(page, '&modo=experimentar&nuevas=2.17400,41.40360');
  const headline = page.locator('.headline');
  await expect(headline).toContainText('Hipotético');
  await expect(headline).toContainText(/La red real cubre el \d+,\d\s%/);
  await expect(page.getByText('Nueva 1')).toBeVisible();
  await page.getByText('Supuestos del cálculo').click();
  await expect(page.getByText(/no es una isócrona/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Quitar: Nueva 1' }).click();
  await expect(page.getByText(/Todavía es la red real/)).toBeVisible();
  await expect(headline).not.toContainText('Hipotético');
  expect(param(page, 'nuevas')).toBeNull();
});

test('Cobertura: añadir una estación tocando el mapa', async ({ page }) => {
  await open(page, '&modo=experimentar');
  await expect(page.locator('.headline__big')).toContainText('%');
  // Los mandos del mapa salen cuando está listo para recibir toques.
  await expect(page.locator('.map-tools')).toBeAttached();
  await page.getByRole('button', { name: 'Añadir' }).click();
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  const mobile = size.width < 768;
  await page.mouse.click(size.width * (mobile ? 0.5 : 0.36), size.height * (mobile ? 0.3 : 0.5));
  await expect(page.getByText('Nueva 1')).toBeVisible();
  await expect.poll(() => param(page, 'nuevas')).toMatch(/^2\.\d{5},41\.\d{5}$/);
});

test('Cobertura: añadir una estación solo con el teclado', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'El teclado, en escritorio.');
  await open(page, '&modo=experimentar');
  await expect(page.locator('.map-tools')).toBeAttached();
  const add = page.getByRole('button', { name: 'Añadir' });
  await add.focus();
  await page.keyboard.press('Enter');
  const aim = page.locator('.keyboard-aim');
  await expect(aim).toContainText('Intro: poner aquí una estación');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(aim).toContainText('Nueva 1, puesta aquí');
  await expect.poll(() => param(page, 'nuevas')).toMatch(/^2\.\d{5},41\.\d{5}$/);
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(aim).toHaveCount(0);
});

test('en catalán por la URL y en inglés con el selector, sin perder la estación', async ({
  page,
}) => {
  await open(page, '&idioma=ca&estacion=demo-024');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ca');
  await expect(page.getByText(/Dades inventades per provar l’aplicació/)).toBeAttached();
  await expect(page.locator('.station-detail__explain')).toContainText(
    /L’última observació és de les 07:45, 2 h 15 min abans/,
  );

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'English' })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.headline')).toContainText('Tuesday, 10 March 2026');
  await expect(page.locator('.station-detail__status')).toHaveText('No recent data');
  expect(param(page, 'idioma')).toBe('en');
  expect(param(page, 'estacion')).toBe('demo-024');
});

test('no hay scroll horizontal ni nada fuera de la pantalla, tampoco a 320 px', async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.setViewportSize({ width: 320, height: 640 });
  }
  for (const query of [
    '',
    '&estacion=demo-008',
    '&modo=balance',
    '&modo=ritmos',
    '&modo=experimentar',
    '&vista=limites',
  ]) {
    await open(page, query);
    await page.locator('.headline__big').waitFor();
    await expect(page.locator('.panel__status')).toHaveCount(0);
    expect(await overflow(page, '.app'), `en «${query}»`).toEqual({ scroll: 0, out: [] });
  }
});

test('el contrato de la API: la página lee el OpenAPI del servidor y enlaza los esquemas', async ({
  page,
}) => {
  await page.goto('/contrato.html');
  await expect(page.getByRole('heading', { level: 1, name: 'Contrato de la API' })).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 3, name: 'GET /api/sources/{id}/days/{day}', exact: true }),
  ).toBeVisible();
  const json = await page.request.get('/api/openapi/v1.json');
  expect(json.status()).toBe(200);
  const doc = (await json.json()) as { info: { title: string }; paths: Record<string, object> };
  expect(doc.info.title).toBe('Barcelona Pulse API');
  const routes = Object.values(doc.paths).reduce((n, path) => n + Object.keys(path).length, 0);
  await expect(page.locator('.contract-endpoint')).toHaveCount(routes);
  await page.getByRole('link', { name: 'DayResponse' }).first().click();
  await expect(page.locator('#schema-DayResponse')).toBeInViewport();
});
