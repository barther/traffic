// The regression baseline suite: every configuration whose results were captured from the original engine before
// the migration (scripts/legacy/capture-baselines.mjs) and which the migrated engine must reproduce exactly
// (tests/regression/*.test.ts).
//
// Kinds:
//   matrix  the page's acceptance-test scorecard (createSim().startTest for every test at every stage)
//   run     one headless study run (legacy sweetwater-study.js runOne) at full output precision
//   set     several seeds aggregated (legacy runSet)
//   trace   a scripted interactive session recorded step by step (support/scenario-driver.mjs)
//   webster Webster's cycle and splits for every documented profile (legacy webster)
//
// Configurations reuse the December 2026 study's plans, seeds and scenario definitions. Durations are shortened from
// the study's one hour where a shorter run already exercises the behavior, to keep the suite fast enough for CI.

export const SEEDS = [20261212, 71, 815, 2137, 4099, 90210, 31337, 5150, 777, 123457];
export const PROFILES = [
  '2023AM',
  '2023PM',
  '2031AM',
  '2031PM',
  '2033AM',
  '2033PM',
  '2051AM',
  '2051PM',
  '2053AM',
  '2053PM',
];

const plan = (name) => {
  const k = name[0];
  const max = name.slice(1).split('/').map(Number);
  return { max, split: k === 'S', noSBL: k === 'P' };
};
const late = (p) => p.startsWith('2051') || p.startsWith('2053');
const pm = (p) => p.endsWith('PM');
/** Best lefts-prohibited plan of the December study for each hour (2031/2033 reuse 2023, 2051 reuses 2053). */
export const bestP = (p) =>
  late(p) ? (pm(p) ? 'P75/24/8/8/12' : 'P75/24/8/8/16') : pm(p) ? 'P90/24/8/8/12' : 'P45/24/8/8/16';
export const bestS = (p) =>
  late(p) ? (pm(p) ? 'S90/24/32/8/16' : 'S90/24/24/8/22') : pm(p) ? 'S75/24/28/8/16' : 'S75/24/32/8/16';
export const bestC = (p) => (late(p) ? 'C60/28/8/8/16' : pm(p) ? 'C60/20/8/8/10' : 'C60/28/8/8/10');
/** The existing signal's maximum greens in the December runs: Webster's method. */
export const webster = (p) => ({ max: late(p) ? [76, 41, 6, 9, 12] : [58, 32, 6, 8, 10], split: false });
export const namedPlan = plan;

/** Railroad and failure scenarios, verbatim from the legacy study script's rail command. */
export function railScenarios() {
  return {
    'eastbound train': [{ type: 'train', dir: 1, at: 600 }],
    'westbound train': [{ type: 'train', dir: -1, at: 600 }],
    'two trains, 5 min apart': [
      { type: 'train', dir: 1, at: 600 },
      { type: 'train', dir: -1, at: 900 },
    ],
    'train every 20 min': [
      { type: 'train', dir: 1, at: 300 },
      { type: 'train', dir: -1, at: 1500 },
      { type: 'train', dir: 1, at: 2700 },
    ],
    'exit blocked during a train': [
      { type: 'train', dir: -1, at: 600 },
      { type: 'block', on: true, at: 640 },
      { type: 'block', on: false, at: 760 },
    ],
    'detector failure, whole hour': [{ type: 'fault', on: true, at: 0 }],
    'detector failure with a train': [
      { type: 'fault', on: true, at: 0 },
      { type: 'train', dir: -1, at: 600 },
    ],
    'vehicle stalled in the zone 60 s': [{ type: 'stall', at: 600, for: 60 }],
    'exit blocked 45 s of every 150 s': Array.from({ length: 24 }, (_, i) => [
      { type: 'block', on: true, at: 60 + i * 150 },
      { type: 'block', on: false, at: 105 + i * 150 },
    ]).flat(),
  };
}

/** The timing plans offered in the legacy page's Timing plan menu (PLAN_LIST). */
export const PAGE_PLANS = [
  { id: 'placeholder', name: 'Placeholder', max: [30, 24, 14, 14, 12], split: false },
  { id: 'split', name: 'Placeholder, Sweetwater split', max: [30, 24, 24, 14, 12], split: true },
  {
    id: 'P2023PM',
    name: '2023 PM, lefts prohibited (90/24/8/8/12)',
    max: [90, 24, 8, 8, 12],
    split: false,
    noSBL: true,
  },
  { id: 'S2023AM', name: '2023 AM, split (75/24/32/8/16)', max: [75, 24, 32, 8, 16], split: true, noSBL: false },
  {
    id: 'U2023AM',
    name: '2023 AM, US 78 left prohibited, Temple left waits (45/24/8/8/16)',
    max: [45, 24, 8, 8, 16],
    split: false,
    noSL: true,
    twHold: true,
    nlProt: true,
  },
];

function runs() {
  const out = [];
  const add = (id, o) => out.push({ kind: 'run', id, options: o });
  // A. Every documented profile at the existing signal, the detection pilot and the unified signal.
  PROFILES.forEach((p, i) => {
    const seed = SEEDS[i % SEEDS.length];
    add(`profile-${p}-stage1-placeholder`, { stage: 1, profile: p, plan: 'placeholder', seed, warm: 300, dur: 900 });
    add(`profile-${p}-stage3-webster`, {
      stage: 3,
      profile: p,
      plan: webster(p),
      planName: 'webster',
      seed,
      warm: 300,
      dur: 900,
    });
    add(`profile-${p}-stage4-${bestP(p)}`, {
      stage: 4,
      profile: p,
      plan: plan(bestP(p)),
      planName: bestP(p),
      seed,
      warm: 300,
      dur: 900,
    });
  });
  add('profile-2023AM-stage2', {
    stage: 2,
    profile: '2023AM',
    plan: 'placeholder',
    seed: SEEDS[0],
    warm: 300,
    dur: 900,
  });
  add('profile-2023PM-stage2', {
    stage: 2,
    profile: '2023PM',
    plan: 'placeholder',
    seed: SEEDS[1],
    warm: 300,
    dur: 900,
  });
  for (const st of [1, 2, 3, 4])
    add(`heavy-stage${st}`, { stage: st, profile: 'heavy', plan: 'placeholder', seed: SEEDS[st], warm: 120, dur: 600 });
  // B. Every kind of timing plan and plan option at the unified signal.
  const p = '2023AM';
  add('plan-placeholder', { stage: 4, profile: p, plan: 'placeholder', seed: SEEDS[2], warm: 300, dur: 900 });
  add('plan-split', { stage: 4, profile: p, plan: 'split', seed: SEEDS[2], warm: 300, dur: 900 });
  add('plan-nolefts', { stage: 4, profile: p, plan: 'nolefts', seed: SEEDS[2], warm: 300, dur: 900 });
  add('plan-asproposed-C', {
    stage: 4,
    profile: p,
    plan: plan(bestC(p)),
    planName: bestC(p),
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-split-S', {
    stage: 4,
    profile: p,
    plan: plan(bestS(p)),
    planName: bestS(p),
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-noTW', {
    stage: 4,
    profile: p,
    plan: { max: [45, 24, 8, 8, 16], split: false, noTW: true },
    planName: 'X-noTemple',
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-noSL', {
    stage: 4,
    profile: p,
    plan: { max: [45, 24, 8, 8, 16], split: false, noSL: true },
    planName: 'X-noUS78',
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-noSL-twHold', {
    stage: 4,
    profile: p,
    plan: { max: [45, 24, 8, 8, 16], split: false, noSL: true, twHold: true, nlProt: true },
    planName: 'X-noUS78-hold',
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-nlProt', {
    stage: 4,
    profile: p,
    plan: { max: [45, 24, 8, 8, 16], split: false, nlProt: true },
    planName: 'X-arrowonly',
    seed: SEEDS[2],
    warm: 300,
    dur: 900,
  });
  add('plan-ntor-false', {
    stage: 4,
    profile: '2023PM',
    plan: Object.assign(plan('P90/24/8/8/12'), { ntor: false }),
    planName: 'P90-ntor-off',
    seed: SEEDS[3],
    warm: 300,
    dur: 900,
  });
  add('plan-mainMin-12', {
    stage: 4,
    profile: '2023PM',
    plan: Object.assign(plan('P90/24/8/8/12'), { mainMin: 12 }),
    planName: 'P90-min12',
    seed: SEEDS[3],
    warm: 300,
    dur: 900,
  });
  add('plan-short-24', {
    stage: 4,
    profile: '2023PM',
    plan: plan('P24/16/6/6/8'),
    planName: 'P24/16/6/6/8',
    seed: SEEDS[4],
    warm: 300,
    dur: 900,
  });
  // C. Demand multipliers.
  add('load-0.5-stage4', {
    stage: 4,
    profile: '2023PM',
    load: 0.5,
    plan: plan('P90/24/8/8/12'),
    planName: 'P90/24/8/8/12',
    seed: SEEDS[5],
    warm: 300,
    dur: 900,
  });
  add('load-1.5-stage4', {
    stage: 4,
    profile: '2023PM',
    load: 1.5,
    plan: plan('P90/24/8/8/12'),
    planName: 'P90/24/8/8/12',
    seed: SEEDS[5],
    warm: 300,
    dur: 900,
  });
  add('load-1.25-stage1', {
    stage: 1,
    profile: '2053AM',
    load: 1.25,
    plan: webster('2053AM'),
    planName: 'webster',
    seed: SEEDS[5],
    warm: 300,
    dur: 900,
  });
  add('load-0.75-heavy', {
    stage: 3,
    profile: 'heavy',
    load: 0.75,
    plan: 'placeholder',
    seed: SEEDS[6],
    warm: 120,
    dur: 600,
  });
  // D. Geometry sensitivity options.
  add('geom-wlBay-61-stage3', {
    stage: 3,
    profile: '2023PM',
    plan: webster('2023PM'),
    planName: 'webster',
    wlBay: 61,
    seed: SEEDS[7],
    warm: 300,
    dur: 900,
  });
  add('geom-wlBay-61-stage4', {
    stage: 4,
    profile: '2023PM',
    plan: plan('P90/24/8/8/12'),
    planName: 'P90/24/8/8/12',
    wlBay: 61,
    seed: SEEDS[7],
    warm: 300,
    dur: 900,
  });
  add('geom-elBay-45-stage4', {
    stage: 4,
    profile: '2023AM',
    plan: plan('P45/24/8/8/16'),
    planName: 'P45/24/8/8/16',
    elBay: 45,
    seed: SEEDS[7],
    warm: 300,
    dur: 900,
  });
  add('geom-trackShift-stage1', {
    stage: 1,
    profile: '2023AM',
    plan: webster('2023AM'),
    planName: 'webster',
    trackShift: 2.1,
    seed: SEEDS[8],
    warm: 300,
    dur: 900,
  });
  add('geom-trackShift-stage4', {
    stage: 4,
    profile: '2023AM',
    plan: plan('P45/24/8/8/16'),
    planName: 'P45/24/8/8/16',
    trackShift: 2.1,
    seed: SEEDS[8],
    warm: 300,
    dur: 900,
  });
  // E. Railroad and failure scenarios, both arrangements, full hour, first seed.
  const rs = railScenarios();
  for (const st of [1, 4])
    for (const name of Object.keys(rs))
      add(`rail-${name.replace(/[^a-z0-9]+/gi, '-')}-stage${st}`, {
        stage: st,
        profile: '2023PM',
        plan: st === 4 ? plan('P90/24/8/8/12') : 'placeholder',
        planName: st === 4 ? 'P90/24/8/8/12' : 'existing',
        seed: SEEDS[0],
        events: rs[name],
      });
  add('rail-fault-stage3', {
    stage: 3,
    profile: '2023PM',
    plan: webster('2023PM'),
    planName: 'webster',
    seed: SEEDS[1],
    warm: 300,
    dur: 900,
    events: [
      { type: 'fault', on: true, at: 100 },
      { type: 'train', dir: 1, at: 300 },
    ],
  });
  add('rail-trainEvery-stage4', {
    stage: 4,
    profile: '2023AM',
    plan: plan('P45/24/8/8/16'),
    planName: 'P45/24/8/8/16',
    trainEvery: 600,
    seed: SEEDS[2],
    warm: 300,
    dur: 1500,
  });
  add('rail-trainEvery-stage1', {
    stage: 1,
    profile: '2023AM',
    plan: webster('2023AM'),
    planName: 'webster',
    trainEvery: 450,
    seed: SEEDS[2],
    warm: 300,
    dur: 1500,
  });
  // F. Seed reproducibility and independence of arrival streams.
  for (let i = 0; i < 5; i++)
    add(`seed-${SEEDS[i]}`, {
      stage: 4,
      profile: '2023AM',
      plan: plan('P45/24/8/8/16'),
      planName: 'P45/24/8/8/16',
      seed: SEEDS[i],
      warm: 300,
      dur: 900,
    });
  return out;
}

function sets() {
  return [
    {
      kind: 'set',
      id: 'set-validate-2023AM-stage1',
      options: { stage: 1, profile: '2023AM', plan: 'placeholder', seeds: 3, dur: 900 },
    },
    {
      kind: 'set',
      id: 'set-validate-2023PM-stage3',
      options: { stage: 3, profile: '2023PM', plan: webster('2023PM'), planName: 'webster', seeds: 3, dur: 900 },
    },
    {
      kind: 'set',
      id: 'set-final-2023AM-P',
      options: {
        stage: 4,
        profile: '2023AM',
        plan: plan('P45/24/8/8/16'),
        planName: 'P45/24/8/8/16',
        seeds: 3,
        dur: 900,
      },
    },
    {
      kind: 'set',
      id: 'set-bay-2023PM-stage4',
      options: {
        tag: 'bay',
        wlBay: 61,
        stage: 4,
        profile: '2023PM',
        plan: plan('P90/24/8/8/12'),
        planName: 'P90/24/8/8/12',
        seeds: 2,
        dur: 900,
      },
    },
  ];
}

function traces() {
  const P2023PM = PAGE_PLANS[2];
  return [
    {
      kind: 'trace',
      id: 'trace-page-startup-stage1',
      // Exactly what the page did on load: one tracked southbound car, 2023 PM demand, 40 s advanced, then running.
      spec: {
        setup: [
          { do: 'send', path: 'SB', type: 'car', opts: { cautious: true, tracked: true } },
          { do: 'traffic', value: 'p:2023PM' },
          { do: 'advance', value: 40 },
        ],
        actions: [],
        duration: 600,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage4-light-synthetic',
      spec: {
        setup: [
          { do: 'stage', value: 4 },
          { do: 'traffic', value: '1' },
        ],
        actions: [
          { at: 120, do: 'send', path: 'TL', type: 'car' },
          { at: 125, do: 'send', path: 'TR', type: 'car' },
        ],
        duration: 600,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage2-heavy-recall8',
      spec: {
        setup: [
          { do: 'stage', value: 2 },
          { do: 'recall', value: 8 },
          { do: 'traffic', value: '2' },
        ],
        actions: [{ at: 200, do: 'send', path: 'SB', type: 'bus', opts: { cautious: true, tracked: true } }],
        duration: 600,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage4-plan-train-block-fault',
      spec: {
        setup: [
          { do: 'stage', value: 4 },
          { do: 'plan', plan: P2023PM, label: P2023PM.name },
          { do: 'traffic', value: 'p:2023PM' },
        ],
        actions: [
          { at: 30, do: 'send', path: 'NB', type: 'car' },
          { at: 31, do: 'send', path: 'TL', type: 'car' },
          { at: 32, do: 'send', path: 'TR', type: 'car' },
          { at: 33, do: 'send', path: 'SB', type: 'moto', opts: { cautious: true, tracked: true } },
          { at: 60, do: 'train', dir: 1 },
          { at: 200, do: 'blocked', value: true },
          { at: 260, do: 'blocked', value: false },
          { at: 300, do: 'fault', value: true },
          { at: 420, do: 'fault', value: false },
          { at: 450, do: 'train', dir: -1 },
          { at: 455, do: 'train', dir: 1 },
        ],
        duration: 900,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage3-trains-fault',
      spec: {
        setup: [
          { do: 'stage', value: 3 },
          { do: 'traffic', value: 'p:2031PM' },
          { do: 'load', value: 1.25 },
        ],
        actions: [
          { at: 50, do: 'train', dir: -1 },
          { at: 400, do: 'fault', value: true },
          { at: 410, do: 'train', dir: 1 },
          { at: 700, do: 'fault', value: false },
        ],
        duration: 900,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage4-U-plan-2023AM',
      spec: {
        setup: [
          { do: 'stage', value: 4 },
          { do: 'plan', plan: PAGE_PLANS[4], label: PAGE_PLANS[4].name },
          { do: 'traffic', value: 'p:2023AM' },
        ],
        actions: [{ at: 300, do: 'plan', plan: PAGE_PLANS[3], label: PAGE_PLANS[3].name }],
        duration: 900,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-watch-zone-stall-stage4',
      // Selecting a scorecard cell ran the test on the page's own simulation, whose plan the user may have changed.
      spec: {
        setup: [
          { do: 'plan', plan: PAGE_PLANS[1], label: PAGE_PLANS[1].name },
          { do: 'startTest', stage: 4, id: 'zone-stall' },
        ],
        actions: [],
        duration: 400,
        every: 2,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage1-2053PM-load150-train',
      spec: {
        setup: [
          { do: 'stage', value: 1 },
          { do: 'traffic', value: 'p:2053PM' },
          { do: 'load', value: 1.5 },
        ],
        actions: [
          { at: 100, do: 'train', dir: -1 },
          { at: 500, do: 'stage', value: 2 },
          { at: 501, do: 'traffic', value: 'p:2053AM' },
        ],
        duration: 900,
        every: 5,
      },
    },
    {
      kind: 'trace',
      id: 'trace-stage4-split-heavy-seed71',
      spec: {
        seed: 71,
        setup: [
          { do: 'stage', value: 4 },
          { do: 'plan', plan: PAGE_PLANS[3], label: PAGE_PLANS[3].name },
          { do: 'traffic', value: '2' },
        ],
        actions: [{ at: 240, do: 'train', dir: -1 }],
        duration: 700,
        every: 5,
      },
    },
  ];
}

/** Recall settings captured for the scorecard (the page's slider runs from 4 to 16 s and only step 02 uses it). */
export const RECALLS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

export function buildSuite() {
  return {
    matrix: { recallFull: 5, recalls: RECALLS },
    runs: runs(),
    sets: sets(),
    traces: traces(),
    webster: PROFILES,
  };
}
