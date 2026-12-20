import { expect, test, type Page } from '@playwright/test';
import { watch } from './support.ts';

const clean = { errors: [], outside: [], failed: [] };
const mobile = { width: 390, height: 844 };
const desktop = { width: 1366, height: 856 };
const ready = { timeout: 60000 };

test('reduced motion keeps the poster until the chapter four handoff', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(desktop);
  await page.goto('/');
  await expect(page.locator('.launch')).toBeVisible();
  await page.locator('[data-action=take]').click();
  await expect(page.locator('.rail')).toBeHidden();
  await expect(page.locator('.stage .map.ready')).toBeVisible(ready);
  await expect(page.locator('#console-caption')).toContainText('Today (existing)');
  await page.locator('.console [data-layout="4"]').click();
  await expect(page.locator('.console [data-layout="4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#console-caption')).toContainText('Proposed · protected left turns');
  await page.locator('[data-action=back]').click();
  await expect(page.locator('.rail [aria-current=step]')).toHaveText('04');
  await expect(page.locator('#plan button')).toHaveCount(7);
  await page.locator('#plan [data-point="2"]').click();
  await expect(page.locator('[data-point="2"][aria-pressed=true]')).toHaveCount(2);
  await expect(page.locator('#still-open a[href="/study/findings#ki-43"]')).toHaveText('block the crossing');
  await expect(page.locator('#still-open')).toContainText('under 90 seconds');
  await expect(page.locator('#still-open')).toContainText('58.27 seconds');
  await expect(page.locator('#still-open')).not.toContainText(/KI-\d+/);
  expect(problems).toEqual(clean);
});

test('mobile campaign requires an explicit launch', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.setViewportSize(mobile);
  await page.goto('/');
  await expect(page.locator('.launch')).toBeVisible();
  await expect(page.locator('.scene canvas')).toHaveCount(0);
  expect(
    await page.evaluate(() => performance.getEntriesByType('resource').some((e) => /\/three-|\.glb/.test(e.name))),
  ).toBe(false);
  await page.locator('.menu').click();
  await expect(page.locator('#context')).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(mobile.width);
  expect(problems).toEqual(clean);
});

async function pauseDemo(page: Page) {
  await page.locator('.toolbar [data-action=pause]').click();
  await expect(page.locator('output')).toHaveText(/^5:/, ready);
  await expect(page.locator('[data-stat="4-0"]')).toHaveText(/^\d+$/);
}

test('desktop comparison inspects a stopped vehicle and dispatches T3', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.setViewportSize(desktop);
  await page.goto('/demo');
  await page.locator('.campaign[data-loaded]').waitFor();
  await pauseDemo(page);
  await expect(page.locator('#plan-name')).toHaveText('plan Proposed · 62/30/12/18/16');
  // At 5:00 under 3.1.8 (with KI-82), the longest uninterrupted stop is 54 s.
  await expect(page.locator('[data-stat="1-1"]')).toHaveText('0:54');
  await expect(page.locator('.maps canvas:visible')).toHaveCount(2);
  const canvas = page.locator('[data-map=Today] canvas');
  // Find a solid yellow vehicle interior, skipping narrow crossing stripes.
  const position = await canvas.evaluate((c: HTMLCanvasElement) => {
    const { width: w, height: h } = c;
    const data = c.getContext('2d')!.getImageData(0, 0, w, h).data;
    const yellow = (i: number) => data[i * 4] === 226 && data[i * 4 + 1] === 185 && data[i * 4 + 2] === 59;
    for (let i = 3 * w; i < w * (h - 3); i++) {
      if (yellow(i) && yellow(i - 3) && yellow(i + 3) && yellow(i - w * 3) && yellow(i + w * 3))
        return { x: ((i % w) * c.clientWidth) / w, y: (Math.floor(i / w) * c.clientHeight) / h };
    }
    throw Error('No stopped vehicle in the morning queue');
  });
  await canvas.click({ position });
  const inspector = page.locator('.inspector:visible');
  await expect(inspector).toContainText('Stopped for');
  await expect(inspector).toContainText('Total wait');
  await page.locator('[data-action=train]').click();
  await expect(page.locator('.status')).toContainText('T3');
  await expect(page.locator('.published')).toContainText('3.1.8');
  expect(problems).toEqual(clean);
});

test('mobile switches layouts on the same paused evening clock', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.setViewportSize(mobile);
  await page.goto('/demo');
  await page.locator('.campaign[data-loaded]').waitFor();
  await page.locator('[data-profile="2023PM"]').click();
  await pauseDemo(page);
  await expect(page.locator('#plan-name')).toHaveText('plan Proposed · 72/24/9/17/16');
  await expect(page.locator('#proposal-workspace')).toHaveAttribute(
    'href',
    '/simulation?stage=4&profile=2023PM&plan=pathPM',
  );
  const time = await page.locator('output').innerText();
  await page.locator('[data-layout="4"]').click();
  await expect(page.locator('[data-map=Today]')).toBeHidden();
  await expect(page.locator('[data-map=Proposed]')).toBeVisible();
  await expect(page.locator('output')).toHaveText(time);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(mobile.width);
  await page.locator('#proposal-workspace').click();
  await expect(page.locator('#plan')).toHaveValue('pathPM');
  await expect(page.locator('#profile')).toHaveValue('2023PM');
  expect(problems).toEqual(clean);
});

test('no WebGL starts a live survey sheet automatically', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, canvas, args) {
        return args[0] === 'webgl2' ? null : Reflect.apply(target, canvas, args);
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('.stage .map.ready')).toBeVisible(ready);
  await expect(page.locator('.status')).toContainText('3D is not available');
  await expect(page.locator('[data-action=driver]')).toBeDisabled();
  expect(problems).toEqual(clean);
});
