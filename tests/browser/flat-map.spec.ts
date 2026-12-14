// Without WebGL the page falls back to the flat overhead map, as the legacy page did. Launch options apply to the
// whole file, so this test lives on its own.
import { expect, test } from '@playwright/test';
import { simTime } from './support.ts';

test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

test('falls back to the flat overhead map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
  expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('canvas');
  await expect(page.locator('#map')).toBeVisible();
  const t0 = await simTime(page);
  await page.waitForTimeout(1000);
  expect(await simTime(page)).toBeGreaterThan(t0);
  expect(errors).toEqual([]);
});

// The flat map straightens every leg, so the traced-geometry overlay (true layout) is not drawn on it.
test('the traced-geometry overlay is not drawn on the flat map, and says why', async ({ page }) => {
  await page.goto('/?overlay=traced');
  await page.waitForFunction(() => globalThis.sweetwater?.app.tracedOverlay() !== undefined);
  expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('canvas');
  expect(await page.evaluate(() => globalThis.sweetwater?.app.tracedOverlay())).toBeNull();
  await expect(page.locator('#traced-overlay')).toContainText('drawn on the 3D view only');
  await expect(page.locator('#traced-overlay input')).toHaveCount(0);
});
