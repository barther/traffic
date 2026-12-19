import { expect, test } from '@playwright/test';
import { watch } from './support.ts';
import type { Simulation } from '../../src/simulation/engine.ts';
import type { SurveySheet } from '../../src/site/view2d/sheet.ts';

test.use({ launchOptions: { args: ['--disable-webgl', '--disable-3d-apis'] } });

for (const stage of [1, 4]) {
  test('survey sheet without WebGL, stage ' + stage, async ({ page, baseURL }) => {
    const problems = await watch(page, baseURL!);
    const forbidden: string[] = [];
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (/ortho|terrain|\.glb|three|view4|\/viewer-|\/renderer-/i.test(path)) forbidden.push(path);
    });
    await page.goto('/?view=2d&stage=' + stage + '&profile=2023AM&seed=48&plan=S2023AM&train=T4');
    await page.waitForFunction(() => (globalThis.sweetwater?.sim.S.t ?? 0) > 120);
    const frame = await page.evaluate(() => {
      const { app } = globalThis.sweetwater!;
      const { sim, sheet } = app as unknown as { sim: Simulation; sheet: SurveySheet };
      app.setPaused(true);
      const { signals, gates, vehicles } = sheet.snapshot();
      const canvas = document.querySelector('canvas#map')!;
      const target = vehicles.find(
        (p) =>
          p.x > 20 &&
          p.x < canvas.clientWidth - 20 &&
          p.y > 50 &&
          p.y < canvas.clientHeight - 35 &&
          sim.S.veh.some((v) => v.id === p.id && v.st > 0),
      );
      const v = sim.S.veh.find((v) => v.id === target?.id)!;
      return {
        version: sim.version,
        stage: sim.S.stage,
        profile: sim.S.profile,
        seed: sim.S.seed,
        train: sim.S.trains[0]?.obs,
        signals,
        gates,
        target,
        st: v.st,
        w: v.w,
      };
    });
    expect(frame).toMatchObject({
      version: '3.1.7',
      stage,
      profile: '2023AM',
      seed: 48,
      train: 'T4',
      signals: stage === 4 ? 15 : 11,
      gates: 2,
    });
    await expect(page.locator('#plan')).toHaveValue(stage === 4 ? 'path-a' : 'S2023AM');
    const map = page.locator('#map');
    await map.click({ position: frame.target! });
    const info = page.locator('.sheet-inspector');
    await expect(info).toContainText('Vehicle #' + frame.target!.id + ' ·');
    await expect(info).toContainText('Stop timer ' + frame.st.toFixed(2) + ' s');
    await expect(info).toContainText('Total wait ' + frame.w.toFixed(2) + ' s');
    await map.press('Escape');
    await expect(info).toBeHidden();
    await map.press('ArrowRight');
    await expect(info).toBeVisible();
    expect(forbidden).toEqual([]);
    expect(problems).toEqual({ errors: [], outside: [], failed: [] });
  });
}

test('Proposed fallback follows the stage and profile without WebGL', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.goto('/?simulation=3.1.2&view=4&stage=4&profile=2023AM&seed=48');
  await expect(page.locator('#version-fallback')).toContainText('3.1.2');
  await expect(page.locator('#site-notice')).toContainText('Proposed');
  const plan = page.locator('#plan');
  await expect(plan).toBeDisabled();
  await expect(plan.locator('option:checked')).toContainText('Proposed AM');
  await page.locator('#traffic').selectOption('p:2023PM');
  await expect(plan.locator('option:checked')).toContainText('Proposed PM');
  for (const stage of [1, 4]) {
    await page.locator('#stage-' + stage).click();
    await expect
      .poll(() =>
        page.evaluate(() => (globalThis.sweetwater!.app as unknown as { sheet: SurveySheet }).sheet.snapshot().signals),
      )
      .toBe(stage === 4 ? 15 : 11);
    expect(await plan.isDisabled()).toBe(stage === 4);
  }
  expect(problems).toEqual({ errors: [], outside: [], failed: [] });
});
