// Vitest runs the unit, integration, regression, safety and validation suites in Node. Browser tests are Playwright
// (playwright.config.ts). Regression and study-scale tests are slow; each sets its own timeout.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration,regression,safety,validation}/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
    pool: 'forks',
  },
});
