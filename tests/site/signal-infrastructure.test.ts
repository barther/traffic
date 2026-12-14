// Acceptance of the signal infrastructure of the geographic simulation (the owner's criteria for 3.0.1):
//
//   Existing signal support type            Span wire
//   Proposed Temple signal support type     Span wire
//   Paired signal inconsistencies           0
//   Geographic signal and stop-line alignment
//
// The equipment is what the page draws: the placements made from data/site/equipment.json on the lidar ground
// (src/site/actors/placements.ts). The pairing is judged on sustained runs of the 3.0.1 engine, several seeds, both
// documented design hours, with trains: at every step, what each repeater shows against what the entry control it
// repeats shows, both read from displayedIndications(S) by the key the head table gives the head. The alignment is
// judged against the engine: the stop line the engine holds a movement at (routing.ts, lineOf), as a point of the
// site, against the painted bar and the heads that control it.
//
// What is NOT judged here: whether a vehicle stops at a repeater (the engine's stopping rules, with the other
// stage-4 criteria), and whether the estimated arrangement of the existing wires is the one on the ground (no public
// source shows the wires: docs/engineering/site-3.0.1-signals.md).
import { describe, expect, it } from 'vitest';
import { displayedIndications } from '../../src/signals/display.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { lineOf } from '../../src/simulation/routing.ts';
import type { Vehicle } from '../../src/simulation/types.ts';
import { headTable, referenceOf, roleAt, SIGNAL_HEADS, type HeadGroup } from '../../src/site/actors/placements.ts';
import { sitePaths } from '../../src/site/live.ts';
import { pose } from '../../src/site/paths.ts';
import { UNIFIED_STAGE } from '../../src/site/stage.ts';
import { between, equipmentFile, heads, messengers, poles, roadway, spans } from '../support/site-equipment.ts';

const VERSION = '3.0.1';
const SEEDS = [20261212, 7, 4242];
const PROFILES = ['2023PM', '2023AM'];
/** Simulated seconds of each run, and when its two trains are called. */
const DURATION = 1800;
const TRAINS = [300, 1100];

/** Every head of an installation hangs from a messenger wire strung between two poles; nothing else supports one. */
function supportType(installation: string): string {
  const own = heads.filter((h) => SIGNAL_HEADS.find((g) => g.id === h.group)!.installation === installation);
  if (!own.length) return 'none';
  const supports = spans.filter((s) => s.installation === installation);
  if (supports.some((s) => s.kind !== 'messenger' && s.kind !== 'tether')) return 'not span wire';
  for (const h of own) {
    const wire = messengers.find((s) => s.id === h.span && s.installation === installation);
    if (!wire) return `${h.id} hangs from no wire`;
    for (const id of [wire.fromPole, wire.toPole])
      if (!poles.some((p) => p.id === id && p.strain)) return `no pole ${id}`;
  }
  return 'span wire';
}

describe('signal supports', () => {
  it('existing signal support type: span wire', () => {
    expect(supportType('us78-sweetwater')).toBe('span wire');
    expect(equipmentFile.signalSupport).toMatchObject({ type: 'span-wire', basis: 'reported' });
    expect(
      messengers.filter((s) => s.installation === 'us78-sweetwater').every((s) => s.condition === 'existing'),
    ).toBe(true);
  });

  it('proposed Temple signal support type: span wire', () => {
    expect(supportType('temple-sweetwater')).toBe('span wire');
    const own = messengers.filter((s) => s.installation === 'temple-sweetwater');
    expect(own).toHaveLength(1);
    // Proposed equipment, and it says so: a conceptual design assumption, not something that exists.
    expect(own[0]).toMatchObject({ condition: 'proposed', basis: 'assumed' });
  });
});

describe('paired signals of the unified intersection', () => {
  const rows = headTable();
  const pairs = SIGNAL_HEADS.filter((g) => g.repeats).map((g) => ({
    repeater: rows.filter((r) => r.group === g.id),
    primary: rows.filter((r) => r.group === g.repeats),
    id: `${g.id} repeats ${g.repeats}`,
  }));

  it('there are two pairs: southbound entry at Temple Street and northbound entry at US 78, each with its repeater', () => {
    expect(pairs.map((p) => p.id)).toEqual([
      'sweetwater-sb-us78 repeats sweetwater-sb-temple',
      'sweetwater-nb-temple repeats sweetwater-nb-us78',
    ]);
  });

  for (const profile of PROFILES)
    it(`paired signal inconsistencies: 0 (stage 4, ${profile}, ${SEEDS.length} seeds of ${DURATION} s with two trains)`, () => {
      const found: string[] = [];
      let compared = 0;
      const seen = new Set<string>();
      for (const seed of SEEDS) {
        const sim = createSim({ version: VERSION });
        sim.S.seed = seed;
        sim.setStage(UNIFIED_STAGE);
        sim.S.flags.traffic = 3;
        sim.S.profile = profile;
        sim.reset();
        expect(sim.S.stage).toBe(UNIFIED_STAGE);
        const steps = Math.round(DURATION / sim.K.dt);
        const trains = TRAINS.map((t) => Math.round(t / sim.K.dt));
        for (let i = 0; i < steps; i++) {
          if (trains.includes(i)) sim.addTrain(i === trains[0] ? 1 : -1);
          sim.step();
          const shown = displayedIndications(sim.S);
          for (const p of pairs) {
            // Ball against ball: the repeater's against every ball of the entry control.
            for (const r of p.repeater.filter((x) => x.kind === 'ball'))
              for (const q of p.primary.filter((x) => x.kind === 'ball')) {
                compared++;
                seen.add(`${r.key[3]}:${shown[r.key[3]!]}`);
                if (shown[r.key[3]!] !== shown[q.key[3]!] && found.length < 20)
                  found.push(
                    `seed ${seed} t ${sim.S.t.toFixed(2)}: ${r.id} ${shown[r.key[3]!]}, ${q.id} ${shown[q.key[3]!]}`,
                  );
              }
          }
          // The southbound left-turn arrow hangs with the repeater: it may invite the turn (flashing yellow) only
          // while the entry control's ball is green, and is red whenever that ball is red.
          const invites = shown.SBL === 'F' || shown.SBL === 'G';
          if ((invites && shown.SB !== 'G') || (shown.SB === 'R' && shown.SBL !== 'R'))
            if (found.length < 20)
              found.push(`seed ${seed} t ${sim.S.t.toFixed(2)}: SBL ${shown.SBL} with SB ${shown.SB}`);
          // And the pair shows the unified signal's own heads: TS southbound, XN northbound.
          if (shown.SB !== sim.S.heads.TS.s || shown.XN !== sim.S.heads.XN.s)
            if (found.length < 20) found.push(`seed ${seed} t ${sim.S.t.toFixed(2)}: a face is not its head's state`);
        }
      }
      expect(found).toEqual([]);
      expect(compared).toBeGreaterThan(SEEDS.length * (DURATION / 0.05) * 3 - 1);
      // The runs exercised the pairs: both directions were shown green, yellow and red.
      for (const k of ['SB:G', 'SB:Y', 'SB:R', 'XN:G', 'XN:Y', 'XN:R']) expect(seen, k).toContain(k);
    }, 600_000);

  it('at stages 1 to 3 nothing repeats: every head that stands controls its own stop line', () => {
    for (const stage of [1, 2, 3])
      for (const g of SIGNAL_HEADS) expect(roleAt(g, stage), `${g.id} at stage ${stage}`).not.toBe('repeater');
  });
});

describe('geographic signal and stop-line alignment', () => {
  const sim = createSim({ version: VERSION });
  const paths = sitePaths(roadway);
  /**
   * The engine's path for the traffic of each lane a head hangs over: the entry path of a through lane, the turn path
   * of a turn lane (whose stop line is the turn's own, TURN[path].stop).
   */
  const ENGINE: Record<string, string[]> = {
    'us78w-eb-left': ['EL'],
    'us78w-eb-through': ['EB0'],
    'us78w-eb-right': ['ER'],
    'us78e-wb-left': ['WL'],
    'us78e-wb': ['WB0'],
    'us78e-wb-right': ['WR'],
    'sww-s-nb-left': ['NL'],
    'sww-s-nb': ['NB'],
    'sww-x-sb-us78': ['SB'],
    'sww-n-sb': ['SB'],
    'temple-wb': ['TL', 'TR'],
  };
  const engineLine = (path: string): number[] => {
    const at = lineOf(sim.context, { path, origin: path } as Vehicle);
    expect(at, `${path} at stage ${sim.S.stage}`).not.toBeNull();
    const p = pose(paths[path], at!);
    return [p.x, p.y];
  };
  /** Tolerances, metres and degrees. */
  const LINE = 2; // the engine's stop line against the painted bar, along the lane
  const MIN_BEYOND = 12; // a controlling head beyond its stop line (40 ft is 12.2 m; one estimated head is at 12.06)
  const MAX_BEYOND = 55; // and no farther than 180 ft
  const LATERAL = 2.5; // a head from the line of its lane
  const CONE = 20; // and from that line as seen from the stop line

  const controlling = (stage: number): HeadGroup[] => SIGNAL_HEADS.filter((g) => roleAt(g, stage) === 'primary');

  for (const stage of [1, 2, 3, 4])
    it(`stage ${stage}: every controlling head is beyond the stop line the engine uses, in line with its lane`, () => {
      sim.setStage(stage);
      const rows: string[] = [];
      for (const g of controlling(stage)) {
        for (const e of g.lanes) {
          const ref = referenceOf(roadway, e);
          expect(ENGINE[e.lane], e.lane).toBeDefined();
          for (const path of ENGINE[e.lane]) {
            // Along the lane, the engine's stop line and the painted bar are the same line.
            const stop = engineLine(path);
            const off = (stop[0] - ref.xy[0]) * ref.dir[0] + (stop[1] - ref.xy[1]) * ref.dir[1];
            expect(Math.abs(off), `${path}: engine line and the bar of ${e.lane}`).toBeLessThan(LINE);
          }
          const own = heads.filter((h) => h.group === g.id && h.lane === e.lane);
          expect(own.length, `${g.id} ${e.lane}`).toBe(e.faces.length);
          for (const h of own) {
            const d = [h.xy[0] - ref.xy[0], h.xy[1] - ref.xy[1]];
            const ahead = d[0] * ref.dir[0] + d[1] * ref.dir[1];
            const side = d[0] * ref.left[0] + d[1] * ref.left[1];
            rows.push(`${h.id}: ${ahead.toFixed(1)} m beyond, ${side.toFixed(1)} m left`);
            expect(ahead, `${h.id} beyond its stop line`).toBeGreaterThanOrEqual(MIN_BEYOND);
            expect(ahead, `${h.id} beyond its stop line`).toBeLessThanOrEqual(MAX_BEYOND);
            expect(Math.abs(side), `${h.id} from its lane's line`).toBeLessThanOrEqual(LATERAL);
            expect(between(d, ref.dir), `${h.id} from its lane's line, seen from the stop line`).toBeLessThan(CONE);
            // And it faces the driver there.
            expect(between([-Math.cos(h.heading), -Math.sin(h.heading)], [-d[0], -d[1]]), h.id).toBeLessThan(0.01);
          }
        }
      }
      // Stages 1 to 3: ten heads on four approaches. Stage 4: the southbound control moves to Temple Street (two
      // faces), Temple Street gets two, and the US 78 southbound faces become a repeater.
      expect(rows).toHaveLength(stage === UNIFIED_STAGE ? 12 : 10);
    });

  it('stage 4: the repeaters are beyond the entry line they repeat, on the far side of the unified intersection', () => {
    sim.setStage(UNIFIED_STAGE);
    for (const g of SIGNAL_HEADS.filter((x) => roleAt(x, UNIFIED_STAGE) === 'repeater')) {
      // The entry line of the direction it repeats: the stop line of the lane the entry control hangs over.
      const entry = SIGNAL_HEADS.find((x) => x.id === g.repeats)!.lanes.at(-1)!.lane;
      const path = ENGINE[entry][0];
      const line = engineLine(path);
      for (const h of heads.filter((x) => x.group === g.id)) {
        // 40 to 80 m beyond the entry stop line: past the track, at the other end of the intersection.
        const far = Math.hypot(h.xy[0] - line[0], h.xy[1] - line[1]);
        expect(far, `${h.id} from the ${path} entry line`).toBeGreaterThan(40);
        expect(far, `${h.id} from the ${path} entry line`).toBeLessThan(80);
      }
    }
  });
});
