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
