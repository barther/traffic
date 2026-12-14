// Engineering acceptance for the railroad and failure scenarios (the rail dataset, 2023 PM, three one-hour runs each),
// on every version that has one: the results published under 1.0.0 and the corrected result set of a later version.
// Criteria are stated plainly; known failures are `it.fails` with their known issue. See the note in
// scorecard.test.ts: a failing criterion is never relaxed to make it pass.
import { describe, expect, it } from 'vitest';
import scenarios from '../../data/scenarios/rail-scenarios.json' with { type: 'json' };
import { datasetVersions, published, unrecovered } from '../support/published.ts';
import type { Loose } from '../support/legacy.ts';

const TRAIN_SCENARIOS = [
  'eastbound train',
  'westbound train',
  'two trains, 5 min apart',
  'train every 20 min',
  'exit blocked during a train',
];

const FAILURE_SCENARIOS = [
  'detector failure, whole hour',
  'detector failure with a train',
  'vehicle stalled in the zone 60 s',
  'exit blocked 45 s of every 150 s',
];

for (const version of datasetVersions('rail'))
  describe(`rail dataset, simulation version ${version}`, () => {
    const rows = (): Loose[] => published('rail', version).rows.filter((r: Loose) => r.stage === 4);
    const row = (scenario: string): Loose => {
      const r = rows().find((x) => x.scenario === scenario);
      if (!r) throw new Error(`no unified-signal row for '${scenario}'`);
      return r;
    };

    it('the rail dataset holds every unified-signal scenario of data/scenarios/rail-scenarios.json', () => {
      const names = scenarios.scenarios.map((x) => x.name);
      expect([...TRAIN_SCENARIOS, ...FAILURE_SCENARIOS]).toEqual(names);
      expect(rows().map((r) => r.scenario)).toEqual(names);
    });

    describe('unified signal: trains', () => {
      for (const s of TRAIN_SCENARIOS)
        it(`${s}: no vehicle stops in the zone, on the tracks or in the intersection; no conflict`, () => {
          const r = row(s);
          expect({
            zone: r.zoneStops,
            track: r.trackStops,
            box: r.boxStops,
            conflicts: r.conflicts,
            halts: r.halts,
            protBad: r.protBad,
          }).toEqual({ zone: 0, track: 0, box: 0, conflicts: 0, halts: 0, protBad: 0 });
        });
      it.fails(
        'exit blocked during a train: the queue recovers within the hour in every run (KI-03, recovery after blockage)',
        () => {
          expect(unrecovered(row('exit blocked during a train'))).toEqual([0, 0, 0]);
        },
      );
    });

    describe('unified signal: failures', () => {
      for (const s of FAILURE_SCENARIOS)
        it(`${s}: no signal conflict, no halt and no protected arrow shown into a conflict`, () => {
          const r = row(s);
          expect({ conflicts: r.conflicts, halts: r.halts, protBad: r.protBad }).toEqual({
            conflicts: 0,
            halts: 0,
            protBad: 0,
          });
        });
      for (const s of ['detector failure, whole hour', 'detector failure with a train'])
        it(`${s}: no vehicle stops in the zone, on the tracks or in the intersection`, () => {
          const r = row(s);
          expect({ zone: r.zoneStops, track: r.trackStops, box: r.boxStops }).toEqual({ zone: 0, track: 0, box: 0 });
        });
      it.fails('detector failure: every release of the zone is verified (KI-04, detector-failure fallback)', () => {
        expect(row('detector failure, whole hour').unverified).toBe(0);
      });
      it('detector failure: no timed clearance released a movement into a vehicle it could not see, in these runs', () => {
        expect(row('detector failure, whole hour').falseClear).toBe(0);
        expect(row('detector failure with a train').falseClear).toBe(0);
      });
      it.fails('detector failure with a train: the queue recovers within the hour (KI-04)', () => {
        expect(unrecovered(row('detector failure with a train'))).toEqual([0, 0, 0]);
      });
      it.fails(
        'stalled vehicle: no other vehicle stops on the tracks behind it (KI-03, incomplete stalled-vehicle recovery)',
        () => {
          expect(row('vehicle stalled in the zone 60 s').trackStops).toBe(0);
        },
      );
      it.fails('exit blocked 45 s of every 150 s: no vehicle stops in the zone or the intersection (KI-03)', () => {
        const r = row('exit blocked 45 s of every 150 s');
        expect(r.zoneStops + r.boxStops).toBe(0);
      });
    });
  });
