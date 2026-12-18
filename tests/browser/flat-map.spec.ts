// Without WebGL the page falls back to the flat overhead map, as the legacy page did. Launch options apply to the
// whole file, so this test lives on its own.
import { expect, test } from '@playwright/test';
import { simTime } from './support.ts';

test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('falls back to the flat overhead map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?simulation=3.0.1');
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
  expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('canvas');
  expect(await page.evaluate(() => globalThis.sweetwater?.sim.version)).toBe('3.0.1');
  await expect(page.locator('#version-fallback')).toContainText('3D is unavailable');
  await expect(page.locator('#map')).toBeVisible();
  const t0 = await simTime(page);
  await page.waitForTimeout(1000);
  expect(await simTime(page)).toBeGreaterThan(t0);
  expect(errors).toEqual([]);
});

// The flat map straightens every leg, so a reference dataset (true layout) is not drawn on it.
test('the reference-geometry overlay is not drawn on the flat map, and says why', async ({ page }) => {
  await page.goto('/?overlay=synthetic');
  await page.waitForFunction(() => globalThis.sweetwater?.app.referenceOverlay() !== undefined);
  expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('canvas');
  expect(await page.evaluate(() => globalThis.sweetwater?.app.referenceOverlay())).toBeNull();
  await expect(page.locator('#reference-overlay')).toContainText('drawn on the 3D view only');
  await expect(page.locator('#reference-overlay input')).toHaveCount(0);
});
