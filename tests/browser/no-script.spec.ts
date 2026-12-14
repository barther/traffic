// The page's engineering content (the study findings, the results table and the model's assumptions) is static HTML
// in the built page, as it was in the legacy page, so it can be read with JavaScript off or if the script fails to
// load. Only the simulator needs scripts. The build writes the content in place of the <template> mount points
// (vite.config.ts, studyContent).
import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false });

test('the study findings, results table and assumptions are in the page without JavaScript', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.locator('template#study-findings, template#study-assumptions')).toHaveCount(0);
  // 16 panels, as in the legacy page without scripts: 6 in the simulator markup and 10 in the study findings.
  await expect(page.locator('.panel')).toHaveCount(16);
  await expect(page.getByRole('heading', { name: 'What the GDOT concept report changed' })).toBeVisible();
  await expect(page.locator('#csv')).toBeAttached();
  expect((await page.locator('#csv').inputValue()).length).toBeGreaterThan(100);
  await expect(page.locator('.wrap > .assume')).toContainText('What this model assumes.');
});
