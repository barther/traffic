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
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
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

/** The turn table. Its head, rr, perm and yieldSB flags are the legacy engine's TURN table (legacy-core.cjs). */
const TURN = buildTurns();

/** One engine as the inventory reads it: what the faces display and what each turning movement is permitted. */
interface EngineView {
  create(): Loose;
  display(sim: Loose): Record<keyof DisplayedIndications, string>;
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
  // `locked=tc.rr&&(S.pre||S.zoneHold)`) and read only the head states, S.pre, S.zoneHold and the turn table.
  legacy: {
    create: () => legacyCore.createSim(),
    display: (sim) => legacyDisplay(sim.S),
    permissions: (sim) => movementPermissions({ S: sim.S, TURN } as unknown as Sim),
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

/** The documented discrepancies (KI-01, KI-02): during preemption at every stage, and during a stage-4 zone hold. */
const DOCUMENTED = [
  ...[1, 2, 3, 4].flatMap((s) => [
    `stage ${s}: EL shows ML=F while prohibited (preemption)`,
    `stage ${s}: WR shows M=G while prohibited (preemption)`,
  ]),
  'stage 4: EL shows ML=F while prohibited (zone hold)',
  'stage 4: WR shows M=G while prohibited (zone hold)',
].sort();

describe('inventory of display/permission discrepancies (trains at every stage, a stage-4 zone hold)', () => {
  it('migrated engine: finds exactly the documented ones (KI-01, KI-02), and no others', () =>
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
