// GET /api/study/*: precomputed study results only. Nothing here runs a simulation: the data are the curated datasets
// in study/results/published/ (bundled with the Worker at build time) and the documented demand profiles. Every
// response says what its data are: simulated results, a calculation (by the dataset's provenance engine) or model
// inputs, and never field measurements.
import volumes from '../../data/traffic/gdot-design-hour-volumes.json' with { type: 'json' };
import trucks from '../../data/traffic/gdot-truck-percentages.json' with { type: 'json' };
import bestPlans from '../../data/timing/best-plans.json' with { type: 'json' };
import sources from '../../data/reference/sources.json' with { type: 'json' };
import { DATASETS, INDEX, findDataset, type PublishedDataset } from '../data/published.ts';
import { ApiError } from '../middleware/errors.ts';
import { json } from '../middleware/headers.ts';
import type { Handler } from '../types.ts';

type Row = Record<string, unknown>;
const mean = (v: unknown): number | null =>
  v && typeof v === 'object' && 'mean' in v ? (v as { mean: number | null }).mean : null;

const CRITERION_LEAD_S = 90;

/** A row matches a filter only on a field it has, holding a plain value equal to the filter's: `?tag=undefined` no
 * longer selects the rows without a tag. */
const matches = (field: unknown, v: string): boolean =>
  (typeof field === 'string' || typeof field === 'number' || typeof field === 'boolean') && String(field) === v;

/** The top-level notice on every response carrying simulated results (summary, results index, simulated datasets). */
export const RESULTS_NOTICE =
  'Simulated results from a model of the intersection, not field measurements. Geometry, railroad timing and calibration are unverified; see the known-issues document. Regression parity with the original model does not mean the engineering criteria are met.';

/** The top-level notice on a dataset computed by a formula from model inputs, without running the simulation. */
export const CALCULATION_NOTICE =
  'A calculation, not simulated results and not field measurements: provenance.engine names the formula and provenance.note its inputs. The simulation model was not run. The inputs are model inputs and assumptions (such as the design-hour volumes digitized from the GDOT concept report), not verified field values.';

/**
 * Added to the notice of every dataset whose rows carry zoneStops or zoneSec. The engine counts stops in the clear zone
 * only under the unified signal (src/simulation/vehicles.ts, `S.stage === 4`), so a 0 at stages 1 to 3 is not a
 * measurement. The published rows are left as they are; the notice says how to read them.
 */
export const ZONE_FIELDS_NOTICE =
  "zoneStops (vehicles that stood still for at least 1 s in the unified signal's clear zone, from the Temple Street stop line to the far side of US 78) and zoneSec (the seconds they stood there) are counted only under the unified signal (stage 4). In rows for stages 1 to 3 they are 0 because the model does not count them there, not because no vehicle stood in that zone.";

/** Added to the summary's notice: its stopsInZone is null where the engine does not count zone stops. */
export const SUMMARY_ZONE_NOTICE =
  'stopsInZone is null for the existing signal and the detection pilot (stages 1 to 3): the model counts stops in the clear zone only under the unified signal (stage 4).';

/**
 * What produced a dataset, read from the engine its provenance records (study/runner/publish.ts writes it): the
 * simulation engine, a formula, or neither. The dataset id plays no part, so a republished or renamed dataset keeps
 * the label its provenance earns. tests/integration/worker.test.ts fails if a published dataset is 'unknown'.
 */
export function producedBy(engine: unknown): 'simulation' | 'calculation' | 'unknown' {
  if (typeof engine !== 'string') return 'unknown';
  if (/\(src\/simulation\)$/.test(engine)) return 'simulation';
  if (/\bformula\b/i.test(engine)) return 'calculation';
  return 'unknown';
}

/** The notice for an engine that is neither (none is published; see producedBy). It claims nothing about the rows. */
const UNKNOWN_ENGINE_NOTICE =
  'Study output, not field measurements. Its provenance names an engine this API does not recognize; read provenance.engine and provenance.note before using it.';

/** The top-level notice of one dataset's response, from its provenance engine and the fields of its rows. */
export function datasetNotice(ds: PublishedDataset): string {
  const kind = producedBy(ds.provenance.engine);
  const base =
    kind === 'simulation' ? RESULTS_NOTICE : kind === 'calculation' ? CALCULATION_NOTICE : UNKNOWN_ENGINE_NOTICE;
  const zone = (ds.rows as Row[]).some((r) => 'zoneStops' in r || 'zoneSec' in r);
  return zone ? `${base} ${ZONE_FIELDS_NOTICE}` : base;
}

/**
 * The notice of the results index and the summary, which list every published dataset: the simulated-results notice,
 * naming as exceptions the datasets whose provenance engine is not the simulation engine (today the Webster
 * calculation).
 */
function indexNotice(): string {
  const other = INDEX.datasets.filter((d) => producedBy(d.engine) !== 'simulation').map((d) => d.id);
  if (other.length === 0) return RESULTS_NOTICE;
  const exception =
    other.length === 1
      ? `Exception: ${other[0]}, whose provenance engine is not the simulation engine; its own notice says what it is.`
      : `Exceptions: ${other.join(', ')}, whose provenance engines are not the simulation engine; each one's own notice says what it is.`;
  return `${RESULTS_NOTICE} ${exception}`;
}
export const INDEX_NOTICE = indexNotice();

/** The top-level notice on /api/study/profiles, which serves model inputs and timing plans found by the model. */
export const PROFILES_NOTICE =
  'Model inputs and model output, not field measurements or field signal settings. The design-hour volumes and truck percentages are the demand of the simulation model, digitized from the GDOT concept report (see volumesSources). The best plans are maximum-green timing plans found by searching the simulation model (see bestPlansBasis and bestPlansSources); they do not come from the GDOT report.';

/** Source ids resolved through data/reference/sources.json; an id with no entry is returned with only its id. */
const SOURCES = (sources as { sources: Record<string, Record<string, unknown>> }).sources;
const resolveSources = (ids: readonly string[]): Record<string, unknown>[] =>
  ids.map((id) => (Object.hasOwn(SOURCES, id) ? { id, ...SOURCES[id] } : { id }));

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
    // The engine counts zone stops only under the unified signal; at stages 1 to 3 the published 0 is not a count.
    stopsInZone: r.stage === 4 ? r.zoneStops : null,
    stopsOnTracks: r.trackStops,
    stopsInIntersection: r.boxStops,
  }));
}

export const summary: Handler = ({ request }) => {
  const rows = headline();
  return json(
    request,
    {
      // The version that produced the rows served here (the published baseline), not the engine's current default:
      // the results published under 1.0.0 stay as published after a later version is released.
      simulationVersion: DATASETS.baseline?.provenance.simulationVersion ?? null,
      notice: `${INDEX_NOTICE} ${SUMMARY_ZONE_NOTICE}`,
      criteria: {
        leadVehicleWaitSeconds: CRITERION_LEAD_S,
        rowsMeetingLeadVehicleCriterion: rows.filter((r) => r.meetsLeadVehicleCriterion).length,
        rows: rows.length,
      },
      datasets: INDEX.datasets,
      baseline: rows,
    },
    { cache: 'revalidate', memo: 'study/summary' },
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
  // The volumes (agency document) and the best plans (model output) each carry their own basis and sources, so the
  // plans are never attributed to the report the volumes come from.
  return json(
    request,
    {
      notice: PROFILES_NOTICE,
      units: 'vehicles per hour',
      volumesDescription: volumes.description,
      volumesSources: resolveSources(volumes.sources),
      truckPercentages: trucks,
      bestPlansNote: bestPlans.description,
      bestPlansBasis: bestPlans.basis,
      bestPlansSources: resolveSources(bestPlans.sources),
      dataVersions: {
        volumes: `${volumes.id}@${volumes.version}`,
        truckPercentages: `${trucks.id}@${trucks.version}`,
        bestPlans: `${bestPlans.id}@${bestPlans.version}`,
      },
      profiles: out,
    },
    { cache: 'revalidate', memo: 'study/profiles' },
  );
};

const FILTERS = ['profile', 'stage', 'plan', 'tag', 'scenario', 'variant', 'load'] as const;

export const results: Handler = ({ request, url, params }) => {
  const id = params.id;
  if (!id) return json(request, { notice: INDEX_NOTICE, ...INDEX }, { cache: 'revalidate', memo: 'study/results' });
  const ds = findDataset(id);
  if (!ds)
    throw new ApiError(
      404,
      'unknown_dataset',
      `No published dataset '${id}'. Known: ${Object.keys(DATASETS).join(', ')}`,
    );
  // A filter the API does not know (a misspelt one, say) or a filter given twice is an error, not silently ignored:
  // otherwise a typo would return the whole dataset as if it were the filtered rows.
  const keys = [...url.searchParams.keys()];
  const unknown = [...new Set(keys.filter((k) => !(FILTERS as readonly string[]).includes(k)))];
  if (unknown.length > 0)
    throw new ApiError(
      400,
      'unknown_filter',
      `Unknown filter ${unknown.map((k) => `'${k}'`).join(', ')}. Known: ${FILTERS.join(', ')}`,
    );
  const repeated = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (repeated.length > 0)
    throw new ApiError(
      400,
      'repeated_filter',
      `Filter ${repeated.map((k) => `'${k}'`).join(', ')} given more than once; each filter takes one value`,
    );
  let rows = ds.rows as Row[];
  const applied: Record<string, string> = {};
  for (const f of FILTERS) {
    const v = url.searchParams.get(f);
    if (v != null) {
      applied[f] = v;
      rows = rows.filter((r) => matches(r[f], v));
    }
  }
  const filtered = Object.keys(applied).length > 0;
  const out = { notice: datasetNotice(ds), ...ds };
  // The whole dataset is the bundled data alone; a filtered one depends on the request and is serialized each time.
  if (filtered) return json(request, { ...out, filters: applied, rows }, { cache: 'revalidate' });
  return json(request, out, { cache: 'revalidate', memo: `study/results/${id}` });
};
