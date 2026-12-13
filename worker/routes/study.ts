// GET /api/study/*: precomputed study results only. Nothing here runs a simulation: the data are the curated datasets
// in study/results/published/ (bundled with the Worker at build time) and the documented demand profiles.
import volumes from '../../data/traffic/gdot-design-hour-volumes.json' with { type: 'json' };
import trucks from '../../data/traffic/gdot-truck-percentages.json' with { type: 'json' };
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import sources from '../../data/reference/sources.json' with { type: 'json' };
import { SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { DATASETS, INDEX } from '../data/published.ts';
import { ApiError } from '../middleware/errors.ts';
import { json } from '../middleware/headers.ts';
import type { Handler } from '../types.ts';

type Row = Record<string, unknown>;
const mean = (v: unknown): number | null =>
  v && typeof v === 'object' && 'mean' in v ? (v as { mean: number | null }).mean : null;
const etag = (s: string): string => `W/"${SIMULATION_VERSION}-${s}"`;
const datasetTag = (id: string): string =>
  String((DATASETS[id]?.provenance as { resultsSha256?: string })?.resultsSha256 ?? 'none').slice(0, 16);

const CRITERION_LEAD_S = 90;

/** Headline comparison per design hour from the published baseline: existing signal, detection pilot, unified signal. */
function headline(): Row[] {
  const b = DATASETS.baseline;
  if (!b) return [];
  return (b.rows as Row[]).map((r) => ({
    profile: r.profile,
    stage: r.stage,
    arrangement:
      r.stage === 1
        ? 'existing signal'
        : r.stage === 3
          ? 'detection pilot'
          : r.variant === 'P'
            ? 'unified, southbound lefts prohibited'
            : r.variant === 'S'
              ? 'unified, Sweetwater split'
              : 'unified, as proposed',
    plan: r.plan,
    delayPerVehicle: mean(r.delayAll),
    tripTime: mean(r.tripAll),
    unservedAtEnd: mean(r.left),
    longestFirstInLineWait: r.lead,
    meetsLeadVehicleCriterion: typeof r.lead === 'number' ? r.lead <= CRITERION_LEAD_S : null,
    stopsInZone: r.zoneStops,
    stopsOnTracks: r.trackStops,
    stopsInIntersection: r.boxStops,
  }));
}

export const summary: Handler = ({ request }) => {
  const rows = headline();
  return json(
    request,
    {
      simulationVersion: SIMULATION_VERSION,
      notice:
        'Simulated results from a model of the intersection, not field measurements. Geometry, railroad timing and calibration are unverified; see the known-issues document. Regression parity with the original model does not mean the engineering criteria are met.',
      criteria: {
        leadVehicleWaitSeconds: CRITERION_LEAD_S,
        rowsMeetingLeadVehicleCriterion: rows.filter((r) => r.meetsLeadVehicleCriterion).length,
        rows: rows.length,
      },
      datasets: INDEX.datasets,
      baseline: rows,
    },
    { cache: 'revalidate', etag: etag(datasetTag('baseline')) },
  );
};

export const profiles: Handler = ({ request }) => {
  const out = Object.entries(volumes.profiles).map(([id, vol]) => ({
    id,
    year: +id.slice(0, 4),
    period: id.slice(4),
    volumes: Object.fromEntries(volumes.movements.map((m, i) => [m, (vol as number[])[i]])),
    bestPlans:
      (bestPlans.searched as Record<string, Record<string, string>>)[
        (bestPlans.profileMap as Record<string, string>)[id]
      ] ?? null,
    bestPlansSearchedFor: (bestPlans.profileMap as Record<string, string>)[id] ?? null,
  }));
  return json(
    request,
    {
      units: 'vehicles per hour',
      source: (sources as { sources: Record<string, unknown> }).sources[volumes.sources[0]] ?? volumes.sources[0],
      description: volumes.description,
      truckPercentages: trucks,
      bestPlansNote: bestPlans.description,
      profiles: out,
    },
    { cache: 'revalidate', etag: etag(`profiles-${volumes.version}-${bestPlans.version}`) },
  );
};

const FILTERS = ['profile', 'stage', 'plan', 'tag', 'scenario', 'variant', 'load'] as const;

export const results: Handler = ({ request, url, params }) => {
  const id = params.id;
  if (!id)
    return json(request, INDEX, {
      cache: 'revalidate',
      etag: etag(`index-${INDEX.datasets.map((d) => d.id).join('.')}`),
    });
  const ds = DATASETS[id];
  if (!ds)
    throw new ApiError(
      404,
      'unknown_dataset',
      `No published dataset '${id}'. Known: ${Object.keys(DATASETS).join(', ')}`,
    );
  let rows = ds.rows as Row[];
  const applied: Record<string, string> = {};
  for (const f of FILTERS) {
    const v = url.searchParams.get(f);
    if (v != null) {
      applied[f] = v;
      rows = rows.filter((r) => String(r[f]) === v);
    }
  }
  const filtered = Object.keys(applied).length > 0;
  return json(request, filtered ? { ...ds, filters: applied, rows } : ds, {
    cache: 'revalidate',
    etag: etag(`${id}-${datasetTag(id)}${filtered ? '-' + new URLSearchParams(applied).toString() : ''}`),
  });
};
