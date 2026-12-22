import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoStations, headline, json, mockApi, param, renderApp, resetApp } from '../test/app';
import { demoSource, observedSource, stationFixture, type StateAt } from '../test/fixtures';

vi.mock('../features/scene/CityMap', () => import('../test/FakeCityMap'));

afterEach(resetApp);

const column = (id: number) => screen.findByRole('button', { name: `Columna ${String(id)}` });
const lens = (name: string) => screen.findByRole('button', { name });

describe('Cambios', () => {
  const stations = [
    stationFixture({ id: 11, sourceStationId: '11', name: 'BAIXA', district: 'Ciutat Vella' }),
    stationFixture({ id: 12, sourceStationId: '12', name: 'ALTA', district: 'Gràcia' }),
    stationFixture({ id: 13, sourceStationId: '13', name: 'MUDA', district: 'Gràcia' }),
  ];
  // A las 7, 5 y 20 bicis; a las 9, 25 y 2. La tercera no tiene dato a las 9.
  const stateAt: StateAt = (s, step) => {
    if (s.id === 13 && step >= 100) {
      return { ...s.state, freshness: 'stale', bikesAvailable: null, docksAvailable: null };
    }
    const bikes = s.id === 11 ? (step < 96 ? 5 : 25) : step < 96 ? 20 : 2;
    return { ...s.state, bikesAvailable: bikes, docksAvailable: 27 - bikes };
  };

  it('compara dos horas del mismo día: totales, distritos, mapa y URL', async () => {
    mockApi({ sources: [observedSource], stations, stateAt });
    const user = userEvent.setup();
    renderApp('?hora=09:00');
    await user.click(await lens('Cambios'));
    expect(param('modo')).toBe('balance');

    const panel = await screen.findByRole('region', { name: 'Balance entre dos horas' });
    await user.selectOptions(within(panel).getByLabelText('De'), '07:00');
    expect(headline()).toMatch(/^07:00a09:00/);
    expect(headline()).toContain('Ganan bicis Ciutat Vella; pierden Gràcia.');
    expect(panel.textContent).toContain('+20bicis más, en 1 estación');
    expect(panel.textContent).toContain('−18bicis menos, en 1 estación');
    // Sin dato en uno de los dos momentos no es «igual».
    expect(panel.textContent).toContain('0 igual, 1 sin dato en alguno de los dos momentos');
    expect(panel.textContent).toContain('Son dos estados, no viajes');

    expect((await column(11)).dataset.label).toBe('+20');
    expect((await column(12)).dataset.label).toBe('−18');
    expect((await column(13)).textContent).toContain('Sin dato en uno de los dos momentos');
    await waitFor(() => {
      expect(param('desde')).toBe('07:00');
    });

    // Una fila abre la ficha de esa estación en el segundo momento.
    await user.click(within(panel).getByRole('button', { name: /^Alta/ }));
    await screen.findByRole('heading', { level: 2, name: 'Alta' });
    expect(screen.getByText('Bicis disponibles').nextElementSibling?.textContent).toBe('2');
    await user.click(screen.getByRole('button', { name: 'Volver a la lista' }));

    // Los dos tiradores de la franja: el de partida no pasa del de llegada.
    const from = screen.getByRole('slider', { name: 'Desde' });
    fireEvent.keyDown(from, { key: 'End' });
    expect(from.getAttribute('aria-valuetext')).toBe('08:30');
    expect(screen.getByRole('slider', { name: 'Hasta' })).toBeTruthy();
  });
});

describe('Ritmos', () => {
  it('cuenta un laborable típico a esa hora, sin llamarlo previsión', async () => {
    mockApi({ sources: [observedSource] });
    const user = userEvent.setup();
    renderApp('?modo=ritmos');

    await waitFor(() => {
      expect(headline()).toMatch(/^8–9 hUn laborable cualquiera/);
    });
    // La media de tres estaciones: una vacía el 80 % del tiempo y las otras dos, nunca.
    await screen.findByRole('heading', { name: 'La huella de la ciudad' });
    expect(headline()).toMatch(/El 27\s%\sde las estaciones está sin bicis y el 0\s%, llena\./);
    expect(document.body.textContent).toContain('Es lo que pasó, no una previsión.');
    expect((await column(11)).textContent).toMatch(/Sin bicis el 80\s%\sdel tiempo/);

    const ranking = screen
      .getByRole('heading', { name: 'Más tiempo sin bicis' })
      .closest('section');
    expect(ranking?.querySelectorAll('li')).toHaveLength(1);
    // Sin días de fin de semana importados, no se puede elegir.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fin de semana' }).disabled).toBe(
      true,
    );
    await user.click(within(ranking as HTMLElement).getByRole('button'));
    expect(await screen.findByRole('heading', { level: 2, name: 'Pl. de Catalunya' })).toBeTruthy();
  });

  it('con la demo no dice que sea el archivo, ni habla de altitudes que no hay', async () => {
    mockApi({
      sources: [demoSource],
      stations: demoStations.map((s) => ({ ...s, altitude: null })),
    });
    renderApp('?modo=ritmos');
    await screen.findByRole('heading', { name: 'La huella de la ciudad' });
    expect(headline()).toContain('Datos inventados: es la demo');
    expect(headline()).not.toContain('archivo');
    expect(document.body.textContent).not.toContain('sobre el mar');
  });

  it('si no llega, lo dice y deja reintentar', async () => {
    let fail = true;
    mockApi({
      sources: [observedSource],
      override: (path) =>
        path.endsWith('/rhythm') && fail ? json({ title: 'Fallo' }, 500) : undefined,
    });
    const user = userEvent.setup();
    renderApp('?modo=ritmos');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No se han podido cargar los ritmos.');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'La huella de la ciudad' })).toBeTruthy();
  });
});

describe('Cobertura', () => {
  it('quitar una estación en el mapa cambia el escenario, la cuenta y la URL, y se deshace', async () => {
    const api = mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp('?modo=experimentar');

    await waitFor(() => {
      expect(headline()).toMatch(/^50,0\s%de la superficie de Barcelona queda a menos de 300 m/);
    });
    // Sin cambios no hay nada hipotético; el tiempo no pinta nada aquí.
    expect(screen.queryByText('Hipotético')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Hora y día' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Quitar' }));
    expect(screen.getByText('Toca una estación para sacarla del escenario.')).toBeTruthy();
    await user.click(await column(11));
    await waitFor(() => {
      expect(headline()).toMatch(/^49,9\s%/);
    });
    expect(headline()).toContain('Hipotético');
    expect(headline()).toMatch(/La red real cubre el 50,0\s%\./);
    expect(api.coverage.at(-1)?.removed).toEqual([11]);
    // En la URL va el identificador de la fuente, no el interno.
    expect(param('retiradas')).toBe('demo-001');
    // Tocar una estación aquí no abre su ficha.
    expect(param('estacion')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Recuperar: Pl. de Catalunya' }));
    await waitFor(() => {
      expect(headline()).toMatch(/^50,0\s%/);
    });
    expect(param('retiradas')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(param('retiradas')).toBe('demo-001');
    await user.click(screen.getByRole('button', { name: 'Volver a la red real' }));
    expect(param('retiradas')).toBeNull();
  });

  it('añadir pone una estación inventada, marcada como nueva', async () => {
    const api = mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp('?modo=experimentar');
    await waitFor(() => {
      expect(headline()).toMatch(/^50,0\s/);
    });
    await user.click(screen.getByRole('button', { name: 'Añadir' }));
    await user.click(await column(12));
    expect(await screen.findByText('añadida')).toBeTruthy();
    expect(param('nuevas')).toBe('2.16990,41.38700');
    await waitFor(() => {
      expect(api.coverage.at(-1)?.added).toHaveLength(1);
    });
    // Los sitios inventados no llegan a la red de verdad.
    await user.click(screen.getByRole('button', { name: 'Estado' }));
    expect(await screen.findByRole('heading', { name: '3 estaciones' })).toBeTruthy();
  });

  it('con el teclado: la herramienta lleva al mapa, y ahí se añade, se mueve y se quita', async () => {
    const api = mockApi({ sources: [demoSource] });
    const user = userEvent.setup();
    renderApp('?modo=experimentar');
    await waitFor(() => {
      expect(headline()).toMatch(/^50,0\s/);
    });
    const map = screen.getByLabelText('Mapa');
    const use = async (name: string) => {
      screen.getByRole('button', { name }).focus();
      await user.keyboard('{Enter}');
      expect(document.activeElement).toBe(map);
    };

    await use('Añadir');
    expect(screen.getByText('Intro: poner aquí una estación')).toBeTruthy();
    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}');
    expect(param('nuevas')).toBe('2.17280,41.38700');
    // Otra vez Intro en el mismo sitio no pone otra encima.
    expect(screen.getByText('Nueva 1, puesta aquí')).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(param('nuevas')).toBe('2.17280,41.38700');

    // Escape devuelve a la herramienta; cogida una estación, la suelta donde estaba.
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Añadir' }));
    map.dataset.under = '11';
    await use('Mover');
    expect(screen.getByText('Intro: coger Pl. de Catalunya')).toBeTruthy();
    await user.keyboard('{Enter}{ArrowUp}');
    expect(screen.getByText('Intro: dejar aquí Pl. de Catalunya')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(param('trasladadas')).toBeNull();
    await user.keyboard('{Enter}{ArrowUp}{Enter}');
    expect(param('trasladadas')).toMatch(/^demo-001/);

    await user.keyboard('{Escape}');
    await use('Quitar');
    await user.keyboard('{Enter}');
    expect(param('retiradas')).toBe('demo-001');
    expect(screen.getByText('Pl. de Catalunya ya está quitada')).toBeTruthy();
    await waitFor(() => {
      expect(api.coverage.at(-1)?.removed).toEqual([11]);
    });
  });

  it('un enlace antiguo, con el identificador interno, se sigue leyendo', async () => {
    const api = mockApi({ sources: [demoSource] });
    renderApp('?modo=experimentar&quitadas=11');
    await waitFor(() => {
      expect(api.coverage.at(-1)?.removed).toEqual([11]);
    });
    await waitFor(() => {
      expect(param('retiradas')).toBe('demo-001');
    });
    expect(param('quitadas')).toBeNull();
  });

  it('si el cálculo falla no enseña el anterior como si fuera el del escenario', async () => {
    let fail = false;
    mockApi({
      sources: [demoSource],
      override: (path) =>
        path === '/api/scenarios/coverage' && fail ? json({ title: 'Fallo' }, 500) : undefined,
    });
    const user = userEvent.setup();
    renderApp('?modo=experimentar');
    await waitFor(() => {
      expect(headline()).toMatch(/^50,0\s/);
    });
    fail = true;
    await user.click(screen.getByRole('button', { name: 'Quitar' }));
    await user.click(await column(11));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No se ha podido calcular la cobertura.');
    expect(headline()).not.toContain('50,0 ');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => {
      expect(headline()).toMatch(/^49,9\s/);
    });
  });
});

describe('«Qué muestra y qué no»', () => {
  const source = {
    ...observedSource,
    days: ['2026-08-13', '2026-08-20'],
    period: {
      from: '2026-08-12T22:00:00+00:00',
      to: '2026-08-20T21:55:02+00:00',
      observationCount: 308_123,
    },
    lastIngestion: {
      startedAt: '2026-10-05T20:00:00+00:00',
      finishedAt: '2026-10-05T20:00:30+00:00',
      status: 'succeeded_with_issues' as const,
      observationsAccepted: 154_389,
      observationsDuplicate: 773,
      observationsConflicting: 202,
      observationsRejected: 2,
    },
  };

  it('cuenta los límites, los huecos y lo que entró; pide una línea temporal por semana', async () => {
    const api = mockApi({ sources: [source], stations: demoStations });
    const user = userEvent.setup();
    renderApp();
    await screen.findByRole('heading', { name: '3 estaciones' });
    const [open] = screen.getAllByRole('button', { name: 'Qué muestra y qué no' });
    if (open === undefined) throw new Error('Falta el botón');
    await user.click(open);

    const sheet = await screen.findByRole('dialog', { name: 'Qué muestra y qué no' });
    expect(param('vista')).toBe('limites');
    expect(sheet.textContent).toContain('No es tiempo real: es un archivo del pasado.');
    expect(sheet.textContent).toContain('308.123');
    expect(sheet.textContent).toContain('La luz del mapa');
    // Los huecos: de 03 a 04 UTC no hay ningún dato en ninguno de los dos días.
    expect(await within(sheet).findByText(/8 de 192 pasos por debajo del 95/)).toBeTruthy();
    const weeks = () => api.requests.filter((u) => u.pathname.endsWith('/timeline'));
    expect(weeks()).toHaveLength(2);
    // El día importado dos veces, en una fila.
    expect(
      await within(sheet).findByText(/2 importaciones en 1 día: 154\.389 observaciones nuevas/),
    ).toBeTruthy();
    expect(sheet.textContent).toContain('2 observaciones: recuento negativo');
    expect(sheet.textContent).toContain('jue 20 2 veces');

    // Cerrar devuelve el foco a quien lo abrió, y volver a abrir no repite las peticiones.
    await user.click(within(sheet).getByRole('button', { name: 'Volver' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(param('vista')).toBeNull();
    await user.click(open);
    await screen.findByText(/8 de 192 pasos/);
    expect(weeks()).toHaveLength(2);

    // Pulsar un día de la rejilla lleva a él.
    await user.click(screen.getByRole('button', { name: /^jueves, 13 de agosto de 2026: / }));
    await waitFor(() => {
      expect(headline()).toContain('13 de agosto de 2026');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lista las estaciones calladas y las altas y bajas, y cada una abre su ficha', async () => {
    const stations = [
      stationFixture({ id: 11, sourceStationId: '11', name: 'SIEMPRE' }),
      stationFixture({
        id: 12,
        sourceStationId: '12',
        name: 'NUEVA',
        firstSeenAt: '2026-08-20T07:00:00+00:00',
      }),
      stationFixture({
        id: 13,
        sourceStationId: '13',
        name: 'RETIRADA',
        lastSeenAt: '2026-08-13T10:00:00+00:00',
        state: { freshness: 'stale', lastObservedAt: '2026-08-13T10:00:00+00:00' },
      }),
    ];
    mockApi({ sources: [source], stations });
    const user = userEvent.setup();
    renderApp('?vista=limites');
    const sheet = await screen.findByRole('dialog', { name: 'Qué muestra y qué no' });
    expect(sheet.textContent).toContain(
      'En los días importados, la fuente empezó a publicar 1 estación y dejó de publicar 1 estación.',
    );
    expect(sheet.textContent).toContain('1 de 3 estaciones sin dato');
    expect(sheet.textContent).toContain('Ya no publicada');
    const [added] = within(sheet).getAllByRole('button', { name: /^Nueva/ });
    if (added === undefined) throw new Error('Falta el alta');
    await user.click(added);
    await screen.findByRole('heading', { level: 2, name: 'Nueva' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Alta').nextElementSibling?.textContent).toMatch(
      /^20 de agosto de 2026/,
    );
  });
});
