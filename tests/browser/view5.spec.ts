import { expect, test } from '@playwright/test';
import { watch } from './support.ts';

for (const [view, label, stage] of [
  ['5', '5.0', 1],
  ['5.1', '5.1', 4],
  ['5.2', '5.2', 1],
] as const)
  test(`View ${label} loads local materials and draws the frozen site in WebGL2`, async ({ page, baseURL }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 640, height: 360 });
    const problems = await watch(page, baseURL!);
    const assets = new Set<string>();
    page.on('response', (res) => {
      const path = new URL(res.url()).pathname;
      if (res.ok() && path.startsWith('/view5/')) assets.add(path);
    });
    const shot = view === '5.2' ? 'Shops' : 'Rails';
    await page.goto(`/?view=${view}&shot=${shot}&stage=${stage}&seed=20261212&profile=2023AM`);
    await page.waitForFunction(() => (globalThis.sweetwaterSite?.state().frames ?? 0) >= 3, null, { timeout: 240_000 });
    const state = await page.evaluate(() => {
      const gl = document.querySelector<HTMLCanvasElement>('#site-gl')!.getContext('webgl2')!;
      return {
        version: globalThis.sweetwater!.sim.version,
        source: globalThis.sweetwaterSite!.state().source,
        error: gl.getError(),
        lost: gl.isContextLost(),
      };
    });
    expect(state).toEqual({ version: '3.1.8', source: 'connected', error: 0, lost: false });
    await expect(page.locator('.cinema aside')).toContainText(`VIEW ${label}`);
    await expect(page.getByRole('button', { name: shot, exact: true })).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['asphalt_02', 'asphalt_04', 'grass_ground', 'gravel_stones'])
      expect(assets.has('/view5/' + name + '.webp')).toBe(true);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });
