// node scripts/site/recovery-check.ts revised [first index] [stride] [horizon in seconds]
// proposed = 3.1.0, revised = 3.1.1, storage = 3.1.2, stagger = 3.1.3, hold = 3.1.4. Keep the 900 s snapshot fixed. Optional
// extended train runs retain full arrivals until both recovery measures are observed.
// Each seed has AM, PM, AM+T3, PM+T3. Full demand for 900 s, then drain separately.
import { callObservedTrain } from '../../src/signals/preemption.ts';
import { setUp } from './footprint-audit.ts';
import { findOverlaps } from '../../src/site/footprints.ts';
import { applyWorkspacePlan } from '../../src/campaign/model.ts';
import { unaccounted } from '../../src/simulation/movements.ts';

const [layout, first = '0', stride = '1', horizon = '900'] = process.argv.slice(2);
if (
  !['existing', 'current', 'proposed', 'revised', 'storage', 'stagger', 'hold'].includes(layout) ||
  !Number.isSafeInteger(+first) ||
  +first < 0 ||
  +first >= 24 ||
  !Number.isSafeInteger(+stride) ||
  +stride < 1 ||
  !Number.isSafeInteger(+horizon) ||
  +horizon < 900
)
  throw Error(
    'Expected existing, current, proposed, revised, storage, stagger or hold, optional index 0–23, positive stride and horizon >=900',
  );
const stage = layout === 'existing' ? 1 : 4;
for (let index = +first; index < 24; index += +stride) {
  const seed = 20261212 + Math.floor(index / 4),
    profile = index % 2 ? '2023PM' : '2023AM',
    train = index % 4 >= 2;
  const { sim, live } = setUp({
    simulation:
      layout === 'hold'
        ? '3.1.4'
        : layout === 'stagger'
          ? '3.1.3'
          : layout === 'storage'
            ? '3.1.2'
            : layout === 'current'
              ? '3.0.1'
              : layout === 'revised'
                ? '3.1.1'
                : '3.1.0',
    seed,
    profile,
    stage,
    duration: +horizon,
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
  // Same lifecycle as study/runner/run.ts. The study samples transitions
  // immediately, then checks every 100 steps starting at i=0 (after step).
  // Keep the earlier, stricter Path A diagnostic alongside it for comparison.
  let studyBase = 0,
    release = 0,
    studyRecovery: number | null = null;
  const advance = (i: number) => {
    const call = train && i === 300 / K.dt;
    if (call) {
      base = queue();
      if (!callObservedTrain(sim.context, 'T3')) throw Error('T3 rejected');
    }
    const pre = !!S.pre;
    step();
    if (call) studyBase = queue();
    if (pre && !S.pre) release = S.t;
    if (release && studyRecovery === null && (i % 100 === 0 || (!S.pre && pre)) && queue() <= studyBase + 2)
      studyRecovery = S.t - release;
    if (train && i >= 300 / K.dt && !sim.gateOn() && !S.trains.length && !clear) clear = S.t;
    if (clear && recovery === null && (i + 1) % (5 / K.dt) === 0 && queue() <= base) recovery = S.t - clear;
  };
  let i = 0;
  for (; i < 900 / K.dt && !S.halt; i++) advance(i);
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
    studyBase,
    release,
    studyRecovery,
    accounting: unaccounted(sim.context),
  };
  for (; train && i < +horizon / K.dt && !S.halt && (recovery === null || studyRecovery === null); i++) advance(i);
  const sustained = {
    until: S.t,
    recovery,
    studyRecovery,
    queue: queue(),
    conflict: S.conflict,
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
  console.log(JSON.stringify({ ...measured, sustained, drain }));
}
