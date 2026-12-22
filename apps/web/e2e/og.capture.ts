// Imagen de la vista previa al compartir un enlace (og:image, 1200 × 630): la maqueta con la red real
// a primera hora (no es una prueba). Deja public/og.jpg, que se publica con la web.
//   npx playwright test --config e2e/tools.config.ts --grep "og:" --project escritorio
import { expect, test } from '@playwright/test';

test.use({
  launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
});

const VIEW = '/?fuente=bicing-bcn&dia=2026-08-20&hora=08:30#mapa=13.9/41.3915/2.1665/-44.6/58';

test('og: imagen de la vista previa', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'Solo a tamaño de escritorio.');
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(VIEW);
  await expect(page.locator('.map-tools')).toBeAttached({ timeout: 30_000 });
  // Solo la ciudad, el nombre y la hora: los mandos no caben en una miniatura.
  await page.addStyleTag({
    content: `.deck, .map-tools, .masthead > :last-child, .masthead__trip, nav, .headline__story, .maplibregl-ctrl { display: none !important }`,
  });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'public/og.jpg', type: 'jpeg', quality: 84 });
});
