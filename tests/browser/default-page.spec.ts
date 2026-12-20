// The reconstructed simulator page: it opens the simulation on the reconstructed site (PAGE_SIMULATION_VERSION,
// 3.1.8), draws it, offers every other version, and labels the published study results with the version that
// produced them. Runs in Chromium with the rest of the suite; with PW_WEBKIT=1 it also runs in WebKit as desktop
// Safari and as an iPhone (playwright.config.ts), which is where the site scene once stalled on its first frame.
import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

/** Software WebGL draws this scene at about a frame a second: wait on frames, generously. */
const SLOW = 180_000;

const siteFrames = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis.sweetwaterSite?.state().frames as number | undefined) ?? 0);

test('the simulation address opens simulation 3.1.8 on the reconstructed site and draws it', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const problems = await watch(page, baseURL!);
  const response = await page.goto('/?simulation=3.1.8');
  expect(response?.status()).toBe(200);
  expect(response?.headers()['content-security-policy'] ?? '').toContain("script-src 'self'");
  await page.waitForFunction(() => globalThis.sweetwater?.sim.version === '3.1.8', null, { timeout: SLOW });
  // The scene draws frame after frame: the first frame does not stall (it took minutes in WebKit before the roadway
  // was painted in one image), and the simulation is drawn.
  await page.waitForFunction(() => (globalThis.sweetwaterSite?.state().frames ?? 0) >= 3, null, { timeout: SLOW });
  const f0 = await siteFrames(page);
  await page.waitForFunction((f) => (globalThis.sweetwaterSite?.state().frames ?? 0) > f + 2, f0, { timeout: SLOW });
  const state = await page.evaluate(() => globalThis.sweetwaterSite!.state());
  expect(state.error).toBeUndefined();
  expect(state.source).toBe('connected');
  await expect(page.locator('#site-notice')).toContainText('Simulation 3.1.8, frozen');
  // Every version is offered; the one shown is marked, and each has an explicit link.
  const links = page.locator('#versions a');
  await expect(links).toHaveCount(7);
  await expect(page.locator('#study-return + #versions')).toHaveCount(1);
  for (const href of ['/study', '/simulation', '/'])
    await expect(page.locator(`#study-return a[href="${href}"]`)).toBeVisible();
  await expect(page.locator('#versions a[aria-current="page"]')).toHaveAttribute('data-version', '3.1.8');
  await expect(page.locator('#versions a[data-version="3.1.8"]')).toHaveAttribute('href', '/?simulation=3.1.8');
  await expect(page.locator('#versions a[data-version="3.1.7"]')).toHaveAttribute('href', '/?simulation=3.1.7');
  await expect(page.locator('#versions a[data-version="3.1.5"]')).toHaveAttribute('href', '/?simulation=3.1.5');
  await expect(page.locator('#versions a[data-version="3.0.0"]')).toHaveAttribute('href', '/?simulation=3.0.0');
  await expect(page.locator('#versions a[data-version="2.0.0"]')).toHaveAttribute('href', '/?simulation=2.0.0');
  // The published study results are on the page, labelled with the version that produced them.
  await expect(page.locator('#study-version')).toContainText('published results of simulation 1.0.0');
  await expect(page.locator('#study-version')).toContainText('not results of the reconstructed-site simulation');
  // Its results table's "Copy as CSV" button works on this page too: it copies, or selects the text for a manual copy.
  await page.locator('#copy-csv').click();
  await expect(page.locator('#copy-msg')).toHaveText(/^(Copied\.|Selected\. Press copy\.)$/);
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});

test('the earlier versions keep their own pages, and the review aids keep opening the schematic page', async ({
  page,
}) => {
  test.setTimeout(240_000);
  for (const [address, version, renderer] of [
    ['/?simulation=2.0.0', '2.0.0', 'webgl'],
    ['/?simulation=1.0.0', '1.0.0', 'webgl'],
    ['/?overlay=synthetic', '2.0.0', 'webgl'],
  ] as const) {
    await page.goto(address);
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40, null, { timeout: SLOW });
    expect(await page.evaluate(() => globalThis.sweetwater!.sim.version), address).toBe(version);
    expect(await page.evaluate(() => globalThis.sweetwater!.app.renderer), address).toBe(renderer);
    expect(await page.evaluate(() => globalThis.sweetwaterSite), address).toBeUndefined();
    await expect(page.locator('#versions a[aria-current="page"]')).toHaveAttribute('data-version', version);
    await expect(page.locator('#study-version')).toContainText('published results of simulation 1.0.0');
  }
});
