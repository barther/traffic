// GET /api/version: application and simulation versions, build time and git commit. The build writes
// build-info.json into the static assets; the simulation version is also compiled into the Worker, so the two can be
// checked against each other.
import { LEGACY_CORE_SHA256, SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { json } from '../middleware/headers.ts';
import type { BuildInfo, Handler } from '../types.ts';

export const version: Handler = async ({ request, env, url }) => {
  let build: BuildInfo | null = null;
  try {
    const r = await env.ASSETS.fetch(new Request(new URL('/build-info.json', url.origin)));
    if (r.ok) build = (await r.json()) as BuildInfo;
  } catch {
    build = null;
  }
  return json(
    request,
    {
      app: build?.app ?? 'sweetwater-signal-study',
      appVersion: build?.appVersion ?? null,
      simulationVersion: SIMULATION_VERSION,
      legacyCoreSha256: LEGACY_CORE_SHA256,
      buildSimulationVersion: build?.simulationVersion ?? null,
      buildTimestamp: build?.buildTimestamp ?? null,
      gitCommit: build?.gitCommit ?? null,
      gitDirty: build?.gitDirty ?? null,
      environment: env.ENVIRONMENT || 'development',
    },
    { cache: 'revalidate' },
  );
};
