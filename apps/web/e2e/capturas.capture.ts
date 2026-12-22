// Capturas de revisión de la portada y de las cuatro vistas (no es una prueba): escritorio y móvil, de día y de
// noche, y en los tres idiomas. Quedan en captures/, que no se versiona.
//   npx playwright test --config e2e/tools.config.ts --grep captura
// Contra lo publicado, tras un despliegue (allí están las semanas de mayo):
//   $env:E2E_BASE_URL='https://pulse.jaumeperez.com'; $env:E2E_DAY='2026-05-20'
//   npx playwright test --config e2e/tools.config.ts --grep captura
import { expect, test } from '@playwright/test';

test.use({
  launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
});

const DAY = process.env.E2E_DAY ?? '2026-08-20';
const VIEWS: Record<string, string> = {
  portada: '',
  'portada-noche': '?de=539&a=211&sale=22:30&idioma=en',
  estado: `?dia=${DAY}&hora=08:30`,
  noche: `?dia=${DAY}&hora=22:30`,
  ficha: `?dia=${DAY}&hora=18:00&estacion=1`,
  cambios: `?modo=balance&dia=${DAY}&desde=07:00&hora=10:00&idioma=ca`,
  ritmos: `?modo=ritmos&dia=${DAY}&hora=08:30`,
  cobertura: `?modo=experimentar&dia=${DAY}&nuevas=2.11500,41.41800&idioma=en`,
  limites: `?vista=limites&dia=${DAY}&hora=08:30`,
};

for (const [name, query] of Object.entries(VIEWS)) {
  test(`captura: ${name}`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`/${query}`);
    await expect(page.locator('.map-tools, .trip__views')).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('.panel__status')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `captures/${name}-${testInfo.project.name}.png` });
    expect(errors).toEqual([]);
  });
}
