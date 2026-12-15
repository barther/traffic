// The movement diagnostics of the 3.0.1 page (src/site/movement-panel.ts): the selector that sends one vehicle of
// any type on any permitted route and says why a route is not permitted, and the account of demand by movement.
// Everything the panel shows is simulated; the panel says so.
import { expect, test } from '@playwright/test';
import { watch } from './support.ts';

/** Software WebGL draws the site scene at about a frame a second: everything waits generously. */
const SLOW = 240_000;

interface Engine {
  version: string;
  K: { noSBL?: boolean };
  S: {
    t: number;
    stage: number;
    mv?: { requested: Record<string, number>; restricted: Record<string, number>; lost: string[] };
    veh: { id: number; type: string; path: string; turn: string; route?: string[] }[];
  };
  setStage(n: number): void;
}
test('the 3.0.1 page sends one vehicle on a chosen route and accounts for every vehicle by movement', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(900_000);
  const problems = await watch(page, baseURL!);
  await page.goto('/?simulation=3.0.1');
  await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) >= 120, null, { timeout: SLOW });
  const panel = page.locator('#site-movements');
  await expect(panel).toBeVisible({ timeout: SLOW });
  await expect(panel.locator('h2')).toContainText('simulated');

  // Twenty routes over sixteen movements, five vehicle types, one row a movement.
  await expect(page.locator('#movement-route option')).toHaveCount(20);
  expect(
    await page.locator('#movement-type option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)),
  ).toEqual(['car', 'moto', 'bus', 'su', 'semi']);
  await expect(page.locator('#movement-stats tbody tr')).toHaveCount(16);
  await expect(page.locator('#movement-stats thead th')).toHaveText([
    'Movement',
    'Requested',
    'Restricted',
    'Waiting at the edge',
    'Admitted',
    'Diverted',
    'Completed',
    'In progress',
    'Unserved',
  ]);

  // The table is the engine's account, and it adds up.
  const cell = (movement: string, col: string) =>
    page.locator(`#movement-stats tr[data-movement="${movement}"] td[data-col="${col}"]`);
  await expect(page.locator('#movement-check')).toContainText('Every vehicle is accounted for', { timeout: SLOW });
  const before = await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as Engine;
    return { ...sim.S.mv!.requested };
  });
  expect(before.EB0).toBeGreaterThan(5);
  // The default 2023 PM design hour has no southbound left onto US 78 at all: the GDOT volume is 0.
  expect(before.SL).toBe(0);
  await expect(cell('SL', 'requested')).toHaveText('0', { timeout: SLOW });

  // Send a bus on the movement the default demand never makes.
  await page.selectOption('#movement-route', 'SL');
  await page.selectOption('#movement-type', 'bus');
  await page.click('#movement-send');
  await expect(page.locator('#movement-said')).toContainText(
    /Sent vehicle \d+, a bus: Southbound Sweetwater, left onto eastbound US 78/,
  );
  const sent = await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as Engine;
    return sim.S.veh
      .filter((v) => v.type === 'bus' && v.route?.includes('SL'))
      .map((v) => ({ path: v.path, turn: v.turn, route: v.route }));
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ path: 'SB', turn: 'SL', route: ['SL'] });
  await expect(cell('SL', 'requested')).toHaveText('1', { timeout: SLOW });
  await expect(cell('SL', 'admitted')).toHaveText('1', { timeout: SLOW });
  // A Temple Street vehicle that goes on to turn at US 78 is counted in both of its movements.
  const tl = (await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as Engine;
    return sim.S.mv!.requested.TL;
  })) as number;
  await page.selectOption('#movement-route', 'TL-SR');
  await page.selectOption('#movement-type', 'moto');
  await page.click('#movement-send');
  await expect(page.locator('#movement-said')).toContainText(
    'a motorcycle: Temple Street, left onto Sweetwater, right onto westbound US 78',
  );
  expect(
    await page.evaluate(() => {
      const sim = globalThis.sweetwater!.sim as unknown as Engine;
      return sim.S.mv!.requested.TL;
    }),
  ).toBeGreaterThanOrEqual(tl + 1);
  expect(
    await page.evaluate(() => {
      const sim = globalThis.sweetwater!.sim as unknown as Engine;
      return sim.S.veh.some((v) => v.type === 'moto' && v.route?.join() === 'TL,SR');
    }),
  ).toBe(true);

  // A route the plan prohibits is not sent, and the panel says why; the others still are.
  await page.evaluate(() => {
    const sim = globalThis.sweetwater!.sim as unknown as Engine;

    sim.setStage(4);
    sim.K.noSBL = true;
  });
  await page.selectOption('#movement-route', 'TW');
  await expect(page.locator('#movement-said')).toContainText(
    'The timing plan prohibits the southbound left into Temple Street',
    { timeout: SLOW },
  );
  await expect(page.locator('#movement-send')).toBeDisabled();
  await page.selectOption('#movement-route', 'TL-SL');
  await expect(page.locator('#movement-said')).toContainText('prohibits the southbound left onto eastbound US 78', {
    timeout: SLOW,
  });
  await expect(page.locator('#movement-send')).toBeDisabled();
  await page.selectOption('#movement-route', 'NB-TE');
  await expect(page.locator('#movement-send')).toBeEnabled({ timeout: SLOW });
  await page.selectOption('#movement-type', 'semi');
  await page.click('#movement-send');
  await expect(page.locator('#movement-said')).toContainText(
    'a tractor and semitrailer: Northbound Sweetwater through US 78, right into Temple Street',
  );
  expect(
    await page.evaluate(() => {
      const sim = globalThis.sweetwater!.sim as unknown as Engine;
      return sim.S.veh.filter((v) => v.type === 'semi' && v.route?.join() === 'NB,TE').length;
    }),
  ).toBe(1);
  expect(
    await page.evaluate(() => {
      const sim = globalThis.sweetwater!.sim as unknown as Engine;
      return sim.S.mv!.lost;
    }),
  ).toEqual([]);
  await expect(page.locator('#movement-check')).toContainText('Every vehicle is accounted for', { timeout: SLOW });

  if (process.env.SHOTS) await panel.screenshot({ path: `${process.env.SHOTS}/movement-panel.png` });
  expect(problems.errors).toEqual([]);
  expect(problems.outside).toEqual([]);
});
