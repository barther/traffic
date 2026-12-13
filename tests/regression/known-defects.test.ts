// Preserved discrepancies between what the signals display and what the engine permits. The migration keeps them on
// purpose (a behaviour-preserving baseline) and these tests demonstrate them on both the legacy and the migrated
// engine. Correcting either one is a separate, independently reviewable change: update docs/engineering/known-issues.md
// and these expectations in that change.
//
//   KI-01  The eastbound US 78 left-turn faces show a flashing yellow arrow during railroad preemption, while the engine
//          prohibits the movement (it turns toward the tracks).
//   KI-02  The westbound US 78 right turn is held during preemption while its controlling ball shows green; the model
//          displays no blank-out NO RIGHT TURN sign.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { displayedIndications, type DisplayedIndications } from '../../src/signals/display.ts';
import { movementPermission, movementPermissions } from '../../src/signals/permissions.ts';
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

describe('inventory of display/permission discrepancies', () => {
  it('finds exactly the documented ones (KI-01, KI-02), at every stage, and no others', () => {
    const found = new Set<string>();
    for (const stage of [1, 2, 3, 4])
      for (const dir of [1, -1])
        for (const traffic of [1, 2]) {
          const sim = createSim();
          sim.setStage(stage);
          sim.S.flags.traffic = traffic;
          sim.advance(120);
          sim.addTrain(dir);
          for (let i = 0; i < 4000; i++) {
            sim.step();
            const d = displayedIndications(sim.S);
            for (const [m, perm] of Object.entries(movementPermissions(sim.context))) {
              const face = d[FACE[m]];
              const showsGo = face === 'G' || face === 'F';
              const showsStop = face === 'R';
              const allowed = perm === 'protected' || perm === 'permitted';
              if ((perm === 'prohibited' && showsGo) || (allowed && showsStop))
                found.add(
                  `stage ${stage}: ${m} shows ${FACE[m]}=${face} while ${perm} (${sim.S.pre ? 'preemption' : sim.S.zoneHold ? 'zone hold' : 'normal'})`,
                );
            }
          }
        }
    const expected = [1, 2, 3, 4].flatMap((s) => [
      `stage ${s}: EL shows ML=F while prohibited (preemption)`,
      `stage ${s}: WR shows M=G while prohibited (preemption)`,
    ]);
    expect([...found].sort()).toEqual(expected.sort());
  });
});
