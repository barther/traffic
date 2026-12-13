// The Cloudflare Worker's API, run in Node against a stand-in for the static-assets binding. `npx wrangler dev`
// exercises the same code in the real Workers runtime (see docs/architecture/cloudflare.md).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../../worker/index.ts';
import { SECURITY_HEADERS } from '../../worker/middleware/headers.ts';
import { DATASETS, INDEX } from '../../worker/data/published.ts';
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';
import type { Env } from '../../worker/types.ts';
import { ROOT } from '../support/legacy.ts';

const BUILD = {
  app: 'test',
  appVersion: '9.9.9',
  simulationVersion: SIMULATION_VERSION,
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

  it('GET /api/version reports build and simulation versions', async () => {
    const r = await get('/api/version');
    expect(await body(r)).toMatchObject({
      appVersion: '9.9.9',
      simulationVersion: SIMULATION_VERSION,
      buildSimulationVersion: SIMULATION_VERSION,
      gitCommit: 'abc123',
      buildTimestamp: BUILD.buildTimestamp,
    });
    expect(r.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
  });

  it('GET /api/study/summary serves precomputed results with the model notice', async () => {
    const j = await body(await get('/api/study/summary'));
    expect(j.simulationVersion).toBe(SIMULATION_VERSION);
    expect(String(j.notice)).toMatch(/not field measurements/);
    expect(j.datasets).toEqual(INDEX.datasets);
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

  it('GET /api/study/results lists and serves datasets, with filters', async () => {
    expect(await body(await get('/api/study/results'))).toEqual(INDEX);
    const id = Object.keys(DATASETS)[0];
    const all = await body(await get(`/api/study/results/${id}`));
    expect((all.rows as unknown[]).length).toBe(DATASETS[id].rows.length);
    const rail = await body(await get('/api/study/results/rail?stage=4'));
    expect((rail.rows as { stage: number }[]).every((r) => r.stage === 4)).toBe(true);
    expect(rail.filters).toEqual({ stage: '4' });
  });

  it('answers If-None-Match with 304', async () => {
    const r = await get('/api/study/results/rail');
    const etag = r.headers.get('ETag');
    expect(etag).toBeTruthy();
    const c = await get('/api/study/results/rail', { headers: { 'If-None-Match': etag! } });
    expect(c.status).toBe(304);
  });

  it('HEAD returns headers without a body', async () => {
    const r = await get('/api/health', { method: 'HEAD' });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('');
  });

  it('structured errors: unknown endpoint, unknown dataset, method not allowed', async () => {
    const a = await get('/api/nope');
    expect(a.status).toBe(404);
    expect((await body(a)).error).toMatchObject({ status: 404, code: 'not_found' });
    const b = await get('/api/study/results/nope');
    expect((await body(b)).error).toMatchObject({ code: 'unknown_dataset' });
    const c = await get('/api/health', { method: 'POST' });
    expect(c.status).toBe(405);
    expect(c.headers.get('Allow')).toBe('GET, HEAD');
    expect(JSON.stringify(await body(c))).not.toMatch(/at .*\.ts/);
  });

  it('passes everything outside /api to the static assets', async () => {
    const r = await get('/');
    expect(r.status).toBe(200);
    expect(assetRequests).toContain('/');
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
});
