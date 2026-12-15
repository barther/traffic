// Preserved discrepancies between what the signals display and what the engine permits. The migration keeps them on
// purpose (a behaviour-preserving baseline) and these tests demonstrate them on both the legacy and the migrated
// engine. Correcting either one is a separate, independently reviewable change: update docs/engineering/known-issues.md
// and these expectations in that change.
//
//   KI-01  The eastbound US 78 left-turn faces show a flashing yellow arrow while the engine prohibits the movement (it
//          turns toward the tracks): during railroad preemption, and at stage 4 while a vehicle standing in the track
//          clearance zone holds the zone (zone hold).
//   KI-02  The westbound US 78 right turn is held in the same conditions while its controlling ball shows green; the
//          model displays no blank-out NO RIGHT TURN sign.
//
// Both follow from one rule: turns toward the railroad are locked during preemption and during a zone hold
// (turnLocked in src/signals/permissions.ts), while US 78 keeps its green.
//
//   KI-22  The drawn crossing gate arms trail the engine's gate state: the page lowers them 14 s (unified signal) or
//          5 s after preemption starts, while the engine counts the gates as down at 12 s or 3 s (gateOn()).
//   KI-24  Under a lefts-prohibited plan at stage 4 the northbound left face shows a flashing yellow arrow while the
//          engine holds that left except on its green arrow (K.nlProt), and the southbound left face shows one for a
//          left the plan removes from demand (K.noSBL or K.noSL).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPinnedSim as createSim } from './support/pinned.ts';
import { gateOn } from '../../src/signals/crossing.ts';
import {
  displayedIndications,
  flasherPhase,
  gateArmTarget,
  type DisplayedIndications,
} from '../../src/signals/display.ts';
import { movementPermission, movementPermissions, type MovementPermission } from '../../src/signals/permissions.ts';
import { buildTurns } from '../../src/simulation/parameters.ts';
import type { Sim } from '../../src/simulation/types.ts';
import { legacyDisplay } from './support/scenario-driver.mjs';
import { legacyCore, type Loose } from '../support/legacy.ts';

/** The face a driver making each movement reads. */
const FACE: Record<string, keyof DisplayedIndications> = {
  EL: 'ML',
  WL: 'ML',
  ER: 'M',
  WR: 'M',
  NL: 'NLA',
  NR: 'XN',
  SR: 'SB',
  SL: 'SBL',
};

/** Runs both engines in lockstep into a preemption and returns the first step at which preemption is active. */
function intoPreemption(stage: number, dir: number): { sim: ReturnType<typeof createSim>; legacy: Loose } {
  const sim = createSim();
  const legacy = legacyCore.createSim();
  for (const s of [sim, legacy]) {
    s.setStage(stage);
    s.advance(60);
    s.addTrain(dir);
  }
  for (let i = 0; i < 4000 && !sim.S.pre; i++) {
    sim.step();
    legacy.step();
  }
  // Let the clearance interval end so US 78 is back on green with the left arrow red.
  for (let i = 0; i < 4000 && !(sim.S.heads.M.s === 'G' && sim.S.heads.ML.s === 'R'); i++) {
    sim.step();
    legacy.step();
  }
  return { sim, legacy };
}

describe('KI-01: eastbound US 78 left shows a flashing yellow arrow while prohibited during preemption', () => {
  for (const stage of [1, 2, 3, 4])
    for (const dir of [1, -1])
      it(`stage ${stage}, ${dir > 0 ? 'eastbound' : 'westbound'} train`, () => {
        const { sim, legacy } = intoPreemption(stage, dir);
        expect(sim.S.pre).toBeTruthy();
        // Migrated engine: display and permission layers disagree.
        expect(displayedIndications(sim.S).ML).toBe('F');
        expect(movementPermission(sim.context, 'EL')).toBe('prohibited');
        // Legacy engine, same instant: the original page drew the same flashing yellow arrow while it held the turn.
        expect(legacy.S.pre).toBeTruthy();
        expect(legacyDisplay(legacy.S).ML).toBe('F');
      });
});

describe('KI-02: westbound US 78 right is held during preemption under a green ball', () => {
  it('stage 4', () => {
    const { sim, legacy } = intoPreemption(4, -1);
    expect(displayedIndications(sim.S).M).toBe('G');
    expect(movementPermission(sim.context, 'WR')).toBe('prohibited');
    expect(legacyDisplay(legacy.S).M).toBe('G');
  });
});

/** Runs both engines in lockstep into a stage-4 zone hold (the scorecard's zone-stall test) with US 78 on green. */
function intoZoneHold(): { sim: ReturnType<typeof createSim>; legacy: Loose } {
  const sim = createSim();
  const legacy = legacyCore.createSim();
  for (const s of [sim, legacy]) {
    s.setStage(4);
    s.startTest('zone-stall');
  }
  for (let i = 0; i < 12000 && !(sim.S.zoneHold && sim.S.heads.M.s === 'G' && sim.S.heads.ML.s === 'R'); i++) {
    sim.step();
    legacy.step();
  }
  return { sim, legacy };
}

describe('KI-01 and KI-02 during a stage-4 zone hold (a vehicle standing in the track clearance zone)', () => {
  it('eastbound left shows a flashing yellow arrow and westbound right a green ball while both are prohibited', () => {
    const { sim, legacy } = intoZoneHold();
    expect(sim.S.zoneHold).toBeTruthy();
    expect(sim.S.pre).toBeNull();
    const d = displayedIndications(sim.S);
    expect({ ML: d.ML, M: d.M }).toEqual({ ML: 'F', M: 'G' });
    expect(movementPermission(sim.context, 'EL')).toBe('prohibited');
    expect(movementPermission(sim.context, 'WR')).toBe('prohibited');
    // Legacy engine, same instant: the original page drew the same faces during the same zone hold.
    expect(legacy.S.zoneHold).toBeTruthy();
    expect(legacy.S.pre).toBeNull();
    const l = legacyDisplay(legacy.S);
    expect({ ML: l.ML, M: l.M }).toEqual({ ML: 'F', M: 'G' });
  });
});

/**
 * One hour at stage 4 on 2023 AM design-hour traffic (seed 71), set up in the page's order (traffic, profile, stage),
 * under the given plan options, on one engine. Counts the steps the southbound and northbound left faces show a
 * flashing yellow arrow, the southbound-left vehicles, and the northbound lefts that crossed their stop line while
 * their face showed a flashing yellow arrow or a green arrow.
 */
function leftsHour(sim: Loose, options: Record<string, boolean>, display: (sim: Loose) => Record<string, string>) {
  sim.S.seed = 71;
  sim.S.flags.traffic = 3;
  sim.S.profile = '2023AM';
  sim.setStage(4);
  Object.assign(sim.K, options);
  const stop = TURN.NL!.stop;
  const prev = new Map<unknown, number>();
  const southboundLefts = new Set<unknown>();
  const out = { sblFlashing: 0, nlaFlashing: 0, southboundLefts: 0, nlOnFlashing: 0, nlOnGreenArrow: 0 };
  for (let i = 0; i < 72000; i++) {
    sim.step();
    const d = display(sim);
    if (d.SBL === 'F') out.sblFlashing++;
    if (d.NLA === 'F') out.nlaFlashing++;
    for (const v of sim.S.veh as Loose[]) {
      if (v.path === 'SL') southboundLefts.add(v);
      if (v.path !== 'NL') continue;
      const before = prev.get(v);
      if (before !== undefined && before <= stop && v.x > stop) {
        if (d.NLA === 'F') out.nlOnFlashing++;
        else if (d.NLA === 'G') out.nlOnGreenArrow++;
      }
      prev.set(v, v.x);
    }
  }
  out.southboundLefts = southboundLefts.size;
  return out;
}

describe('KI-24: under a lefts-prohibited plan the left faces show flashing yellow arrows for held or removed lefts', () => {
  const MIGRATED = (sim: Loose) => displayedIndications(sim.S) as unknown as Record<string, string>;
  const LEGACY = (sim: Loose) => legacyDisplay(sim.S) as Record<string, string>;

  it('as the page sets a lefts-prohibited plan (noSBL with nlProt): both faces flash, no southbound left exists and no northbound left turns on the flashing arrow; same on the legacy engine', () => {
    const got = leftsHour(createSim(), { noSBL: true, nlProt: true }, MIGRATED);
    expect(got.sblFlashing).toBeGreaterThan(0);
    expect(got.southboundLefts).toBe(0);
    expect(got.nlaFlashing).toBeGreaterThan(0);
    expect(got.nlOnFlashing).toBe(0);
    expect(got.nlOnGreenArrow).toBeGreaterThan(0);
    expect(leftsHour(legacyCore.createSim(), { noSBL: true, nlProt: true }, LEGACY)).toEqual(got);
  });

  it('without the options the faces mean what they show: southbound lefts exist and northbound lefts turn on the flashing yellow arrow (both engines)', () => {
    const got = leftsHour(createSim(), {}, MIGRATED);
    expect(got.southboundLefts).toBeGreaterThan(0);
    expect(got.nlOnFlashing).toBeGreaterThan(0);
    expect(leftsHour(legacyCore.createSim(), {}, LEGACY)).toEqual(got);
  });

  it('movementPermission reports the held lefts as prohibited at those instants', () => {
    const sim = createSim();
    sim.setStage(4);
    Object.assign(sim.K, { noSBL: true, nlProt: true });
    sim.S.flags.traffic = 2;
    let both = 0;
    for (let i = 0; i < 12000; i++) {
      sim.step();
      const d = displayedIndications(sim.S);
      if (d.NLA === 'F') expect(movementPermission(sim.context, 'NL')).toBe('prohibited');
      if (d.SBL === 'F') expect(movementPermission(sim.context, 'SL')).toBe('prohibited');
      if (d.NLA === 'F' && d.SBL === 'F') both++;
    }
    expect(both).toBeGreaterThan(0);
  });
});

/** The turn table. Its head, rr, perm and yieldSB flags are the legacy engine's TURN table (legacy-core.cjs). */
const TURN = buildTurns();

/** One engine as the inventory reads it: what the faces display and what each turning movement is permitted. */
interface EngineView {
  create(): Loose;
  // The faces of the legacy page (the keys of FACE). The migrated display also has the faces over single lanes
  // (EBL, WBL, WBR), which the legacy page did not have and these versions show as ML and M.
  display(sim: Loose): Partial<Record<keyof DisplayedIndications, string>>;
  permissions(sim: Loose): Record<string, MovementPermission>;
}

const ENGINES: Record<'migrated' | 'legacy', EngineView> = {
  migrated: {
    create: createSim,
    display: (sim) => displayedIndications(sim.S),
    permissions: (sim) => movementPermissions(sim.context),
  },
  // The legacy page's display code (legacyDisplay), and the permission rules of src/signals/permissions.ts applied to
  // the legacy state: they reproduce the legacy engine's inline expressions (for the turn lock,
  // `locked=tc.rr&&(S.pre||S.zoneHold)`; for the plan's held lefts, the K.noSBL/noSL demand filter and the K.nlProt
  // hold) and read only the head states, S.pre, S.zoneHold, S.stage, those K options and the turn table.
  legacy: {
    create: () => legacyCore.createSim(),
    display: (sim) => legacyDisplay(sim.S),
    permissions: (sim) => movementPermissions({ S: sim.S, K: sim.K, TURN } as unknown as Sim),
  },
};

interface Scenario {
  start(sim: Loose): void;
  steps: number;
}

/** Trains at every stage, in both directions, with light and heavy traffic; and a stage-4 zone hold. */
const SCENARIOS: Scenario[] = [
  ...[1, 2, 3, 4].flatMap((stage) =>
    [1, -1].flatMap((dir) =>
      [1, 2].map((traffic): Scenario => ({
        start(sim) {
          sim.setStage(stage);
          sim.S.flags.traffic = traffic;
          sim.advance(120);
          sim.addTrain(dir);
        },
        steps: 4000,
      })),
    ),
  ),
  {
    start(sim) {
      sim.setStage(4);
      sim.startTest('zone-stall');
    },
    steps: 12000,
  },
  // Lefts-prohibited plans at stage 4 (the page's plan menu sets nlProt with noSBL; noSL alone is a study option),
  // without and with a train.
  ...[{ noSBL: true, nlProt: true }, { noSL: true }].flatMap((options) =>
    [0, 1].map((dir): Scenario => ({
      start(sim) {
        sim.setStage(4);
        Object.assign(sim.K, options);
        sim.S.flags.traffic = 2;
        sim.advance(120);
        if (dir) sim.addTrain(dir);
      },
      steps: 4000,
    })),
  ),
];

/** Every discrepancy between displayed indications and movement permissions seen in the scenarios, sorted. */
function inventory(engine: EngineView): string[] {
  const found = new Set<string>();
  for (const sc of SCENARIOS) {
    const sim = engine.create();
    sc.start(sim);
    for (let i = 0; i < sc.steps; i++) {
      sim.step();
      const S = sim.S;
      const d = engine.display(sim);
      for (const [m, perm] of Object.entries(engine.permissions(sim))) {
        const face = d[FACE[m]];
        const showsGo = face === 'G' || face === 'F';
        const showsStop = face === 'R';
        const allowed = perm === 'protected' || perm === 'permitted';
        if ((perm === 'prohibited' && showsGo) || (allowed && showsStop))
          found.add(
            `stage ${S.stage}: ${m} shows ${FACE[m]}=${face} while ${perm} (${S.pre ? 'preemption' : S.zoneHold ? 'zone hold' : 'normal'})`,
          );
      }
    }
  }
  return [...found].sort();
}

/**
 * The documented discrepancies: KI-01 and KI-02 during preemption at every stage and during a stage-4 zone hold; KI-24
 * under a lefts-prohibited plan at stage 4.
 */
const DOCUMENTED = [
  ...[1, 2, 3, 4].flatMap((s) => [
    `stage ${s}: EL shows ML=F while prohibited (preemption)`,
    `stage ${s}: WR shows M=G while prohibited (preemption)`,
  ]),
  'stage 4: EL shows ML=F while prohibited (zone hold)',
  'stage 4: WR shows M=G while prohibited (zone hold)',
  'stage 4: NL shows NLA=F while prohibited (normal)',
  'stage 4: SL shows SBL=F while prohibited (normal)',
].sort();

describe('inventory of display/permission discrepancies (trains at every stage, a stage-4 zone hold, lefts-prohibited plans)', () => {
  it('migrated engine: finds exactly the documented ones (KI-01, KI-02, KI-24), and no others', () =>
    expect(inventory(ENGINES.migrated)).toEqual(DOCUMENTED));

  it('legacy engine: finds exactly the same ones', () => expect(inventory(ENGINES.legacy)).toEqual(DOCUMENTED));
});

describe("KI-22: the drawn gate arms trail the engine's gate state by 2 s", () => {
  /** Seconds after preemption starts at which the engine counts the gates as down, and the page lowers the arms. */
  function gateTimes(stage: number): { engine: number; drawn: number } {
    const sim = createSim();
    sim.setStage(stage);
    sim.advance(60);
    sim.addTrain(1);
    let engine = NaN;
    let drawn = NaN;
    for (let i = 0; i < 8000 && (Number.isNaN(engine) || Number.isNaN(drawn)); i++) {
      sim.step();
      const pre = sim.S.pre;
      if (!pre) continue;
      if (Number.isNaN(engine) && gateOn(sim.context)) engine = sim.S.t - pre.start;
      if (Number.isNaN(drawn) && gateArmTarget(sim.S) === 1) drawn = sim.S.t - pre.start;
    }
    return { engine, drawn };
  }

  for (const [stage, engine, drawn] of [
    [1, 3, 5],
    [2, 3, 5],
    [3, 3, 5],
    [4, 12, 14],
  ])
    it(`stage ${stage}: gates down for the engine at ${engine} s, drawn down from ${drawn} s`, () => {
      const got = gateTimes(stage);
      // Each is the first step at or past its threshold, so it lands within one 0.05 s step of it.
      expect(got.engine).toBeGreaterThanOrEqual(engine);
      expect(got.engine).toBeLessThan(engine + 0.05 + 1e-9);
      expect(got.drawn).toBeGreaterThanOrEqual(drawn);
      expect(got.drawn).toBeLessThan(drawn + 0.05 + 1e-9);
      expect(got.drawn - got.engine).toBeCloseTo(2, 6);
    });

  it('the legacy page has the same two rules: gateOn at +12/+3, and the arms at +14/+5 in both renderers', () => {
    const page = readFileSync(new URL('../../legacy/sweetwater-signal-demo.html', import.meta.url), 'utf8');
    expect(page).toContain('function gateOn(){ return !!S.pre && S.t>=S.pre.start+(S.stage===4?12:3); }');
    expect(page).toContain('var target=S.pre&&t>=S.pre.start+(st===4?14:5)?1:0; gateG+=(target-gateG)*0.12;');
    expect(page).toContain('var target=S.pre&&S.t>=S.pre.start+(st===4?14:5)?1:0; gateG+=(target-gateG)*0.06;');
  });

  it('the flashers alternate every 0.5 s of simulated time during preemption and are dark otherwise', () => {
    expect(flasherPhase({ pre: null, t: 10 })).toBe(-1);
    const pre = { start: 0 } as NonNullable<Parameters<typeof flasherPhase>[0]['pre']>;
    expect([10, 10.25, 10.5, 10.75, 11].map((t) => flasherPhase({ pre, t }))).toEqual([0, 0, 1, 1, 0]);
  });
});
