// node scripts/site/peak-audit.ts 3.1.7 2023PM [seed ...]
// Reuse the frozen study's exact options. Keep the unrounded maximum:
// the published table rounds waits to the nearest whole second.
import config from '../../study/configs/path-a.json' with { type: 'json' };
import { createSim, type Simulation } from '../../src/simulation/engine.ts';
import { unaccounted } from '../../src/simulation/movements.ts';
import { SEEDS } from '../../study/runner/plans.ts';
import { runOne } from '../../study/runner/run.ts';

const [simulation, profile, ...args] = process.argv.slice(2);
const plan = config.groups.find((g) => g.profiles.includes(profile))?.alternatives.find((a) => a.stage === 4)?.plan;
if (
  (simulation !== '3.1.5' &&
    simulation !== '3.1.6' &&
    simulation !== '3.1.7' &&
    simulation !== '3.1.8' &&
    simulation !== '3.1.9') ||
  !plan ||
  typeof plan === 'string'
)
  throw Error('Expected 3.1.5, 3.1.6, 3.1.7, 3.1.8 or 3.1.9 and 2023AM or 2023PM');
const seeds = args.length ? args.map(Number) : SEEDS.slice(0, config.defaults.seeds);
for (const seed of seeds) {
  if (!Number.isSafeInteger(seed)) throw Error('Expected an integer seed');
  let sim!: Simulation;
  const r = runOne(
    { simulation, profile, stage: 4, seed, load: 1, plan, dur: config.defaults.dur, warm: config.defaults.warm },
    {
      createSim(options) {
        sim = createSim(options);
        return sim;
      },
    },
  );
  const { s, g } = sim.headMax();
  console.log(
    JSON.stringify({
      simulation,
      profile,
      seed,
      leadSeconds: +s.toFixed(2),
      group: g,
      overLimit: +s.toFixed(2) > sim.K.maxWait,
      under90: +s.toFixed(2) < 90,
      arrowSeconds: +sim.S.counters.protBad.toFixed(2),
      delay: r.delayAll,
      served: r.servedAll,
      unserved: r.left,
      northboundUnserved: r.leftBy.NB ?? 0,
      northboundDelay: r.delay.NB,
      northboundPeak: r.qMax.NB,
      westboundDelay: r.delay.WB,
      eastboundUnserved: r.leftBy.EB ?? 0,
      eastboundDelay: r.delay.EB,
      box: r.boxStops,
      lost: unaccounted(sim.context).length,
      track: r.trackStops,
      zone: r.zoneStops,
      halt: r.halt,
      conflict: r.conflict,
    }),
  );
}
