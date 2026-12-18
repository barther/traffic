// node scripts/site/recovery-check.ts proposed [first index] [stride]
// Each seed has AM, PM, AM+T3, PM+T3. Full demand for 900 s, then drain separately.
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { setUp } from './footprint-audit.ts';
import { findOverlaps } from '../../src/site/footprints.ts';
import { applyWorkspacePlan } from '../../src/campaign/model.ts';
import { unaccounted } from '../../src/simulation/movements.ts';

const [layout, first = '0', stride = '1'] = process.argv.slice(2);
if (
  !['existing', 'current', 'proposed'].includes(layout) ||
  !Number.isSafeInteger(+first) ||
  +first < 0 ||
  +first >= 24 ||
  !Number.isSafeInteger(+stride) ||
  +stride < 1
)
  throw Error('Expected existing, current or proposed, optional index 0–23 and positive stride');
const stage = layout === 'existing' ? 1 : 4;
for (let index = +first; index < 24; index += +stride) {
  const seed = 20261212 + Math.floor(index / 4),
    profile = index % 2 ? '2023PM' : '2023AM',
    train = index % 4 >= 2;
  const { sim, live } = setUp({
    simulation: layout === 'current' ? '3.0.1' : '3.1.0',
    seed,
    profile,
    stage,
    duration: 900,
  });
  const { S, K } = sim;
  if (layout === 'current') applyWorkspacePlan(sim, profile === '2023AM' ? 'S2023AM' : 'campaign2023PM');

  let overlaps = 0,
    longest = 0,
    car = '',
    base = 0,
    clear = 0,
    recovery: number | null = null;
  const since = new Map<number, { path: string; x: number; t: number }>();
  const queue = () => S.pend.length + S.veh.filter((v) => !v.out).length;
  const step = () => {
    const stood = S.counters.stood;
    sim.step();
    if (S.counters.stood !== stood)
      console.error(
        seed,
        profile,
        train,
        S.t,
        S.veh.filter((v) => v.zflag).map((v) => [v.path, v.turn, v.id, v.x, v.type, v.from]),
      );
    live.view();
    const hits = findOverlaps(live.footprints());
    if (hits.length && !overlaps) console.error(seed, profile, S.t, hits[0]);
    overlaps += hits.length;
    for (const v of S.veh) {
      const at = since.get(v.id);
      if (!at || at.path !== v.path || Math.abs(at.x - v.x) > 0.5) since.set(v.id, { path: v.path, x: v.x, t: S.t });
      else if (S.t - at.t > longest) {
        longest = S.t - at.t;
        car = v.type + ' ' + v.path + ' #' + v.id;
      }
    }
  };
  for (let i = 0; i < 900 / K.dt && !S.halt; i++) {
    if (train && i === 300 / K.dt) {
      base = queue();
      if (!callObservedTrain(sim.context, 'T3')) throw Error('T3 rejected');
    }
    step();
    if (train && i >= 300 / K.dt && !sim.gateOn() && !S.trains.length && !clear) clear = S.t;
    if (clear && recovery === null && (i + 1) % (5 / K.dt) === 0 && queue() <= base) recovery = S.t - clear;
  }
  const delay = (app?: string) => {
    let n = 0,
      t = 0;
    for (const [id, d] of Object.entries(S.perf.delay))
      if (!app || app === id) {
        n += d.n;
        t += d.s;
      }
    return n ? t / n : null;
  };
  const measured = {
    layout,
    seed,
    profile,
    train,
    delay: delay(),
    temple: delay('Temple'),
    sb: delay('SB'),
    unserved: queue(),
    overlaps,
    longest,
    car,
    track: S.counters.blockages,
    zone: S.counters.stood,
    halt: S.halt,
    base,
    clear,
    recovery,
    accounting: unaccounted(sim.context),
  };
  S.flags.external = true;
  const end = S.t;
  while (!S.halt && (S.pend.length || S.veh.length) && S.t - end < 1800) step();
  const drain = {
    seconds: S.t - end,
    waiting: S.pend.length,
    active: S.veh.length,
    overlaps,
    longest,
    halt: S.halt,
    accounting: unaccounted(sim.context),
    track: S.counters.blockages,
    zone: S.counters.stood,
  };
  console.log(JSON.stringify({ ...measured, drain }));
}
