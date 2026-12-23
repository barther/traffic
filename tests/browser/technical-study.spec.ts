import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watch } from './support.ts';
const clean = { errors: [], outside: [], failed: [] };
/** The issues of docs/engineering/known-issues.md, which the findings page lists in full. */
const ISSUES = Array.from(
  readFileSync(new URL('../../docs/engineering/known-issues.md', import.meta.url), 'utf8').matchAll(/^## (KI-\d+):/gm),
  (match) => match[1].toLowerCase(),
);

test('the engineering brief consolidates the five sections and directs reviewers to current tools', async ({
  page,
  baseURL,
  request,
}) => {
  const problems = await watch(page, baseURL!);
  await page.goto('/study');
  await expect(page.locator('.notice').first()).toContainText('not field data');
  await expect(page.locator('#summary .notice')).toContainText('overstates the time saved');
  await expect(page.locator('#context a')).toHaveText(['Brief', 'Findings', 'Workspace', 'Data']);
  await expect(page.locator('#context [aria-current="page"]')).toHaveAttribute('href', '/study');
  await expect(page.locator('#context a').last()).toHaveAttribute('href', '/data');
  const ids = ['summary', 'site', 'demand', 'proposal', 'open-questions'];
  await expect(page.locator('#contents a')).toHaveCount(ids.length);
  for (const id of ids) {
    await expect(page.locator(`#contents a[href="#${id}"]`)).toHaveCount(1);
    await expect(page.locator('section#' + id)).toBeVisible();
  }
  await expect(page.locator('.marks .tag')).toHaveCount(9);
  await expect(page.locator('#data, [download], a[href^="/?simulation="]')).toHaveCount(0);
  await expect(page.locator('#proposal')).toContainText('35 m');
  await expect(page.locator('#proposal')).toContainText('3 s');
  for (const path of ['/simulation', '/demo', '/study/findings', '/data'])
    await expect(page.locator(`.workflows a[href="${path}"]`)).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.menu').click();
  await expect(page.locator('#study-menu a[href="/petition"]')).toBeVisible();
  await expect(page.locator('#context a')).toHaveCount(4);
  for (const section of ['site', 'demand', 'proposal']) {
    for (const suffix of ['', '/']) {
      const response = await request.get('/study/' + section + suffix, { maxRedirects: 0 });
      expect(response.status()).toBe(301);
      expect(response.headers().location).toBe('/study#' + section);
    }
    await page.goto('/study/' + section);
    await expect(page).toHaveURL('/study#' + section);
  }
  expect(problems).toEqual(clean);
});

test('data preserves all downloads, reproduction commands and simulator builds', async ({ page, baseURL, request }) => {
  const problems = await watch(page, baseURL!);
  await page.goto('/data');
  await expect(page.locator('#context [aria-current="page"]')).toHaveAttribute('href', '/data');
  await expect(page.locator('#data > details.archive')).not.toHaveAttribute('open', '');
  await expect(page.locator('#data .archive [download]')).toHaveCount(32);
  await expect(page.locator('#data a[download][href^="/downloads/3.1.8/"]')).toHaveCount(5);
  for (const peak of ['2023AM', '2023PM'])
    await expect(page.locator('#sensitivity + p + pre')).toContainText(
      `node scripts/site/peak-audit.ts 3.1.8 ${peak} 20261212 71 815 2137 4099 90210 31337 5150 777 123457`,
    );
  await expect(page.locator('#sensitivity + p + pre')).toContainText('node scripts/site/standstill.ts 3.1.8 1 2023AM');
  await expect(page.locator('.versions a')).toHaveCount(7);
  for (const version of ['1.0.0', '2.0.0', '3.0.0', '3.0.1', '3.1.5', '3.1.7', '3.1.8'])
    await expect(page.locator(`.versions a[href="/?simulation=${version}"]`)).toHaveCount(1);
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
  await page.goto('/study/findings');
  await expect(page.locator('#context [aria-current="page"]')).toHaveAttribute('href', '/study/findings');
  await expect(page.locator('#s5-1 > p').first()).toContainText('Simulation 3.1.8');
  await expect(page.locator('#time-saved')).toBeVisible();
  await expect(page.locator('.filters button[aria-pressed=true]')).toHaveText('Open');
  await expect(page.locator('.filters output')).toContainText(`of ${ISSUES.length}`);
  await expect(page.locator('#s5-5 details:visible')).toHaveCount(
    await page.locator('#s5-5 details[data-labels*="Open"]').count(),
  );
  await expect(page.locator('#ki-83')).toBeHidden();
  // Corrected in 3.1.9 only: still open in the 3.1.8 results the page shows.
  await expect(page.locator('#ki-101')).toBeVisible();
  await expect(page.locator('#ki-101')).toHaveAttribute('data-labels', 'Engineering assumption|Corrected|Open');
  await expect(page.locator('details.archive')).toHaveCount(4);
  await expect(page.locator('details.archive[open]')).toHaveCount(0);
  for (const [index, count] of [2, 1, 1, 1].entries())
    await expect(page.locator(`#s5-${index + 1} details.archive table`)).toHaveCount(count);
  await expect(page.locator('#s5-1 table:visible')).toHaveCount(1);
  await expect(page.locator('#train-recovery')).toBeVisible();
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
  expect(await page.locator('#s5-5 details').evaluateAll((items) => items.map((item) => item.id))).toEqual(ISSUES);
  await page.getByRole('button', { name: 'Engineering failure' }).click();
  await page.getByRole('searchbox').fill('KI-21');
  await expect(page.locator('#s5-5 details:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Corrected' }).click();
  await expect(page.locator('#ki-21')).toBeHidden();
  await page.goto('/study/findings#ki-83');
  await expect(page.locator('#ki-83')).toHaveAttribute('open', '');
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.locator('.filters [aria-pressed=true]')).toHaveText(`All ${ISSUES.length}`);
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
  await expect(page.locator('#checks b')).toHaveText(['0', 'n/a', '0', '0.0 s', '0']);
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

test('presets reset live counters after warming up, including the T3 and fault cases', async ({ page, baseURL }) => {
  test.setTimeout(240000);
  const problems = await watch(page, baseURL!);
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.goto('/simulation?pause=1&t=0&block=1&seed=71');
  await expect(page.locator('#context [aria-current="page"]')).toHaveAttribute('href', '/simulation');
  await expect(page.locator('#context a')).toHaveText(['Brief', 'Findings', 'Workspace', 'Data']);
  await expect(page.locator('header a[href="/"]')).toHaveText('The campaign');
  await expect(page.locator('header strong')).toContainText('Simulation 3.1.8 · Live run');
  await expect(page.locator('#checks b')).toHaveCount(5);
  for (const [preset, stage, profile, plan] of [
    ['train', '4', '2023PM', 'pathPM'],
    ['existing', '1', '2023AM', 'placeholder'],
    ['fault', '4', '2023AM', 'pathAM'],
    ['am', '4', '2023AM', 'pathAM'],
  ]) {
    await page.locator(`[data-preset="${preset}"]`).click();
    await expect(page.locator('#checks b')).toHaveText(['0', stage === '4' ? '0' : 'n/a', '0', '0.0 s', '0'], {
      timeout: 60000,
    });
    await expect(page.locator('#clock')).toHaveText('5:00');
    await expect(page.locator('#counts b')).toHaveCount(11);
    await expect(page.locator('#scenario')).toContainText('Stage ' + stage);
    await expect(page.locator('#profile')).toHaveValue(profile);
    await expect(page.locator('#plan')).toHaveValue(plan);
    await expect(page.locator('#block')).not.toBeChecked();
    await expect(page.locator('#fault')).toBeChecked({ checked: preset === 'fault' });
    if (preset === 'train') await expect(page.locator('#message')).toContainText('T3');
    else await expect(page.locator('#message')).toBeEmpty();
    const query = new URL(await page.locator('#url').inputValue()).searchParams;
    expect(query.get('dispatch')).toBe(preset === 'train' ? 'selected' : 'none');
  }
  await page.locator('[data-speed="12"]').click();
  await page.locator('#pause').click();
  await expect(page.locator('#checks b').last()).not.toHaveText('0', { timeout: 60000 });
  expect(problems).toEqual(clean);
});

test('archives, issue links and all downloads are available without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    for (const route of ['/study', '/study/findings', '/data']) {
      await page.goto(route);
      await expect(page.locator('#context [aria-current="page"]')).toBeVisible();
      if (route === '/study/findings') await expect(page.locator('#s5-5 details:visible')).toHaveCount(ISSUES.length);
      for (const archive of await page.locator('details.archive').all()) {
        await archive.locator('summary').click();
        await expect(archive).toHaveAttribute('open', '');
      }
      if (route === '/data') await expect(page.locator('#data [download]:visible')).toHaveCount(38);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    }
  } finally {
    await page.close();
  }
});
