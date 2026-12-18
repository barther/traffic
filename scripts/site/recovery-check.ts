// Paired full-demand diagnostic for KI-31/KI-66. No files are published.
// node scripts/site/recovery-check.ts
import { siteContext } from './footprint-audit.ts';
import { createLiveView } from '../../src/site/live.ts';
import { findOverlaps } from '../../src/site/footprints.ts';
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { unaccounted } from '../../src/simulation/movements.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import rail from '../../study/configs/rail.json' with { type: 'json' };
import { expandConfig, type StudyConfig } from '../../study/runner/config.ts';
import { shortHash } from '../../study/runner/output.ts';
import { runOne } from '../../study/runner/run.ts';

// Run the Path A matrix with the same per-step footprint and standstill criteria.
if (process.argv[2]) {
  await import('./path-a-audit.ts');
  process.exit(0);
}
const job = expandConfig(rail as StudyConfig, shortHash).find(
  (j) => j.kind === 'rail' && j.scenario === 'eastbound train' && j.stage === 1,
);
if (!job) throw new Error('Missing stage 1 eastbound train scenario');
const { paths, crossing, site } = siteContext();
for (const train of [true, false]) {
  const options = structuredClone(job.units[0].options);
  if (!train) options.events = [];
  const since = new WeakMap<Vehicle, { path: string; x: number; t: number }>();
  let longest = 0;
  let vehicle = '';
  let overlaps = 0;
  let sim!: Simulation;
  // Match the standstill criterion in tests/site/standstill.test.ts.
  const result = runOne(
    { ...options, simulation: '3.0.1', load: 1 },
    {
      createSim(opts) {
        sim = createSim(opts);
        const live = createLiveView(sim, paths, crossing, site.roadway);
        const step = sim.step;
        sim.step = () => {
          step();
          const S = sim.S;
          live.view();
          const hits = findOverlaps(live.footprints());
          if (hits.length && !overlaps) console.error('First overlap', S.t, hits[0]);
          overlaps += hits.length;
          for (const v of S.veh) {
            const at = since.get(v);
            if (!at || at.path !== v.path || Math.abs(at.x - v.x) > 0.5) since.set(v, { path: v.path, x: v.x, t: S.t });
            else if (S.t - at.t > longest) {
              longest = S.t - at.t;
              vehicle = '#' + v.id + ' ' + v.type + ' ' + v.path;
            }
          }
        };
        return sim;
      },
    },
  );
  const measured = {
    train,
    seed: options.seed,
    result,
    longest,
    vehicle,
    overlaps,
    accounting: unaccounted(sim.context),
  };
  // Separate diagnostic. Shut off generation only, allowing all pending arrivals to enter.
  const S = sim.S;
  const end = S.t;
  S.flags.external = true;
  while (!S.halt && (S.pend.length || S.veh.length) && S.t - end < 3600) sim.step();
  const drain = {
    seconds: S.t - end,
    overlapsIncludingDrain: overlaps,
    waiting: S.pend.length,
    active: S.veh.length,
    halt: S.halt,
    accounting: unaccounted(sim.context),
  };
  console.log(JSON.stringify({ measured, drain }));
}
