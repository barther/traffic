// Behaviour versions: the engine runs the version it is created with, 1.0.0 applies no correction, every correction a
// version lists is a known correction tied to a known issue, and the study runner and the page pass the version on.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim } from '../../src/simulation/engine.ts';
import {
  behaviorOf,
  CORRECTIONS,
  isSimulationVersion,
  IN_DEVELOPMENT,
  LEGACY_SIMULATION_VERSION,
  PAGE_SIMULATION_VERSION,
  SIMULATION_VERSION,
  SIMULATION_VERSIONS,
  type CorrectionId,
  type SimulationVersion,
} from '../../src/simulation/version.ts';
import { expandConfig, validateOverrides, validateRunOptions, type StudyConfig } from '../../study/runner/config.ts';
import { engineInfo, shortHash } from '../../study/runner/output.ts';
import { runOne, type EngineFactory } from '../../study/runner/run.ts';
import { ROOT } from '../support/legacy.ts';

const KNOWN_ISSUES = readFileSync(`${ROOT}/docs/engineering/known-issues.md`, 'utf8');

describe('behaviour versions', () => {
  it('1.0.0 is the legacy version and applies no correction', () => {
    expect(LEGACY_SIMULATION_VERSION).toBe('1.0.0');
    expect(behaviorOf('1.0.0').corrections).toEqual([]);
  });

  it('the default version is a known version', () => {
    expect(isSimulationVersion(SIMULATION_VERSION)).toBe(true);
    expect(behaviorOf().version).toBe(SIMULATION_VERSION);
  });

  it('2.0.0 is released and the default, with every correction of the correctness release', () => {
    expect(SIMULATION_VERSION).toBe('2.0.0');
    // The page opens the simulation on the reconstructed site; studies, the API and published results keep 2.0.0.
    expect(PAGE_SIMULATION_VERSION).toBe('3.0.4');
    expect(IN_DEVELOPMENT).toContain(PAGE_SIMULATION_VERSION);
    // 3.0.0, the geographic reconstruction, is in development: selectable, never the default, never published.
    expect(IN_DEVELOPMENT).toEqual(['3.0.0', '3.0.1', '3.0.2', '3.0.3', '3.0.4']);
    // It keeps every correction of 2.0.0 and adds its own (KI-34: the taper of a turn lane; KI-35: observed trains).
    expect([...behaviorOf('3.0.0').corrections]).toEqual([...behaviorOf('2.0.0').corrections, 'KI-34', 'KI-35']);
    // 3.0.1, the physical-correctness release in development, keeps every correction of 3.0.0 and adds its own.
    expect([...behaviorOf('3.0.1').corrections].slice(0, behaviorOf('3.0.0').corrections.length)).toEqual([
      ...behaviorOf('3.0.0').corrections,
    ]);
    expect(behaviorOf('3.0.3').has('KI-81')).toBe(false);
    expect(behaviorOf('3.0.4').corrections).toEqual([...behaviorOf('3.0.3').corrections, 'KI-81']);
    expect(behaviorOf('3.0.2').has('KI-80')).toBe(false);
    expect(behaviorOf('3.0.3').corrections).toEqual([...behaviorOf('3.0.2').corrections, 'KI-80']);
    expect(behaviorOf('3.0.2').geometry).toBe('site');
    expect(behaviorOf('3.0.1').has('KI-79')).toBe(false);
    expect(behaviorOf('3.0.2').corrections).toEqual([...behaviorOf('3.0.1').corrections, 'KI-79']);
    expect(behaviorOf('3.0.1').geometry).toBe('site');
    expect([...behaviorOf('2.0.0').corrections].sort()).toEqual(
      ['KI-19', 'KI-27', 'KI-28', 'KI-29', 'KI-30', 'KI-31', 'KI-32', 'KI-33'].sort(),
    );
  });

  it('an unknown version is refused, not run as the default', () => {
    expect(() => behaviorOf('9.9.9' as SimulationVersion)).toThrow(/Unknown simulation version '9\.9\.9'/);
    expect(() => createSim({ version: '0.9.0' as SimulationVersion })).toThrow(/Unknown simulation version/);
    expect(isSimulationVersion('2.0')).toBe(false);
    expect(isSimulationVersion(undefined)).toBe(false);
    expect(isSimulationVersion('toString')).toBe(false);
  });

  it('every correction a version applies is a known correction, named after a known issue that is documented', () => {
    for (const [v, ids] of Object.entries(SIMULATION_VERSIONS)) {
      expect(new Set(ids).size, `${v} lists a correction twice`).toBe(ids.length);
      for (const id of ids) expect(Object.hasOwn(CORRECTIONS, id), `${v}: ${id}`).toBe(true);
    }
    for (const [id, what] of Object.entries(CORRECTIONS) as [string, string][]) {
      expect(id).toMatch(/^KI-\d\d$/);
      expect(what.length).toBeGreaterThan(20);
      expect(KNOWN_ISSUES).toContain(`\n## ${id}:`);
    }
  });

  it('a version later than 1.0.0 keeps every correction of the versions before it', () => {
    const versions = Object.keys(SIMULATION_VERSIONS) as SimulationVersion[];
    for (let i = 1; i < versions.length; i++)
      for (const id of SIMULATION_VERSIONS[versions[i - 1]])
        expect(SIMULATION_VERSIONS[versions[i]], `${versions[i]} drops ${id}`).toContain(id);
  });

  it('the engine runs the version it was created with', () => {
    for (const v of Object.keys(SIMULATION_VERSIONS) as SimulationVersion[]) {
      const sim = createSim({ version: v });
      expect(sim.version).toBe(v);
      expect(sim.context.B.version).toBe(v);
      expect([...sim.behavior.corrections]).toEqual(SIMULATION_VERSIONS[v]);
      for (const id of Object.keys(CORRECTIONS) as CorrectionId[])
        expect(sim.behavior.has(id)).toBe(SIMULATION_VERSIONS[v].includes(id));
    }
    expect(createSim().version).toBe(SIMULATION_VERSION);
  });

  it('the version is not part of the state the regression suite compares with the legacy engine', () => {
    expect(Object.keys(createSim({ version: '1.0.0' }).S)).toEqual(Object.keys(createSim().S));
    expect(JSON.stringify(createSim({ version: '1.0.0' }).S)).not.toContain('"version"');
  });
});

describe('the study runner passes the version on', () => {
  const cfg: StudyConfig = {
    name: 'v',
    type: 'sets',
    groups: [{ profiles: ['2023PM'], stages: [1], plans: ['existing'], seeds: 2, dur: 60 }],
  };

  it('runs name the version only when a batch or a run names one', () => {
    for (const u of expandConfig(cfg, shortHash).flatMap((j) => j.units))
      expect(u.options).not.toHaveProperty('simulation');
    const pinned = expandConfig(cfg, shortHash, { simulation: '1.0.0' }).flatMap((j) => j.units);
    expect(pinned.map((u) => u.options.simulation)).toEqual(['1.0.0', '1.0.0']);
  });

  it('an unknown version is refused in the options of a batch or a run', () => {
    expect(() => validateOverrides({ simulation: '3' as SimulationVersion })).toThrow(
      /simulation must be a simulation version/,
    );
    expect(() =>
      validateRunOptions({ stage: 1, profile: '2023PM', simulation: 'latest' as SimulationVersion }),
    ).toThrow(/simulation must be a simulation version/);
  });

  it('runOne creates the engine of the version its options name, and passes nothing otherwise', () => {
    const seen: unknown[][] = [];
    const spy: EngineFactory = {
      createSim: (...a) => {
        seen.push(a);
        return createSim(...a);
      },
    };
    runOne({ stage: 1, profile: '2023PM', seed: 1, warm: 0, dur: 1 }, spy);
    runOne({ stage: 1, profile: '2023PM', seed: 1, warm: 0, dur: 1, simulation: '1.0.0' }, spy);
    expect(seen).toEqual([[], [{ version: '1.0.0' }]]);
  });

  it('the manifest records the version a batch runs and its corrections', () => {
    expect(engineInfo()).toMatchObject({
      simulationVersion: SIMULATION_VERSION,
      corrections: [...SIMULATION_VERSIONS[SIMULATION_VERSION]],
    });
    for (const v of Object.keys(SIMULATION_VERSIONS) as SimulationVersion[])
      expect(engineInfo(v)).toMatchObject({ simulationVersion: v, corrections: [...SIMULATION_VERSIONS[v]] });
  });
});
