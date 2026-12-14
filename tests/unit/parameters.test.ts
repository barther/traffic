// Parameters built from data/ must equal what the legacy engine held as literals.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { DEMAND_MIX, buildConstants, buildSwitches, buildVehicleTypes } from '../../src/simulation/parameters.ts';
import { LEGACY_SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { ROOT, legacyCore } from '../support/legacy.ts';

describe('parameters from data/ equal the legacy literals', () => {
  const legacy = legacyCore.createSim();
  it('controller, geometry and driver constants (K)', () =>
    expect(JSON.stringify(buildConstants())).toBe(JSON.stringify(legacy.K)));
  it('vehicle types', () => expect(JSON.stringify(buildVehicleTypes())).toBe(JSON.stringify(legacy.TYPES)));
  it('lane-change switch points', () => expect(JSON.stringify(buildSwitches())).toBe(JSON.stringify(legacy.SWITCH)));
  it('demand mix and headway rule (literals in the legacy spawnProfile and spawnAuto)', () => {
    // The legacy engine wrote these inside its arrival rules, where no object exposes them, so its source text is the
    // reference: each data value, printed as JavaScript prints a number (the shortest text that reads back as the same
    // double), must stand exactly where the legacy literal stood, with the same comparison.
    const src = readFileSync(resolve(ROOT, 'legacy/engine/legacy-core.cjs'), 'utf8');
    const p = DEMAND_MIX.profile;
    const s = DEMAND_MIX.synthetic;
    const busLeg = p.busLegs.map((l) => `LEG[k]==='${l}'`).join('||');
    const expected = [
      `(r2<${p.motoBelow}?'moto':((${busLeg})&&r2<${p.busBelow}?'bus':'car'))`,
      `else if(k==='SB'){ e.cautious=r2>${p.cautiousAbove};`,
      `S.next[k]+=mean>${p.evenSpacingMax}?${p.minHeadway}-Math.log(1-rgen(k))*(mean-${p.minHeadway}):mean;`,
      `if(k==='EB0'){ if(r1<${s.EB0.busBelow}) e.type='bus'; else if(tr&&r2<${s.EB0.leftBelow}) e.turn='EL'; }`,
      `else if(k==='WB0'){ if(r1<${s.WB0.busBelow}) e.type='bus'; else if(tr&&r2<${s.WB0.leftBelow}) e.turn='WL'; ` +
        `else if(tr&&r2<${s.WB0.rightBelow}) e.turn='WR'; }`,
      `else if(k==='SB'){ e.type=r1<${s.SB.busBelow}?'bus':(r1<${s.SB.motoBelow}?'moto':'car'); ` +
        `e.cautious=r2<${s.SB.cautiousBelow}; }`,
      `else if(k==='TP') e.lr=r1<${s.TP.leftBelow}?'L':'R';`,
    ];
    expect(expected.filter((x) => !src.includes(x))).toEqual([]);
  });
  it('a fresh simulation of version 1.0.0 has the legacy initial state', () => {
    const sim = createSim({ version: LEGACY_SIMULATION_VERSION });
    expect(JSON.stringify(sim.S)).toBe(JSON.stringify(legacy.S));
  });
  it('a fresh simulation of the default version adds only the counters of its corrections (KI-27: trackMargin)', () => {
    const sim = createSim();
    const { trackMargin, ...counters } = sim.S.counters;
    expect(trackMargin).toBe(0);
    expect(JSON.stringify({ ...sim.S, counters })).toBe(JSON.stringify(legacy.S));
  });
  it('every simulation gets its own copy of the parameters', () => {
    const a = createSim();
    const b = createSim();
    a.K.mainMax = 999;
    a.SWITCH.WL!.at = 1;
    expect(b.K.mainMax).not.toBe(999);
    expect(b.SWITCH.WL!.at).not.toBe(1);
  });
});
