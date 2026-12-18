// Browser smoke test of the built page (npm run build, then npm run test:browser). Served by `vite preview` with the
// production security headers, or by `wrangler dev` when BASE_URL is set. It checks that the page loads and runs
// under the Content-Security-Policy without errors or outside requests, that the controls drive the simulation, that
// the scorecard's browser Web Worker reproduces the legacy scorecard, and that the API answers behind the Worker.
// The fallback to the flat map without WebGL is in flat-map.spec.ts (it needs its own browser launch options).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { kvLayout, simTime, watch } from './support.ts';

test.describe('the page', () => {
  test('loads and runs under the CSP with no errors and no outside requests', async ({ page, baseURL }) => {
    const problems = await watch(page, baseURL!);
    const response = await page.goto('/?simulation=2.0.0');
    expect(response?.status()).toBe(200);
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp, 'the server sends the production Content-Security-Policy').toContain("script-src 'self'");
    await expect(page.locator('#mapbox')).toBeVisible();
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
    const t0 = await simTime(page);
    await page.waitForTimeout(1500);
    expect(await simTime(page), 'the simulation advances').toBeGreaterThan(t0);
    expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('webgl');
    // The study findings and assumptions replace their <template> mount points.
    await expect(page.locator('template#study-findings, template#study-assumptions')).toHaveCount(0);
    await expect(page.locator('#copy-csv')).toBeAttached();
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });

  test('the controls drive the simulation', async ({ page, baseURL }) => {
    const problems = await watch(page, baseURL!);
    await page.goto('/?simulation=2.0.0');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
    for (const stage of [1, 2, 3, 4]) {
      await page.locator(`#stage-${stage}`).click();
      expect(await page.evaluate(() => globalThis.sweetwater?.sim.S.stage)).toBe(stage);
    }
    await page.locator('#pause').click();
    const paused = await simTime(page);
    await page.waitForTimeout(500);
    expect(await simTime(page), 'pause stops the clock').toBe(paused);
    await page.locator('#pause').click();
    await page.waitForTimeout(500);
    expect(await simTime(page), 'play restarts it').toBeGreaterThan(paused);
    const before = await page.evaluate(() => globalThis.sweetwater?.sim.S.veh.length ?? 0);
    await page.locator('#send-car').click();
    expect(await page.evaluate(() => globalThis.sweetwater?.sim.S.veh.length ?? 0)).toBeGreaterThan(before);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });

  test('the scorecard Web Worker reproduces the legacy scorecard', async ({ page }) => {
    test.setTimeout(300_000);
    const legacy = JSON.parse(
      readFileSync(new URL('../regression/baselines/legacy/matrix.json', import.meta.url), 'utf8'),
    ) as { matrix: Record<string, Record<string, { status: string }>> };
    // Version 1.0.0, the version the legacy scorecard is a baseline of; the worker runs the page's version.
    await page.goto('/?simulation=1.0.0');
    await page.waitForFunction(() => !!globalThis.sweetwater);
    expect(await page.evaluate(() => globalThis.sweetwater?.sim.version)).toBe('1.0.0');
    // Every applicable cell leaves the pending state once its test has run in the background worker.
    await expect(page.locator('#score button.res.pend')).toHaveCount(0, { timeout: 280_000 });
    const got = await page.evaluate(() => {
      const out: Record<string, Record<string, string>> = {};
      document.querySelectorAll<HTMLElement>('#score [data-stage][data-test]').forEach((b) => {
        const s = b.dataset.stage!;
        (out[s] ??= {})[b.dataset.test!] = b.classList.contains('pass')
          ? 'pass'
          : b.classList.contains('fail')
            ? 'fail'
            : '?';
      });
      return out;
    });
    const want: Record<string, Record<string, string>> = {};
    for (const [s, tests] of Object.entries(legacy.matrix))
      for (const [id, r] of Object.entries(tests)) if (r.status !== 'na') (want[s] ??= {})[id] = r.status;
    expect(got).toEqual(want);
  });

  // KI-23, kept from the legacy page on purpose: in the "Performance in this run" list the first value's long
  // unbroken text takes nearly the whole width for the `auto` column, so the label column collapses to a few pixels
  // at most and every label wraps one word per line (the legacy page renders the same at 1400 px). Fixing the layout
  // is a separate change; this fails when it lands.
  test('KI-23: the performance list labels wrap one word per line, as in the legacy page', async ({ page }) => {
    await page.goto('/?simulation=2.0.0');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 5);
    await page.setViewportSize({ width: 1400, height: 1000 });
    const kv = await kvLayout(page);
    expect(kv.multiWord).toBeGreaterThan(5);
    expect(kv.oneWordPerLine).toBe(kv.multiWord);
  });
});

test('the API answers when the page is served by the Cloudflare Worker', async ({ request }) => {
  test.skip(process.env.WITH_API !== '1', 'only against wrangler dev: BASE_URL=http://localhost:8787 WITH_API=1');
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: 'ok' });
  const summary = await request.get('/api/study/summary');
  expect(summary.status()).toBe(200);
});
