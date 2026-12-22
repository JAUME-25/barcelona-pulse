import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { headline, json, mockApi, param, renderApp, resetApp } from '../test/app';
import { dayResponse, observedSource, stationFixture, type StateAt } from '../test/fixtures';

vi.mock('../features/scene/CityMap', () => import('../test/FakeCityMap'));

afterEach(resetApp);

const slider = () => screen.findByRole('slider', { name: 'Hora del día' });
const column = (id: number) => screen.findByRole('button', { name: `Columna ${String(id)}` });
const shows = (text: string | RegExp) =>
  waitFor(() => {
    expect(headline()).toMatch(typeof text === 'string' ? new RegExp(`^${text}`) : text);
  });

/** Dos estaciones que cambian con la hora: a cada paso, una bici más o menos. */
const moving = [
  stationFixture({ id: 11, sourceStationId: '11', name: 'A', capacity: 40 }),
  stationFixture({ id: 12, sourceStationId: '12', name: 'B', capacity: 40 }),
];
const byStep: StateAt = (s, step) => ({
  ...s.state,
  bikesAvailable: s.id === 11 ? step % 30 : 0,
  docksAvailable: s.id === 11 ? 30 - (step % 30) : 30,
});

describe('moverse por el día', () => {
  it('la franja mueve el titular, el mapa y la lista al mismo instante, y la hora va a la URL', async () => {
    mockApi({ sources: [observedSource], stations: moving, stateAt: byStep });
    renderApp();
    await shows('08:30jueves, 20 de agosto de 2026');
    const track = await slider();
    // El paso 102 del día: 102 % 30 bicis en A y ninguna en B.
    expect((await column(11)).dataset.height).toBe('12');
    expect(headline()).toContain('1 estación sin una sola bici y ninguna llena. Hay 12 bicis');
    expect(track.getAttribute('aria-valuetext')).toBe('08:30. 1 sin bicis, 0 llenas.');

    fireEvent.keyDown(track, { key: 'ArrowRight' });
    await shows('08:35');
    expect((await column(11)).dataset.height).toBe('13');
    expect(document.querySelector('[data-station-id="11"]')?.textContent).toContain('13 bicis');

    fireEvent.keyDown(track, { key: 'PageUp' });
    await shows('09:35');
    fireEvent.keyDown(track, { key: 'Home' });
    await shows('00:00');
    fireEvent.keyDown(track, { key: 'End' });
    await shows('23:55');
    await waitFor(() => {
      expect(param('hora')).toBe('23:55');
    });
    expect(param('dia')).toBe('2026-08-20');
  });

  it('en marcha avanza sin tocar la URL en cada paso, y al parar se escribe', async () => {
    mockApi({ sources: [observedSource], stations: moving, stateAt: byStep });
    const user = userEvent.setup();
    renderApp();
    await shows('08:30');
    const replace = vi.spyOn(window.history, 'replaceState');

    await user.click(screen.getByRole('button', { name: 'Poner el día en marcha' }));
    await waitFor(
      () => {
        expect(headline()).toMatch(/^08:(4[05]|5)/);
      },
      { timeout: 4000 },
    );
    expect(replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Parar' }));
    const shown = headline().slice(0, 5);
    await waitFor(() => {
      expect(param('hora')).toBe(shown);
    });
    // Con dos cambios de velocidad: 30, 60 y 15 minutos por segundo.
    const speed = () => screen.getByRole('button', { name: /^Velocidad/ });
    expect(speed().textContent).toBe('30 min/s');
    await user.click(speed());
    expect(speed().textContent).toBe('60 min/s');
    await user.click(speed());
    expect(speed().textContent).toBe('15 min/s');
    replace.mockRestore();
  });

  it('con una estación abierta, la ficha sigue al tiempo y el foco se queda en la franja', async () => {
    const api = mockApi({ sources: [observedSource], stations: moving, stateAt: byStep });
    renderApp('?estacion=11');
    await screen.findByRole('heading', { level: 2, name: 'A' });
    const track = await slider();
    track.focus();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(track, { key: 'ArrowRight' });
    await shows('08:45');
    expect(screen.getByText('Bicis disponibles').nextElementSibling?.textContent).toBe('15');
    expect(document.activeElement).toBe(track);
    // Pasar tres pasos seguidos pide el detalle una vez, al parar, no a cada paso.
    await waitFor(() => {
      const details = api.requests.filter((u) => u.pathname === '/api/stations/11');
      expect(details.at(-1)?.searchParams.get('at')).toBe('2026-08-20T06:45:00.000Z');
      expect(details.length).toBeLessThanOrEqual(2);
    });
  });
});

describe('cambiar de día', () => {
  const week = {
    ...observedSource,
    days: ['2026-08-19', '2026-08-20', '2026-08-23'],
    period: {
      from: '2026-08-18T22:00:00+00:00',
      to: '2026-08-23T21:55:02+00:00',
      observationCount: 900,
    },
  };

  it('las flechas y el calendario llevan a otro día a la misma hora', async () => {
    mockApi({ sources: [week], stations: moving, stateAt: byStep });
    const user = userEvent.setup();
    renderApp('?dia=2026-08-20&hora=18:00');
    await shows('18:00jueves, 20 de agosto de 2026');

    await user.click(
      screen.getByRole('button', { name: 'Día anterior: miércoles, 19 de agosto de 2026' }),
    );
    await shows('18:00miércoles, 19 de agosto de 2026');
    expect(param('dia')).toBe('2026-08-19');
    expect(param('hora')).toBe('18:00');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Día anterior' }).disabled).toBe(
      true,
    );

    await user.click(screen.getByRole('button', { name: 'mié 19 ago' }));
    const calendar = screen.getByRole('dialog', { name: 'Elegir día' });
    expect(calendar.textContent).toContain('3 días importados');
    // Solo se pueden elegir los días con datos; los demás no son botones.
    expect(within(calendar).getAllByRole('button')).toHaveLength(3);
    expect(document.activeElement?.getAttribute('aria-current')).toBe('date');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.textContent).toBe('mié 19 ago');

    await user.click(screen.getByRole('button', { name: 'mié 19 ago' }));
    await user.click(screen.getByRole('button', { name: 'domingo, 23 de agosto de 2026' }));
    await shows('18:00domingo, 23 de agosto de 2026');
  });

  it('el día de 25 horas conserva la hora de reloj y tiene sus 300 pasos', async () => {
    const source = {
      ...observedSource,
      days: ['2026-10-24', '2026-10-25'],
      period: {
        from: '2026-10-23T22:00:00+00:00',
        to: '2026-10-25T22:55:00+00:00',
        observationCount: 1,
      },
    };
    mockApi({
      sources: [source],
      stations: moving,
      override: (path) =>
        path.endsWith('/days/2026-10-25')
          ? json(
              dayResponse(source, '2026-10-25', '2026-10-24T22:00:00+00:00', moving, byStep, {
                steps: 300,
              }),
            )
          : undefined,
      stateAt: byStep,
    });
    renderApp('?dia=2026-10-24&hora=18:00');
    await shows('18:00sábado, 24 de octubre de 2026');
    fireEvent.click(
      screen.getByRole('button', { name: 'Día siguiente: domingo, 25 de octubre de 2026' }),
    );
    await shows('18:00domingo, 25 de octubre de 2026');
    const track = await slider();
    fireEvent.keyDown(track, { key: 'End' });
    await shows('23:55');
    // Hay dos 02:30: de una a otra van 12 pasos, y el día acaba una hora más tarde.
    expect(track.getAttribute('aria-valuemax')).toBe(String(25 * 60 - 5));
  });

  it('si un día no llega, lo dice y deja reintentar', async () => {
    let fail = true;
    mockApi({
      sources: [week],
      stations: moving,
      stateAt: byStep,
      override: (path) =>
        path.endsWith('/days/2026-08-19') && fail
          ? json({ title: 'Too Many Requests', status: 429 }, 429)
          : undefined,
    });
    const user = userEvent.setup();
    renderApp('?dia=2026-08-20&hora=10:00');
    await shows('10:00jueves');
    await user.click(screen.getByRole('button', { name: /^Día anterior/ }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No se han podido cargar las estaciones.');
    expect(alert.textContent).toContain('demasiadas peticiones seguidas');
    // Lo que queda detrás sigue diciendo de qué día es.
    expect(headline()).toContain('jueves, 20 de agosto de 2026');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    await shows('10:00miércoles, 19 de agosto de 2026');
  });
});

describe('«El día en un minuto»', () => {
  // 30 estaciones, de abajo a arriba: por la mañana las de arriba se vacían y las de abajo se llenan.
  const hill = Array.from({ length: 30 }, (_, i) =>
    stationFixture({
      id: 100 + i,
      sourceStationId: String(100 + i),
      name: `E${String(i)}`,
      altitude: i * 5,
      capacity: 30,
      latitude: 41.37 + i / 500,
    }),
  );
  const morning: StateAt = (s, step) => {
    const high = (s.altitude ?? 0) > 72;
    const bikes = step < 84 ? 15 : high ? 0 : step < 216 ? 30 : 15;
    return { ...s.state, bikesAvailable: bikes, docksAvailable: 30 - bikes };
  };

  it('cuenta lo que pasó ese día, se avanza y se cierra', async () => {
    mockApi({ sources: [observedSource], stations: hill, stateAt: morning });
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'El día en un minuto' }));

    const story = screen.getByRole('region', { name: 'El día en un minuto' });
    expect(document.activeElement).toBe(story);
    const title = () => within(story).getByRole('heading').textContent;
    expect(title()).toBe('De madrugada, casi todas en su sitio');
    expect(story.textContent).toContain('450 bicis ancladas');
    const next = within(story).getByRole('button', { name: 'Escena siguiente' });
    await user.click(next);
    expect(title()).toBe('La parte alta se vacía');
    expect(story.textContent).toMatch(/15 estaciones sin bicis.*El 93\s%/);
    await user.click(next);
    expect(title()).toBe('Y abajo no queda sitio');
    expect(story.textContent).toMatch(/15 estaciones sin un solo anclaje libre/);
    await user.click(within(story).getByRole('button', { name: 'Escena anterior' }));
    expect(title()).toBe('La parte alta se vacía');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'El día en un minuto' })).toBeNull();
    // El foco vuelve al botón que lo abrió.
    expect(document.activeElement?.textContent).toBe('El día en un minuto');
    // El reloj se queda donde estaba el relato: se puede seguir mirando ese momento.
    await shows('07:00');
  });

  it('un día sin qué contar no ofrece el relato', async () => {
    mockApi({ sources: [observedSource], stations: moving });
    renderApp();
    await shows('08:30');
    expect(screen.queryByRole('button', { name: 'El día en un minuto' })).toBeNull();
  });
});
