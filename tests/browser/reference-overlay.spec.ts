// The reference-geometry overlay on the built page (?overlay=<dataset>): it appears only when asked for, draws a
// dataset shipped with the page or one chosen from this computer, refuses a file that is not a dataset, loads under
// the Content-Security-Policy, and leaves the engine's results unchanged. The datasets used are synthetic (the model
// drawn as a dataset). What it does on the flat map is in flat-map.spec.ts (that needs its own launch options).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

/** The canonical state serializer of the regression suite, as page-side source (it is plain JavaScript). */
const DIGEST = readFileSync(new URL('../regression/support/state-digest.mjs', import.meta.url), 'utf8').replace(
  /^export /gm,
  '',
);

interface Dataset {
  id: string;
  version: string;
  title: string;
  layers: Record<string, { features: unknown[]; provenance: { reuse: string } }>;
  joins: unknown[];
}
const SYNTHETIC = JSON.parse(
  readFileSync(new URL('../../data/reference/synthetic-reference-geometry.json', import.meta.url), 'utf8'),
) as Dataset;
const COUNTS = {
  curbs: SYNTHETIC.layers.curbs.features.length,
  rails: SYNTHETIC.layers.rails.features.length,
  markings: SYNTHETIC.layers.markings.features.length,
  stopBars: SYNTHETIC.layers.stopBars.features.length,
  paths: SYNTHETIC.layers.paths.features.length,
  joins: SYNTHETIC.joins.length,
};

/** A dataset file as a user would choose it: the synthetic one under another id, with fewer curbs. */
function localFile(): { name: string; mimeType: string; buffer: Buffer } {
  const g = JSON.parse(JSON.stringify(SYNTHETIC)) as Dataset;
  g.id = 'chosen-from-disk';
  g.title = 'A file chosen in the test';
  g.layers.curbs.features = g.layers.curbs.features.slice(0, 1);
  return { name: 'chosen.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(g)) };
}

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

const overlayState = (page: Page) => page.evaluate(() => globalThis.sweetwater?.app.referenceOverlay());
const drawn = (page: Page) => page.waitForFunction(() => globalThis.sweetwater?.app.referenceOverlay() != null);

test.describe('reference-geometry overlay', () => {
  test('the default page has no overlay and downloads no reference dataset', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(r.url()));
    await page.goto('/?simulation=2.0.0');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
    await expect(page.locator('#reference-overlay')).toHaveCount(0);
    expect(await overlayState(page)).toBeUndefined();
    expect(requested.filter((u) => /reference|synthetic/.test(u))).toEqual([]);
  });

  test('draws a dataset shipped with the page, layer by layer, under the CSP', async ({ page, baseURL }) => {
    const problems = await watch(page, baseURL!);
    await page.goto('/?overlay=synthetic');
    await drawn(page);
    expect(await page.evaluate(() => globalThis.sweetwater?.app.renderer)).toBe('webgl');
    const panel = page.locator('#reference-overlay');
    await expect(panel).toBeVisible();
    await expect(page.locator('#reference-title')).toContainText(SYNTHETIC.title);
    await expect(panel).toContainText('describes the model, not the real intersection');
    await expect(panel).toContainText('The simulation does not use this dataset');
    // Every layer states its provenance.
    await page.locator('#reference-provenance summary').click();
    await expect(page.locator('#reference-provenance dt')).toHaveCount(5);
    await expect(page.locator('#reference-provenance')).toContainText(SYNTHETIC.layers.paths.provenance.reuse);
    const first = (await overlayState(page))!;
    expect(first.dataset).toBe(`${SYNTHETIC.id}@${SYNTHETIC.version}`);
    expect(first.drawn).toMatchObject(COUNTS);
    // Each layer has its own switch.
    for (const id of ['curbs', 'rails', 'stopBars', 'paths', 'joins']) {
      await page.locator(`#reference-${id}`).uncheck();
      const off = (await overlayState(page))!;
      expect(off.layers, id).not.toContain(id);
      expect(off.drawn[id], id).toBe(0);
      await page.locator(`#reference-${id}`).check();
      expect((await overlayState(page))!.layers, id).toContain(id);
    }
    // The simulation's own paths are a layer too, redrawn for the stage (the Temple right-turn lane moves).
    await page.locator('#reference-model').check();
    expect((await overlayState(page))!.drawn.model).toBe(16);
    await page.locator('#stage-4').click();
    await page.waitForFunction(() => globalThis.sweetwater?.app.referenceOverlay()?.stage === 4);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });

  test('draws a dataset chosen from this computer, without sending it anywhere', async ({ page, baseURL }) => {
    const problems = await watch(page, baseURL!);
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
    });
    await page.goto('/?overlay=local');
    await page.waitForFunction(() => globalThis.sweetwater?.app.referenceOverlay() !== undefined);
    expect(await overlayState(page)).toBeNull();
    await expect(page.locator('#reference-status')).toContainText('Choose a reference dataset file');
    await page.locator('#reference-file').setInputFiles(localFile());
    await drawn(page);
    const s = (await overlayState(page))!;
    expect(s.dataset).toBe(`chosen-from-disk@${SYNTHETIC.version}`);
    expect(s.drawn).toMatchObject({ ...COUNTS, curbs: 1 });
    await expect(page.locator('#reference-title')).toContainText('A file chosen in the test');
    await expect(page.locator('#reference-status')).toContainText('Showing chosen.json');
    expect(sent).toEqual([]);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });

  test('refuses a file that is not a reference dataset and keeps what it was showing', async ({ page }) => {
    await page.goto('/?overlay=synthetic');
    await drawn(page);
    const before = (await overlayState(page))!;
    const cases: [string, string, RegExp][] = [
      ['not-json.json', '{ this is not JSON', /not JSON/],
      ['wrong-schema.json', JSON.stringify({ ...SYNTHETIC, schema: 'something-else/1' }), /schema/],
      [
        'bad-number.json',
        JSON.stringify(SYNTHETIC).replace(/\[-?\d+(\.\d+)?,-?\d+(\.\d+)?\]/, '[1e999,0]'),
        /expected \[x, y\]/,
      ],
      ['markup.json', JSON.stringify({ ...SYNTHETIC, layers: '<img src=x onerror=alert(1)>' }), /layers: missing/],
    ];
    for (const [name, text, says] of cases) {
      await page
        .locator('#reference-file')
        .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
      await expect(page.locator('#reference-status'), name).toContainText('was not loaded');
      await expect(page.locator('#reference-status'), name).toContainText(says);
      expect(await overlayState(page), name).toEqual(before);
    }
    // Text from a file is shown as text: a title with markup in it stays text.
    const g = JSON.parse(JSON.stringify(SYNTHETIC)) as Dataset;
    g.title = '<b id="injected">bold</b>';
    await page
      .locator('#reference-file')
      .setInputFiles({ name: 'title.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(g)) });
    await expect(page.locator('#reference-title')).toContainText('<b id="injected">bold</b>');
    await expect(page.locator('#injected')).toHaveCount(0);
  });

  test('says so when asked for a dataset the page does not ship', async ({ page }) => {
    await page.goto('/?overlay=traced');
    await page.waitForFunction(() => globalThis.sweetwater?.app.referenceOverlay() !== undefined);
    expect(await overlayState(page)).toBeNull();
    await expect(page.locator('#reference-status')).toContainText(
      'There is no dataset "traced" shipped with this page',
    );
    await expect(page.locator('#reference-file')).toBeVisible();
  });

  test('the engine reaches the same state with the overlay as without it', async ({ browser }) => {
    test.setTimeout(240_000);
    const plain = await browser.newPage();
    await plain.goto('/?simulation=2.0.0');
    const expected = await stateAt(plain);
    await plain.close();

    const overlaid = await browser.newPage();
    await overlaid.goto('/?overlay=synthetic');
    await drawn(overlaid);
    // Exercise the overlay while the simulation runs: every layer off and on, the model's paths on, another dataset.
    for (const id of ['terrain', 'curbs', 'markings', 'rails', 'stopBars', 'paths', 'joins']) {
      await overlaid.locator(`#reference-${id}`).uncheck();
      await overlaid.locator(`#reference-${id}`).check();
    }
    await overlaid.locator('#reference-model').check();
    await overlaid.locator('#reference-file').setInputFiles(localFile());
    await overlaid.waitForFunction(() =>
      globalThis.sweetwater?.app.referenceOverlay()?.dataset.startsWith('chosen-from-disk'),
    );
    expect((await overlaid.evaluate(() => globalThis.sweetwater?.app.referenceOverlay()))!.paints).toBeGreaterThan(15);
    const got = await stateAt(overlaid);
    await overlaid.close();

    expect(expected.length).toBeGreaterThan(1000);
    expect(expected.includes(`"t":${UNTIL}`), 'the state is that of the comparison time').toBe(true);
    expect(got === expected, 'canonical engine state at the comparison time').toBe(true);
  });
});
