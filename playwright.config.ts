// Browser smoke tests against the production build served by Vite's preview server (or BASE_URL when set, for
// example `wrangler dev` on port 8787). Uses the preinstalled Chromium; never downloads browsers.
//
// PW_SKIP_SCENE=1 leaves out the long checks of the 3.x scene (the crossing at three playback speeds, the signal
// equipment by stage, every vehicle model), which step software-rendered frames for many minutes each; CI sets it,
// and `npm run test:browser:scene` runs them on their own.
//
// PW_WEBKIT=1 adds the default page's spec in WebKit, as desktop Safari and as an iPhone, for a machine that has
// Playwright's WebKit build (`npx playwright install webkit`, and on Linux `npx playwright install-deps webkit`).
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:4173';

/** The long checks of the 3.x scene, run on their own (npm run test:browser:scene), not in CI. */
export const SCENE_SPECS = /site-(crossing|signals|vehicles)\.spec\.ts$/;

export default defineConfig({
  testDir: 'tests/browser',
  testIgnore: process.env.PW_SKIP_SCENE ? SCENE_SPECS : undefined,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    viewport: { width: 1400, height: 1000 },
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Project options override the shared viewport. Keep local and WebKit profiles intact.
        ...(process.env.CI ? { viewport: { width: 800, height: 600 } } : {}),
      },
    },
    ...(process.env.PW_WEBKIT
      ? [
          { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /default-page\.spec\.ts/ },
          { name: 'mobile-safari', use: { ...devices['iPhone 15'] }, testMatch: /default-page\.spec\.ts/ },
        ]
      : []),
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
