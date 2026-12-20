import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watch } from './support.ts';
const clean = { errors: [], outside: [], failed: [] };

test('study links all seven sections and keeps versioned downloads separate', async ({ page, baseURL, request }) => {
  const problems = await watch(page, baseURL!);
  await page.goto('/study');
  await expect(page.locator('.notice').first()).toContainText('not field data');
  await expect(page.locator('#contents a')).toHaveCount(7);
  await expect(page.locator('.marks .tag')).toHaveCount(9);
  for (const route of ['/study/site', '/study/demand', '/study/proposal', '/data']) {
    const response = await request.get(route);
    expect(response.ok()).toBe(true);
    expect(await response.text()).toContain('class="doc');
  }
  for (const peak of ['2023AM', '2023PM'])
    await expect(page.locator('#sensitivity + p + pre')).toContainText(
      `node scripts/site/peak-audit.ts 3.1.8 ${peak} 20261212 71 815 2137 4099 90210 31337 5150 777 123457`,
    );
  await expect(page.locator('.versions a')).toHaveCount(7);
  await expect(page.locator('.versions a').last()).toHaveAttribute('href', '/?simulation=3.1.8');
  const links = await page
    .locator('#data [download]')
    .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')!));
  expect(new Set(links).size).toBe(38);
  for (const version of ['3.1.5', '3.1.7', '3.1.8']) {
    const names = ['path-a.json', 'path-a.csv'];
    if (version !== '3.1.5') names.push('t3.json', 't3.csv', 'peak-audit.csv');
    for (const name of names) expect(links).toContain(`/downloads/${version}/${name}`);
  }
  for (const path of links) {
    const response = await request.get(path);
    expect(response.ok()).toBeTruthy();
    const [, version, file] = path.match(/^\/downloads\/([123]\.\d+\.\d+)\/(.+)$/) ?? [];
    if (!version) continue;
    if (file.endsWith('.csv')) {
      expect((await response.text()).split(/\r?\n/)[0]).toContain(',');
      continue;
    }
    const dataset = await response.json();
    expect(dataset.provenance.simulationVersion).toBe(version);
    if (file === 't3.json') {
      const source = `study/results/corrected/${version}/t3.jsonl`;
      const rows = readFileSync(source, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));
      expect(dataset.rows).toEqual(rows);
      expect(dataset.provenance.command).toBe(`node scripts/site/hold-audit.ts ${version} 0 6`);
    }
  }
  expect(problems).toEqual(clean);
});

test('findings expose the pole conflict and reveal filtered issue permalinks', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.goto('/study/findings#ki-21');
  for (const detail of [
    '89.80 seconds',
    '88.65',
    'zero protected-arrow overlap',
    '81.50 to 58.27',
    '23.23 ± 24.68',
    '62.02 to 43.61',
    '18.41 ± 12.68',
    '21 eastbound',
    '50.9 seconds',
  ])
    await expect(page.locator('#wait-sensitivity')).toContainText(detail);
  await expect(page.locator('#wait-sensitivity a')).toHaveAttribute('href', '/data#sensitivity');
  await expect(page.locator('#train-recovery')).toContainText('391.9 s');
  await expect(page.locator('#train-recovery tbody tr')).toHaveCount(6);
  await expect(page.locator('body')).not.toContainText('Path A');
  await expect(page.locator('#ki-21')).toHaveAttribute('open', '');
  await expect(page.locator('#s5-1 table')).toHaveCount(3);
  await expect(page.locator('#s5-1 table').first().locator('tbody tr')).toHaveCount(4);
  await expect(page.locator('#s5-2 figure')).toHaveCount(2);
  await expect(page.locator('#s5-2 figure').last()).toContainText('1.83 m');
  await expect(page.locator('#s5-2 table')).toContainText('−0.92');
  await expect(page.locator('#s5-3')).toContainText('#846');
  const register = readFileSync(new URL('../../docs/engineering/known-issues.md', import.meta.url), 'utf8');
  const ids = Array.from(register.matchAll(/^## (KI-\d+):/gm), (match) => match[1].toLowerCase());
  expect(await page.locator('#s5-5 details').evaluateAll((items) => items.map((item) => item.id))).toEqual(ids);
  await page.getByRole('button', { name: 'Engineering failure' }).click();
  await page.getByRole('searchbox').fill('KI-21');
  await expect(page.locator('details:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Corrected' }).click();
  await expect(page.locator('#ki-21')).toBeHidden();
  await page.goto('/study/findings#ki-83');
  await expect(page.locator('#ki-83')).toHaveAttribute('open', '');
  expect(problems).toEqual(clean);
});

test('workspace restores the scenario, switches stages, inspects a vehicle and calls T3', async ({ page, baseURL }) => {
  const problems = await watch(page, baseURL!);
  await page.setViewportSize({ width: 1380, height: 900 });
  await page.goto(
    '/simulation?stage=3&view=2d&profile=2023PM&plan=S2023PM&seed=48&t=90&speed=4&pause=1&abreast=1&block=1&fault=1&preemptPermissive=1',
  );
  await expect(page.locator('#scenario')).toContainText('Stage 3');
  await page.locator('[data-stage="4"]').click();
  await page.locator('[data-vehicle="0"]').click();
  await page.locator('.map canvas').press('ArrowRight');
  await expect(page.locator('.inspector')).toContainText('Stopped for');
  await expect(page.locator('.inspector')).toContainText('Total wait');
  await page.locator('#train').selectOption('T3');
  await page.locator('#send').click();
  await expect(page.locator('#message')).toContainText('T3');
  await page.locator('[data-category="2"]').click();
  await expect(page.locator('#events')).toContainText('93 reported cars');
  const link = await page.locator('#url').inputValue();
  await page.goto(link);
  for (const id of ['block', 'fault', 'abreast', 'preemptPermissive'])
    await expect(page.locator('#' + id)).toBeChecked();
  await expect(page.locator('#profile')).toHaveValue('2023PM');
  await expect(page.locator('#plan')).toHaveValue('pathPM');
  await expect(page.locator('#plan')).toBeDisabled();
  expect(new URL(link).searchParams.get('simulation')).toBe('3.1.8');
  await expect(page.locator('#seed')).toHaveValue('48');
  await expect(page.locator('#message')).toContainText('T3');
  await expect(page.locator('[data-stage="4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-speed="4"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#pause')).toHaveText('Resume');
  expect(problems).toEqual(clean);
});

test('mobile starts with a folded setup and can return from View 4 to the survey', async ({ page, baseURL }) => {
  test.setTimeout(180000);
  const problems = await watch(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/simulation?t=0&pause=1');
  await expect(page.locator('#profile')).toBeHidden();
  await expect(page.locator('.map canvas')).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  await page.locator('[data-view="4"]').click();
  await expect(page.locator('#world canvas')).toBeAttached({ timeout: 90000 });
  await page.locator('[data-view="2d"]').click();
  await expect(page.locator('#world')).toBeHidden();
  await expect(page.locator('.map canvas')).toBeVisible();
  expect(problems).toEqual(clean);
});

test('five-minute morning snapshot agrees with the campaign and accounts for every approach', async ({ page }) => {
  await page.goto('/simulation?stage=1&profile=2023AM&seed=20261212&t=300&pause=1');
  await expect(page.locator('#clock')).toHaveText('5:00', { timeout: 60000 });
  await expect(page.locator('#counts b')).toHaveText([
    '20',
    '0',
    '0',
    '1',
    '10',
    '6',
    '1',
    '2',
    '54.0 s',
    '84.3 s',
    '0',
  ]);
});

test('None suppresses automatic arrivals and still allows manual vehicles', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/simulation?profile=none&t=60&pause=1');
  await expect(page.locator('#clock')).toHaveText('1:00');
  await expect(page.locator('#active-count')).toHaveText('Vehicles in model · 0.');
  await page.locator('[data-vehicle="0"]').click();
  await expect(page.locator('#active-count')).toHaveText('Vehicles in model · 1.');
  await page.locator('#restart').click();
  await expect(page.locator('#active-count')).toHaveText('Vehicles in model · 0.');
});

test('mobile readers can see all T3 results without scripts or horizontal scrolling', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.goto('/study/findings');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const recovery = page.locator('#train-recovery .scrolltable');
    await expect(recovery).toContainText('944.4');
    expect(await recovery.evaluate((table) => table.scrollWidth <= table.clientWidth)).toBe(true);
  } finally {
    await page.close();
  }
});
