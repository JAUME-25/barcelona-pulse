import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageOf } from '../../app/page';
import { json, mockApi, param, renderRoot, resetApp, type ApiOptions } from '../../test/app';
import { demoSource, observedSource, stationFixture } from '../../test/fixtures';

vi.mock('../scene/CityMap', () => import('../../test/FakeCityMap'));

afterEach(resetApp);

// Cuatro laborables de mayo y uno de agosto: dos épocas.
const days = ['2026-05-04', '2026-05-05', '2026-05-06', '2026-05-07', '2026-08-20'];
const source = { ...observedSource, days };

const at = (id: number, name: string, longitude: number, latitude: number) =>
  stationFixture({ id, sourceStationId: String(id), name, longitude, latitude });
// Tres juntas donde se coge, dos juntas donde se deja y una lejos de todo.
const stations = [
  at(1, 'CASA', 2.16, 41.37),
  at(2, 'ESQUINA', 2.1612, 41.37),
  at(3, 'PLAÇA', 2.1625, 41.37),
  at(4, 'FEINA', 2.19, 41.4),
  at(5, 'PARC', 2.1912, 41.4),
  at(6, 'LLUNY', 2.12, 41.42),
];
const nearby = {
  1: { pickup: '1000_', dropoff: '11111' },
  2: { pickup: '1100_', dropoff: '11111' },
  3: { pickup: '22221', dropoff: '11111' },
  4: { pickup: '11111', dropoff: '0111x' },
  5: { pickup: '11111', dropoff: '11111' },
};
const api = (extra: Partial<ApiOptions> = {}) =>
  mockApi({ sources: [source], stations, nearby, ...extra });

const verdict = async () =>
  (await screen.findByRole('region', { name: 'Cuántos días salió bien' })).textContent;

describe('qué página abre una dirección', () => {
  it('la portada, salvo que diga algo de la ciudad', () => {
    expect(pageOf('', '')).toBe('trip');
    expect(pageOf('?fuente=demo&idioma=ca', '')).toBe('trip');
    expect(pageOf('?de=539&a=211&dias=finde', '')).toBe('trip');
    expect(pageOf('?modo=estado', '')).toBe('city');
    // Los enlaces de antes de la portada.
    expect(pageOf('?estacion=539', '')).toBe('city');
    expect(pageOf('?dia=2026-05-12&hora=08:30', '')).toBe('city');
    expect(pageOf('', '#mapa=14/41.39/2.17')).toBe('city');
  });
});

describe('Mi trayecto', () => {
  it('cuenta los días buenos con las de siempre y con las que conviene usar', async () => {
    api();
    renderRoot('?de=1&a=4&sale=08:00');
    const text = await verdict();
    // Un día no había bici en tres, y el único que la había no quedaba sitio.
    expect(text).toContain('0 de 4 días salió bien con las de siempre');
    expect(text).toContain('4 de 4 con estas dos');
    expect(text).toContain(
      'De los 4 días que falló, en 3 no quedaba ninguna bici al salir y en 1 no había hueco al llegar.',
    );
    expect(screen.getByRole('button', { name: 'Dónde coges la bici: Casa' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dónde la dejas: Feina' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: /Cógela en Plaça/ })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: /Déjala en Parc/ })).toBeTruthy();
    // El mapa rotula la de siempre y la que conviene, y su columna lleva los días.
    expect(screen.getAllByTestId('pin').map((p) => p.textContent)).toEqual([
      '1: la tuya',
      '3: mejor esta',
    ]);
    expect(screen.getByRole('button', { name: 'Columna 3' }).dataset.label).toBe('4');
    expect(screen.getByRole('button', { name: 'Columna 6' }).dataset.ground).toBe('dot');
  });

  it('no mezcla épocas y deja elegir la otra; cerrada y sin dato se dicen aparte', async () => {
    api();
    const user = userEvent.setup();
    renderRoot('?de=4&a=4&sale=08:00');
    await verdict();
    const season = screen.getByLabelText('Qué días se cuentan');
    expect(
      within(season)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['mayo de 2026, 4 días', 'agosto de 2026, 1 día']);
    await user.selectOptions(season, 'agosto de 2026, 1 día');
    expect(await verdict()).toContain('El día que falló, la estación no funcionaba.');
    expect(screen.getByRole('link', { name: /20 de agosto.*Estación cerrada/ })).toBeTruthy();
  });

  it('una eléctrica solo cuenta si consta', async () => {
    api();
    const user = userEvent.setup();
    renderRoot('?de=3&a=5&sale=08:00');
    expect(await verdict()).toContain('4 de 4 días');
    await user.selectOptions(screen.getByLabelText('Qué bici'), 'una eléctrica');
    expect(await verdict()).toContain('4 de 4 días');
    await waitFor(() => {
      expect(param('bici')).toBe('electrica');
    });
    await user.click(screen.getByRole('button', { name: 'Ver la vuelta' }));
    await waitFor(() => {
      expect(param('de')).toBe('5');
    });
    expect(param('sale')).toBe('18:00');
    expect(await verdict()).toContain('no quedaba ninguna eléctrica al salir');
  });

  it('la vuelta sale en la misma página, a su hora, y se puede ver entera', async () => {
    const log = api();
    const user = userEvent.setup();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    const row = screen.getByRole('heading', { name: 'Y a la vuelta' }).closest('section');
    if (row === null) throw new Error('Falta la vuelta');
    // De Feina a Casa siempre hubo bici y sitio; a la ida, ningún día con las de siempre.
    expect(row.textContent).toContain('4 de 4 días salió bien');
    expect(row.textContent).toContain(
      'Las dos bien el mismo día: 0 de 4 con las de siempre, 4 de 4 con las que mejor van.',
    );
    const asked = log.requests.length;
    await user.selectOptions(within(row).getByRole('combobox'), '17:30');
    await waitFor(() => {
      expect(param('vuelve')).toBe('17:30');
    });
    await user.click(within(row).getByRole('button', { name: 'Verla entera' }));
    await waitFor(() => {
      expect(param('de')).toBe('4');
    });
    expect(param('sale')).toBe('17:30');
    // La hora de ir era la que sale sola: no ensucia la dirección.
    expect(param('vuelve')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Y a la ida' })).toBeTruthy();
    expect(log.requests.slice(asked).filter((u) => u.pathname.endsWith('/nearby'))).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Ver la ida' }));
    await waitFor(() => {
      expect(param('sale')).toBe('08:00');
    });
    expect(param('vuelve')).toBe('17:30');
  });

  it('si la de siempre falla, dice si compensa esperar o ir a otra', async () => {
    api();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    const plan = screen
      .getByRole('heading', { name: 'Si te falla la de siempre' })
      .closest('section');
    // Vacía tres días de cuatro, sin que llegara ninguna; al lado, Plaça tenía siempre.
    expect(plan?.textContent).toContain('Sin bici: no esperes, ve a Plaça');
    expect(plan?.textContent).toContain(
      'De los 3 días que a las 8:00 no quedaba ninguna bici en Casa, la conseguías:',
    );
    expect(plan?.textContent).toContain('Esperando 15 min0 de 3');
    // Sin hueco falló un día: de uno no se saca un consejo.
    expect(plan?.textContent).not.toContain('Sin hueco');
  });

  it('elegir otra de las cercanas la compara, y se puede volver a la recomendada', async () => {
    api();
    const user = userEvent.setup();
    renderRoot('?de=1&a=5&sale=08:00');
    expect(await verdict()).toContain('4 de 4 si la coges en otra');
    await user.click(screen.getByRole('button', { name: /Esquina.*2 de 4/ }));
    expect(await verdict()).toContain('2 de 4 si la coges en otra');
    expect(screen.getAllByTestId('pin')[1]?.textContent).toBe('2: esta otra');
    await user.click(screen.getByRole('button', { name: 'Volver a la recomendada' }));
    expect(await verdict()).toContain('4 de 4 si la coges en otra');
    // Quedársela la convierte en la de siempre.
    await user.click(screen.getByRole('button', { name: 'Quedarme con estas' }));
    expect(await verdict()).toContain('4 de 4 días salió bien con las de siempre');
    expect(await verdict()).toContain('Con las de siempre te vale. No falló ningún día.');
  });

  it('la hora se mueve también con las flechas, y va a la URL', async () => {
    api();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    const slider = screen.getByRole('slider', { name: 'Hora de salida' });
    expect(slider.getAttribute('aria-valuetext')).toBe(
      '8:00: 0 de 4 días con las de siempre, 4 de 4 con las otras',
    );
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^7:55: /);
    await waitFor(() => {
      expect(param('sale')).toBe('07:55');
    });
  });
});

describe('poner el propio', () => {
  it('sin trayecto enseña uno de ejemplo, que no se guarda ni ensucia la dirección', async () => {
    api({
      sources: [demoSource],
      stations: [at(1, 'A', 2.16, 41.37), at(2, 'B', 2.19, 41.4)].map((s, i) => ({
        ...s,
        sourceStationId: i === 0 ? 'demo-001' : 'demo-015',
      })),
    });
    renderRoot();
    await verdict();
    expect(screen.getByText(/Es un ejemplo/).textContent).toContain('Datos inventados');
    expect(window.location.search).toBe('');
    expect(localStorage.getItem('bp.trip')).toBeNull();
  });

  it('pregunta las dos estaciones, lo recuerda y se puede olvidar', async () => {
    const log = api({
      stations: [
        ...stations,
        { ...at(7, 'EXEMPLE', 2.1, 41.38), sourceStationId: '539' },
        { ...at(8, 'EXEMPLE DOS', 2.13, 41.38), sourceStationId: '211' },
      ],
    });
    const user = userEvent.setup();
    const { unmount } = renderRoot();
    await verdict();
    await user.click(screen.getByRole('button', { name: 'Poner el mío' }));
    const first = await screen.findByRole('dialog', { name: '¿Dónde coges la bici?' });
    await user.type(within(first).getByRole('searchbox'), 'placa');
    await user.click(await within(first).findByRole('button', { name: /^Plaça/ }));
    const second = await screen.findByRole('dialog', { name: '¿Dónde la dejas?' });
    // Intro elige la primera.
    await user.type(within(second).getByRole('searchbox'), 'parc{Enter}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(param('a')).toBe('5');
    });
    expect(param('de')).toBe('3');
    expect(document.activeElement?.textContent).toContain('Parc');
    expect(await verdict()).toContain('4 de 4');

    // La próxima vez, sin nada en la dirección, se abre el suyo.
    unmount();
    renderRoot();
    await verdict();
    expect(screen.getByRole('button', { name: 'Dónde coges la bici: Plaça' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Olvidarlo' }));
    expect(localStorage.getItem('bp.trip')).toBeNull();
    expect(await screen.findByText(/Es un ejemplo/)).toBeTruthy();
    expect(log.requests.some((u) => u.pathname.endsWith('/stations/3/nearby'))).toBe(true);
  });

  it('un enlace ajeno no pisa el guardado', async () => {
    localStorage.setItem(
      'bp.trip',
      JSON.stringify({ source: source.id, from: '3', to: '5', time: '08:00' }),
    );
    api();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    expect(localStorage.getItem('bp.trip')).toContain('"from":"3"');
  });

  it('una estación que no está se dice, y un fallo se puede reintentar', async () => {
    api();
    const { unmount } = renderRoot('?de=999&a=4');
    expect((await screen.findByRole('alert')).textContent).toContain('no está en los datos');
    unmount();
    let broken = true;
    api({
      override: (path) =>
        broken && path.endsWith('/nearby') ? json({ title: 'Ahora no' }, 503) : undefined,
    });
    renderRoot('?de=2&a=4');
    const user = userEvent.setup();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No se han podido contar los días');
    broken = false;
    await user.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    expect(await verdict()).toContain('de 4');
  });
});

describe('de una página a otra', () => {
  it('va a la ciudad y vuelve, también con Atrás', async () => {
    api();
    const user = userEvent.setup();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    await user.click(screen.getAllByRole('link', { name: 'Explorar la ciudad' })[0] as HTMLElement);
    await screen.findByRole('button', { name: 'Cobertura' });
    expect(window.location.search).toBe('?modo=estado');
    window.history.back();
    expect(await verdict()).toContain('4 de 4 con estas dos');
    expect(param('de')).toBe('1');
    expect(param('modo')).toBeNull();
  });

  it('desde la ficha de una estación se sale de ella, con lo demás como en el guardado', async () => {
    const trip = { source: source.id, from: '3', to: '5', time: '09:15', back: '17:00' };
    localStorage.setItem('bp.trip', JSON.stringify(trip));
    api();
    const user = userEvent.setup();
    renderRoot('?modo=estado&estacion=1');
    await user.click(await screen.findByRole('link', { name: 'Salir de aquí' }));
    await verdict();
    expect(window.location.search).toBe('?de=1&a=5&sale=09%3A15&vuelve=17%3A00');
    expect(JSON.parse(localStorage.getItem('bp.trip') ?? '')).toMatchObject(trip);
  });

  it('sin trayecto guardado, pregunta la estación que falta', async () => {
    api();
    const user = userEvent.setup();
    renderRoot('?modo=estado&estacion=4');
    await user.click(await screen.findByRole('link', { name: 'Llegar aquí' }));
    await user.click(await screen.findByRole('button', { name: 'Elegir dónde la cojo' }));
    const dialog = await screen.findByRole('dialog', { name: '¿Dónde coges la bici?' });
    await user.click(await within(dialog).findByRole('button', { name: /^Plaça/ }));
    expect(await verdict()).toContain('de 4 días');
    await waitFor(() => {
      expect(param('de')).toBe('3');
    });
    expect(param('a')).toBe('4');
  });

  it('un día del calendario se abre en el mapa a esa hora y en esa estación', async () => {
    api();
    renderRoot('?de=1&a=4&sale=08:00');
    await verdict();
    const missed = screen.getByRole('link', { name: /lunes, 4 de mayo.*Sin hueco al llegar/ });
    const url = new URL(missed.getAttribute('href') ?? '', window.location.origin);
    expect(url.searchParams.get('dia')).toBe('2026-05-04');
    // Falló al llegar: se abre a la hora de llegada, en la estación de llegada.
    expect(url.searchParams.get('estacion')).toBe('4');
    expect(url.searchParams.get('hora')).toBe('08:20');
    const noBike = screen.getByRole('link', { name: /martes, 5 de mayo.*Sin bici al salir/ });
    expect(noBike.getAttribute('href')).toContain('estacion=1');
  });
});
