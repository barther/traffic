// Vitest runs the unit, integration, regression, safety and validation suites in Node, and the acceptance suite of
// the geographic simulation (tests/site: sustained runs on the reconstructed site, started with `npm run test:site`
// and not part of `npm test`). Browser tests are Playwright (playwright.config.ts). Regression and study-scale tests
// are slow; each sets its own timeout.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/{unit,integration,regression,safety,validation,site}/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
    pool: 'forks',
  },
});
