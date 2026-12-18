// The page against the legacy page, in the same browser. The legacy file (`legacy/Sweetwater Road signal demo (3).html`,
// the hosted page with its shell) is served unchanged from a test-only origin. Its two outside resources are answered
// locally: the CDN's three.js r128 with the same release from node_modules, and the Google Fonts stylesheet with the
// self-hosted @fontsource files the migrated page uses (the same family names and weights). Any other outside request
// fails the test. Both pages get frames by hand: requestAnimationFrame queues its callbacks and performance.now() is
// frozen between frames, so both run exactly the same simulation steps.
//
// Compared: the full simulation state (every number at full precision) and the dashboard's DOM after load and after a
// sequence of control actions; the scorecard's verdicts once both have finished; and the KI-23 layout of the
// performance list at several widths. The reviews recorded in MIGRATION_STATUS.md also compared the 3D views pixel by
// pixel; that comparison is not part of this test.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { kvLayout } from './support.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const LEGACY_FILE = `${ROOT}legacy/Sweetwater Road signal demo (3).html`;
const LEGACY_URL = 'http://legacy.test/';
const THREE_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const FONTS: Array<[string, number[]]> = [
  ['overpass', [400, 600, 700, 800]],
  ['overpass-mono', [400, 600]],
];

function fontCss(): string {
  return FONTS.flatMap(([pkg, weights]) =>
    weights.map((w) =>
      readFileSync(`${ROOT}node_modules/@fontsource/${pkg}/${w}.css`, 'utf8').replaceAll(
        'url(./files/',
        `url(${LEGACY_URL}fontsource/${pkg}/files/`,
      ),
    ),
  ).join('\n');
}

/** Instrumentation shared by both pages (runs before any page script). */
function instrument(noWebGL: boolean): void {
  const w = window as unknown as Record<string, unknown> & {
    createSim?: ((...a: unknown[]) => unknown) & { wrapped?: boolean };
  };
  // The legacy page keeps its simulation in a closure: capture its UI script's first createSim() call. The migrated
  // page exposes globalThis.sweetwater.sim.
  new MutationObserver(() => {
    const orig = w.createSim;
    if (typeof orig === 'function' && !orig.wrapped) {
      const wrapped = function (this: unknown, ...a: unknown[]) {
        const s = orig.apply(this, a);
        if (!w.legacySim) w.legacySim = s;
        return s;
      };
      wrapped.wrapped = true;
      w.createSim = wrapped;
    }
  }).observe(document, { childList: true, subtree: true });
  // Without WebGL both pages fall back to the flat map (much faster than software 3D rendering).
  if (noWebGL) {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...a: unknown[]) {
      return /webgl/i.test(type) ? null : getContext.call(this, type as '2d', ...(a as []));
    } as typeof getContext;
  }
  // Frames by hand.
  let now = 0;
  const queue: FrameRequestCallback[] = [];
  performance.now = () => now;
  window.requestAnimationFrame = (cb) => queue.push(cb);
  w.runFrames = (n: number, from: number, dt: number) => {
    for (let i = 0; i < n; i++) {
      now = from + i * dt;
      for (const cb of queue.splice(0)) cb(now);
    }
    return now;
  };
}

/** Full canonical state of the page's simulation (S and K, every number as JavaScript prints it; cycles as refs). */
const STATE = `(() => {
  const sim = window.legacySim || globalThis.sweetwater.sim;
  const seen = new Map();
  const walk = (x, p) => {
    if (typeof x === 'function') return '[fn]';
    if (typeof x === 'number' && !Number.isFinite(x)) return 'num:' + x;
    if (x === null || typeof x !== 'object') return x;
    if (seen.has(x)) return { $ref: seen.get(x) };
    seen.set(x, p);
    if (Array.isArray(x)) return x.map((e, i) => walk(e, p + '[' + i + ']'));
    const o = {};
    // _p: the pose the legacy 3D renderer cached on each vehicle; the migrated renderer keeps poses to itself
    // (docs/architecture/legacy-inventory.md). Nothing in either engine reads it.
    for (const k of Object.keys(x).sort()) if (k !== '_p') o[k] = walk(x[k], p + '.' + k);
    return o;
  };
  return JSON.stringify({ S: walk(sim.S, 'S'), K: walk(sim.K, 'K') });
})()`;

/** The dashboard's DOM, without the scorecard (its worker finishes on its own schedule). */
const DOM = `(() => {
  const $ = (id) => document.getElementById(id);
  const html = (id) => $(id).innerHTML;
  return JSON.stringify({
    reason: [$('reason').getAttribute('data-tone'), $('reason-text').textContent],
    heads: [...document.querySelectorAll('.head')].map((h) => h.id + ':' + h.className + ':' + h.innerHTML),
    chips: html('chips'), clock: html('clock'), log: html('log'), perf: html('perf'), kv: html('kv'),
    stats: [...document.querySelectorAll('.stat')].map((s) => s.id + ':' + s.className + ':' + s.textContent),
    halt: [$('halt').hidden, $('halt-text').textContent],
    pressed: [...document.querySelectorAll('button[aria-pressed]')].filter((b) => !b.closest('#score'))
      .map((b) => b.id + '=' + b.getAttribute('aria-pressed')),
    controls: ['traffic', 'load', 'plan', 'recall'].map((id) => $(id).value),
    checks: ['block', 'fault', 'overlays'].map((id) => $(id).checked),
    labels: [...document.querySelectorAll('#labels .lbl')].map((l) => [l.className, l.textContent, l.hidden, l.style.transform]),
  });
})()`;

interface Pair {
  legacy: Page;
  migrated: Page;
  outside: string[];
  errors: string[];
  t: number;
}

async function openPair(
  browser: Browser,
  baseURL: string,
  { webgl = true, viewport = { width: 1400, height: 1000 } } = {},
): Promise<Pair> {
  const outside: string[] = [];
  const errors: string[] = [];
  const legacyCtx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await legacyCtx.route('**/*', async (route) => {
    const url = route.request().url();
    if (url === LEGACY_URL)
      return route.fulfill({ body: readFileSync(LEGACY_FILE), contentType: 'text/html; charset=utf-8' });
    if (url === THREE_CDN)
      return route.fulfill({ path: `${ROOT}node_modules/three/build/three.min.js`, contentType: 'text/javascript' });
    if (url.startsWith('https://fonts.googleapis.com/css2?'))
      return route.fulfill({ body: fontCss(), contentType: 'text/css' });
    const font = url.match(/^http:\/\/legacy\.test\/fontsource\/(overpass(?:-mono)?)\/files\/([\w.-]+\.woff2?)$/);
    if (font)
      return route.fulfill({
        path: `${ROOT}node_modules/@fontsource/${font[1]}/files/${font[2]}`,
        contentType: font[2].endsWith('.woff2') ? 'font/woff2' : 'font/woff',
      });
    outside.push(url);
    return route.abort();
  });
  const migratedCtx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const origin = new URL(baseURL).origin;
  await migratedCtx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    outside.push(url);
    return route.abort();
  });
  const pages: Page[] = [];
  for (const [ctx, url] of [
    [legacyCtx, LEGACY_URL],
    // The migrated page on behaviour version 1.0.0, the version that reproduces the legacy engine.
    [migratedCtx, new URL('?simulation=1.0.0', baseURL).href],
  ] as const) {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
    await page.addInitScript(instrument, !webgl);
    await page.goto(url, { waitUntil: 'load' });
    // The legacy renderer is lazy-loaded now. The harness owns rAF and
    // supplies no frames until both pages are ready, so poll on a timer.
    await page.waitForFunction(
      '!!(window.legacySim || (globalThis.sweetwater && globalThis.sweetwater.sim))',
      undefined,
      { polling: 50 },
    );
    await page.evaluate(() => document.fonts.ready.then(() => true));
    pages.push(page);
  }
  expect(await pages[1].evaluate(() => globalThis.sweetwater?.sim.version)).toBe('1.0.0');
  return { legacy: pages[0], migrated: pages[1], outside, errors, t: 0 };
}

async function frames(p: Pair, n: number): Promise<void> {
  const from = p.t + 16;
  for (const page of [p.legacy, p.migrated]) await page.evaluate(([k, f]) => window.runFrames(k, f, 16), [n, from]);
  p.t = from + (n - 1) * 16;
}

/** Fails with the first differing place instead of printing two very long strings. */
function same(label: string, a: string, b: string): void {
  if (a === b) return;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  expect(`${label}: legacy …${a.slice(Math.max(0, i - 120), i + 120)}`).toBe(
    `${label}: migrated …${b.slice(Math.max(0, i - 120), i + 120)}`,
  );
}

async function compare(p: Pair, label: string): Promise<void> {
  for (const [name, expr] of [
    ['state', STATE],
    ['DOM', DOM],
  ] as const) {
    const [a, b] = await Promise.all([p.legacy.evaluate(expr), p.migrated.evaluate(expr)]);
    same(`${label}, ${name}`, a as string, b as string);
    if (name === 'DOM') {
      // Not vacuous: the selectors found the signal heads, the counters and the performance list.
      const d = JSON.parse(a as string) as { heads: unknown[]; stats: unknown[]; kv: string };
      expect([d.heads.length > 0, d.stats.length > 0, d.kv.length > 0]).toEqual([true, true, true]);
    }
  }
}

async function both(p: Pair, act: (page: Page) => Promise<void>): Promise<void> {
  for (const page of [p.legacy, p.migrated]) await act(page);
}

declare global {
  interface Window {
    runFrames: (n: number, from: number, dt: number) => number;
  }
}

test.describe('the page against the legacy page', () => {
  async function run(p: Pair, steps: Array<[string, (page: Page) => Promise<void>, number]>): Promise<void> {
    await compare(p, 'after load');
    await frames(p, 120);
    await compare(p, '120 frames');
    for (const [label, act, n] of steps) {
      await both(p, act);
      await compare(p, `${label}, at once`);
      await frames(p, n);
      await compare(p, `${label}, after ${n} frames`);
    }
    expect(p.outside).toEqual([]);
    expect(p.errors).toEqual([]);
  }
  const click = (sel: string) => (page: Page) => page.click(sel);
  const check = (sel: string) => (page: Page) => page.check(sel);
  const choose = (sel: string, value: string) => async (page: Page) => {
    await page.selectOption(sel, value);
  };

  test('flat map: state and dashboard are identical after load and after each control action', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(300_000);
    const p = await openPair(browser, baseURL!, { webgl: false });
    await run(p, [
      ['speed 12x', click('#speed-12'), 200],
      ['stage 4', click('#stage-4'), 200],
      ['plan P2023AM', choose('#plan', 'P2023AM'), 200],
      ['traffic 2053 PM', choose('#traffic', 'p:2053PM'), 200],
      ['demand 125%', choose('#load', '1.25'), 200],
      ['westbound train', click('#send-train-w'), 600],
      ['detector failure', check('#fault'), 300],
      ['blocked exit', check('#block'), 300],
      ['stage 3', click('#stage-3'), 200],
      ['eastbound train', click('#send-train'), 600],
      ['stage 1', click('#stage-1'), 200],
      ['send a bus', click('#send-bus'), 200],
      ['overlays', check('#overlays'), 60],
      ['restart', click('#restart'), 200],
    ]);
  });

  test('3D view: state and dashboard are identical while the 3D view draws every frame', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(300_000);
    // A smaller window: software 3D rendering dominates the run time.
    const p = await openPair(browser, baseURL!, { viewport: { width: 900, height: 700 } });
    await run(p, [
      ['speed 12x', click('#speed-12'), 30],
      ['stage 4', click('#stage-4'), 30],
      ['traffic 2023 AM', choose('#traffic', 'p:2023AM'), 30],
      ['westbound train', click('#send-train-w'), 150],
      ['crossing view', click('#view-crossing'), 20],
      ['overlays', check('#overlays'), 20],
    ]);
  });

  test('the scorecards reach the same verdicts', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const p = await openPair(browser, baseURL!);
    const pending = (page: Page) => page.locator('#score .res.pend').count();
    await expect
      .poll(
        async () => {
          await frames(p, 1);
          return (await pending(p.legacy)) + (await pending(p.migrated));
        },
        { timeout: 240_000, intervals: [500] },
      )
      .toBe(0);
    const body = (page: Page) => page.evaluate(() => document.querySelector('#score tbody')!.innerHTML);
    same('scorecard', await body(p.legacy), await body(p.migrated));
    const count = (page: Page, cls: string) => page.locator(`#score .res.${cls}`).count();
    expect([await count(p.migrated, 'pass'), await count(p.migrated, 'fail'), await count(p.migrated, 'na')]).toEqual([
      38, 16, 10,
    ]);
    expect(p.outside).toEqual([]);
    expect(p.errors).toEqual([]);
  });

  test('KI-23: the performance list collapses the same way at every width', async ({ browser, baseURL }) => {
    const p = await openPair(browser, baseURL!);
    await frames(p, 30);
    for (const width of [390, 768, 1024, 1280, 1400, 1920]) {
      await both(p, (page) => page.setViewportSize({ width, height: 900 }));
      await frames(p, 2);
      const [a, b] = [await kvLayout(p.legacy), await kvLayout(p.migrated)];
      expect({ width, ...b }).toEqual({ width, ...a });
      expect(b.multiWord).toBeGreaterThan(5);
      // At 768 px the panel is wide enough; at every other width every label wraps one word per line.
      if (width === 768) expect(b.oneWordPerLine).toBeLessThan(b.multiWord);
      else expect(b.oneWordPerLine).toBe(b.multiWord);
    }
    expect(p.outside).toEqual([]);
  });
});
