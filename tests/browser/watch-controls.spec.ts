// KI-33: the page's scenario controls during a watched test. Selecting a scorecard cell runs that test on the page's
// own simulation; sending vehicles or trains, changing the traffic, demand, plan, exit blockage, detector failure or
// recall meanwhile changes the scenario the test is judging, and its verdict is then written into the cell. A version
// that corrects KI-33 disables those controls while the test runs and enables them again when it ends; the view, speed,
// pause and stage controls stay live (a stage change cancels the test). Run on every behaviour version whose page runs the simulation
// (?simulation=): expected to fail on a version that does not correct KI-33 (docs/engineering/known-issues.md).
import { expect, test } from '@playwright/test';
import { corrects, PAGE_VERSIONS } from '../support/corrections.ts';

const SCENARIO = ['send-car', 'send-moto', 'send-bus', 'send-nb', 'send-train', 'send-train-w'];
const SETTINGS = ['traffic', 'load', 'plan', 'block', 'fault', 'recall'];
const LIVE = ['pause', 'speed-1', 'speed-4', 'speed-12', 'stage-1', 'stage-4', 'restart'];

for (const version of PAGE_VERSIONS)
  test(`[${version}] the scenario controls are disabled while a scorecard test is watched (KI-33)`, async ({
    page,
  }) => {
    test.fail(!corrects(version, 'KI-33'), `version ${version} does not correct KI-33`);
    test.setTimeout(120_000);
    await page.goto(`/?simulation=${version}`);
    await page.waitForFunction(() => !!globalThis.sweetwater);
    expect(await page.evaluate(() => globalThis.sweetwater?.sim.version)).toBe(version);
    // Stage 3, so that the detector-failure switch applies; the lone-car test runs on the map at 12x.
    await page.locator('#stage-3').click();
    await page.locator('#score button[data-stage="3"][data-test="lone-car"]').click();
    await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.watch != null);
    for (const id of [...SCENARIO, ...SETTINGS]) await expect(page.locator('#' + id), id).toBeDisabled();
    for (const id of LIVE) await expect(page.locator('#' + id), id).toBeEnabled();
    // When the test ends its verdict is in the cell and the controls are live again.
    await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.watch == null, null, { timeout: 90_000 });
    for (const id of [...SCENARIO, ...SETTINGS]) await expect(page.locator('#' + id), id).toBeEnabled();
  });
