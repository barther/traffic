// Paired PM screen, same queue definition and sample clock as path-a-audit.
import { createSim } from '../../src/simulation/engine.ts';
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { unaccounted } from '../../src/simulation/movements.ts';
import { displayedIndications } from '../../src/signals/display.ts';
import { isSimulationVersion } from '../../src/simulation/version.ts';
const [version, offset = '0', count = '12', limit = '1800'] = process.argv.slice(2);
// node scripts/site/hold-audit.ts 3.1.4 [seed offset] [count] [end time in seconds]
if (!isSimulationVersion(version) || !['3.1.3', '3.1.4', '3.1.5', '3.1.6', '3.1.7', '3.1.8', '3.1.9'].includes(version))
  throw Error('Expected 3.1.3, 3.1.4, 3.1.5, 3.1.6, 3.1.7, 3.1.8 or 3.1.9');
if (
  ![offset, count, limit].every((v) => Number.isSafeInteger(+v)) ||
  +offset < 0 ||
  +count < 1 ||
  +limit < 900 ||
  !Number.isSafeInteger(20261212 + +offset + +count)
)
  throw Error('Expected nonnegative offset, positive count and end time >=900 s');
for (let seed = 20261212 + Number(offset); seed < 20261212 + Number(offset) + Number(count); seed++) {
  const sim = createSim({ version });
  const { S, K } = sim;
  S.seed = seed;
  S.profile = '2023PM';
  S.flags.traffic = 3;
  sim.setStage(4);
  // Includes vehicles already beyond the bar at the start of hold. This is not a discharge count.
  const wl = new Set<number>(),
    queue = () => S.pend.length + S.veh.filter((v) => !v.out).length;
  let base = 0,
    release = 0,
    green = 0,
    peak = 0,
    atRelease = 0,
    // Seconds of through green with a stationary left in the taper and
    // a stopped approach behind it. A spill indicator, not lost capacity.
    eastSpill = 0,
    westSpill = 0,
    studyRecovery: number | null = null;
  const spilling = (lane: 'EL' | 'WL') => {
    const bay = sim.SWITCH[lane]!;
    return (
      S.veh.some((v) => v.path === lane && v.v < 0.5 && v.x - v.len < bay.full!) &&
      S.veh.some((v) => v.path === bay.from && v.v < 0.5 && v.x <= bay.full!)
    );
  };
  for (let i = 0; i < Number(limit) / K.dt && !S.halt; i++) {
    const call = i === 300 / K.dt;
    if (call && !callObservedTrain(sim.context, 'T3')) throw Error('T3 rejected');
    const pre = !!S.pre;
    sim.step();
    if (call) base = queue();
    if (S.pre?.phase === 'hold') {
      const f = displayedIndications(S);
      if (f.M === 'G') {
        if (spilling('EL')) eastSpill++;
        if (spilling('WL')) westSpill++;
      }
      if (f.WBL === 'G') {
        green++;
        if (
          f.M !== 'R' ||
          f.EBT !== 'R' ||
          f.WBT !== 'R' ||
          f.EBL !== 'R' ||
          f.WBR !== 'R' ||
          f.XN !== 'R' ||
          f.SB !== 'R' ||
          f.TL !== 'R' ||
          f.TR !== 'R' ||
          f.SBL !== 'R' ||
          f.NLA !== 'R'
        )
          throw Error('Conflicting face');
      }
      let q = 0;
      for (const v of S.veh)
        if (v.path === 'WL') {
          if (v.x > sim.TURN.WL!.stop + 0.3) wl.add(v.id);
          else if (v.v < 0.5) q++;
        }
      peak = Math.max(peak, q);
    }
    if (pre && !S.pre) {
      release = S.t;
      atRelease = queue();
    }
    if (release && (i % 100 === 0 || pre) && queue() <= base + 2) {
      studyRecovery = +(S.t - release).toFixed(1);
      break;
    }
  }
  console.log(
    JSON.stringify({
      version,
      seed,
      base,
      atRelease,
      eastSpillSeconds: eastSpill * K.dt,
      westSpillSeconds: westSpill * K.dt,
      peak,
      wl: wl.size,
      green: green * K.dt,
      studyRecovery,
      atEnd: queue(),
      arrowSeconds: +S.counters.protBad.toFixed(2),
      track: S.counters.blockages,
      zone: S.counters.stood,
      halt: S.halt,
      lost: unaccounted(sim.context).length,
    }),
  );
}
