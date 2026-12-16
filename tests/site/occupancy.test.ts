// Acceptance of the geographic simulation: physical occupancy (the owner's request, section 1).
//
// Criteria, each on sustained runs of simulation 3.0.1 on the reconstructed site, judged by the footprint detector
// (src/site/footprints.ts) from the poses the scene draws and the simulated lengths and widths:
//   - no two vehicles' footprints intersect, at any sampled instant (every 0.05 s);
//   - no vehicle enters the model inside another;
//   - no vehicle leaves the simulation anywhere but off the end of a path that leaves the model.
// Nothing is set aside as explained: every intersection deeper than a centimetre counts.
//
// The same detector on simulation 3.0.0, the engine before the corrections, is kept here as measurements: the numbers
// it finds are recorded, and the tests check that they are still what was reported. They do not say 3.0.0 passes;
// they show what it does.
//
// All of this is model output. It is not an observation of traffic.
import { describe, expect, it } from 'vitest';
import { behaviorOf } from '../../src/simulation/version.ts';
import { audit, type AuditOptions, type AuditResult } from '../../scripts/site/footprint-audit.ts';

/** What a run found, in a form that prints usefully when a criterion fails. */
function found(r: AuditResult) {
  return {
    overlappingPairs: r.ledger.summary().pairs,
    byPaths: r.ledger.byMovements().map((m) => `${m.movements} ${m.pairs} (${m.depth} m)`),
    first: r.ledger
      .list()
      .slice(0, 3)
      .map((p) => `${p.movements} #${p.ids.join(' #')} at ${p.first.toFixed(2)} s, ${p.depth} m`),
    enteredInsideAnother: r.spawnedInside.length,
    vanished: r.vanished.map((v) => `#${v.id} ${v.type} on ${v.path} at ${v.x} m, ${v.t.toFixed(2)} s`),
  };
}

const CLEAN = { overlappingPairs: 0, byPaths: [], first: [], enteredInsideAnother: 0, vanished: [] };

function run(o: Partial<AuditOptions> & Pick<AuditOptions, 'stage' | 'profile'>): AuditResult {
  return audit({ simulation: '3.0.1', seed: 20261212, duration: 1200, ...o });
}

const label = (o: { stage: number; profile: string; seed?: number }): string =>
  `stage ${o.stage}, ${o.profile === 'light' || o.profile === 'heavy' ? `synthetic ${o.profile}` : o.profile}` +
  (o.seed === undefined ? '' : `, seed ${o.seed}`);

describe('before: what the detector finds on simulation 3.0.0 (measurements, 30 minutes, seed 20261212)', () => {
  // The requester's independent review reported 33, 46 and 257 distinct overlapping pairs for these three runs, 229
  // of the last being eastbound through with eastbound right, and two northbound vehicles at one place at 158.05 s.
  const BEFORE = [
    { stage: 1, profile: '2023PM', pairs: 41, enteredInside: 13, sharedLane: 14, reviewed: 33 },
    { stage: 4, profile: '2023PM', pairs: 63, enteredInside: 13, sharedLane: 23, reviewed: 46 },
    { stage: 1, profile: '2023AM', pairs: 226, enteredInside: 26, sharedLane: 189, reviewed: 257 },
  ];
  for (const b of BEFORE)
    it(`${label(b)}: ${b.pairs} overlapping pairs, ${b.sharedLane} of them eastbound through with eastbound right, ${b.enteredInside} vehicles entered inside another (the review reported ${b.reviewed} pairs)`, () => {
      const r = audit({ simulation: '3.0.0', stage: b.stage, profile: b.profile, seed: 20261212, duration: 1800 });
      expect(r.poses).toBe('tangent');
      expect(r.ledger.summary().pairs).toBe(b.pairs);
      expect(r.spawnedInside.length).toBe(b.enteredInside);
      expect(r.ledger.byMovements().find((m) => m.movements === 'EB0×ER')?.pairs).toBe(b.sharedLane);
      // Same order of magnitude as the review's own detector, and the same ranking of the three runs.
      expect(r.ledger.summary().pairs / b.reviewed).toBeGreaterThan(0.8);
      expect(r.ledger.summary().pairs / b.reviewed).toBeLessThan(1.4);
      if (b.profile === '2023AM') {
        // The two northbound vehicles the review saw at identical coordinates at 158.05 s.
        const twins = r.spawnedInside.find((s) => Math.abs(s.t - 158.05) < 0.01)!;
        expect([twins.path, twins.otherPath].sort()).toEqual(['NB', 'NL']);
        expect(twins.depth).toBe(2);
      }
    }, 300_000);

  it('the side-by-side scenario on 3.0.0 adds overlaps of its own (stage 1, 2023 PM: 55 pairs against 41)', () => {
    const r = audit({
      simulation: '3.0.0',
      stage: 1,
      profile: '2023PM',
      seed: 20261212,
      duration: 1800,
      abreast: true,
    });
    expect(r.ledger.summary().pairs).toBe(55);
  }, 300_000);
});

describe('each correction on its own (3.0.1 less the others; stage 1, 2023 AM, 30 minutes, seed 20261212)', () => {
  // Keep the historical single-correction measurements isolated as new corrections are added.
  const allExcept = (only: 'KI-36' | 'KI-37') => behaviorOf('3.0.1').corrections.filter((id) => id !== only);

  it('KI-36 alone: the shared lanes are one lane, nothing enters inside another, 13 pairs are left for KI-37', () => {
    const r = audit({
      simulation: '3.0.1',
      stage: 1,
      profile: '2023AM',
      seed: 20261212,
      duration: 1800,
      without: allExcept('KI-36'),
    });
    expect(r.spawnedInside.length).toBe(0);
    expect(r.ledger.summary().pairs).toBe(13);
    // What is left is in the tapers and in the junctions, not in the shared lanes.
    expect(r.ledger.list().every((p) => p.episodes.every((e) => e.a.front > 230 || e.a.path.startsWith('T')))).toBe(
      true,
    );
  }, 300_000);

  it('KI-37 alone: the ground rule keeps bodies apart, but two streams still enter one lane inside each other', () => {
    const r = audit({
      simulation: '3.0.1',
      stage: 1,
      profile: '2023AM',
      seed: 20261212,
      duration: 900,
      without: allExcept('KI-37'),
    });
    // The entry itself is KI-36's: a vehicle that appears inside another cannot be kept out of it by braking.
    expect(r.spawnedInside.length).toBeGreaterThan(5);
    expect(r.ledger.list().every((p) => /^(EB0×ER|NB×NL)$/.test(p.movements))).toBe(true);
  }, 300_000);
});

describe('after: simulation 3.0.1, no footprint overlaps, nothing entering inside another, nothing vanishing', () => {
  const PROFILES = ['2023AM', '2023PM', 'light', 'heavy'];
  for (const stage of [1, 2, 3, 4])
    for (const profile of PROFILES)
      it(`${label({ stage, profile })}, 20 minutes with a train`, () => {
        const r = run({ stage, profile, trains: [300] });
        expect(found(r)).toEqual(CLEAN);
        // The run exercised the junction: vehicles entered, and the train was called.
        expect(r.entered).toBeGreaterThan(profile === 'light' ? 120 : 300);
      }, 600_000);

  for (const stage of [1, 4])
    for (const profile of ['2023AM', '2023PM'])
      for (const seed of [71, 5, 12345])
        it(`${label({ stage, profile, seed })}, 15 minutes`, () => {
          expect(found(run({ stage, profile, seed, duration: 900 }))).toEqual(CLEAN);
        }, 600_000);

  it('the three runs of the review, 30 minutes each: 0 pairs where 3.0.0 has 41, 63 and 226', () => {
    for (const [stage, profile] of [
      [1, '2023PM'],
      [4, '2023PM'],
      [1, '2023AM'],
    ] as const)
      expect(found(run({ stage, profile, duration: 1800 })), label({ stage, profile })).toEqual(CLEAN);
  }, 900_000);

  it('sustained: the 2023 AM hour at the existing signal for a whole hour, trains at 10 and 40 minutes', () => {
    expect(found(run({ stage: 1, profile: '2023AM', duration: 3600, trains: [600, 2400], seed: 3 }))).toEqual(CLEAN);
  }, 900_000);

  it('sustained: the 2023 PM hour at the unified signal for a whole hour, trains at 10 and 40 minutes', () => {
    expect(found(run({ stage: 4, profile: '2023PM', duration: 3600, trains: [600, 2400], seed: 3 }))).toEqual(CLEAN);
  }, 900_000);
});

describe('after: the side-by-side scenario, only where both vehicles fit', () => {
  for (const stage of [1, 2, 3])
    it(`stage ${stage}, 2023 PM with the scenario on, 20 minutes with a train: no overlaps, and vehicles do stand abreast`, () => {
      let abreast = 0;
      const r = run({
        stage,
        profile: '2023PM',
        seed: 71,
        abreast: true,
        trains: [400],
        each: (sim) => {
          // Two southbound vehicles standing between the track and the stop bar at once: only side by side can
          // they both be there (the stretch is one car long).
          const K = sim.K;
          const there = sim.S.veh.filter(
            (v) => (v.path === 'SB' || v.path === 'SR') && v.v < 0.05 && v.x > K.xLine - 1 && v.x <= K.xLine + 0.5,
          );
          if (there.length > 1) abreast++;
        },
      });
      expect(found(r)).toEqual(CLEAN);
      expect(abreast).toBeGreaterThan(20);
    }, 600_000);
});
