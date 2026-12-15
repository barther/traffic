// Drawn vehicle dimensions on the running page of simulation 3.0.1 (KI-45): each model as the scene draws it is as
// long and as wide as the simulated vehicle, and a tractor and trailer given as its two bodies is drawn as them,
// through a turn of the site.
//
// The vehicles are placed by a scripted view through the viewer's debug hook: no simulation runs, and the page says so
// while it shows it. What is measured is the drawing: the size of each fitted model as the scene holds it
// (sweetwaterSite.debug.vehicles()), read back from the page. tests/unit/site-fleet-fit.test.ts measures the same
// models vertex by vertex in Node.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { articulatedBodies } from '../../src/site/actors/articulation.ts';
import { MIRROR_STUB } from '../../src/site/actors/fit.ts';
import { articulationOf, SIMULATED, type Manifest } from '../../src/site/actors/fleet.ts';
import { sitePaths } from '../../src/site/live.ts';
import { pose } from '../../src/site/paths.ts';
import type { VehicleTypeName } from '../../src/simulation/types.ts';
import { watch } from './support.ts';

const SLOW = 600_000;
const TALLEST: Record<VehicleTypeName, number> = { car: 1.9, moto: 1.4, bus: 3.4, su: 3.6, semi: 4.15 };

interface Drawn {
  id: number;
  type: VehicleTypeName;
  model: string;
  drawnAs: string;
  x: number;
  y: number;
  scale: number;
  length: number;
  trailer: number;
  drawnLength: number;
  drawnWidth: number;
  drawnHeight: number;
  bodies: boolean;
  hitch: number;
}
interface FleetRow {
  type: VehicleTypeName;
  model: string;
  drawnLength: number;
  drawnWidth: number;
  mirrorStub: number;
  widthExcess: number;
  lengthExcess: number;
  drawnHeight: number;
}
interface Hook {
  state(): {
    ready: boolean;
    error?: string;
    frames: number;
    source: string;
    actors: { equipmentReady: boolean; models: { loading: number; failed: string[] } } | null;
  };
  debug: {
    fixture(o?: Record<string, unknown>): {
      vehicles: { id: number; type: VehicleTypeName; length: number; width: number }[];
    };
    setSnapshot(view: unknown): void;
    vehicles(): Drawn[];
    fleetTable(): Promise<FleetRow[]>;
    lookAt(x: number, y: number, range: number, bearing?: number, elevation?: number): void;
  };
}

async function settle(page: Page, frames = 3): Promise<void> {
  for (;;) {
    const from = await page.evaluate(
      () => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.state().frames,
    );
    await page.waitForFunction(
      (n) => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.state().frames >= n,
      from + frames,
      { timeout: SLOW },
    );
    const s = await page.evaluate(() => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.state());
    if (s.actors && s.actors.models.loading === 0) return;
  }
}

test('every vehicle model is drawn at the simulated length and width, and a tractor and trailer as its two bodies', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(1_500_000);
  const problems = await watch(page, baseURL!);
  await page.goto('/?simulation=3.0.1&site=only');
  await page.waitForFunction(
    () => {
      const s = (globalThis as unknown as { sweetwaterSite?: Hook }).sweetwaterSite?.state();
      return !!s && (!!s.error || (s.ready && !!s.actors?.equipmentReady));
    },
    null,
    { timeout: SLOW },
  );

  // The table the page reports: every model at the simulated length and width.
  const table = await page.evaluate(() =>
    (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.fleetTable(),
  );
  expect(table.map((r) => r.model)).not.toContain('dump-truck');
  for (const r of table) {
    expect(r.drawnLength, r.model).toBe(SIMULATED[r.type].len);
    expect(r.drawnWidth, r.model).toBe(SIMULATED[r.type].w);
    expect(r.widthExcess, r.model).toBe(0);
    expect(r.lengthExcess, r.model).toBe(0);
    expect(r.drawnHeight, r.model).toBeLessThanOrEqual(TALLEST[r.type]);
  }

  // The scripted queues hold every simulated type; ids chosen by the fixture give most models of the mix.
  const view = await page.evaluate(() => {
    const d = (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug;
    const v = d.fixture({ time: 3, moving: false });
    d.setSnapshot(v);
    return v;
  });
  await page.evaluate(() =>
    (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.lookAt(0, -10, 230, 325, 34),
  );
  await settle(page, 4);
  await expect(page.locator('#site-fixture')).toBeVisible();
  const drawn = await page.evaluate(() =>
    (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.vehicles(),
  );
  expect(drawn).toHaveLength(view.vehicles.length);
  const models = new Set<string>();
  for (const d of drawn) {
    if (d.drawnAs !== 'lod1' && d.drawnAs !== 'lod2') continue;
    models.add(d.model);
    const T = SIMULATED[d.type];
    const row = table.find((r) => r.model === d.model)!;
    // Fitted when it was loaded, so drawn at scale 1: as long as the simulated vehicle, as wide but for the stubs of
    // folded mirrors, and no taller than such a vehicle is.
    expect(Math.abs(d.scale - 1), d.model).toBeLessThan(0.002);
    expect(Math.abs(d.drawnLength - T.len), d.model).toBeLessThan(0.02);
    expect(Math.abs(d.drawnWidth - (T.w + 2 * row.mirrorStub)), d.model).toBeLessThan(0.02);
    expect(d.drawnWidth, d.model).toBeLessThanOrEqual(T.w + 2 * MIRROR_STUB + 0.01);
    expect(d.drawnHeight, d.model).toBeLessThanOrEqual(TALLEST[d.type]);
    expect(d.bodies, d.model).toBe(false);
  }
  expect(new Set(drawn.map((d) => d.type))).toEqual(new Set(['car', 'moto', 'bus', 'su', 'semi']));
  expect(models.size).toBeGreaterThanOrEqual(7);
  expect(models.has('semi-truck') && models.has('delivery-van')).toBe(true);

  // A tractor and trailer through the westbound right turn onto Sweetwater Road, given as its two bodies.
  const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'public/models/manifest.json'), 'utf8')) as Manifest;
  const a = articulationOf('semi', manifest)!;
  const paths = sitePaths(loadSite().roadway);
  // The vehicle's line: the turn's path to its end, then the path it joins, where the engine hands it over.
  const turn = createSim({ version: '3.0.1' }).TURN.WR!;
  const end = turn.end;
  const line = (d: number): { x: number; y: number; heading: number } =>
    d <= end ? pose(paths.WR, Math.max(0, d)) : pose(paths[turn.to], turn.at + (d - end));
  const at = (d: number): { x: number; y: number } => {
    const p = line(d);
    return { x: p.x, y: p.y };
  };
  // It is a turn: from 30 m before the end of the turn's path to 20 m after it the line turns through 60 degrees or
  // more.
  expect(Math.abs(((line(end + 20).heading - line(end - 30).heading + 540) % 360) - 180)).toBeGreaterThan(60);
  let widest = 0;
  for (const front of [end - 45, end - 14, end - 4, end + 4, end + 12, end + 22]) {
    const bodies = articulatedBodies(a, at, front);
    const mid = at(front - a.length / 2);
    const semi = {
      id: 9001,
      type: 'semi',
      length: a.length,
      width: a.width,
      speed: 0,
      position: mid,
      heading: bodies[0].heading,
      bodies,
    };
    await page.evaluate((v) => {
      const d = (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug;
      d.setSnapshot({ time: 5, vehicles: [v], trains: [], signals: null, gates: null });
      d.lookAt(v.position.x, v.position.y, 40, 20, 50);
    }, semi);
    await settle(page, 3);
    const d = (
      await page.evaluate(() => (globalThis as unknown as { sweetwaterSite: Hook }).sweetwaterSite.debug.vehicles())
    ).find((x) => x.id === 9001)!;
    expect(d.model).toBe('semi-truck');
    expect(['lod1', 'lod2']).toContain(d.drawnAs);
    // Drawn from the two bodies: the trailer at the angle between them, meeting the tractor at the kingpin.
    expect(d.bodies, `front at ${front.toFixed(1)} m`).toBe(true);
    const angle = Math.atan2(
      Math.sin(bodies[1].heading - bodies[0].heading),
      Math.cos(bodies[1].heading - bodies[0].heading),
    );
    expect(d.trailer).toBeCloseTo(angle, 6);
    expect(d.hitch).toBeLessThan(0.01);
    expect(Math.abs(d.drawnLength - a.length)).toBeLessThan(0.02);
    widest = Math.max(widest, Math.abs(angle));
    // The model's origin is where the tractor's rectangle puts the middle of the straight combination.
    const tractorMid = a.length / 2 - (a.tractor.front + a.tractor.rear) / 2;
    expect(d.x).toBeCloseTo(bodies[0].position.x - Math.cos(bodies[0].heading) * tractorMid, 3);
    expect(d.y).toBeCloseTo(bodies[0].position.y - Math.sin(bodies[0].heading) * tractorMid, 3);
  }
  // In the turn the trailer stands at a real angle to its tractor (it tracks inside); before it, in line. This
  // corner is tight for a 22.4 m combination: following the line of the path, it folds through more than half a
  // radian.
  expect(widest).toBeGreaterThan(0.5);
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
