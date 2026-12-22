// Pone en marcha un día real entero a la velocidad más alta y mide lo que cuesta: fotogramas por
// segundo, tareas largas del navegador y peticiones (el día llega entero: ninguna por el camino).
// Necesita el 20-8-2026 importado. Con la compilación de producción y la GPU:
//   npx playwright test --config e2e/tools.config.ts --grep medicion
import { expect, test } from '@playwright/test';

// Con la GPU (Direct3D en Windows), como un navegador normal: sin ventana, Chromium dibuja WebGL por
// software y mediría eso.
test.use({
  launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] },
});

interface Probe {
  frames: number[];
  longTasks: number[];
}

test('medicion: un día entero en marcha', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const requests: string[] = [];
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/api/')) requests.push(`${url.pathname} ${String(r.status())}`);
  });
  await page.goto('/?fuente=bicing-bcn&dia=2026-08-20&hora=00:00');
  await expect(page.locator('.headline__clock')).toHaveText('00:00');
  await expect(page.locator('.map-tools')).toBeAttached({ timeout: 30_000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2500);

  const speed = page.getByRole('button', { name: /^Velocidad/ });
  while ((await speed.textContent()) !== '60 min/s') await speed.click();
  await page.evaluate(() => {
    const probe: Probe = { frames: [], longTasks: [] };
    (window as unknown as { probe: Probe }).probe = probe;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) probe.longTasks.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
    let last = performance.now();
    const tick = (now: number) => {
      probe.frames.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const before = requests.length;
  const started = Date.now();
  await page.getByRole('button', { name: 'Poner el día en marcha' }).click();
  // Al llegar al final se para sola.
  await expect(page.locator('.headline__clock')).toHaveText('23:55', { timeout: 60_000 });
  const seconds = (Date.now() - started) / 1000;
  const { frames, longTasks } = await page.evaluate(
    () => (window as unknown as { probe: Probe }).probe,
  );
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (q: number) => (sorted[Math.floor(sorted.length * q)] ?? 0).toFixed(1);
  const during = requests.slice(before);
  console.log(
    [
      `${testInfo.project.name}: ${seconds.toFixed(1)} s, ${(frames.length / seconds).toFixed(0)} fotogramas por segundo`,
      `entre fotogramas: mediana ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms`,
      `tareas largas: ${String(longTasks.length)}, la mayor ${Math.max(0, ...longTasks).toFixed(0)} ms`,
      `peticiones a la API mientras corre: ${String(during.length)}`,
    ].join('\n'),
  );
  expect(during.filter((r) => !r.endsWith('200'))).toEqual([]);
  expect(during.length).toBeLessThanOrEqual(1);
});
