// The page of simulation 3.0.0 while it is in development (?simulation=3.0.0): the reconstructed site, drawn from the
// public data, under the production Content-Security-Policy; no simulation behind it; and none of it downloaded by
// the default page.
import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

interface SiteState {
  ready: boolean;
  error?: string;
  view: string;
  layers: Record<string, boolean>;
  stats: Record<string, number>;
  frames: number;
}
const site = (page: Page): Promise<SiteState | undefined> =>
  page.evaluate(() => (globalThis as { sweetwaterSite?: { state(): SiteState } }).sweetwaterSite?.state());

test('the default page downloads nothing of the site', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto('/');
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
  expect(requested.filter((u) => /\/site\/|viewer-/.test(u))).toEqual([]);
  expect(await site(page)).toBeUndefined();
});

test('the 3.0.0 page shows the reconstructed site, says it runs no simulation, and loads under the CSP', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const problems = await watch(page, baseURL!);
  await page.goto('/?simulation=3.0.0');
  await page.waitForFunction(
    () => {
      const s = (globalThis as { sweetwaterSite?: { state(): SiteState } }).sweetwaterSite?.state();
      return !!s && (s.ready || !!s.error);
    },
    null,
    { timeout: 240_000 },
  );
  const s = (await site(page))!;
  expect(s.error).toBeUndefined();
  expect(s.ready).toBe(true);
  // The place: ground, track, buildings, trees and a lane-level roadway with its stop bars.
  expect(s.stats.terrainCells).toBe(641 * 641);
  expect(s.stats.tracks).toBe(1);
  expect(s.stats.buildings).toBeGreaterThan(50);
  expect(s.stats.trees).toBeGreaterThan(500);
  expect(s.stats.lanes).toBeGreaterThan(20);
  expect(s.stats.stopBars).toBeGreaterThanOrEqual(8);
  // No simulation is started, and the page says so.
  expect(await page.evaluate(() => globalThis.sweetwater)).toBeUndefined();
  await expect(page.locator('#site-notice')).toContainText('in development');
  await expect(page.locator('#site-notice')).toContainText('nothing shown here is a simulated result');
  await expect(page.locator('#site-status')).toContainText('NAIP');
  await expect(page.locator('.stages')).toBeHidden();
  // The four cameras.
  for (const v of ['overhead', 'oblique', 'crossing', 'free'])
    await expect(page.locator(`#site-view-${v}`)).toBeAttached();
  await page.locator('#site-view-overhead').click({ force: true, timeout: 120_000 });
  await page.waitForFunction(
    () => (globalThis as { sweetwaterSite?: { state(): SiteState } }).sweetwaterSite?.state().view === 'overhead',
    null,
    { timeout: 120_000 },
  );
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
