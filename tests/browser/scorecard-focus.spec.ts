// The scorecard while its tests run: a result arriving rewrites only its own cell, so the other buttons stay the same
// elements (a click in progress on one is not lost) and keyboard focus stays where it was. Before, every result
// rewrote the whole table, some sixty times while the tests ran, and focus fell back to the page.
import { expect, test } from '@playwright/test';

test('results arriving keep the other cells and keyboard focus', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/?simulation=2.0.0');
  await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.idle === false);
  const pending = page.locator('#score button.res.pend');
  const before = await pending.count();
  expect(before).toBeGreaterThan(20);
  // The last pending cell: the worker reaches it last.
  const id = await pending.last().getAttribute('id');
  await page.locator(`#${id}`).focus();
  await page.evaluate((cell) => ((document.getElementById(cell) as HTMLElement & { mark?: boolean }).mark = true), id!);
  // Wait for several results to arrive.
  await expect.poll(() => pending.count(), { timeout: 240_000 }).toBeLessThan(before - 3);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(id);
  expect(
    await page.evaluate((cell) => (document.getElementById(cell) as HTMLElement & { mark?: boolean }).mark, id!),
  ).toBe(true);
  // Once every result is in, the cell that had focus still has it, rewritten or not.
  await page.waitForFunction(() => globalThis.sweetwater?.app.scorecard.idle === true, null, { timeout: 280_000 });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(id);
});
