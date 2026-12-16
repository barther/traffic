// The railroad crossing on the running page of simulation 3.0.1: what the scene draws is the crossing sequence
// (src/signals/crossing-sequence.ts) at the engine's simulated time, and nothing else.
//
// The arm position and the lit flasher are read back from the scene itself (sweetwaterSite.debug.equipment(): where
// the arm meshes were put in the last frame) and compared with the sequence computed here, in Node, from the engine's
// state at that frame. The same train is played at 1x, 4x and 12x; at chosen simulated times, the same in each
// playback, the page is paused and the drawn arm position recorded: the three records must be equal to the last bit.
// Pausing freezes the arms, a restart puts them up, and the train is where its simulated time puts it.
//
// Software WebGL draws a few frames a second: everything waits on frames, generously.
import { expect, test, type Page } from '@playwright/test';
import { crossingSequence, crossingTimeline, type CrossingInput } from '../../src/signals/crossing-sequence.ts';
import { CROSSING_TIMING, trainClearAt } from '../../src/signals/crossing.ts';
import type { Train } from '../../src/simulation/types.ts';
import { watch } from './support.ts';

const SLOW = 600_000;
const DT = 0.05;

interface Read {
  /** The engine's state the sequence is derived from, as it was when the frame was drawn. */
  S: CrossingInput;
  step: number;
  /** The view the scene drew, and what it drew of the crossing. */
  viewTime: number;
  alpha: number;
  gates: { arm: number; flasher: number; phase?: string } | null;
  drawn: { arm: number; flasher: number; gates: number };
  /** Station of the drawn train's head along the track, and of the crossing. */
  head: number | null;
  crossing: number;
  frames: number;
  paused: boolean;
}

interface PageHook {
  sim: {
    S: CrossingInput & { halt: string | null };
    K: { dt: number };
    step(): void;
    gateOn(): boolean;
  };
  app: { setPaused(paused: boolean): void; driver: { paused: boolean; speed: number } };
}
interface SiteHook {
  state(): { ready: boolean; error?: string; frames: number; actors: { equipmentReady: boolean } | null };
  debug: {
    snapshot(): {
      time: number;
      alpha?: number;
      gates: Read['gates'];
      trains: { head: number; direction: number }[];
    } | null;
    equipment(): { arm: number; flasher: number; gates: number };
    track(): { crossing: number };
    lookAt(x: number, y: number, range: number, bearing?: number, elevation?: number): void;
  };
}
/** The engine's state and what the scene drew, read in one go between two frames. */
async function read(page: Page): Promise<Read> {
  return page.evaluate(() => {
    const sw = (globalThis as unknown as { sweetwater: PageHook }).sweetwater;
    const site = (globalThis as unknown as { sweetwaterSite: SiteHook }).sweetwaterSite;
    const S = sw.sim.S;
    const view = site.debug.snapshot();
    return {
      S: {
        t: S.t,
        stage: S.stage,
        pre: S.pre ? { ...S.pre } : null,
        preEndT: S.preEndT,
        trains: S.trains.map((tr) => ({ ...tr })),
      },
      step: Math.round(S.t / sw.sim.K.dt),
      viewTime: view ? view.time : NaN,
      alpha: view?.alpha ?? 1,
      gates: view ? view.gates : null,
      drawn: site.debug.equipment(),
      head: view && view.trains[0] ? view.trains[0].head : null,
      crossing: site.debug.track().crossing,
      frames: site.state().frames,
      paused: sw.app.driver.paused,
    };
  });
}

/** Waits until the scene has drawn `n` more frames. */
async function frames(page: Page, n = 2): Promise<void> {
  const from = await page.evaluate(
    () => (globalThis as unknown as { sweetwaterSite: SiteHook }).sweetwaterSite.state().frames,
  );
  await page.waitForFunction(
    (target) => (globalThis as unknown as { sweetwaterSite: SiteHook }).sweetwaterSite.state().frames >= target,
    from + n,
    { timeout: SLOW },
  );
}

/** What the scene drew is the sequence at the engine's time: arm, flasher and train, exactly. */
function expectDrawn(r: Read, label: string): void {
  const want = crossingSequence(r.S);
  expect(r.viewTime, `${label}: the frame drawn is the engine's present state`).toBe(r.S.t);
  expect(r.gates, label).toEqual({ arm: want.arm, flasher: want.flasher, phase: want.phase });
  expect(r.drawn.arm, `${label}: arm drawn at t = ${r.S.t}`).toBe(want.arm);
  expect(r.drawn.flasher, `${label}: flasher at t = ${r.S.t}`).toBe(want.flasher);
  expect(r.drawn.gates, label).toBe(2);
  const tr = r.S.trains[0] as Train | undefined;
  if (tr && r.head !== null) {
    // The head reaches the near edge of the crossing (4 m before its centre) at arriveAt, at the frame's own time.
    const t = r.S.t - (1 - r.alpha) * DT;
    const direction = tr.dir > 0 ? 1 : -1;
    expect(r.head, `${label}: train head at t = ${r.S.t}`).toBeCloseTo(
      r.crossing + direction * ((t - tr.arriveAt) * tr.speed - 4),
      6,
    );
    if (t >= tr.arriveAt && t < trainClearAt(tr)) expect(r.drawn.arm, `${label}: train on the crossing`).toBe(1);
  }
}

/** Pauses the page and steps its engine to an exact step count, then lets the scene draw it. */
async function pauseAt(page: Page, step: number): Promise<Read> {
  const reached = await page.evaluate((target) => {
    const sw = (globalThis as unknown as { sweetwater: PageHook }).sweetwater;
    sw.app.setPaused(true);
    const at = (): number => Math.round(sw.sim.S.t / sw.sim.K.dt);
    if (at() > target) return at();
    while (at() < target) sw.sim.step();
    return at();
  }, step);
  expect(reached, 'the playback had not passed the step to stop at').toBe(step);
  await frames(page, 2);
  return read(page);
}

/**
 * Plays at the page's speed toward a step, reading every frame it can on the way, and pauses short of it: a frame
 * runs up to 24 steps at 12x, so the page pauses itself once it is within 25 steps. pauseAt() then steps the rest.
 */
async function playToward(page: Page, step: number, sample: (r: Read) => void): Promise<void> {
  await page.evaluate((limit) => {
    const sw = (globalThis as unknown as { sweetwater: PageHook }).sweetwater;
    const watch = (): void => {
      if (Math.round(sw.sim.S.t / sw.sim.K.dt) >= limit) sw.app.setPaused(true);
      else requestAnimationFrame(watch);
    };
    if (Math.round(sw.sim.S.t / sw.sim.K.dt) < limit) {
      sw.app.setPaused(false);
      requestAnimationFrame(watch);
    }
  }, step - 25);
  for (;;) {
    // Read between two frames: one frame's state and what that frame drew.
    const r = await read(page);
    sample(r);
    if (r.paused) break;
    await frames(page, 1);
  }
}

test('the gate arms, flashers and train on the page are the crossing sequence at the simulated time, at 1x, 4x and 12x', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(3_000_000);
  const problems = await watch(page, baseURL!);
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto('/?simulation=3.0.1');
  await page.waitForFunction(
    () => {
      const s = (globalThis as unknown as { sweetwaterSite?: SiteHook }).sweetwaterSite?.state();
      return !!s && (!!s.error || (s.ready && !!s.actors?.equipmentReady));
    },
    null,
    { timeout: SLOW },
  );
  const version = await page.evaluate(
    () => (globalThis as unknown as { sweetwater: { sim: { version: string } } }).sweetwater.sim.version,
  );
  expect(version).toBe('3.0.1');
  // The crossing and rolling stock stay visible. Skip drawing the surrounding landscape
  // on each playback frame using the viewer's own layer controls (software WebGL).
  await page.evaluate(() => {
    for (const layer of ['vegetation', 'buildings', 'ortho']) {
      const toggle = document.querySelector<HTMLInputElement>('#site-layer-' + layer)!;
      if (toggle.checked) toggle.click();
    }
  });
  // Look at the crossing, so that both gates are in view and drawn with their model.
  await page.evaluate(() =>
    (globalThis as unknown as { sweetwaterSite: SiteHook }).sweetwaterSite.debug.lookAt(0, 0, 60, 300, 25),
  );

  /** Steps since the restart at which the train is called, and the seconds after the call at which arms are read. */
  const CALL = 400;
  const checkpoints = { descending: [4, 7.5, 9, 14.95], rising: [0.05, 2, 4, 7.9] };
  const records: Record<number, { label: string; step: number; arm: number; flasher: number }[]> = {};
  let train: Train | null = null;

  for (const speed of [1, 4, 12]) {
    const record: (typeof records)[number] = (records[speed] = []);
    const label = (what: string): string => `${speed}x, ${what}`;
    // Restart the stage, paused: the arms are up, the flashers dark, whatever the playback before left.
    await page.evaluate(() => (globalThis as unknown as { sweetwater: PageHook }).sweetwater.app.setPaused(true));
    await page.locator('#restart').click({ force: true, timeout: SLOW });
    await page.locator('#speed-' + speed).click({ force: true, timeout: SLOW });
    expect(
      await page.evaluate(() => (globalThis as unknown as { sweetwater: PageHook }).sweetwater.app.driver.speed),
    ).toBe(speed);
    let r = await pauseAt(page, CALL);
    expect(r.S.pre).toBeNull();
    expect(r.drawn).toMatchObject({ arm: 0, flasher: -1 });
    expectDrawn(r, label('before the call'));

    // The page's own button calls the train, at the same simulated time in each playback.
    await page.locator('#send-train').click({ force: true, timeout: SLOW });
    r = await read(page);
    expect(r.S.pre?.start).toBe(r.S.t);
    expect(r.S.trains).toHaveLength(1);
    const tr = r.S.trains[0] as Train;
    if (train) expect(tr).toEqual(train);
    train = tr;
    const line = crossingTimeline(r.S)!;
    expect(line.descent - line.preempted).toBe(CROSSING_TIMING.closeDelay);

    // Played at this speed: every frame read on the way is the sequence at its simulated time.
    let seen = 0;
    for (const after of checkpoints.descending) {
      const target = CALL + Math.round(after / DT);
      await playToward(page, target, (x) => {
        expectDrawn(x, label('playing'));
        seen++;
      });
      r = await pauseAt(page, target);
      expectDrawn(r, label(`${after} s after the call`));
      record.push({ label: `${after} s after the call`, step: r.step, arm: r.drawn.arm, flasher: r.drawn.flasher });
    }
    expect(seen).toBeGreaterThan(3);
    // 7.5 s after the call the arms are 4.5 s into a 12 s descent; 14.95 s after it they are not quite down.
    expect(record[1].arm).toBeGreaterThan(0.3);
    expect(record[1].arm).toBeLessThan(0.45);
    expect(record[3].arm).toBeGreaterThan(0.99);
    expect(record[3].arm).toBeLessThan(1);

    // Paused: more frames are drawn and nothing moves.
    const held = await read(page);
    await frames(page, 4);
    const still = await read(page);
    expect(still.frames).toBeGreaterThanOrEqual(held.frames + 4);
    expect(still.S.t).toBe(held.S.t);
    expect(still.drawn).toEqual(held.drawn);
    expect(still.head).toBe(held.head);

    // On to the arrival: the arms have been down for seconds when the train reaches the crossing.
    const arrive = Math.ceil(tr.arriveAt / DT);
    await playToward(page, arrive, (x) => expectDrawn(x, label('arms down, train coming')));
    r = await pauseAt(page, arrive + 20);
    expectDrawn(r, label('1 s after the train arrives'));
    expect(r.drawn.arm).toBe(1);
    expect(r.gates?.phase).toBe('occupied');
    record.push({ label: 'train on the crossing', step: r.step, arm: r.drawn.arm, flasher: r.drawn.flasher });

    // The passage of the train is stepped over, paused, to 2 s before its last car clears.
    const clear = Math.ceil(trainClearAt(tr) / DT);
    r = await pauseAt(page, clear - 40);
    expectDrawn(r, label('last cars passing'));
    expect(r.drawn.arm).toBe(1);
    // Played through the release: the arms stay down until it, then go up.
    await playToward(page, clear + Math.round(3 / DT) - 2, (x) => {
      expectDrawn(x, label('clearing'));
      expect(x.drawn.arm).toBe(1);
    });
    // The engine releases at the first step at or after 3 s from the clearing: step there one at a time.
    const release = await page.evaluate(() => {
      const sw = (globalThis as unknown as { sweetwater: PageHook }).sweetwater;
      while (sw.sim.S.pre) sw.sim.step();
      return { t: sw.sim.S.preEndT, step: Math.round(sw.sim.S.t / sw.sim.K.dt), closed: sw.sim.gateOn() };
    });
    // 3.0.1 (KI-44): the crossing stays closed to vehicles while the arms go up.
    expect(release.closed).toBe(true);
    for (const after of checkpoints.rising) {
      const target = release.step + Math.round(after / DT);
      if (after > 1) await playToward(page, target, (x) => expectDrawn(x, label('rising')));
      r = await pauseAt(page, target);
      expectDrawn(r, label(`${after} s after the release`));
      expect(r.gates?.phase).toBe('rising');
      record.push({ label: `${after} s after the release`, step: r.step, arm: r.drawn.arm, flasher: r.drawn.flasher });
    }
    // 4 s after the release the arms are half way up.
    expect(record[record.length - 2].arm).toBeCloseTo(0.5, 6);
    r = await pauseAt(page, release.step + Math.round(CROSSING_TIMING.gateRise / DT) + 2);
    expectDrawn(r, label('arms up'));
    expect(r.drawn).toMatchObject({ arm: 0, flasher: -1 });
    expect(r.gates?.phase).toBe('idle');
  }

  // The same simulated times, three playback speeds: the arm was drawn in the same place, to the last bit.
  expect(records[4]).toEqual(records[1]);
  expect(records[12]).toEqual(records[1]);
  expect(records[1].length).toBe(checkpoints.descending.length + 1 + checkpoints.rising.length);

  // A restart in the middle of a descent puts the arms up in the next frame; so does one during the rise.
  await page.evaluate(() => (globalThis as unknown as { sweetwater: PageHook }).sweetwater.app.setPaused(false));
  await page.locator('#send-train-w').click({ force: true, timeout: SLOW });
  await page.waitForFunction(
    () => (globalThis as unknown as { sweetwaterSite: SiteHook }).sweetwaterSite.debug.equipment().arm > 0.2,
    null,
    { timeout: SLOW },
  );
  await page.locator('#restart').click({ force: true, timeout: SLOW });
  await frames(page, 2);
  let after = await read(page);
  expect(after.S.pre).toBeNull();
  expect(after.S.trains).toEqual([]);
  expect(after.drawn).toMatchObject({ arm: 0, flasher: -1 });
  expectDrawn(after, 'after a restart during the descent');
  await page.locator('#send-train').click({ force: true, timeout: SLOW });
  await page.evaluate(() => {
    const sw = (globalThis as unknown as { sweetwater: PageHook }).sweetwater;
    sw.app.setPaused(true);
    while (sw.sim.S.trains.length && (sw.sim.S.pre || sw.sim.S.preEndT === null)) sw.sim.step();
    for (let i = 0; i < 40; i++) sw.sim.step();
  });
  await frames(page, 2);
  after = await read(page);
  expect(after.gates?.phase).toBe('rising');
  expect(after.drawn.arm).toBeGreaterThan(0.6);
  await page.locator('#restart').click({ force: true, timeout: SLOW });
  await frames(page, 2);
  after = await read(page);
  expect(after.drawn).toMatchObject({ arm: 0, flasher: -1 });
  expectDrawn(after, 'after a restart during the rise');
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
