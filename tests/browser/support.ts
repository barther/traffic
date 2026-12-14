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

export interface KvLayout {
  /** The list's computed `grid-template-columns`. */
  columns: string;
  /** Labels of more than one word. */
  multiWord: number;
  /** How many of those wrap one word per line (as many line boxes as words). */
  oneWordPerLine: number;
}

/**
 * The layout of the "Performance in this run" list (KI-23), measured from where each label's words land rather than
 * from the column width, which depends on the browser build's text metrics (0 px locally, under 5 px on the CI
 * runner's Chromium) while the defect, labels wrapped one word per line, is the same.
 */
export const kvLayout = (page: Page): Promise<KvLayout> =>
  page.locator('#kv').evaluate((kv) => {
    let multiWord = 0;
    let oneWordPerLine = 0;
    for (const dt of kv.querySelectorAll('dt')) {
      const tops = new Set<number>();
      let words = 0;
      const walk = document.createTreeWalker(dt, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode())
        for (const m of (n.textContent ?? '').matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          tops.add(Math.round(r.getClientRects()[0]!.top));
          words++;
        }
      if (words < 2) continue;
      multiWord++;
      if (tops.size === words) oneWordPerLine++;
    }
    return { columns: getComputedStyle(kv).gridTemplateColumns, multiWord, oneWordPerLine };
  });
