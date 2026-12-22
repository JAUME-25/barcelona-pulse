import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StationItem } from '../api/client';
import {
  demoStations,
  headline,
  json,
  mockApi,
  param,
  renderApp,
  resetApp,
  versionOf,
} from '../test/app';
import { demoSource, observedSource, stationFixture } from '../test/fixtures';

vi.mock('../features/scene/CityMap', () => import('../test/FakeCityMap'));

afterEach(resetApp);

const column = (id: number) => screen.findByRole('button', { name: `Columna ${String(id)}` });
const names = () =>
  [...document.querySelectorAll('.network .station-list__name')].map((n) => n.textContent);
const legend = (name: RegExp) =>
  within(screen.getByRole('list', { name: 'Qué significa cada marcador' })).getByRole('button', {
    name,
  });
const stationHeading = (name: string) => screen.findByRole('heading', { level: 2, name });

describe('lo primero que se ve', () => {
  it('la demo se presenta como inventada, con su hora de Barcelona, la leyenda y la lista', async () => {
    mockApi({ sources: [demoSource] });
    renderApp();

    expect(await screen.findByText(/Datos inventados para probar la aplicación/)).toBeTruthy();
    // 09:00 UTC son las 10:00 en Barcelona.
    await waitFor(() => {
      expect(headline()).toMatch(/^10:00martes, 10 de marzo de 2026/);
    });
    expect(headline()).toContain('Datos inventados: es la demo');
    expect(headline()).toContain('Ninguna estación sin bicis y ninguna llena. Hay 10 bicis');
    expect(screen.getByRole('heading', { name: '3 estaciones' })).toBeTruthy();
    expect(legend(/^1Con bicis/)).toBeTruthy();
    // La cerrada, con ceros, no es una estación sin bicis; la que no tiene dato, tampoco.
    expect(legend(/^0Sin bicis/)).toBeTruthy();
    expect(legend(/^1Fuera de servicio/)).toBeTruthy();
    expect(legend(/^1Sin dato reciente/)).toBeTruthy();
    // La demo no tiene ficha de límites: no describe nada real.
    expect(screen.queryByRole('button', { name: 'Qué muestra y qué no' })).toBeNull();
  });

  it('el histórico abre en el último laborable a las 08:30, dice que es pasado y no ensucia la URL', async () => {
    const api = mockApi({
      sources: [{ ...observedSource, days: ['2026-08-20', '2026-08-22', '2026-08-23'] }],
    });
    renderApp();

    await waitFor(() => {
      expect(headline()).toMatch(/^08:30jueves, 20 de agosto de 2026/);
    });
    expect(headline()).toContain('Datos del archivo, no de ahora');
    expect(document.body.textContent).not.toMatch(/en directo/i);
    expect(api.requests.some((u) => u.pathname === '/api/sources/bicing-bcn/days/2026-08-20')).toBe(
      true,
    );
    // Solo la lente, que es lo que distingue esta página de la portada.
    expect(window.location.search).toBe('?modo=estado');
  });

  it('una fuente al día se abre en lo último que se sabe', async () => {
    const now = new Date();
    const at = new Date(now.getTime() - 4 * 60_000).toISOString();
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);
    mockApi({
      sources: [
        {
          ...observedSource,
          days: [day],
          period: { from: '2026-01-01T00:00:00+00:00', to: at, observationCount: 1 },
        },
      ],
    });
    renderApp();
    await waitFor(() => {
      expect(headline()).toContain('Lo último que ha publicado la fuente');
    });
  });

  it('sin fuentes cargadas indica cómo importar la demo', async () => {
    mockApi({ sources: [] });
    renderApp();
    expect(await screen.findByText('Todavía no hay datos cargados.')).toBeTruthy();
    expect(screen.getByText('docker compose run --rm api ingest demo')).toBeTruthy();
  });

  it('si la API falla lo dice y permite reintentar', async () => {
    let fail = true;
    mockApi({
      sources: [demoSource],
      override: (path) =>
        path === '/api/sources' && fail ? json({ title: 'Fallo' }, 500) : undefined,
    });
    const user = userEvent.setup();
    renderApp();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'No se han podido cargar las fuentes de datos.',
    );
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: '3 estaciones' })).toBeTruthy();
  });

  it('la fuente se fija por la URL y se cambia en el pie; nunca se mezclan', async () => {
    const api = mockApi({ sources: [demoSource, observedSource] });
    const user = userEvent.setup();
    renderApp('?fuente=demo');

    expect(await screen.findByText(/Datos inventados para probar/)).toBeTruthy();
    await screen.findByRole('heading', { name: '3 estaciones' });
    expect(api.requests.some((u) => u.pathname.includes('bicing-bcn'))).toBe(false);

    await user.selectOptions(screen.getByLabelText('Fuente'), 'bicing-bcn');
    await waitFor(() => {
      expect(headline()).toContain('20 de agosto de 2026');
    });
    expect(param('fuente')).toBe('bicing-bcn');
    expect(screen.queryByText(/Datos inventados/)).toBeNull();
    expect(screen.getByText(/Ayuntamiento de Barcelona/)).toBeTruthy();
  });
});

describe('una estación', () => {
  it('tocarla en el mapa abre la misma ficha que la lista, la marca y va a la URL', async () => {
    mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp();

    await user.click(await column(11));
    const heading = await stationHeading('Pl. de Catalunya');
    expect(document.activeElement).toBe(heading);
    expect((await column(11)).dataset.selected).toBe('true');
    expect(param('estacion')).toBe('demo-001');
    expect(screen.getByText('Bicis disponibles').nextElementSibling?.textContent).toBe('10');
    expect(screen.getByText('Anclajes libres').nextElementSibling?.textContent).toBe('15');
    // La hora exacta del dato llega al parar en el momento.
    expect(await screen.findByText('Dato de las 10:00 del 10 de marzo de 2026')).toBeTruthy();

    // Volver a la lista devuelve el foco a la estación.
    await user.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    await waitFor(() => {
      expect(document.activeElement?.textContent).toMatch(/^Pl\. de Catalunya/);
    });
    expect(param('estacion')).toBeNull();

    await user.click(document.activeElement as HTMLElement);
    expect(await stationHeading('Pl. de Catalunya')).toBeTruthy();
    await user.keyboard('{Escape}');
    await screen.findByRole('heading', { name: '3 estaciones' });
  });

  it('cerrada se explica como no operativa, no como vacía', async () => {
    mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp();

    expect((await column(13)).dataset.ground).toBe('slashed');
    await user.click(await column(13));
    await stationHeading('Pl. de la Barceloneta');
    expect(screen.getByText('Fuera de servicio (cerrada)')).toBeTruthy();
    expect(screen.getByText(/La estación no está operativa/)).toBeTruthy();
    expect(screen.queryByText('Sin bicis')).toBeNull();
    expect(screen.getByText('Altitud').nextElementSibling?.textContent).toBe('2 m');
  });

  it('sin dato reciente dice desde cuándo y que no se supone vacía', async () => {
    mockApi({ sources: [demoSource] });
    renderApp('?estacion=demo-024');

    await stationHeading('Pl. de Lesseps');
    expect((await column(12)).dataset.label).toBe('?');
    const article = screen.getByRole('article');
    await waitFor(() => {
      expect(article.textContent).toMatch(
        /La última observación es de las 07:45, 2 h 15 min antes del momento mostrado/,
      );
    });
    expect(article.textContent).toContain('no se supone que esté vacía');
    expect(screen.queryByText('Bicis disponibles')).toBeNull();
  });

  it('dice cómo suele estar a cada hora, sin llamarlo previsión', async () => {
    mockApi({
      sources: [demoSource],
      override: (path) =>
        path === '/api/stations/11/pattern'
          ? json({
              source: demoSource,
              stationId: 11,
              sourceStationId: 'demo-001',
              stepMinutes: 15,
              toleranceMinutes: 30,
              fewBikesMax: 3,
              weekdays: ['2026-03-10'],
              weekendDays: [],
              // Sin dato de 0 a 6; de 8 a 9, vacía 3 de 4 veces.
              hours: Array.from({ length: 24 }, (_, hour) => ({
                dayType: 'weekday',
                hour,
                steps: 4,
                unknown: hour < 6 ? 4 : 0,
                outOfService: 0,
                empty: hour === 8 ? 3 : 0,
                few: hour === 8 ? 1 : 0,
                available: hour < 6 || hour === 8 ? 0 : 4,
                full: 0,
                medianBikes: hour < 6 ? null : 8,
              })),
            })
          : undefined,
    });
    renderApp('?estacion=demo-001');

    const section = await screen.findByRole('region', { name: 'Cómo suele estar' });
    expect(await within(section).findByText(/Es lo que pasó, no una previsión/)).toBeTruthy();
    // Primero la hora que se ve en el mapa (las 10 de un martes): alguna bici siempre, mediana 8.
    expect(
      within(section).getByText(
        /^De 10 a 11 h tuvo alguna bici el 100\s%\sdel tiempo; la mediana, 8 bicis\. De 8 a 9 h estuvo sin bicis el 75\s%\sdel tiempo\./,
      ),
    ).toBeTruthy();
    expect(within(section).getByText(/Sin dato el 25\s%\sdel tiempo\.$/)).toBeTruthy();
  });

  it('cuenta qué cambió en los días importados', async () => {
    mockApi({
      sources: [demoSource],
      versions: (s) => [
        versionOf(s, { capacity: 24, validTo: '2026-03-10T08:00:00+00:00' }),
        versionOf(s, {
          capacity: 27,
          validFrom: '2026-03-10T08:00:00+00:00',
          firstSeenAt: '2026-03-10T08:00:00+00:00',
        }),
      ],
    });
    const user = userEvent.setup();
    renderApp('?estacion=demo-001');

    await user.click(await screen.findByText('Cambios de esta estación (1)'));
    expect(screen.getByText(/capacidad de 24 a 27 anclajes/).textContent).toMatch(
      /^10 de marzo de 2026.*09:00: capacidad/,
    );
  });

  it('Atrás cierra la ficha, y el título de la pestaña dice dónde se está', async () => {
    mockApi({ sources: [observedSource] });
    const user = userEvent.setup();
    renderApp();

    await user.click(await column(11));
    await stationHeading('Pl. de Catalunya');
    expect(document.title).toBe('Pl. de Catalunya · Barcelona Pulse');
    window.history.back();
    await screen.findByRole('heading', { name: '3 estaciones' });
    expect(document.title).toBe('Barcelona Pulse');

    await user.click(screen.getByRole('button', { name: 'Ritmos' }));
    expect(document.title).toBe('Ritmos · Barcelona Pulse');
    window.history.back();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Estado' }).getAttribute('aria-current')).toBe(
        'page',
      );
    });
  });

  it('un enlace a algo que no existe lo dice, y una respuesta recortada también', async () => {
    mockApi({ sources: [demoSource], day: { truncated: true } });
    const user = userEvent.setup();
    renderApp('?fuente=demo&estacion=demo-999&dia=2026-03-11');

    await screen.findByRole('heading', { name: '3 estaciones' });
    const notice = () => document.querySelector('.network__link-notice')?.textContent ?? '';
    expect(notice()).toContain(
      'El enlace pedía la estación «demo-999», que no está en esta fuente',
    );
    expect(notice()).toContain(
      'El enlace pedía el miércoles, 11 de marzo de 2026, que no está importado',
    );
    expect(notice()).toContain('solo una parte de las estaciones de esta zona');

    // Al elegir una de verdad y volver, el aviso de la estación ya no está; los otros dos siguen.
    await user.click(await column(11));
    await user.click(await screen.findByRole('button', { name: 'Volver a la lista' }));
    await screen.findByRole('heading', { name: '3 estaciones' });
    expect(notice()).not.toContain('demo-999');
    expect(notice()).toContain('11 de marzo de 2026');
  });
});

describe('buscar y ordenar', () => {
  const network = [
    stationFixture({
      id: 21,
      sourceStationId: '21',
      name: 'C/ ALTA, 1',
      district: 'Gràcia',
      neighbourhood: 'la Salut',
      longitude: 2.2,
      state: { bikesAvailable: 3, ebikesAvailable: 0, docksAvailable: 20 },
    }),
    stationFixture({
      id: 22,
      sourceStationId: '22',
      name: 'C/ BAIXA, 2',
      district: 'Ciutat Vella',
      neighbourhood: 'el Gòtic',
      longitude: 2.16,
      state: { bikesAvailable: 18, ebikesAvailable: 2, docksAvailable: 0 },
    }),
    stationFixture({
      id: 23,
      sourceStationId: '23',
      name: 'C/ CENTRE, 3',
      district: 'Ciutat Vella',
      neighbourhood: 'el Raval',
      longitude: 2.165,
      state: { bikesAvailable: 0, ebikesAvailable: 0, docksAvailable: 25 },
    }),
  ];

  it('ordena por cifras, enseña el barrio, busca por él e Intro abre la primera', async () => {
    mockApi({ sources: [observedSource], stations: network });
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole('heading', { name: '3 estaciones' });
    expect(names()).toEqual(['C/ Alta, 1', 'C/ Baixa, 2', 'C/ Centre, 3']);
    await user.selectOptions(screen.getByLabelText('Orden'), 'bikes');
    expect(names()).toEqual(['C/ Baixa, 2', 'C/ Alta, 1', 'C/ Centre, 3']);

    await user.type(screen.getByLabelText('Buscar estación'), 'gotic');
    expect(names()).toEqual(['C/ Baixa, 2']);
    expect(screen.getByRole('heading', { name: '1 de 3 estaciones' })).toBeTruthy();
    // En el mapa siguen todas; las que no casan, atenuadas.
    expect((await column(21)).dataset.dim).toBe('true');
    expect((await column(22)).dataset.dim).toBe('false');
    await user.keyboard('{Enter}');
    expect(await stationHeading('C/ Baixa, 2')).toBeTruthy();
  });

  it('«¿Qué buscas?» deja lo que sirve y cambia la altura de las columnas', async () => {
    mockApi({ sources: [observedSource], stations: network });
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'Una eléctrica' }));
    expect((await column(22)).dataset.height).toBe('2');
    // Sin eléctricas, atenuada; no desaparece.
    expect((await column(21)).dataset.dim).toBe('true');
    expect(names()).toEqual(['C/ Alta, 1', 'C/ Baixa, 2']);
    expect(document.querySelector('.station-list__unit')?.textContent).toBe('eléc.');
    expect(param('numero')).toBe('electricas');

    await user.click(screen.getByRole('button', { name: 'Aparcar' }));
    expect((await column(23)).dataset.height).toBe('25');
    expect(names()).toEqual(['C/ Alta, 1', 'C/ Centre, 3']);
    expect(document.querySelector('.station-list__unit')?.textContent).toBe('libres');

    await user.click(screen.getByRole('button', { name: 'Todo' }));
    expect(names()).toHaveLength(3);
    expect(param('numero')).toBeNull();
    expect(param('ocultar')).toBeNull();
  });

  it('la vista va en la URL y un enlace la vuelve a poner', async () => {
    mockApi({ sources: [observedSource], stations: network });
    const user = userEvent.setup();
    const { unmount } = renderApp();

    await screen.findByRole('heading', { name: '3 estaciones' });
    await user.click(legend(/Sin bicis/));
    await user.click(screen.getByText('Por distrito'));
    await user.click(screen.getByRole('button', { name: /^Ciutat Vella/ }));
    await user.type(screen.getByLabelText('Buscar estación'), 'baixa');
    await user.selectOptions(screen.getByLabelText('Orden'), 'docks');
    expect(names()).toEqual(['C/ Baixa, 2']);
    await waitFor(() => {
      expect(param('buscar')).toBe('baixa');
    });
    expect(param('distrito')).toBe('Ciutat Vella');
    expect(param('ocultar')).toBe('sin-bicis');
    expect(param('orden')).toBe('libres');
    const link = window.location.search;
    unmount();

    renderApp(link);
    await screen.findByRole('heading', { name: '1 de 3 estaciones' });
    expect(names()).toEqual(['C/ Baixa, 2']);
    expect(screen.getByLabelText<HTMLInputElement>('Buscar estación').value).toBe('baixa');
    expect(legend(/Sin bicis/).getAttribute('aria-pressed')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    await screen.findByRole('heading', { name: '3 estaciones' });
    await waitFor(() => {
      expect(param('buscar')).toBeNull();
    });
  });

  it('si nada casa lo dice y ofrece volver a verlas todas', async () => {
    mockApi({ sources: [observedSource], stations: network });
    const user = userEvent.setup();
    renderApp('?buscar=zzz');
    expect(await screen.findByText(/Ninguna estación coincide/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Mostrar todas' }));
    expect(names()).toHaveLength(3);
  });

  it('«Solo las del mapa» deja en la lista las que se ven', async () => {
    mockApi({ sources: [observedSource], stations: network });
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { name: '3 estaciones' });
    await user.click(screen.getByRole('checkbox', { name: 'Solo las del mapa' }));
    expect(names()).toEqual(['C/ Baixa, 2', 'C/ Centre, 3']);
    expect(param('lista')).toBe('mapa');
  });
});

describe('«Cerca de mí»', () => {
  type Ok = (p: { coords: { longitude: number; latitude: number; accuracy: number } }) => void;
  type Fail = (e: { code: number; message: string }) => void;
  let answer: (ok: Ok, fail: Fail) => void = () => undefined;
  const stub = () => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (ok: Ok, fail: Fail) => {
          answer(ok, fail);
        },
      },
      configurable: true,
    });
  };
  const near: StationItem[] = [
    stationFixture({
      id: 51,
      sourceStationId: '51',
      name: 'LEJOS',
      longitude: 2.2,
      latitude: 41.42,
    }),
    stationFixture({
      id: 52,
      sourceStationId: '52',
      name: 'MEDIA',
      longitude: 2.16,
      latitude: 41.39,
    }),
    stationFixture({
      id: 53,
      sourceStationId: '53',
      name: 'CERCA',
      longitude: 2.151,
      latitude: 41.385,
    }),
  ];

  it('ordena por distancia con los metros, y la ubicación nunca sale del navegador', async () => {
    stub();
    answer = (ok) => {
      ok({ coords: { longitude: 2.15, latitude: 41.385, accuracy: 40 } });
    };
    const api = mockApi({ sources: [observedSource], stations: near });
    const user = userEvent.setup();
    renderApp();

    await screen.findByRole('heading', { name: '3 estaciones' });
    expect(names()).toEqual(['Cerca', 'Lejos', 'Media']);
    await user.click(screen.getByRole('button', { name: 'Cerca de mí' }));
    await waitFor(() => {
      expect(names()).toEqual(['Cerca', 'Media', 'Lejos']);
    });
    expect(screen.getByLabelText<HTMLSelectElement>('Orden').value).toBe('distance');
    expect(screen.getByText(/de más cerca a más lejos/)).toBeTruthy();
    // Los metros, medidos en EPSG:25831, abren la línea del estado.
    const rows = [...document.querySelectorAll('.station-list__summary')].map((n) => n.textContent);
    expect(rows[0]).toMatch(/^84 m\b/);
    expect(rows[2]).toMatch(/^\d,\d km\b/);
    expect(window.location.search).not.toContain('2.15');
    expect(param('orden')).toBeNull();
    expect(api.requests.some((u) => u.search.includes('2.15'))).toBe(false);

    // Copiar el enlace deja fuera la cámara, que apunta a la persona.
    window.history.replaceState(window.history.state, '', '/#mapa=15/41.385/2.15/0/0');
    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    expect(await screen.findByText('Enlace copiado, sin la posición del mapa.')).toBeTruthy();
    expect(await navigator.clipboard.readText()).not.toContain('41.385');
  });

  it('dice por qué no puede: fuera de Barcelona, sin permiso, sin respuesta o con mucho error', async () => {
    stub();
    mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { name: '3 estaciones' });
    const press = () => user.click(screen.getByRole('button', { name: 'Cerca de mí' }));

    answer = (ok) => {
      ok({ coords: { longitude: -3.7, latitude: 40.42, accuracy: 30 } });
    };
    await press();
    expect(await screen.findByText(/fuera de Barcelona/)).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Más cerca de mí' })).toBeNull();
    for (const [code, text] of [
      [1, /no ha dado permiso/],
      [2, /no ha podido saber dónde estás/],
      [3, /tardado demasiado/],
    ] as const) {
      answer = (_ok, fail) => {
        fail({ code, message: '' });
      };
      await press();
      expect(await screen.findByText(text)).toBeTruthy();
    }
    answer = (ok) => {
      ok({ coords: { longitude: 2.15, latitude: 41.385, accuracy: 1800 } });
    };
    await press();
    expect(await screen.findByText(/Ubicación aproximada \(±1,8 km\)/)).toBeTruthy();
    // Elegir otro orden a mano retira el aviso.
    await user.selectOptions(screen.getByLabelText('Orden'), 'name');
    expect(screen.queryByText(/Ubicación aproximada/)).toBeNull();
  });
});

describe('enlaces e idiomas', () => {
  it('«Copiar enlace» copia la URL de la vista y lo dice', async () => {
    mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp('?fuente=demo&estacion=demo-001');
    await stationHeading('Pl. de Catalunya');
    await user.click(screen.getByRole('button', { name: 'Copiar enlace' }));
    expect(await screen.findByText('Enlace copiado.')).toBeTruthy();
    expect(await navigator.clipboard.readText()).toBe(window.location.href);
  });

  it('el selector cambia toda la interfaz y conserva lo que va en la URL', async () => {
    mockApi({ sources: [demoSource], stations: demoStations });
    const user = userEvent.setup();
    renderApp('?estacion=demo-024');
    await stationHeading('Pl. de Lesseps');

    await user.click(screen.getByRole('button', { name: 'Català' }));
    expect(await screen.findByText(/Dades inventades per provar l’aplicació/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('article').textContent).toMatch(
        /L’última observació és de les 07:45, 2 h 15 min abans/,
      );
    });
    expect(param('idioma')).toBe('ca');
    expect(param('estacion')).toBe('demo-024');
    expect(document.documentElement.lang).toBe('ca');
    const catala = screen.getByRole('button', { name: 'Català' });
    expect(catala.getAttribute('aria-pressed')).toBe('true');
    // El foco no se pierde al volver a montar.
    expect(document.activeElement).toBe(catala);

    await user.click(screen.getByRole('button', { name: 'Tornar a la llista' }));
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByText(/Made-up data for trying out the app/)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '3 stations' })).toBeTruthy();
    expect(param('idioma')).toBe('en');
  });
});
