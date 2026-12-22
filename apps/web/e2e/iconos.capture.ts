// Los iconos de la aplicación instalada, a partir de public/favicon.svg (no es una prueba). Deja
// public/icons/*.png, que se publican con la web. Solo hace falta repetirlo si cambia el favicon.
//   npx playwright test --config e2e/tools.config.ts --grep "iconos:" --project escritorio
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const FAVICON = readFileSync('public/favicon.svg', 'utf8');
/** La columna sola, centrada sobre azul de borde a borde: el sistema le da la forma que quiera. */
const FULL = FAVICON.replace(/<path[^>]*fill="#0b1a3a"\/>/, '<g transform="translate(0 1.3)">')
  .replace('</svg>', '</g></svg>')
  .replace('<svg ', '<svg style="background:#0b1a3a" ');

const ICONS = [
  { file: 'icono-192.png', size: 192, svg: FAVICON },
  { file: 'icono-512.png', size: 512, svg: FAVICON },
  { file: 'icono-lleno-512.png', size: 512, svg: FULL },
  { file: 'icono-ios-180.png', size: 180, svg: FULL },
] as const;

test('iconos: los de la aplicación instalada', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'escritorio', 'Con una vez basta.');
  expect(FULL).toContain('<g transform');
  for (const { file, size, svg } of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`,
    );
    await page.screenshot({ path: `public/icons/${file}`, omitBackground: true });
  }
});
