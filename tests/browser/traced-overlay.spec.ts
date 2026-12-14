// The traced-geometry overlay on the built page (?overlay=traced): it appears only when asked for, draws its layers
// separately, loads under the Content-Security-Policy, and leaves the engine's results unchanged. What it does on the
// flat map is in flat-map.spec.ts (that needs its own browser launch options).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

/** The canonical state serializer of the regression suite, as page-side source (it is plain JavaScript). */
const DIGEST = readFileSync(new URL('../regression/support/state-digest.mjs', import.meta.url), 'utf8').replace(
  /^export /gm,
  '',
);

/** Simulated seconds the comparison runs to: past the page's 40 s warm-up and anything a slow page load adds. */
const UNTIL = 400;

/**
 * Pauses the page and steps its engine to exactly UNTIL seconds, then returns the full canonical state. The state at
 * a given step does not depend on how the steps were grouped into frames, so two pages compare exactly.
 */
async function stateAt(page: Page): Promise<string> {
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
  return page.evaluate(
    `(() => {
      ${DIGEST}
      const { sim, app } = globalThis.sweetwater;
      app.setPaused(true);
      const steps = Math.round(${UNTIL} / sim.K.dt);
      if (Math.round(sim.S.t / sim.K.dt) > steps) throw new Error('the page ran past the comparison time');
      while (Math.round(sim.S.t / sim.K.dt) < steps) sim.step();
      return canonicalState(sim.S);
    })()`,
  );
}

const overlayState = (page: Page) => page.evaluate(() => globalThis.sweetwater?.app.tracedOverlay());

test.describe('traced-geometry overlay', () => {
  test('the default page has no overlay and does not download it', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(r.url()));
    await page.goto('/');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
    await expect(page.locator('#traced-overlay')).toHaveCount(0);
    expect(await overlayState(page)).toBeUndefined();
    expect(requested.filter((u) => /traced/.test(u))).toEqual([]);
  });

  test('draws its layers separately, under the CSP, with no errors and no outside requests', async ({
    page,
    baseURL,
  }) => {
    const problems = await watch(page, baseURL!);
    await page.goto('/?overlay=traced');
    await page.waitForFunction(() => globalThis.sweetwater?.app.tracedOverlay() != null);
    expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('webgl');
    await expect(page.locator('#traced-overlay')).toBeVisible();
    await expect(page.locator('#traced-overlay')).toContainText('not a survey');
    await expect(page.locator('#traced-overlay')).toContainText('the simulation does not use them');
    const first = (await overlayState(page))!;
    expect(first.drawn).toMatchObject({ curbs: 7, rails: 2, markings: 14, stopBars: 8, paths: 16, joins: 22 });
    // Each layer has its own switch.
    for (const id of ['curbs', 'rails', 'stopBars', 'paths', 'joins']) {
      await page.locator(`#traced-${id}`).uncheck();
      const off = (await overlayState(page))!;
      expect(off.layers, id).not.toContain(id);
      expect(off.drawn[id as keyof typeof off.drawn], id).toBe(0);
      await page.locator(`#traced-${id}`).check();
      expect((await overlayState(page))!.layers, id).toContain(id);
    }
    // The simulation's own paths are a layer too, redrawn for the stage (the Temple right-turn lane moves).
    await page.locator('#traced-model').check();
    expect((await overlayState(page))!.drawn.model).toBe(16);
    await page.locator('#stage-4').click();
    await page.waitForFunction(() => globalThis.sweetwater?.app.tracedOverlay()?.stage === 4);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });

  test('the engine reaches the same state with the overlay as without it', async ({ browser }) => {
    test.setTimeout(240_000);
    const plain = await browser.newPage();
    await plain.goto('/');
    const expected = await stateAt(plain);
    await plain.close();

    const overlaid = await browser.newPage();
    await overlaid.goto('/?overlay=traced');
    await overlaid.waitForFunction(() => globalThis.sweetwater?.app.tracedOverlay() != null);
    // Exercise the overlay while the simulation runs: every layer off and on, and the model's paths on.
    for (const id of ['terrain', 'curbs', 'markings', 'rails', 'stopBars', 'paths', 'joins']) {
      await overlaid.locator(`#traced-${id}`).uncheck();
      await overlaid.locator(`#traced-${id}`).check();
    }
    await overlaid.locator('#traced-model').check();
    expect((await overlaid.evaluate(() => globalThis.sweetwater?.app.tracedOverlay()))!.paints).toBeGreaterThan(14);
    const got = await stateAt(overlaid);
    await overlaid.close();

    expect(expected.length).toBeGreaterThan(1000);
    expect(expected.includes(`"t":${UNTIL}`), 'the state is that of the comparison time').toBe(true);
    expect(got === expected, 'canonical engine state at the comparison time').toBe(true);
  });
});
