// Parameters built from data/ must equal what the legacy engine held as literals.
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import { buildConstants, buildSwitches, buildVehicleTypes } from '../../src/simulation/parameters.ts';
import { legacyCore } from '../support/legacy.ts';

describe('parameters from data/ equal the legacy literals', () => {
  const legacy = legacyCore.createSim();
  it('controller, geometry and driver constants (K)', () =>
    expect(JSON.stringify(buildConstants())).toBe(JSON.stringify(legacy.K)));
  it('vehicle types', () => expect(JSON.stringify(buildVehicleTypes())).toBe(JSON.stringify(legacy.TYPES)));
  it('lane-change switch points', () => expect(JSON.stringify(buildSwitches())).toBe(JSON.stringify(legacy.SWITCH)));
  it('a fresh simulation has the legacy initial state', () => {
    const sim = createSim();
    expect(JSON.stringify(sim.S)).toBe(JSON.stringify(legacy.S));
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
