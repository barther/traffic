import { expect, test } from '@playwright/test';
import { watch } from './support.ts';

const clean = { errors: [], outside: [], failed: [] };

test('closed petition offers no form or invented number and links to the project', async ({ page, baseURL }) => {
  const issues = await watch(page, baseURL!);
  await page.route('**/api/petition/count', (route) => route.fulfill({ json: { verified: null } }));
  await page.goto('/petition');
  await expect(page.locator('[data-count]')).toContainText('hasn’t opened');
  await expect(page.locator('form')).toBeHidden();
  await expect(page.locator('footer a')).toHaveAttribute('href', 'https://github.com/barther/traffic');
  expect(issues).toEqual(clean);
});

test('petition links across the campaign and study follow availability even without a count badge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let verified: number | null = null;
  await page.route('**/api/petition/count', (route) => route.fulfill({ json: { verified } }));
  for (const path of ['/demo', '/study', '/study/findings']) {
    for (verified of [null, 0]) {
      const response = page.waitForResponse('**/api/petition/count');
      await page.goto(path);
      await response;
      const links = page.locator('.mast a[href="/petition"]');
      const label = verified === null ? 'Read the petition' : 'Sign the petition';
      await expect(links).toHaveText([label, label]);
    }
  }
});

test('mobile signer corrects an address and must explicitly verify before sharing', async ({ page, baseURL }) => {
  const issues = await watch(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  const token = 'a'.repeat(64);
  let posted = 0;
  let confirmed = 0;
  await page.route('**/api/petition/count', (route) => route.fulfill({ json: { verified: confirmed } }));
  await page.route('**/api/petition/sign', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      zip: '30122',
      email: posted === 0 ? 'before@example.org' : 'after@example.org',
      updates: false,
      consent: true,
    });
    posted++;
    return route.fulfill({ status: 202, json: { status: 'pending', expiresHours: 48 } });
  });
  await page.route('**/api/petition/confirm', (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ token });
    confirmed++;
    return route.fulfill({ json: { status: 'verified', signatureNumber: confirmed } });
  });
  await page.goto('/petition');
  await expect(page.locator('[data-count]')).toContainText('0 verified signatures');
  await page.locator('form button').click();
  await expect(page.locator('[aria-invalid]')).toHaveCount(5);
  await page.getByLabel('First name').fill('Test');
  await page.getByLabel('Last name').fill('Signer');
  await page.getByRole('textbox', { name: /^ZIP code/ }).fill('30122');
  await page.getByLabel('Email address').fill('before@example.org');
  await page.getByLabel('I am signing').check();
  await page.locator('form button').click();
  await expect(page.getByText('Not counted yet')).toBeVisible();
  await expect(page.locator('#again')).toBeDisabled();
  await page.getByText('Fix my address').click();
  await page.getByLabel('Email address').fill('after@example.org');
  await page.locator('form button').click();
  await expect(page.locator('#address')).toHaveText('after@example.org');
  expect(posted).toBe(2);
  await page.goto('about:blank');
  await page.goto('/petition#confirm=' + token);
  await expect(page.locator('#confirm')).toBeVisible();
  expect(confirmed).toBe(0);
  expect(page.url()).not.toContain(token);
  await page.locator('#confirm').click();
  await expect(page.locator('#number')).toHaveText('#1');
  await expect(page.locator('[data-count]')).toContainText('1 verified signature');
  expect(confirmed).toBe(1);
  for (const channel of ['#sms', '#email']) {
    const href = decodeURIComponent((await page.locator(channel).getAttribute('href'))!);
    expect(href).toContain(baseURL + '/petition');
    expect(href).not.toContain(token);
  }
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  await page.goto('/');
  await expect(page.locator('#petition [data-count]')).toContainText('1 verified signature');
  expect(issues).toEqual(clean);
});
