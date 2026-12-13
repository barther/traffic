// Helpers shared by the browser tests.
import type { Page } from '@playwright/test';

export interface Problems {
  errors: string[];
  outside: string[];
  failed: string[];
}

/** Records console errors, uncaught exceptions, CSP violations, failed requests and requests to other origins. */
export async function watch(page: Page, baseURL: string): Promise<Problems> {
  const origin = new URL(baseURL).origin;
  const p: Problems = { errors: [], outside: [], failed: [] };
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`),
    );
  });
  page.on('console', (m) => {
    if (m.type() === 'error') p.errors.push(m.text());
  });
  page.on('pageerror', (e) => p.errors.push(`uncaught: ${e.message}`));
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) p.outside.push(u);
  });
  page.on('requestfailed', (r) => p.failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  return p;
}

export const simTime = (page: Page): Promise<number> => page.evaluate(() => globalThis.sweetwater?.sim.S.t ?? -1);
