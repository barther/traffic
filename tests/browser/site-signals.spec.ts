// The signal equipment of the 3.0.1 page as the running browser draws it (KI-46, KI-47): the existing signal at US 78
// on span wire at every stage; at stage 4 the proposed Temple Street signal on span wire, no Temple Street stop sign
// and no stop bar inside the unified intersection; every face showing what displayedIndications gives for its key,
// the paired repeaters included; and all of it changing with the stage button, without a reload.
//
// The placements themselves (where each head hangs, its clearance, its facing) are checked without a browser in
// tests/unit/site-signals.test.ts; this file checks that the scene built from them is what is on the page.
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { watch } from './support.ts';

interface Support {
  type: string;
  heads: number;
  messengers: number;
  tethers: number;
  strainPoles: number;
  hangers: number;
  loose: number;
}
interface Shown {
  heads: Record<string, string>;
  proposed: boolean;
  source: string;
  signals: {
    stage: number | null;
    stopSign: boolean;
    faces: Record<string, string>;
    existing: Support;
    proposed: Support | null;
  };
}
interface Hook {
  state(): {
    ready: boolean;
    error?: string;
    frames: number;
    stats: Record<string, number>;
    actors: { equipmentReady: boolean; equipment: { loading: number } } | null;
  };
  debug: {
    setSnapshot(view: unknown): void;
    snapshot(): { time: number; stage?: number; signals: Record<string, string> | null } | null;
    equipment(): Shown;
  };
}

/** Software WebGL draws this scene slowly: everything waits on frames, generously. */
const SLOW = 300_000;

async function open(page: Page, query: string): Promise<void> {
  await page.goto('/' + query);
  await page.waitForFunction(
    () => {
      const s = (globalThis as unknown as { sweetwaterSite?: Hook }).sweetwaterSite?.state();
      return !!s && (!!s.error || (s.ready && !!s.actors?.equipmentReady && s.actors.equipment.loading === 0));
    },
    null,
    { timeout: SLOW },
  );
}

async function frames(page: Page, n = 3): Promise<void> {
  const from = await page.evaluate(
    () => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.state().frames,
  );
  await page.waitForFunction(
    (k) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.state().frames >= k,
    from + n,
    { timeout: SLOW },
  );
}

/** The equipment as drawn in the last frame, with the view it was drawn from and the page's stop-bar count. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const site = (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite;
    return { shown: site.debug.equipment(), view: site.debug.snapshot(), stats: site.state().stats };
  });

/** What a head lights for an indication at a time: flashing faces are lit for the first half of every second. */
function lit(kind: 'ball' | 'arrow', state: string, time: number): string {
  const on = Math.floor(time * 2) % 2 === 0;
  if (state === 'F') return on ? (kind === 'ball' ? 'Y' : 'F') : '';
  return state;
}
const kindOf = (id: string): 'ball' | 'arrow' => (/-(EBL|WBL|SBL|NLA)$/.test(id) ? 'arrow' : 'ball');

const SPAN_WIRE_EXISTING = { type: 'span-wire', heads: 10, messengers: 4, tethers: 4, strainPoles: 4, hangers: 10 };
const SPAN_WIRE_PROPOSED = { type: 'span-wire', heads: 5, messengers: 1, tethers: 1, strainPoles: 2, hangers: 5 };
const PROPOSED_HEADS = [
  'head-sww-n-sb-SB',
  'head-sww-n-sb-2-SB',
  'head-sww-x-nb-XN',
  'head-temple-wb-TL',
  'head-temple-wb-TR',
];

test('the place by stage: span wire, the stop sign and the interior stop bars, switched without a reload', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(900_000);
  const problems = await watch(page, baseURL!);
  await open(page, '?simulation=3.0.1&site=only');
  const view = (stage: number) => ({ time: 0.2, stage, vehicles: [], trains: [], signals: null, gates: null });

  // No simulation connected: the existing arrangement, dark.
  let d = await drawn(page);
  expect(d.shown.signals.stage).toBeNull();
  expect(d.shown.signals.stopSign).toBe(true);
  expect(d.shown.signals.existing).toMatchObject(SPAN_WIRE_EXISTING);
  // Nothing floats: every hanger ends on its messenger, every head stands on its tether, every wire ends on a pole.
  expect(d.shown.signals.existing.loose).toBeLessThan(1e-6);
  expect(d.shown.signals.proposed).toBeNull();
  expect(d.shown.proposed).toBe(false);
  expect(d.stats.stopBars).toBe(13);
  expect(Object.keys(d.shown.heads)).toHaveLength(10);
  // The page says what the equipment rests on.
  const status = (await page.locator('#site-status').textContent()) ?? '';
  expect(status).toMatch(/drawn on span wire, as the requester reports it/);
  expect(status).toMatch(/stop sign is not visible in the imagery: its position is estimated/);
  expect(status).toMatch(/Temple Street signal \(poles, span wire, heads\) is a conceptual design assumption/);

  // The stop bars as painted, seen from straight above: the brightness of the pavement where each bar is.
  await page.locator('#site-view-overhead').click({ force: true });
  for (let i = 0; i < 8; i++) await page.locator('button[aria-label="Zoom in"]').click({ force: true });
  await frames(page, 3);
  const gl = page.locator('#site-gl');
  // A point in the middle of each bar (site metres): the three inside the unified intersection, and two that stay.
  const BARS = {
    'sww-x-sb-box': [-6.2, 4.36],
    'sww-x-sb-us78': [-1.94, -10.35],
    'sww-x-nb-bar': [3.18, -6.6],
    'us78e-wb': [15.08, -12.99],
    'us78w-eb-through': [-5.66, -28.16],
  } as const;
  const measure = async (): Promise<Record<string, number>> => {
    // The fixture notice above the canvas can move it between stages. Sample all five
    // locations in one canvas screenshot, independent of its page position and scroll.
    const image = sharp(await gl.screenshot({ timeout: SLOW }));
    const { width, height } = await image.metadata();
    // The overhead camera looks down on (0, -10), north up, after eight zoom steps.
    const scale = height / (240 * 0.8 ** 8);
    const px = Math.max(2, Math.round(0.4 * scale));
    const out: Record<string, number> = {};
    for (const [id, [x, y]] of Object.entries(BARS)) {
      const left = Math.round(width / 2 + x * scale - px / 2);
      const top = Math.round(height / 2 - (y + 10) * scale - px / 2);
      const data = await image.clone().extract({ left, top, width: px, height: px }).removeAlpha().raw().toBuffer();
      out[id] = data.reduce((sum, value) => sum + value, 0) / data.length;
    }
    return out;
  };
  const before = await measure();
  // A painted bar is much lighter than the asphalt beside it.
  for (const [id, b] of Object.entries(before)) expect(b, `${id} at stage 1`).toBeGreaterThan(150);

  // Stage 4, without loading anything again.
  await page.evaluate(() => Object.assign(globalThis, { stayed: true }));
  await page.evaluate(
    (v) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.setSnapshot(v),
    view(4),
  );
  await frames(page, 3);
  d = await drawn(page);
  expect(d.shown.signals.stage).toBe(4);
  expect(d.shown.signals.stopSign).toBe(false);
  expect(d.shown.signals.existing).toMatchObject(SPAN_WIRE_EXISTING);
  expect(d.shown.signals.proposed).toMatchObject(SPAN_WIRE_PROPOSED);
  expect(d.shown.signals.proposed!.loose).toBeLessThan(1e-6);
  expect(d.shown.proposed).toBe(true);
  expect(Object.keys(d.shown.heads).sort()).toEqual([...Object.keys(d.shown.signals.faces)].sort());
  expect(Object.keys(d.shown.heads).filter((id) => PROPOSED_HEADS.includes(id))).toHaveLength(5);
  expect(d.stats).toMatchObject({ stopBars: 11, stage: 4 });
  const after = await measure();
  for (const id of ['sww-x-sb-box', 'sww-x-sb-us78', 'sww-x-nb-bar']) {
    // The bar is gone: the pavement there is asphalt now.
    expect(after[id], `${id} at stage 4`).toBeLessThan(before[id] - 40);
    expect(after[id], `${id} at stage 4`).toBeLessThan(150);
  }
  for (const id of ['us78e-wb', 'us78w-eb-through']) expect(Math.abs(after[id] - before[id]), id).toBeLessThan(6);

  // And back to stage 1: the sign and the bars are there again, the proposed signal is not.
  await page.evaluate(
    (v) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.setSnapshot(v),
    view(1),
  );
  await frames(page, 3);
  d = await drawn(page);
  expect(d.shown.signals).toMatchObject({ stage: 1, stopSign: true, proposed: null });
  expect(d.stats).toMatchObject({ stopBars: 13, stage: 1 });
  const again = await measure();
  for (const id of Object.keys(BARS)) expect(Math.abs(again[id] - before[id]), id).toBeLessThan(6);
  // And to stage 4 once more: the proposed equipment, released while it was not shown, is drawn again.
  await page.evaluate(
    (v) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.setSnapshot(v),
    view(4),
  );
  await frames(page, 3);
  d = await drawn(page);
  expect(d.shown.signals).toMatchObject({ stage: 4, stopSign: false });
  expect(d.shown.signals.proposed).toMatchObject(SPAN_WIRE_PROPOSED);
  expect(d.stats.stopBars).toBe(11);
  expect(await page.evaluate(() => (globalThis as unknown as { stayed?: boolean }).stayed)).toBe(true);
  expect(problems.errors).toEqual([]);
});

test('the running page: every face shows displayedIndications, and the repeaters show what their controls show', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(900_000);
  const problems = await watch(page, baseURL!);
  await open(page, '?simulation=3.0.1');
  await page.evaluate(() => Object.assign(globalThis, { stayed: true }));
  const sim = () => page.evaluate(() => globalThis.sweetwater!.sim.S.stage);
  await page.locator('#speed-12').click({ force: true });

  /** Samples the page a few times and checks every drawn head against the view it was drawn from. */
  const check = async (stage: number, expectProposed: boolean): Promise<Set<string>> => {
    const seen = new Set<string>();
    for (let sample = 0; sample < 5; sample++) {
      await frames(page, 2);
      const d = await drawn(page);
      expect(d.view, 'a view is connected').not.toBeNull();
      expect(d.view!.stage).toBe(stage);
      expect(d.shown.signals.stage).toBe(stage);
      expect(d.shown.signals.stopSign).toBe(!expectProposed);
      expect(d.shown.proposed).toBe(expectProposed);
      expect(d.shown.signals.existing).toMatchObject(SPAN_WIRE_EXISTING);
      if (expectProposed) expect(d.shown.signals.proposed).toMatchObject(SPAN_WIRE_PROPOSED);
      else expect(d.shown.signals.proposed).toBeNull();
      expect(Object.keys(d.shown.heads)).toHaveLength(expectProposed ? 15 : 10);
      for (const [id, key] of Object.entries(d.shown.signals.faces)) {
        // The face is the key the head table gives the head; the lamp lit is that key's indication in the view.
        expect(id.endsWith(`-${key}`), id).toBe(true);
        const state = d.view!.signals![key];
        expect(d.shown.heads[id], `${id} at t ${d.view!.time}`).toBe(lit(kindOf(id), state, d.view!.time));
        seen.add(`${key}:${state}`);
      }
      if (expectProposed) {
        // The pairs: each repeater shows what its entry control shows.
        const h = d.shown.heads;
        expect(h['head-sww-x-sb-us78-SB']).toBe(h['head-sww-n-sb-SB']);
        expect(h['head-sww-n-sb-2-SB']).toBe(h['head-sww-n-sb-SB']);
        expect(h['head-sww-x-nb-XN']).toBe(h['head-sww-s-nb-XN']);
      }
    }
    return seen;
  };

  expect(await sim()).toBe(1);
  await check(1, false);
  expect((await drawn(page)).stats.stopBars).toBe(13);

  // The stage button, as a person presses it: the scene follows without a reload.
  await page.locator('#stage-4').click({ force: true });
  await page.waitForFunction(() => globalThis.sweetwater!.sim.S.stage === 4, null, { timeout: SLOW });
  await frames(page, 3);
  const seen = await check(4, true);
  expect((await drawn(page)).stats).toMatchObject({ stopBars: 11, stage: 4 });
  // The Temple Street faces are lit now (they have no indication at the other stages).
  expect([...seen].some((k) => /^T[LR]:[RYG]$/.test(k))).toBe(true);

  await page.locator('#stage-1').click({ force: true });
  await page.waitForFunction(() => globalThis.sweetwater!.sim.S.stage === 1, null, { timeout: SLOW });
  await frames(page, 3);
  await check(1, false);
  expect((await drawn(page)).stats).toMatchObject({ stopBars: 13, stage: 1 });
  expect(await page.evaluate(() => (globalThis as unknown as { stayed?: boolean }).stayed)).toBe(true);
  expect(problems.errors).toEqual([]);
});

test('View 4 retains US 78 span wires and switches Path A mast arms with Stage 4', async ({ page, baseURL }) => {
  test.setTimeout(SLOW);
  await page.setViewportSize({ width: 800, height: 600 });
  const problems = await watch(page, baseURL!);
  await open(page, '?simulation=3.1.2&view=4&stage=4');
  for (const stage of [4, 1, 4]) {
    await page.evaluate((n) => document.getElementById('stage-' + n)!.click(), stage);
    await page.waitForFunction(
      (n) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.equipment().signals.stage === n,
      stage,
      { timeout: SLOW },
    );
    const { shown, stats } = await drawn(page);
    expect(shown.signals.existing).toMatchObject(SPAN_WIRE_EXISTING);
    if (stage === 4) {
      expect(shown.signals.proposed).toMatchObject({
        type: 'mast-arm',
        heads: 5,
        hangers: 5,
        messengers: 0,
        tethers: 0,
      });
      expect(shown.signals.faces['head-sww-n-sbl-TSL']).toBe('SBL');
      expect(stats.stopBars).toBe(12);
    } else {
      expect(shown.signals.proposed).toBeNull();
      expect(shown.signals.stopSign).toBe(true);
    }
  }
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
