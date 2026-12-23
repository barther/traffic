// The page of simulation 3.0.0 while it is in development (?simulation=3.0.0): the reconstructed site, drawn from the
// public data, under the production Content-Security-Policy; no simulation behind it; and none of it downloaded by
// the default page.
//
// The scene can draw vehicles, trains, signal indications and gates from a view (src/site/actors/types.ts). No engine
// feeds it yet, so the second half of this file feeds it a scripted fixture through the viewer's debug hook
// (sweetwaterSite.debug) and checks the drawing: models load under the policy, the right things are drawn where the
// view puts them, the level of detail follows the camera, and everything is released again. The fixture is not
// traffic and the page says so while it is shown.
import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

interface Stats {
  vehicles: number;
  lod1: number;
  lod2: number;
  boxes: number;
  culled: number;
  trainUnits: number;
  trainUnitsDrawn: number;
  standIns: number;
  calls: number;
  triangles: number;
  models: { lod1: number; lod2: number; loading: number; failed: string[] };
  equipment: { lod1: number; loading: number; failed: string[] };
  equipmentReady: boolean;
}
interface SiteState {
  ready: boolean;
  error?: string;
  view: string;
  layers: Record<string, boolean>;
  stats: Record<string, number>;
  frames: number;
  source: string;
  selected: number | null;
  ride: string;
  actors: Stats | null;
  info: { geometries: number; textures: number; programs: number; calls: number; triangles: number };
  camera: { x: number; y: number; z: number };
}
interface View {
  time: number;
  vehicles: {
    id: number;
    type: string;
    length: number;
    speed: number;
    position: { x: number; y: number };
    heading: number;
  }[];
  trains: { units: { type: string; length: number }[]; head: number; direction: number }[];
  signals: Record<string, string> | null;
  gates: { arm: number; flasher: number; phase?: string } | null;
}
interface Drawn {
  id: number;
  type: string;
  model: string;
  drawnAs: string;
  x: number;
  y: number;
  z: number;
  scale: number;
  length: number;
  drawnLength: number;
  drawnWidth: number;
}
interface Unit {
  unit: number;
  body: number;
  type: string;
  model: string;
  standIn: boolean;
  station: number;
  x: number;
  y: number;
  length: number;
  drawnAs: string;
}
interface Hook {
  state(): SiteState;
  debug: {
    fixture(o?: Record<string, unknown>): View;
    setSnapshot(view: View | null): void;
    playScript(o: Record<string, unknown> | null): void;
    snapshot(): View | null;
    vehicles(): Drawn[];
    units(): Unit[];
    equipment(): { heads: Record<string, string>; proposed: boolean; arm: number; flasher: number; gates: number };
    fleetTable(): Promise<
      { type: string; model: string; drawnLength: number; drawnWidth: number; mirrorStub: number }[]
    >;
    settleGates(): void;
    lookAt(x: number, y: number, range: number, bearing?: number, elevation?: number): void;
    select(id: number | null): void;
    ride(id: string, distance: number, hold?: boolean): { length: number };
    track(): { length: number; crossing: number };
    lod: { detailIn: number; detailOut: number; boxOut: number; boxIn: number };
  };
}
declare global {
  var sweetwaterSite: Hook | undefined;
}
const site = (page: Page): Promise<SiteState | undefined> => page.evaluate(() => globalThis.sweetwaterSite?.state());

/** Software WebGL draws this scene at about a frame a second: everything waits on frames, generously. */
const SLOW = 240_000;

async function open(page: Page, query = '?simulation=3.0.0&site=only'): Promise<void> {
  await page.goto('/' + query);
  await page.waitForFunction(
    () => {
      const s = globalThis.sweetwaterSite?.state();
      return !!s && (!!s.error || (s.ready && !!s.actors?.equipmentReady && s.actors.equipment.loading === 0));
    },
    null,
    { timeout: SLOW },
  );
}

/** Waits for a number of frames to be drawn, then for every model on its way to arrive and be drawn. */
async function settle(page: Page, frames = 3): Promise<SiteState> {
  for (;;) {
    const from = (await site(page))!.frames;
    await page.waitForFunction((n) => globalThis.sweetwaterSite!.state().frames >= n, from + frames, { timeout: SLOW });
    const s = (await site(page))!;
    if (s.actors && s.actors.models.loading === 0 && s.actors.equipment.loading === 0) return s;
  }
}

test('the page of the schematic model (2.0.0) downloads nothing of the site', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await page.goto('/?simulation=2.0.0');
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 40);
  expect(requested.filter((u) => /\/site\/|\/models\/|viewer-|model-assets/.test(u))).toEqual([]);
  expect(await site(page)).toBeUndefined();
});

test('the 3.0.0 page runs its simulation on the site and draws the engine, saying that it is simulated', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(900_000);
  const problems = await watch(page, baseURL!);
  await open(page, '?simulation=3.0.0');
  // The engine is 3.0.0 on the site geometry set, warmed up, and the page says what it shows.
  const engine = await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as {
      version: string;
      behavior: { geometry: string };
      S: { t: number; veh: unknown[] };
    };
    return { version: sim.version, geometry: sim.behavior.geometry, t: sim.S.t, vehicles: sim.S.veh.length };
  });
  expect(engine).toMatchObject({ version: '3.0.0', geometry: 'site' });
  expect(engine.t).toBeGreaterThanOrEqual(120);
  expect(engine.vehicles).toBeGreaterThan(10);
  await expect(page.locator('#site-notice')).toContainText('in development');
  await expect(page.locator('#site-notice')).toContainText('model output, not observations');
  await expect(page.locator('#site-notice')).toContainText('nothing here is a published or validated result');
  // The controls and the dashboard of the simulation are there, and the acceptance tests are not. The published
  // study findings are, under the label that says which version produced them (not this one).
  await expect(page.locator('.stages')).toBeVisible();
  await expect(page.locator('#pause')).toBeVisible();
  await expect(page.locator('#perf')).toBeVisible();
  await expect(page.locator('#score')).toBeHidden();
  await expect(page.locator('#study-version')).toBeVisible();
  await expect(page.locator('#study-version')).toContainText('published results of simulation 1.0.0');
  await expect(page.locator('#study-version')).toContainText('not results of the reconstructed-site simulation');
  await expect(page.locator('.wrap > .panel').nth(1)).toBeVisible();
  // What is drawn is the engine: the same vehicles, one for one, each on the pavement of the site; signal faces lit.
  await page.evaluate(() => globalThis.sweetwater!.app.setPaused(true));
  let s = await settle(page, 4);
  expect(s.source).toBe('connected');
  await expect(page.locator('#site-fixture')).toBeHidden();
  const drawn = await page.evaluate(() => ({
    engine: (globalThis.sweetwater!.sim.S.veh as { id: number }[]).map((v) => v.id).sort((a, b) => a - b),
    scene: globalThis
      .sweetwaterSite!.debug.snapshot()!
      .vehicles.map((v) => v.id)
      .sort((a, b) => a - b),
    heads: Object.values(globalThis.sweetwaterSite!.debug.equipment().heads).filter((x) => x !== '').length,
  }));
  expect(drawn.scene).toEqual(drawn.engine);
  expect(s.actors!.vehicles).toBe(drawn.engine.length);
  expect(drawn.heads).toBeGreaterThanOrEqual(6);
  // The two behavioural scenarios are off unless ticked; ticking one sets the engine's option and nothing else.
  await expect(page.locator('#abreast')).not.toBeChecked();
  await expect(page.locator('#preempt-permissive')).not.toBeChecked();
  const options = (): Promise<{ abreast?: boolean; preemptPermissive?: boolean }> =>
    page.evaluate(() => {
      const K = (globalThis.sweetwater!.sim as unknown as { K: { abreast?: boolean; preemptPermissive?: boolean } }).K;
      return { abreast: K.abreast, preemptPermissive: K.preemptPermissive };
    });
  expect(await options()).toEqual({});
  await page.locator('#abreast').click({ force: true, timeout: SLOW });
  await page.locator('#preempt-permissive').click({ force: true, timeout: SLOW });
  expect(await options()).toEqual({ abreast: true, preemptPermissive: true });
  await page.locator('#abreast').click({ force: true, timeout: SLOW });
  await page.locator('#preempt-permissive').click({ force: true, timeout: SLOW });
  expect(await options()).toEqual({ abreast: false, preemptPermissive: false });
  // A train sent with the page's button is the engine's train: an observed one, drawn unit by unit, gates called.
  await page.locator('#send-train').click({ force: true, timeout: SLOW });
  const train = await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as {
      S: { t: number; trains: { obs?: string; arriveAt: number }[] };
      advance(s: number): void;
    };
    const tr = sim.S.trains[0];
    sim.advance(tr.arriveAt - sim.S.t + 20);
    return tr.obs;
  });
  expect(train).toMatch(/^T[1-8]$/);
  s = await settle(page, 4);
  expect(s.actors!.trainUnits).toBeGreaterThan(40);
  expect(s.actors!.trainUnitsDrawn).toBeGreaterThan(3);
  const gates = await page.evaluate(() => globalThis.sweetwaterSite!.debug.equipment());
  expect(gates.flasher).toBeGreaterThanOrEqual(0);
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});

test('with ?site=only the page shows the reconstructed site, says it runs no simulation, and loads under the CSP', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(600_000);
  const problems = await watch(page, baseURL!);
  const models: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/')) models.push(new URL(r.url()).pathname);
  });
  await open(page);
  const s = (await site(page))!;
  expect(s.error).toBeUndefined();
  expect(s.ready).toBe(true);
  // The place: ground, track, buildings, trees and a lane-level roadway with its stop bars.
  expect(s.stats.terrainCells).toBe(641 * 641);
  expect(s.stats.tracks).toBe(1);
  expect(s.stats.buildings).toBeGreaterThan(50);
  expect(s.stats.trees).toBeGreaterThan(500);
  expect(s.stats.lanes).toBeGreaterThan(20);
  expect(s.stats.stopBars).toBeGreaterThanOrEqual(8);
  // No simulation is started, and the page says so.
  expect(await page.evaluate(() => globalThis.sweetwater)).toBeUndefined();
  await expect(page.locator('#site-notice')).toContainText('in development');
  await expect(page.locator('#site-notice')).toContainText('nothing shown here is a simulated result');
  await expect(page.locator('#site-status')).toContainText('NAIP');
  await expect(page.locator('.stages')).toBeHidden();
  // Nothing moves and nothing is lit: no view is drawn, the page plays no script of its own, the faces are dark and
  // the gates are up. Only the equipment's own model was fetched; no vehicle or rail model.
  expect(s.source).toBe('none');
  expect(s.actors).toMatchObject({ vehicles: 0, trainUnits: 0, trainUnitsDrawn: 0 });
  await expect(page.locator('#site-fixture')).toBeHidden();
  const shown = await page.evaluate(() => globalThis.sweetwaterSite!.debug.equipment());
  expect(Object.values(shown.heads).filter((x) => x !== '')).toEqual([]);
  expect(Object.keys(shown.heads).length).toBeGreaterThanOrEqual(10);
  expect(shown).toMatchObject({ arm: 0, flasher: -1, gates: 2, proposed: false });
  expect(models.filter((m) => !/manifest\.json$|infrastructure\//.test(m))).toEqual([]);
  await expect(page.locator('#site-status')).toContainText('estimated');
  await expect(page.locator('#site-notice')).toContainText('estimated positions');
  // The six cameras.
  for (const v of ['overhead', 'oblique', 'crossing', 'free', 'driver', 'follow'])
    await expect(page.locator(`#site-view-${v}`)).toBeAttached();
  await page.locator('#site-view-overhead').click({ force: true, timeout: SLOW });
  await page.waitForFunction(() => globalThis.sweetwaterSite!.state().view === 'overhead', null, { timeout: SLOW });

  // The driver's view, with no vehicle to sit in, rides a lane centreline from a chosen approach, and says what it is.
  await page.locator('#site-view-driver').click({ force: true, timeout: SLOW });
  await page.waitForFunction(() => globalThis.sweetwaterSite!.state().view === 'driver', null, { timeout: SLOW });
  await expect(page.locator('#site-ride')).toBeVisible();
  expect(await page.locator('#site-ride option').count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator('#site-help')).toContainText('not a simulated vehicle');
  const length = await page.evaluate(() => globalThis.sweetwaterSite!.debug.ride('sweetwater-sb', 250, false).length);
  expect(length).toBeGreaterThan(400);
  const a = (await settle(page, 2)).camera;
  const b = (await settle(page, 3)).camera;
  // Southbound on Sweetwater Road: moving, mostly south, with the eye about 1.2 m above the road.
  expect(b.y).toBeLessThan(a.y - 1);
  await page.locator('#site-ride').selectOption('temple-wb');
  await page.waitForFunction(() => globalThis.sweetwaterSite!.state().ride === 'temple-wb', null, { timeout: SLOW });

  // The free camera moves with the keyboard.
  await page.locator('#site-view-free').click({ force: true, timeout: SLOW });
  await page.waitForFunction(() => globalThis.sweetwaterSite!.state().view === 'free', null, { timeout: SLOW });
  const before = (await settle(page, 2)).camera;
  await page.locator('#site-gl').focus();
  await page.keyboard.down('w');
  await settle(page, 4);
  await page.keyboard.up('w');
  const after = (await settle(page, 2)).camera;
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(2);
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});

test('a scripted view is drawn as given, with models, level of detail and release (a test fixture, not traffic)', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(1_500_000);
  const problems = await watch(page, baseURL!);
  const models: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/models/')) models.push(new URL(r.url()).pathname);
  });
  await open(page);
  // A train of 110 cars (2.5 km) with its middle on the crossing, gates down, queues and moving vehicles.
  const view = await page.evaluate(() =>
    globalThis.sweetwaterSite!.debug.fixture({ time: 30.2, train: true, cars: 110 }),
  );
  // A standing car, for the close views (the moving ones are elsewhere half a second later).
  const target = view.vehicles.find((v) => v.type === 'car' && v.speed === 0)!;
  const at: [number, number] = [target.position.x, target.position.y];

  // The empty scene, as the renderer holds it once every camera position this test uses has been looked from (the
  // renderer uploads a part of the place when it first comes into view) and the camera is back where it started.
  for (const [range, elevation] of [
    [22, 20],
    [200, 30],
    [900, 50],
  ]) {
    await page.evaluate(
      ([x, y, r, e]) => globalThis.sweetwaterSite!.debug.lookAt(x, y, r, 40, e),
      [...at, range, elevation],
    );
    await settle(page, 2);
  }
  const home = async (): Promise<SiteState> => {
    await page.evaluate(() => globalThis.sweetwaterSite!.debug.lookAt(0, -10, 230, 325, 34));
    await page.waitForFunction(() => globalThis.sweetwaterSite!.state().actors?.equipment.lod1 === 0, null, {
      timeout: SLOW,
    });
    return settle(page, 3);
  };
  const empty = await home();
  expect(empty.actors!.models).toMatchObject({ lod1: 0, lod2: 0 });
  expect(models.filter((m) => !/manifest\.json$|infrastructure\//.test(m))).toEqual([]);

  await page.evaluate((v) => globalThis.sweetwaterSite!.debug.setSnapshot(v), view);
  let s = await settle(page, 4);
  expect(s.source).toBe('fixture');
  // The page says that what it shows is a fixture for as long as it shows it.
  await expect(page.locator('#site-fixture')).toBeVisible();
  await expect(page.locator('#site-fixture')).toContainText('No simulation is running');

  // Vehicles: one drawn object for each in the view, where the view puts it, with a model of its type fitted to the
  // simulated length and width (so drawn at scale 1), mirror stubs apart.
  const drawn = await page.evaluate(() => globalThis.sweetwaterSite!.debug.vehicles());
  expect(drawn).toHaveLength(view.vehicles.length);
  expect(view.vehicles.length).toBeGreaterThan(25);
  const table = await page.evaluate(() => globalThis.sweetwaterSite!.debug.fleetTable());
  for (const v of view.vehicles) {
    const d = drawn.find((x) => x.id === v.id)!;
    expect(d, `vehicle ${v.id}`).toBeDefined();
    expect(Math.hypot(d.x - v.position.x, d.y - v.position.y)).toBeLessThan(1e-6);
    const row = table.find((r) => r.type === v.type && r.model === d.model);
    expect(row, `${v.type} drawn as ${d.model}`).toBeDefined();
    if (d.drawnAs === 'lod1' || d.drawnAs === 'lod2') {
      expect(Math.abs(d.scale - 1)).toBeLessThan(0.01);
      expect(Math.abs(d.drawnLength - v.length)).toBeLessThan(0.02);
      expect(Math.abs(d.drawnLength - row!.drawnLength)).toBeLessThan(0.02);
      expect(Math.abs(d.drawnWidth - (row!.drawnWidth + 2 * row!.mirrorStub))).toBeLessThan(0.02);
    }
    // Standing on the ground of the site, not at a fixed height.
    expect(d.z).toBeGreaterThan(300);
    expect(d.z).toBeLessThan(325);
  }
  expect(s.actors!.vehicles).toBe(view.vehicles.length);
  expect(s.actors!.boxes).toBe(0);
  expect(s.actors!.lod2 + s.actors!.lod1 + s.actors!.culled).toBe(view.vehicles.length);
  expect(s.actors!.models.failed).toEqual([]);

  // The train: all 112 units are in the view; only those on the site are drawn, each at its own place along the
  // track, end to end, so the train has its length and bends with the track.
  const track = await page.evaluate(() => globalThis.sweetwaterSite!.debug.track());
  const units = await page.evaluate(() => globalThis.sweetwaterSite!.debug.units());
  expect(view.trains[0].units).toHaveLength(112);
  expect(s.actors!.trainUnits).toBe(112);
  expect(units.length).toBe(s.actors!.trainUnitsDrawn);
  expect(units.length).toBeGreaterThan(20);
  expect(units.length).toBeLessThan(80);
  for (const u of units) {
    expect(u.station).toBeGreaterThan(-31);
    expect(u.station).toBeLessThan(track.length + 31);
  }
  for (let i = 1; i < units.length; i++)
    expect(units[i - 1].station - units[i].station).toBeCloseTo((units[i - 1].length + units[i].length) / 2, 6);
  // Types with no model of their own are drawn as stand-ins and counted as such.
  const proper = [
    'autorack',
    'boxcar-50',
    'boxcar-60',
    'centerbeam',
    'coal-gondola',
    'covered-hopper',
    'hopper-short',
    'locomotive',
    'tank-car',
    'well-3',
    'well-5',
  ];
  expect(units.filter((u) => u.standIn).length).toBe(units.filter((u) => !proper.includes(u.type)).length);
  expect(s.actors!.standIns).toBe(units.filter((u) => u.standIn).length);
  expect(s.actors!.standIns).toBeGreaterThan(0);

  // Signals and gates show exactly what the view says: US 78 green, its left-turn faces flashing yellow (lit at this
  // time), Sweetwater Road red, arms down, the flasher of the view lit.
  let shown = await page.evaluate(() => globalThis.sweetwaterSite!.debug.equipment());
  expect(view.signals).toMatchObject({ M: 'G', ML: 'F', SB: 'R', SBL: 'R', XN: 'R', NLA: 'R', TL: '', TR: '' });
  for (const [id, lit] of Object.entries(shown.heads)) {
    const face = id.split('-').pop()!;
    expect(lit, id).toBe(view.signals![face]);
  }
  expect(shown).toMatchObject({ arm: 1, flasher: view.gates!.flasher, gates: 2, proposed: false });
  expect(view.gates).toMatchObject({ arm: 1, flasher: 0 });
  // Half a second later the flashing faces are dark and the other flasher is lit; steady faces are unchanged.
  await page.evaluate(() => {
    const d = globalThis.sweetwaterSite!.debug;
    d.setSnapshot(d.fixture({ time: 30.7, train: true, cars: 110, unified: true }));
  });
  await settle(page, 2);
  shown = await page.evaluate(() => globalThis.sweetwaterSite!.debug.equipment());
  for (const [id, lit] of Object.entries(shown.heads)) {
    const face = id.split('-').pop()!;
    // The heads over the US 78 turn lanes read their own turn's face (EBL, WBL, WBR): in this view no turn is held,
    // so the left-turn faces flash with ML and the westbound right shows the through ball.
    expect(lit, id).toBe(
      {
        M: 'G',
        EBT: 'G',
        WBT: 'G',
        EBL: '',
        WBL: '',
        WBR: 'G',
        SB: 'R',
        SBL: 'R',
        XN: 'R',
        NLA: 'R',
        TL: 'R',
        TR: 'R',
      }[face],
    );
  }
  // With Temple Street faces in the view, the unified signal's heads are there.
  expect(shown).toMatchObject({ flasher: 1, proposed: true });
  expect(Object.keys(shown.heads).filter((id) => /-T[LR]$/.test(id))).toHaveLength(2);

  // Progressive loading: only light files so far, apart from none; the detailed file of a model is fetched when the
  // camera comes near a vehicle, and that vehicle is then drawn with it.
  const vehicleModels = (lod: string): string[] =>
    models.filter((m) => !m.includes('infrastructure/') && m.endsWith(`-${lod}.glb`));
  expect(vehicleModels('lod1')).toEqual([]);
  expect(vehicleModels('lod2').length).toBeGreaterThan(8);
  expect(s.actors!.lod1).toBe(0);
  await page.evaluate(
    ([x, y]) => globalThis.sweetwaterSite!.debug.lookAt(x, y, 22, 40, 20),
    [target.position.x, target.position.y],
  );
  await page.waitForFunction(
    (id) => globalThis.sweetwaterSite!.debug.vehicles().find((v) => v.id === id)?.drawnAs === 'lod1',
    target.id,
    { timeout: SLOW },
  );
  s = await settle(page, 2);
  expect(vehicleModels('lod1').length).toBeGreaterThan(0);
  expect(s.actors!.lod1).toBeGreaterThan(0);
  // Clicking the vehicle in the middle of the view selects it; the follow camera then rides with it.
  await page.locator('#site-gl').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await page.locator('#site-gl').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction((id) => globalThis.sweetwaterSite!.state().selected === id, target.id, { timeout: SLOW });
  await page.locator('#site-view-follow').click({ force: true, timeout: SLOW });
  await page.waitForFunction(() => globalThis.sweetwaterSite!.state().view === 'follow', null, { timeout: SLOW });
  s = await settle(page, 2);
  expect(Math.hypot(s.camera.x - target.position.x, s.camera.y - target.position.y)).toBeLessThan(40);
  await page.locator('#site-view-driver').click({ force: true, timeout: SLOW });
  s = await settle(page, 2);
  // In the driver's seat of that vehicle: within its length of its middle, and that vehicle is not drawn over the eye.
  expect(Math.hypot(s.camera.x - target.position.x, s.camera.y - target.position.y)).toBeLessThan(target.length);
  expect(
    (await page.evaluate(() => globalThis.sweetwaterSite!.debug.vehicles())).find((v) => v.id === target.id)!.drawnAs,
  ).toBe('hidden');
  await page.evaluate(() => globalThis.sweetwaterSite!.debug.select(null));

  // Far away the same vehicle is drawn with the light file again, and from very far as a box.
  await page.evaluate(
    ([x, y]) => globalThis.sweetwaterSite!.debug.lookAt(x, y, 200, 40, 30),
    [target.position.x, target.position.y],
  );
  s = await settle(page, 3);
  expect(
    (await page.evaluate(() => globalThis.sweetwaterSite!.debug.vehicles())).find((v) => v.id === target.id)!.drawnAs,
  ).toBe('lod2');
  expect(s.actors!.lod1).toBe(0);
  // Instanced drawing: the draw calls of 40 vehicles and 50 rail bodies stay within what a handful of models need.
  expect(s.actors!.calls).toBeLessThan(260);
  await page.evaluate(
    ([x, y]) => globalThis.sweetwaterSite!.debug.lookAt(x, y, 900, 40, 50),
    [target.position.x, target.position.y],
  );
  s = await settle(page, 3);
  expect(s.actors!.boxes).toBeGreaterThan(0);
  expect(s.actors!.lod1 + s.actors!.lod2).toBe(0);

  // Clearing the view releases every vehicle and rail model: the renderer holds what the empty scene held.
  await page.evaluate(() => globalThis.sweetwaterSite!.debug.setSnapshot(null));
  s = await home();
  expect(s.source).toBe('none');
  await expect(page.locator('#site-fixture')).toBeHidden();
  expect(s.actors).toMatchObject({ vehicles: 0, trainUnitsDrawn: 0 });
  expect(s.actors!.models).toMatchObject({ lod1: 0, lod2: 0, loading: 0 });
  expect({ geometries: s.info.geometries, textures: s.info.textures }).toEqual({
    geometries: empty.info.geometries,
    textures: empty.info.textures,
  });
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
