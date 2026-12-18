// KI-32: moving the stage 2 recall slider while the first scorecard is still running. The page runs the scorecard's
// tests one after another in a Web Worker; the slider re-runs the stage 2 column. The legacy page dropped every other
// queued test and the result of the test in progress, so their cells stayed "still running". Run on every behaviour
// version whose page runs the simulation (?simulation=): expected to fail on a version that does not correct KI-32
// (docs/engineering/known-issues.md).
import { expect, test } from '@playwright/test';
import { corrects, PAGE_VERSIONS } from '../support/corrections.ts';

for (const version of PAGE_VERSIONS)
  test(`[${version}] the recall slider re-runs stage 2 without dropping the other stages' tests (KI-32)`, async ({
    page,
  }) => {
    test.fail(!corrects(version, 'KI-32'), `version ${version} does not correct KI-32`);
    test.setTimeout(300_000);
    await page.goto(`/?simulation=${version}`);
    await page.waitForFunction(() => !!globalThis.sweetwater);
    expect(await page.evaluate(() => globalThis.sweetwater?.sim.version)).toBe(version);
    // The first scorecard has started: every applicable cell is pending, the worker is busy.
    await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.idle === false);
    const pending = page.locator('#score button.res.pend');
    expect(await pending.count()).toBeGreaterThan(20);
    // Move the slider while it runs, as a person would (the page re-runs stage 2 250 ms after the last change).
    await page.locator('#recall').evaluate((el: HTMLInputElement) => {
      el.value = '8';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(500);
    await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.idle === true, null, { timeout: 280_000 });
    // Once the worker has nothing left to run, no cell may still say it is running.
    await expect(pending).toHaveCount(0, { timeout: 1000 });
  });
