// GET /api/version: application and simulation versions, build time and git commit. The build writes
// build-info.json into the static assets; the simulation version is also compiled into the Worker, so the two can be
// checked against each other.
import { LEGACY_CORE_SHA256, PAGE_SIMULATION_VERSION, SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { json } from '../middleware/headers.ts';
import type { BuildInfo, Handler } from '../types.ts';

export const version: Handler = async ({ request, env, url }) => {
  // Without build-info.json (a dev server, a failed asset fetch, a malformed file) the build fields are null; the
  // failure is logged, not silently swallowed, and an unread body is released.
  let build: BuildInfo | null = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL('/build-info.json', url.origin)));
    if (r.ok) build = (await r.json()) as BuildInfo;
    else {
      await r.body?.cancel();
      console.warn(JSON.stringify({ level: 'warn', message: `build-info.json: HTTP ${r.status}` }));
    }
  } catch (e) {
    build = null;
    console.warn(
      JSON.stringify({ level: 'warn', message: `build-info.json: ${e instanceof Error ? e.message : String(e)}` }),
    );
  }
  return json(
    request,
    {
      // The name scripts/build/write-build-info.ts records (the package name).
      app: build?.app ?? 'sweetwater',
      appVersion: build?.appVersion ?? null,
      simulationVersion: SIMULATION_VERSION,
      pageSimulationVersion: PAGE_SIMULATION_VERSION,
      legacyCoreSha256: LEGACY_CORE_SHA256,
      buildSimulationVersion: build?.simulationVersion ?? null,
      buildPageSimulationVersion: build?.pageSimulationVersion ?? null,
      buildTimestamp: build?.buildTimestamp ?? null,
      gitCommit: build?.gitCommit ?? null,
      gitDirty: build?.gitDirty ?? null,
      environment: env.ENVIRONMENT || 'development',
    },
    { cache: 'revalidate' },
  );
};
