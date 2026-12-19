// The Cloudflare Worker's API, run in Node against a stand-in for the static-assets binding. `npx wrangler dev`
// exercises the same code in the real Workers runtime (see docs/architecture/cloudflare.md).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import worker, { isApiPath } from '../../worker/index.ts';
import { SECURITY_HEADERS, etagOf, forgetMemoizedBodies, ifNoneMatch, json } from '../../worker/middleware/headers.ts';
import { DATASETS, INDEX } from '../../worker/data/published.ts';
import {
  CALCULATION_NOTICE,
  INDEX_NOTICE,
  PROFILES_NOTICE,
  RESULTS_NOTICE,
  SUMMARY_ZONE_NOTICE,
  ZONE_FIELDS_NOTICE,
  datasetNotice,
  producedBy,
} from '../../worker/routes/study.ts';
import { PAGE_SIMULATION_VERSION, SIMULATION_VERSION } from '../../src/simulation/version.ts';
import type { Env } from '../../worker/types.ts';
import sources from '../../data/reference/sources.json' with { type: 'json' };
import { ROOT } from '../support/legacy.ts';

const BUILD = {
  app: 'test',
  appVersion: '9.9.9',
  simulationVersion: SIMULATION_VERSION,
  pageSimulationVersion: PAGE_SIMULATION_VERSION,
  legacyCoreSha256: 'x',
  buildTimestamp: '2026-12-13T00:00:00.000Z',
  gitCommit: 'abc123',
  gitDirty: false,
};
const assetRequests: string[] = [];
const env: Env = {
  ENVIRONMENT: 'test',
  ASSETS: {
    async fetch(req: Request) {
      const p = new URL(req.url).pathname;
      assetRequests.push(p);
      if (p === '/build-info.json')
        return new Response(JSON.stringify(BUILD), { headers: { 'Content-Type': 'application/json' } });
      if (p === '/') return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
      return new Response('not found', { status: 404 });
    },
  },
};
const get = (path: string, init?: RequestInit): Promise<Response> =>
  worker.fetch(new Request(`http://localhost${path}`, init), env);
const body = async (r: Response): Promise<Record<string, unknown>> => (await r.json()) as Record<string, unknown>;

describe('API', () => {
  it('GET /api/health', async () => {
    const r = await get('/api/health');
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toMatch(/^application\/json/);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(r.headers.get(k)).toBe(v);
    expect(await body(r)).toMatchObject({ status: 'ok', environment: 'test' });
  });

  it('GET /api/version reports build and simulation versions, with an ETag', async () => {
    const r = await get('/api/version');
    expect(await body(r)).toMatchObject({
      appVersion: '9.9.9',
      simulationVersion: SIMULATION_VERSION,
      pageSimulationVersion: PAGE_SIMULATION_VERSION,
      buildSimulationVersion: SIMULATION_VERSION,
      buildPageSimulationVersion: PAGE_SIMULATION_VERSION,
      gitCommit: 'abc123',
      gitDirty: false,
      buildTimestamp: BUILD.buildTimestamp,
    });
    expect(r.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    const etag = r.headers.get('ETag');
    expect(etag).toMatch(/^W\/"[0-9a-f]{16}"$/);
    expect((await get('/api/version', { headers: { 'If-None-Match': etag! } })).status).toBe(304);
  });

  it('GET /api/version without build-info.json: build fields null, the failure logged, the body released', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      let cancelled = false;
      const missing: Env = {
        ENVIRONMENT: 'test',
        ASSETS: {
          async fetch() {
            const stream = new ReadableStream({ cancel: () => void (cancelled = true) });
            return new Response(stream, { status: 404 });
          },
        },
      };
      const broken: Env = {
        ENVIRONMENT: 'test',
        ASSETS: {
          async fetch() {
            throw new Error('assets unavailable');
          },
        },
      };
      for (const e of [missing, broken]) {
        const r = await worker.fetch(new Request('http://localhost/api/version'), e);
        expect(r.status).toBe(200);
        expect(await body(r)).toMatchObject({
          app: 'sweetwater',
          appVersion: null,
          simulationVersion: SIMULATION_VERSION,
          pageSimulationVersion: PAGE_SIMULATION_VERSION,
          buildSimulationVersion: null,
          buildPageSimulationVersion: null,
          gitCommit: null,
        });
      }
      expect(cancelled).toBe(true);
      expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
        expect.stringMatching(/build-info\.json: HTTP 404/),
        expect.stringMatching(/build-info\.json: assets unavailable/),
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('GET /api/study/summary serves precomputed results with the model notice', async () => {
    const j = await body(await get('/api/study/summary'));
    // The version of the baseline it serves (the results published under 1.0.0), not the engine's default.
    expect(j.simulationVersion).toBe(DATASETS.baseline!.provenance.simulationVersion);
    expect(j.simulationVersion).toBe('1.0.0');
    expect(j.notice).toBe(`${INDEX_NOTICE} ${SUMMARY_ZONE_NOTICE}`);
    expect(String(j.notice)).toMatch(/^Simulated results from a model\b.*not field measurements/);
    expect(j.datasets).toEqual(INDEX.datasets);
  });

  it('GET /api/study/summary reports stopsInZone only where the engine counts it (stage 4), null elsewhere', async () => {
    // The engine counts zone stops only under the unified signal (src/simulation/vehicles.ts), so the 0 in the
    // published stage 1 to 3 rows is not a count and must not be presented as one.
    const j = await body(await get('/api/study/summary'));
    expect(String(j.notice)).toMatch(
      /stopsInZone is null for .*stages 1 to 3.*only under the unified signal \(stage 4\)/,
    );
    const rows = j.baseline as { stage: number; profile: string; plan: string; stopsInZone: number | null }[];
    const published = DATASETS.baseline.rows as { stage: number; zoneStops: number }[];
    expect(rows).toHaveLength(published.length);
    const unified = rows.filter((r) => r.stage === 4);
    const other = rows.filter((r) => r.stage !== 4);
    expect(unified.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    rows.forEach((r, i) =>
      expect(r.stopsInZone, `${r.profile} ${r.plan}`).toBe(r.stage === 4 ? published[i].zoneStops : null),
    );
    expect(unified.some((r) => (r.stopsInZone ?? 0) > 0)).toBe(true);
  });

  it('GET /api/study/profiles lists every documented design hour', async () => {
    const j = await body(await get('/api/study/profiles'));
    const ids = (j.profiles as { id: string }[]).map((p) => p.id);
    expect(ids).toEqual([
      '2023AM',
      '2023PM',
      '2031AM',
      '2031PM',
      '2033AM',
      '2033PM',
      '2051AM',
      '2051PM',
      '2053AM',
      '2053PM',
    ]);
  });

  it('GET /api/study/profiles labels the volumes and the best plans with their own basis and sources', async () => {
    const j = await body(await get('/api/study/profiles'));
    expect(j.notice).toBe(PROFILES_NOTICE);
    expect(String(j.notice)).toMatch(/not field measurements/);
    expect(j).not.toHaveProperty('source');
    const ids = (s: unknown): string[] => (s as { id: string }[]).map((x) => x.id);
    expect(ids(j.volumesSources)).toEqual(['gdot-concept-report']);
    expect(j.volumesSources).toEqual([{ id: 'gdot-concept-report', ...sources.sources['gdot-concept-report'] }]);
    expect(j.bestPlansBasis).toBe('model-output');
    expect(ids(j.bestPlansSources)).toEqual(['legacy-timing-search']);
    expect(j.bestPlansSources).toEqual([{ id: 'legacy-timing-search', ...sources.sources['legacy-timing-search'] }]);
    expect((j.bestPlansSources as { kind: string }[]).every((x) => x.kind === 'model-output')).toBe(true);
  });

  it('GET /api/study/results lists and serves datasets with the model notice, with filters', async () => {
    expect(await body(await get('/api/study/results'))).toEqual({ notice: INDEX_NOTICE, ...INDEX });
    for (const [id, ds] of Object.entries(DATASETS)) {
      const all = await body(await get(`/api/study/results/${id}`));
      expect(all).toEqual({ notice: datasetNotice(ds), ...ds });
      expect((all.rows as unknown[]).length).toBe(ds.rows.length);
    }
    const rail = await body(await get('/api/study/results/rail?stage=4'));
    expect(rail.notice).toBe(datasetNotice(DATASETS.rail));
    expect((rail.rows as { stage: number }[]).every((r) => r.stage === 4)).toBe(true);
    const expected = (DATASETS.rail.rows as { stage: number }[]).filter((r) => r.stage === 4);
    expect(expected.length).toBeGreaterThan(0);
    expect((rail.rows as unknown[]).length).toBe(expected.length);
    expect(rail.rows).toEqual(expected);
    expect(rail.filters).toEqual({ stage: '4' });
  });

  it('a misspelt or repeated filter is a 400, not the whole dataset; an absent field matches no filter value', async () => {
    const typo = await get('/api/study/results/rail?stgae=4');
    expect(typo.status).toBe(400);
    expect((await body(typo)).error).toMatchObject({ status: 400, code: 'unknown_filter' });
    expect(
      String(((await body(await get('/api/study/results/rail?stgae=4'))).error as { message: string }).message),
    ).toMatch(/'stgae'.*Known: profile, stage/);
    const twice = await get('/api/study/results/rail?stage=4&stage=1');
    expect(twice.status).toBe(400);
    expect((await body(twice)).error).toMatchObject({ status: 400, code: 'repeated_filter' });
    // No published row has a field named after every filter; asking for the string 'undefined' or 'null' on a field a
    // row lacks must not select it.
    for (const [id, ds] of Object.entries(DATASETS))
      for (const f of ['profile', 'stage', 'plan', 'tag', 'scenario', 'variant', 'load'])
        for (const v of ['undefined', 'null', '[object Object]']) {
          const j = await body(await get(`/api/study/results/${id}?${f}=${encodeURIComponent(v)}`));
          const expected = (ds.rows as Record<string, unknown>[]).filter(
            (r) => r[f] != null && String(r[f]) === v && typeof r[f] !== 'object',
          );
          expect((j.rows as unknown[]).length, `${id} ${f}=${v}`).toBe(expected.length);
        }
  });

  it('a simulated dataset carries the simulated-results notice, with how to read zoneStops and zoneSec', async () => {
    const simulated = Object.values(DATASETS).filter((d) => producedBy(d.provenance.engine) === 'simulation');
    expect(simulated.length).toBeGreaterThan(0);
    for (const ds of simulated) {
      const notice = String((await body(await get(`/api/study/results/${ds.id}`))).notice);
      expect(notice, ds.id).toBe(`${RESULTS_NOTICE} ${ZONE_FIELDS_NOTICE}`);
      expect(notice, ds.id).toMatch(
        /zoneStops .* and zoneSec .* are counted only under the unified signal \(stage 4\)/,
      );
    }
  });

  it('the Webster dataset is labelled a calculation, not simulated results', async () => {
    expect(producedBy(DATASETS.webster.provenance.engine)).toBe('calculation');
    for (const q of ['', '?profile=2023AM']) {
      const j = await body(await get(`/api/study/results/webster${q}`));
      expect(j.notice, q).toBe(CALCULATION_NOTICE);
      expect(String(j.notice), q).toMatch(/^A calculation, not simulated results and not field measurements\b/);
      expect(String(j.notice), q).not.toMatch(/^Simulated results/);
    }
    // The index and the summary list the Webster dataset too, and name it as the exception.
    expect(INDEX_NOTICE).toMatch(/Exception: webster, whose provenance engine is not the simulation engine/);
  });

  it('the notice follows the provenance engine, not the dataset id', async () => {
    expect(datasetNotice({ ...DATASETS.webster, id: 'baseline' })).toBe(CALCULATION_NOTICE);
    expect(datasetNotice({ ...DATASETS.baseline, id: 'webster' })).toBe(`${RESULTS_NOTICE} ${ZONE_FIELDS_NOTICE}`);
    const prov = DATASETS.rail.provenance;
    const saved = prov.engine;
    try {
      prov.engine = 'Webster formula (study/analysis/stats.ts)';
      forgetMemoizedBodies(); // as a new deployment would
      expect((await body(await get('/api/study/results/rail'))).notice).toBe(
        `${CALCULATION_NOTICE} ${ZONE_FIELDS_NOTICE}`,
      );
      prov.engine = 'some other program';
      forgetMemoizedBodies();
      const notice = String((await body(await get('/api/study/results/rail'))).notice);
      expect(notice).not.toMatch(/^Simulated results|^A calculation/);
      expect(notice).toMatch(/not field measurements/);
    } finally {
      prov.engine = saved;
      forgetMemoizedBodies();
    }
    expect((await body(await get('/api/study/results/rail'))).notice).toBe(`${RESULTS_NOTICE} ${ZONE_FIELDS_NOTICE}`);
  });

  it('every /api/study response carries a top-level notice that it is model output or model input', async () => {
    const paths = [
      '/api/study/summary',
      '/api/study/profiles',
      '/api/study/results',
      ...Object.keys(DATASETS).map((id) => `/api/study/results/${id}`),
      '/api/study/results/baseline?stage=1',
    ];
    for (const p of paths) {
      const notice = String((await body(await get(p))).notice);
      expect(notice, p).toMatch(/\bmodel\b/);
      expect(notice, p).toMatch(/not field measurements/);
    }
  });

  it('HEAD returns headers without a body', async () => {
    const r = await get('/api/health', { method: 'HEAD' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('');
    const g = await get('/api/study/results/rail');
    const h = await get('/api/study/results/rail', { method: 'HEAD' });
    expect(h.status).toBe(200);
    expect(h.headers.get('ETag')).toBe(g.headers.get('ETag'));
    expect(await h.text()).toBe('');
  });

  it('/api itself is an API path: JSON 404 for GET and HEAD, JSON 405 with Allow for other methods', async () => {
    const before = assetRequests.length;
    for (const path of ['/api', '/api/']) {
      const r = await get(path);
      expect(r.status, path).toBe(404);
      expect(r.headers.get('Content-Type'), path).toMatch(/^application\/json/);
      expect(r.headers.get('Cache-Control'), path).toBe('no-store');
      expect(r.headers.get('ETag'), path).toBeNull();
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(r.headers.get(k), `${path} ${k}`).toBe(v);
      expect((await body(r)).error, path).toMatchObject({ status: 404, code: 'not_found' });
      const h = await get(path, { method: 'HEAD' });
      expect(h.status, path).toBe(404);
      expect(await h.text(), path).toBe('');
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
        const m = await get(path, { method });
        expect(m.status, `${method} ${path}`).toBe(405);
        expect(m.headers.get('Allow'), `${method} ${path}`).toBe('GET, HEAD');
        expect((await body(m)).error, `${method} ${path}`).toMatchObject({ status: 405, code: 'method_not_allowed' });
      }
    }
    expect(assetRequests.length).toBe(before);
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/api/study/summary')).toBe(true);
    for (const p of ['/', '/apix', '/api.html', '/assets/api/x.js']) expect(isApiPath(p), p).toBe(false);
  });

  it('structured errors: unknown endpoint, unknown dataset, method not allowed', async () => {
    const a = await get('/api/nope');
    expect(a.status).toBe(404);
    expect((await body(a)).error).toMatchObject({ status: 404, code: 'not_found' });
    expect(a.headers.get('Cache-Control')).toBe('no-store');
    expect(a.headers.get('ETag')).toBeNull();
    const b = await get('/api/study/results/nope');
    expect((await body(b)).error).toMatchObject({ code: 'unknown_dataset' });
    const c = await get('/api/health', { method: 'POST' });
    expect(c.status).toBe(405);
    expect(c.headers.get('Allow')).toBe('GET, HEAD');
    expect(JSON.stringify(await body(c))).not.toMatch(/at .*\.ts/);
  });

  it('names inherited from Object.prototype are unknown datasets, not members of the dataset table', async () => {
    for (const id of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf']) {
      for (const q of ['', '?stage=1']) {
        const r = await get(`/api/study/results/${id}${q}`);
        expect(r.status, id + q).toBe(404);
        expect((await body(r)).error, id + q).toMatchObject({ status: 404, code: 'unknown_dataset' });
      }
    }
  });

  it('passes everything outside /api to the static assets', async () => {
    const r = await get('/');
    expect(r.status).toBe(200);
    expect(assetRequests).toContain('/');
  });
});

describe('ETags and conditional requests', () => {
  const REVALIDATED = [
    '/api/version',
    '/api/study/summary',
    '/api/study/profiles',
    '/api/study/results',
    ...Object.keys(DATASETS).map((id) => `/api/study/results/${id}`),
    '/api/study/results/rail?stage=4',
  ];
  const etagFor = async (path: string): Promise<string> => (await get(path)).headers.get('ETag')!;

  it('every cacheable response has a weak ETag computed from its exact body; /api/health has none', async () => {
    for (const p of REVALIDATED) {
      const r = await get(p);
      expect(r.headers.get('Cache-Control'), p).toBe('public, max-age=0, must-revalidate');
      const etag = r.headers.get('ETag');
      expect(etag, p).toMatch(/^W\/"[0-9a-f]{16}"$/);
      expect(etag, p).toBe(etagOf(await r.text()));
      expect(await etagFor(p), p).toBe(etag);
    }
    const h = await get('/api/health');
    expect(h.headers.get('Cache-Control')).toBe('no-store');
    expect(h.headers.get('ETag')).toBeNull();
  });

  it('different bodies give different ETags: filters, datasets, notices', async () => {
    const tags = await Promise.all(REVALIDATED.map(etagFor));
    expect(new Set(tags).size).toBe(tags.length);
    const req = new Request('http://localhost/x');
    const a = json(req, { notice: 'Simulated results from a model.', rows: [] }, { cache: 'revalidate' });
    const b = json(req, { notice: 'Simulated results from a model!', rows: [] }, { cache: 'revalidate' });
    const c = json(req, { notice: 'Simulated results from a model.', rows: [] }, { cache: 'revalidate' });
    expect(a.headers.get('ETag')).not.toBe(b.headers.get('ETag'));
    expect(a.headers.get('ETag')).toBe(c.headers.get('ETag'));
  });

  it('a change to a dataset provenance changes its ETag, though the rows are the same', async () => {
    const prov = DATASETS.rail.provenance;
    const before = await etagFor('/api/study/results/rail');
    const filteredBefore = await etagFor('/api/study/results/rail?stage=4');
    const saved = prov.gitCommit;
    try {
      prov.gitCommit = 'republished-from-another-commit';
      // The Worker serializes a bundled body once per isolate; a republished dataset arrives in a new deployment.
      forgetMemoizedBodies();
      const after = await etagFor('/api/study/results/rail');
      expect(after).not.toBe(before);
      expect(await etagFor('/api/study/results/rail?stage=4')).not.toBe(filteredBefore);
      expect((await get('/api/study/results/rail', { headers: { 'If-None-Match': before } })).status).toBe(200);
      expect((await get('/api/study/results/rail', { headers: { 'If-None-Match': after } })).status).toBe(304);
    } finally {
      prov.gitCommit = saved;
      forgetMemoizedBodies();
    }
    expect(await etagFor('/api/study/results/rail')).toBe(before);
  });

  it('a change to the published index changes the ETags of the index and the summary', async () => {
    const entry = INDEX.datasets[0];
    const index = await etagFor('/api/study/results');
    const summary = await etagFor('/api/study/summary');
    const saved = entry.completedAt;
    try {
      entry.completedAt = '2099-01-01T00:00:00.000Z';
      forgetMemoizedBodies();
      expect(await etagFor('/api/study/results')).not.toBe(index);
      expect(await etagFor('/api/study/summary')).not.toBe(summary);
      const r = await get('/api/study/summary', { headers: { 'If-None-Match': summary } });
      expect(r.status).toBe(200);
    } finally {
      entry.completedAt = saved;
      forgetMemoizedBodies();
    }
    expect(await etagFor('/api/study/results')).toBe(index);
    expect(await etagFor('/api/study/summary')).toBe(summary);
  });

  it('serializes a bundled body once, and a filtered one for each request', async () => {
    forgetMemoizedBodies();
    const stringify = vi.spyOn(JSON, 'stringify');
    try {
      const first = await get('/api/study/results/rail');
      const calls = stringify.mock.calls.length;
      const again = await get('/api/study/results/rail');
      const head = await get('/api/study/results/rail', { method: 'HEAD' });
      const cached = await get('/api/study/results/rail', { headers: { 'If-None-Match': first.headers.get('ETag')! } });
      expect(stringify.mock.calls.length).toBe(calls);
      expect(await again.text()).toBe(await first.clone().text());
      expect([again, head, cached].map((r) => r.headers.get('ETag'))).toEqual(Array(3).fill(first.headers.get('ETag')));
      expect(cached.status).toBe(304);
      await get('/api/study/results/rail?stage=4');
      expect(stringify.mock.calls.length).toBeGreaterThan(calls);
    } finally {
      stringify.mockRestore();
    }
  });

  it('If-None-Match uses weak comparison and accepts lists and *', async () => {
    const path = '/api/study/results/rail';
    const etag = await etagFor(path);
    const strong = etag.replace(/^W\//, '');
    const status = async (inm: string): Promise<number> =>
      (await get(path, { headers: { 'If-None-Match': inm } })).status;
    expect(await status(etag)).toBe(304);
    expect(await status(strong)).toBe(304);
    expect(await status(`"0000000000000000", ${etag}`)).toBe(304);
    expect(await status(`W/"0000000000000000",${strong}`)).toBe(304);
    expect(await status('*')).toBe(304);
    expect(await status('"0000000000000000"')).toBe(200);
    expect(await status('W/"0000000000000000", "1111111111111111"')).toBe(200);
    expect(await status(etag.slice(3, -1))).toBe(200);
    const r = await get(path, { headers: { 'If-None-Match': strong } });
    expect(r.headers.get('ETag')).toBe(etag);
    expect(await r.text()).toBe('');
    expect(ifNoneMatch(null, etag)).toBe(false);
    expect(ifNoneMatch(' * ', etag)).toBe(true);
  });

  it('If-None-Match never turns an error or an uncached response into 304', async () => {
    expect((await get('/api/study/results/nope', { headers: { 'If-None-Match': '*' } })).status).toBe(404);
    expect((await get('/api/health', { headers: { 'If-None-Match': '*' } })).status).toBe(200);
  });
});

describe('configuration consistency', () => {
  it('public/_headers sends the same security headers as the Worker', () => {
    const text = readFileSync(resolve(ROOT, 'public/_headers'), 'utf8');
    const block = text.split(/\n(?=\/)/).find((b) => b.startsWith('/*\n'))!;
    const got: Record<string, string> = {};
    for (const line of block.split('\n').slice(1)) {
      const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
      if (m) got[m[1]] = m[2].trim();
    }
    expect(got).toEqual(SECURITY_HEADERS);
  });

  it('every published dataset is bundled into the Worker and listed in the index', () => {
    const files = readdirSync(resolve(ROOT, 'study/results/published'))
      .filter((f) => f.endsWith('.json') && f !== 'index.json')
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(Object.keys(DATASETS).sort()).toEqual(files);
    expect(INDEX.datasets.map((d) => d.id).sort()).toEqual(files);
  });

  it('every published dataset says how it was produced', () => {
    for (const d of Object.values(DATASETS)) {
      expect(d.provenance.executed).toBe(true);
      expect(d.provenance.simulationVersion).toBeTruthy();
      expect(d.provenance.configHash).toBeTruthy();
    }
  });

  it('every published dataset has an engine the API can label, and the index records the same engine', () => {
    for (const d of Object.values(DATASETS)) {
      expect(producedBy(d.provenance.engine), d.id).not.toBe('unknown');
      expect(INDEX.datasets.find((e) => e.id === d.id)?.engine, d.id).toBe(d.provenance.engine);
    }
  });

  /** A workflow file's jobs: each job's name, its single-line `if:` and its steps (after `steps:`), as text. */
  const workflow = (
    file: string,
  ): { text: string; jobs: { id: string; text: string; if?: string; steps: string[] }[] } => {
    const text = readFileSync(resolve(ROOT, '.github/workflows', file), 'utf8');
    const body = text.slice(text.indexOf('\njobs:\n'));
    const starts = [...body.matchAll(/^ {2}([A-Za-z0-9_-]+):$/gm)];
    const jobs = starts.map((m, i) => {
      const job = body.slice(m.index, starts[i + 1]?.index ?? body.length);
      const steps = job.includes('\n    steps:\n')
        ? job
            .slice(job.indexOf('\n    steps:\n'))
            .split(/\n {6}- /)
            .slice(1)
        : [];
      return { id: m[1], text: job, if: /^ {4}if: (.+)$/m.exec(job)?.[1], steps };
    });
    return { text, jobs };
  };
  /** Every step after the credential check runs only if both secrets are present; the last one deploys `env`. */
  const deploysOnlyWithCredentials = (steps: string[], env: string): void => {
    expect(steps[0]).toMatch(/^name: Check credentials\n/);
    expect(steps.length).toBeGreaterThan(1);
    for (const step of steps.slice(1)) expect(step).toMatch(/^if: steps\.creds\.outputs\.ok == 'true'\n/);
    expect(steps.at(-1)).toMatch(new RegExp(`run: npx wrangler deploy --env ${env}\\n?$`));
    // The credentials reach only the deploy step.
    for (const step of steps.slice(0, -1)) expect(step).not.toMatch(/secrets\.CLOUDFLARE_API_TOKEN \}\}/);
  };

  it('preview deploys only the commit of a successful CI run of a push to main, only when enabled', () => {
    const { text, jobs } = workflow('deploy-preview.yml');
    expect(text).toMatch(
      /\non:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n\n/,
    );
    expect(jobs.map((j) => j.id)).toEqual(['deploy']);
    const [deploy] = jobs;
    for (const c of [
      "vars.DEPLOY_ENABLED == 'true'",
      "github.event.workflow_run.conclusion == 'success'",
      "github.event.workflow_run.event == 'push'",
      "github.event.workflow_run.head_branch == 'main'",
      'github.event.workflow_run.head_repository.full_name == github.repository',
    ])
      expect(deploy.if).toContain(c);
    expect(deploy.if).not.toMatch(/\|\|/);
    expect(deploy.text).toMatch(/^ {4}environment: preview$/m);
    expect(deploy.text).toContain('ref: ${{ github.event.workflow_run.head_sha }}');
    deploysOnlyWithCredentials(deploy.steps, 'preview');
    expect(text).not.toMatch(/--env production/);
  });

  it('production is deployed only by a manual promotion from main, of a commit of main that passed CI, after approval', () => {
    const { text, jobs } = workflow('promote-production.yml');
    expect(text).toMatch(/\non:\n {2}workflow_dispatch:\n/);
    expect(text).not.toMatch(/^ {2}(push|pull_request|workflow_run|schedule|workflow_call):/m);
    expect(jobs.map((j) => j.id)).toEqual(['verify', 'deploy']);
    for (const j of jobs) {
      expect(j.if).toContain("vars.DEPLOY_ENABLED == 'true'");
      expect(j.if).toContain("github.ref == 'refs/heads/main'");
      expect(j.if).not.toMatch(/\|\|/);
    }
    const [verify, deploy] = jobs;
    // The check has no credentials and refuses a commit main does not contain or whose CI run did not succeed.
    expect(verify.text).not.toMatch(/secrets\.|environment:/);
    expect(verify.text).toContain('repos/$REPO/compare/$sha...main');
    expect(verify.text).toContain('actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=main&status=success');
    expect(deploy.text).toMatch(/^ {4}needs: verify$/m);
    expect(deploy.text).toMatch(/^ {4}environment: production$/m);
    expect(deploy.text).toContain('ref: ${{ needs.verify.outputs.sha }}');
    deploysOnlyWithCredentials(deploy.steps, 'production');
  });

  it('no other workflow deploys, and the environments deploy the preview and production Workers', () => {
    const dir = resolve(ROOT, '.github/workflows');
    const deploying = readdirSync(dir)
      .filter((f) => /wrangler deploy(?! --dry-run)/.test(readFileSync(resolve(dir, f), 'utf8')))
      .sort();
    expect(deploying).toEqual(['deploy-preview.yml', 'promote-production.yml']);
    const config = readFileSync(resolve(ROOT, 'wrangler.jsonc'), 'utf8');
    const env = config.slice(config.indexOf('"env":'));
    expect(/"preview": \{[^}]*?"name": "([^"]+)"/.exec(env)?.[1]).toBe('traffic-preview');
    expect(/"production": \{[^}]*?"name": "([^"]+)"/.exec(env)?.[1]).toBe('traffic');
    // Production is deployed only by the promotion: there is no script for it.
    expect(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).not.toMatch(/--env production/);
  });

  it('wrangler.jsonc runs the Worker first for exactly the paths the Worker treats as the API', () => {
    const text = readFileSync(resolve(ROOT, 'wrangler.jsonc'), 'utf8');
    const m = /"run_worker_first":\s*(\[[^\]]*\])/.exec(text);
    expect(m).not.toBeNull();
    const patterns = JSON.parse(m![1]) as string[];
    expect(patterns).toEqual(['/api', '/api/*']);
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/api/anything')).toBe(true);
  });
});
