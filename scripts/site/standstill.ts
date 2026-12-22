// node scripts/site/standstill.ts <version> <stage 1|2|3|4> <2023AM|2023PM> [seed ...]
//
// The longest time any vehicle stood still in hours of the redesign study (study/configs/path-a.json, its own options:
// placeholder timing at stages 1 to 3, the registered redesign timing at stage 4). A vehicle that stands for ten
// minutes while the signals go on is stuck (KI-103, study/runner/standstill.ts). Simulated, not observed. One hour takes
// two to three minutes; without seeds, the study's own.
import config from '../../study/configs/path-a.json' with { type: 'json' };
import { createSim } from '../../src/simulation/engine.ts';
import { isSimulationVersion, VERSION_GEOMETRY } from '../../src/simulation/version.ts';
import { SEEDS } from '../../study/runner/plans.ts';
import { runOne } from '../../study/runner/run.ts';
import { isStuck, watchStandstill, type Standstill } from '../../study/runner/standstill.ts';

const [simulation, stageArg, profile, ...args] = process.argv.slice(2);
const stage = Number(stageArg);
const group = config.groups.find((g) => g.profiles.includes(profile));
const plan = stage === 4 ? group?.alternatives.find((a) => a.stage === 4)?.plan : 'placeholder';
if (
  !isSimulationVersion(simulation) ||
  VERSION_GEOMETRY[simulation] !== 'site' ||
  ![1, 2, 3, 4].includes(stage) ||
  !plan
)
  throw Error('usage: standstill.ts <version from 3.0.0> <stage 1 to 4> <2023AM|2023PM> [seed ...]');
const seeds = args.length ? args.map(Number) : SEEDS.slice(0, config.defaults.seeds);
for (const seed of seeds) {
  if (!Number.isSafeInteger(seed)) throw Error('Expected an integer seed');
  let longest!: () => Standstill;
  const result = runOne(
    { simulation, profile, stage, seed, load: 1, plan, dur: config.defaults.dur, warm: config.defaults.warm },
    {
      createSim(options) {
        const sim = createSim(options);
        const watch = watchStandstill(sim.S);
        const step = sim.step.bind(sim);
        sim.step = () => {
          step();
          watch.look();
        };
        longest = watch.longest;
        return sim;
      },
    },
  );
  const standstill = longest();
  console.log(
    JSON.stringify({
      simulation,
      stage,
      profile,
      seed,
      stuck: isStuck(standstill),
      ...standstill,
      delay: result.delayAll,
      unserved: result.left,
    }),
  );
}
