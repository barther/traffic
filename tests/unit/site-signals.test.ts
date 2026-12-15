// The signal equipment of the site scene as placed (src/site/actors/placements.ts): the existing signal at US 78 and
// the proposed Temple Street signal, both on span wire; which head shows which face at which stage; and what the
// place looks like at each stage. Arithmetic only: the drawing is checked in the browser
// (tests/browser/site-signals.spec.ts) and the acceptance criteria in tests/site/signal-infrastructure.test.ts.
//
// KI-46 (the existing supports were drawn as mast arms) and KI-47 (the proposed Temple Street installation was
// misplaced and incomplete) are the defects these tests keep corrected; docs/engineering/site-3.0.1-signals.md has the
// measurements of both before the correction.
import { describe, expect, it } from 'vitest';
import sources from '../../data/reference/sources.json' with { type: 'json' };
import { displayedIndications } from '../../src/signals/display.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { lineOf } from '../../src/simulation/routing.ts';
import type { Heads, SignalState, Vehicle } from '../../src/simulation/types.ts';
import {
  BACKPLATE_MARGIN,
  estimatePlacements,
  headTable,
  referenceOf,
  SECTION,
  sectionsOf,
  SIGNAL_HEADS,
  SPAN_DEFAULTS,
  spanDesignOf,
  templeSpanByRule,
  wireAt,
  type HeadPlacement,
  type SpanPlacement,
} from '../../src/site/actors/placements.ts';
import { sitePaths } from '../../src/site/live.ts';
import { pose } from '../../src/site/paths.ts';
import { laneOf } from '../../src/site/roadway.ts';
import { INTERIOR_STOP_BARS, stageArrangement, UNIFIED_STAGE } from '../../src/site/stage.ts';
import {
  between,
  cabinets,
  equipmentFile,
  fromWire,
  gates,
  ground,
  heads,
  length,
  messengers,
  placed,
  poles,
  registration,
  roadway,
  spans,
  track,
} from '../support/site-equipment.ts';

/** Height of a driver's eye above the road, metres (src/site/camera.ts, EYE_HEIGHT). */
const EYE = 1.2;

const design = spanDesignOf(equipmentFile);
const file = equipmentFile as unknown as {
  version: string;
  signalSupport: { type: string; basis: string; sources: string[]; condition: string };
  spanWire: Record<string, { value: number; unit: string; basis: string; sources: string[] }>;
  installations: {
    id: string;
    condition: string;
    basis: string;
    sources: string[];
    poles: { id: string; xy: number[]; basis: string; condition?: string }[];
    spans: { id: string; from: string; to: string; carries: string[]; basis: string; condition?: string }[];
    removes?: { stopSign: boolean; stopBars: string[] };
  }[];
};
const group = (id: string) => SIGNAL_HEADS.find((g) => g.id === id)!;
const spanOf = (h: HeadPlacement): SpanPlacement => messengers.find((s) => s.id === h.span)!;
const tetherOf = (s: SpanPlacement): SpanPlacement => spans.find((t) => t.id === `${s.id}-tether`)!;

describe('what the equipment file records of the signal supports', () => {
  it('the existing signal hangs from span wire, as reported by the requester: not measured, not unresolved', () => {
    expect(file.version).toBe('2.0.0');
    expect(file.signalSupport).toMatchObject({ type: 'span-wire', basis: 'reported', condition: 'existing' });
    expect(file.signalSupport.sources).toEqual(['requester-site-observation']);
    const source = (sources.sources as Record<string, { kind: string }>)['requester-site-observation'];
    expect(source.kind).toBe('personal-report');
  });

  it('the arrangement of the existing wires is estimated from public sources; the proposed signal is assumed', () => {
    const [existing, proposed] = file.installations;
    expect(existing).toMatchObject({ id: 'us78-sweetwater', condition: 'existing', basis: 'estimated' });
    expect(existing.sources).toEqual(['usda-naip', 'usgs-lidar-ga-central-2018']);
    for (const x of [...existing.poles, ...existing.spans]) expect(x.basis, x.id).toBe('estimated');
    // Conceptual design assumptions, marked as such entry by entry.
    expect(proposed).toMatchObject({ id: 'temple-sweetwater', condition: 'proposed', basis: 'assumed' });
    expect(proposed.sources).toEqual(['site-model-assumption']);
    for (const x of [...proposed.poles, ...proposed.spans])
      expect(x, x.id).toMatchObject({ basis: 'assumed', condition: 'proposed' });
    // The proposed poles are where the rule the file names puts them, to the 0.1 m the file is written to.
    const rule = templeSpanByRule(roadway);
    for (const [id, at] of [
      ['pole-temple-east', rule.east],
      ['pole-temple-west', rule.west],
    ] as const) {
      const p = proposed.poles.find((x) => x.id === id)!;
      expect(Math.hypot(p.xy[0] + registration.dx - at[0], p.xy[1] + registration.dy - at[1]), id).toBeLessThan(0.1);
    }
  });

  it('the design values of a span are assumptions, and the ones the code falls back on', () => {
    for (const [key, v] of Object.entries(file.spanWire)) {
      expect(v.basis, key).toBe('assumed');
      expect(v.sources, key).toEqual(['site-model-assumption']);
      expect(v.unit, key).toBeTruthy();
    }
    expect(design).toEqual(SPAN_DEFAULTS);
    expect(design).toEqual({ sagRatio: 0.05, clearance: 5.2, drop: 1.6, poleTop: 0.3 });
  });
});

describe('both installations are span wire, and nothing floats', () => {
  it('nothing was left out, and no head of the table is without a placement', () => {
    expect(placed.skipped.filter((s) => !/sign-board/.test(s))).toEqual([]);
    expect(heads.map((h) => h.id).sort()).toEqual(
      headTable()
        .map((r) => r.id)
        .sort(),
    );
    for (const row of headTable()) {
      const h = heads.find((x) => x.id === row.id)!;
      expect([h.face, h.kind, h.group, h.lane], row.id).toEqual([row.key[3], row.kind, row.group, row.lane]);
    }
  });

  for (const [id, condition, wires, strainPoles, n] of [
    ['us78-sweetwater', 'existing', 2, 4, 10],
    ['temple-sweetwater', 'proposed', 1, 2, 5],
  ] as const)
    it(`${condition} (${id}): every support is a wire between two poles, with its tether`, () => {
      const own = messengers.filter((s) => s.installation === id);
      expect(own).toHaveLength(wires);
      // A support is a messenger or a tether: there is no arm of any kind.
      for (const s of spans.filter((x) => x.installation === id))
        expect(['messenger', 'tether'], s.id).toContain(s.kind);
      const ends = new Set<string>();
      for (const s of own) {
        expect(s.condition).toBe(condition);
        const tether = tetherOf(s);
        expect(tether, `${s.id} tether`).toBeDefined();
        expect([tether.from, tether.to, tether.sag]).toEqual([s.from, s.to, s.sag]);
        expect(s.zFrom - tether.zFrom).toBeCloseTo(design.drop, 9);
        expect(s.zTo - tether.zTo).toBeCloseTo(design.drop, 9);
        // The stated sag: 5 % of the span, hanging below the straight line between the ends.
        expect(s.sag / length(s)).toBeCloseTo(design.sagRatio, 9);
        expect(wireAt(s, 0.5).z).toBeCloseTo((s.zFrom + s.zTo) / 2 - s.sag, 9);
        expect(wireAt(s, 0).z).toBe(s.zFrom);
        expect(wireAt(s, 1).z).toBeCloseTo(s.zTo, 9);
        // Each end is on a pole, in plan and in height: the pole stands there and is at least as tall.
        for (const [poleId, at, z] of [
          [s.fromPole, s.from, s.zFrom],
          [s.toPole, s.to, s.zTo],
        ] as const) {
          const pole = poles.find((p) => p.id === poleId)!;
          expect(pole, poleId).toBeDefined();
          expect(pole.strain).toBe(true);
          expect(pole.xy).toEqual(at);
          const attachment = z - ground(at[0], at[1]);
          expect(attachment, `${s.id} at ${poleId}`).toBeGreaterThan(8);
          expect(pole.height, poleId).toBeGreaterThanOrEqual(attachment + design.poleTop - 1e-9);
          ends.add(poleId);
        }
      }
      expect(ends.size).toBe(strainPoles);
      expect(heads.filter((h) => h.condition === condition)).toHaveLength(n);
    });

  it('every head hangs from its wire: on it in plan, its hanger up to the messenger, its foot on the tether', () => {
    for (const h of heads) {
      const s = spanOf(h);
      expect(s, `${h.id} hangs from ${h.span}`).toBeDefined();
      expect(s.condition).toBe(h.condition);
      const on = wireAt(s, h.u);
      // On the wire to a tenth of a millimetre, and clear of its poles by at least 1.5 m.
      expect(Math.hypot(on.xy[0] - h.xy[0], on.xy[1] - h.xy[1]), h.id).toBeLessThan(1e-4);
      expect(h.zWire).toBeCloseTo(on.z, 9);
      expect(h.zTether).toBeCloseTo(wireAt(tetherOf(s), h.u).z, 9);
      expect(Math.min(h.u, 1 - h.u) * length(s), h.id).toBeGreaterThanOrEqual(1.5);
      // The housing stands on the tether and ends below the messenger: the hanger is what is left.
      const housing = sectionsOf(h.kind) * SECTION;
      expect(h.z - housing / 2).toBeCloseTo(h.zTether, 9);
      const hanger = h.zWire - (h.z + housing / 2);
      expect(hanger, `${h.id} hanger`).toBeGreaterThan(0.15);
      expect(hanger, `${h.id} hanger`).toBeLessThan(0.6);
    }
  });

  it('heads on one wire are at least 1.5 m apart', () => {
    for (const s of messengers) {
      const on = heads.filter((h) => h.span === s.id).sort((a, b) => a.u - b.u);
      for (let i = 1; i < on.length; i++)
        expect((on[i].u - on[i - 1].u) * length(s), `${on[i - 1].id} and ${on[i].id}`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('the two existing wires cross, and are one height where they cross', () => {
    const [a, b] = messengers.filter((s) => s.installation === 'us78-sweetwater');
    // Where they cross in plan: solve a.from + t (a.to - a.from) = b.from + u (b.to - b.from).
    const d1 = [a.to[0] - a.from[0], a.to[1] - a.from[1]];
    const d2 = [b.to[0] - b.from[0], b.to[1] - b.from[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    const t = ((b.from[0] - a.from[0]) * d2[1] - (b.from[1] - a.from[1]) * d2[0]) / den;
    const u = ((b.from[0] - a.from[0]) * d1[1] - (b.from[1] - a.from[1]) * d1[0]) / den;
    expect(t).toBeGreaterThan(0.1);
    expect(t).toBeLessThan(0.9);
    expect(u).toBeGreaterThan(0.1);
    expect(u).toBeLessThan(0.9);
    expect(wireAt(a, t).z).toBeCloseTo(wireAt(b, u).z, 6);
  });

  it('a located pole that carries a wire keeps its place; where it is drawn taller than recorded, it says so', () => {
    const items = (equipmentFile.items ?? []).filter((i) => i.id);
    expect(items.map((i) => i.id).sort()).toEqual(['pole-northeast', 'pole-northwest', 'pole-southeast']);
    for (const it of items) {
      const p = poles.find((x) => x.id === it.id)!;
      expect(p.xy).toEqual([it.xy[0] + registration.dx, it.xy[1] + registration.dy]);
      expect(p.basis).toBe(it.provenance?.basis);
      if (p.height > (it.heightM ?? 0) + 1e-9) {
        expect(p.recordedHeight).toBe(it.heightM);
        expect(p.rule).toMatch(/UNRESOLVED/);
      } else expect(p.recordedHeight).toBeUndefined();
    }
    // The tall south-east pole is drawn as measured; the two shadow-estimated poles are too low as recorded.
    expect(poles.find((p) => p.id === 'pole-southeast')!.height).toBe(14.8);
    expect(poles.filter((p) => p.recordedHeight !== undefined).map((p) => p.id)).toEqual([
      'pole-northwest',
      'pole-northeast',
    ]);
    // The one pole added to the existing signal is not in the public sources and does not claim to be.
    expect(poles.find((p) => p.id === 'pole-southwest')).toMatchObject({ basis: 'estimated', condition: 'existing' });
  });

  it('the wires pass over the two groups of objects the lidar shows hanging above the intersection', () => {
    const groups = (equipmentFile.items ?? []).filter((i) => i.type === 'traffic-signal-heads');
    expect(groups).toHaveLength(2);
    for (const g of groups) {
      const at = [g.xy[0] + registration.dx, g.xy[1] + registration.dy];
      const existing = messengers.filter((s) => s.condition === 'existing');
      expect(Math.min(...existing.map((s) => fromWire(at, s))), `wire over ${g.xy}`).toBeLessThan(0.5);
      // And a head hangs within 1.5 m of each, its top within 0.6 m of the height of the lidar returns.
      const near = heads
        .map((h) => ({ h, d: Math.hypot(h.xy[0] - at[0], h.xy[1] - at[1]) }))
        .sort((a, b) => a.d - b.d)[0];
      expect(near.d, `head near ${g.xy}`).toBeLessThan(1.5);
      const top = near.h.z + (sectionsOf(near.h.kind) * SECTION) / 2 - ground(near.h.xy[0], near.h.xy[1]);
      expect(Math.abs(top - g.heightM!), `top of ${near.h.id}: ${top.toFixed(2)} m`).toBeLessThan(0.6);
    }
  });
});

describe('where the heads hang', () => {
  it('clearance: the lowest part of every head is 5.2 to 6.5 m above the pavement under it, on the lidar ground', () => {
    for (const h of heads) {
      const under = ground(h.xy[0], h.xy[1]);
      expect(h.clearance).toBeCloseTo(h.zTether - BACKPLATE_MARGIN - under, 9);
      expect(h.clearance, h.id).toBeGreaterThanOrEqual(design.clearance - 1e-9);
      expect(h.clearance, h.id).toBeLessThanOrEqual(6.5);
      // The top of the housing no higher than 7.8 m (25.6 ft).
      expect(h.z + (sectionsOf(h.kind) * SECTION) / 2 - under, h.id).toBeLessThanOrEqual(7.8);
    }
    // Each wire is as low as the clearance allows: its lowest head is within 5 cm of the minimum, unless the wire was
    // raised to meet the one it crosses.
    const least = (id: string): number => Math.min(...heads.filter((h) => h.span === id).map((h) => h.clearance));
    expect(least('span-northwest-southeast') - design.clearance).toBeLessThan(0.05);
    expect(least('span-temple') - design.clearance).toBeLessThan(0.05);
    // No part of a tether is lower than 5.0 m above the ground under it, crest of the crossing included.
    for (const s of messengers)
      for (let i = 0; i <= 100; i++) {
        const p = wireAt(tetherOf(s), i / 100);
        expect(p.z - ground(p.xy[0], p.xy[1]), `${s.id} at ${i} %`).toBeGreaterThan(5);
      }
  });

  it('the same placements on flat ground keep the clearance: the terrain is accounted for, not relied on', () => {
    const flat = estimatePlacements(roadway, track).filter((p): p is HeadPlacement => p.type === 'signal-head');
    for (const h of flat) expect(h.clearance, h.id).toBeGreaterThanOrEqual(design.clearance - 1e-9);
  });

  it('every head faces its approach: aimed at its lane at the stop line, within 10 degrees of the lane', () => {
    for (const g of SIGNAL_HEADS)
      for (const e of g.lanes) {
        const ref = referenceOf(roadway, e);
        for (const h of heads.filter((x) => x.group === g.id && x.lane === e.lane)) {
          // The way the face looks is back along `heading`.
          const looks = [-Math.cos(h.heading), -Math.sin(h.heading)];
          const toStop = [ref.xy[0] - h.xy[0], ref.xy[1] - h.xy[1]];
          expect(between(looks, toStop), `${h.id} to its stop line`).toBeLessThan(0.01);
          expect(between(looks, [-ref.dir[0], -ref.dir[1]]), `${h.id} to its lane`).toBeLessThan(10);
        }
      }
  });

  it('every head is ahead of the driver at its stop line: within 2.5 m of the lane and no more than 25 degrees up', () => {
    for (const g of SIGNAL_HEADS)
      for (const e of g.lanes) {
        const ref = referenceOf(roadway, e);
        for (const h of heads.filter((x) => x.group === g.id && x.lane === e.lane)) {
          const d = [h.xy[0] - ref.xy[0], h.xy[1] - ref.xy[1]];
          const ahead = d[0] * ref.dir[0] + d[1] * ref.dir[1];
          const left = d[0] * ref.left[0] + d[1] * ref.left[1];
          expect(ahead).toBeCloseTo(h.beyond, 6);
          expect(left).toBeCloseTo(h.lateral, 6);
          expect(Math.abs(h.lateral), h.id).toBeLessThanOrEqual(2.5);
          // Inside 20 degrees either side of the lane's line from the stop line.
          expect(between(d, ref.dir), h.id).toBeLessThan(20);
          // A repeater inside the unified intersection has no stop line of its own: its line starts at the track.
          if (e.toward) continue;
          expect(h.beyond, `${h.id} beyond its stop line`).toBeGreaterThanOrEqual(12);
          expect(h.beyond, `${h.id} beyond its stop line`).toBeLessThanOrEqual(55);
          const eye = ground(ref.xy[0], ref.xy[1]) + EYE;
          const up = (Math.atan2(h.z - eye, Math.hypot(d[0], d[1])) * 180) / Math.PI;
          expect(up, `${h.id} from its stop line`).toBeGreaterThan(0);
          expect(up, `${h.id} from its stop line`).toBeLessThan(25);
        }
      }
    // The proposed controls are all at least 12.2 m (40 ft) beyond the stop line they control.
    for (const h of heads.filter((x) => x.condition === 'proposed' && x.group !== 'sweetwater-nb-temple'))
      expect(h.beyond, h.id).toBeGreaterThanOrEqual(12.2);
  });

  it('no head and no wire is within 10 m of a crossing gate mast, or within 5 m of the railroad cabinet', () => {
    expect(gates).toHaveLength(2);
    const rail = cabinets.filter((c) => /railroad/.test(c.id));
    expect(rail).toHaveLength(1);
    for (const s of messengers) {
      for (const g of gates) expect(fromWire(g.xy, s), `${s.id} from ${g.id}`).toBeGreaterThan(10);
      for (const c of rail) expect(fromWire(c.xy, s), `${s.id} from ${c.id}`).toBeGreaterThan(5);
    }
    for (const h of heads) {
      for (const g of gates) {
        expect(Math.hypot(h.xy[0] - g.xy[0], h.xy[1] - g.xy[1]), `${h.id} from ${g.id}`).toBeGreaterThan(10);
        // Farther than the gate's arm is long: a raised arm cannot reach a wire or a head.
        expect(g.armLength).toBeLessThan(10);
      }
      for (const c of rail) expect(Math.hypot(h.xy[0] - c.xy[0], h.xy[1] - c.xy[1])).toBeGreaterThan(5);
    }
    // No pole added for a span stands within 10 m of a gate mast either.
    for (const p of poles.filter((x) => x.strain))
      for (const g of gates) expect(Math.hypot(p.xy[0] - g.xy[0], p.xy[1] - g.xy[1]), p.id).toBeGreaterThan(10);
  });

  it('no pole added for a span stands on pavement', () => {
    const paved = [...roadway.pavement, ...roadway.shoulders, ...roadway.concrete].map((poly) => poly[0]);
    const inside = (ring: number[][], x: number, y: number): boolean => {
      let hit = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i];
        const b = ring[j];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
      }
      return hit;
    };
    for (const id of ['pole-southwest', 'pole-temple-east', 'pole-temple-west']) {
      const p = poles.find((x) => x.id === id)!;
      expect(
        paved.some((ring) => inside(ring, p.xy[0], p.xy[1])),
        id,
      ).toBe(false);
    }
  });
});

describe('which head shows which face: one table for every stage', () => {
  const KEYS = ['M', 'EBL', 'WBL', 'WBR', 'SB', 'SBL', 'XN', 'NLA', 'TL', 'TR'] as const;
  const STATES: SignalState[] = ['R', 'Y', 'G', 'F'];
  const rows = headTable();

  it('every key is a face of displayedIndications, and every face has a head at stage 4', () => {
    const sample = displayedIndications({
      heads: Object.fromEntries(
        ['M', 'ML', 'XS', 'XN', 'TS', 'TN', 'TL', 'TR', 'NLA'].map((k) => [k, { s: 'R', since: 0 }]),
      ) as unknown as Heads,
      stage: UNIFIED_STAGE,
    });
    // ML is the one face the earlier page's panel shows for both US 78 lefts. No head hangs over "both lefts": each
    // left-turn lane has its own face (EBL, WBL), which is ML except while that turn is held (KI-40).
    expect(
      Object.keys(sample)
        .filter((k) => k !== 'ML')
        .sort(),
    ).toEqual([...KEYS].sort());
    for (const r of rows) for (const k of r.key) if (k !== null) expect(KEYS as readonly string[]).toContain(k);
    expect(new Set(rows.map((r) => r.key[3]))).toEqual(new Set(KEYS));
    // Stages 1 to 3: the existing signal only, and no Temple Street face.
    for (const stage of [1, 2, 3]) {
      const there = rows.filter((r) => r.key[stage - 1] !== null);
      expect(there.map((r) => r.id).sort()).toEqual(
        heads
          .filter((h) => h.condition === 'existing')
          .map((h) => h.id)
          .sort(),
      );
      expect(new Set(there.map((r) => r.key[stage - 1]))).toEqual(
        new Set(['M', 'EBL', 'WBL', 'WBR', 'SB', 'SBL', 'XN', 'NLA']),
      );
      for (const r of there) expect(r.role[stage - 1], r.id).toBe('primary');
    }
    // A head never changes its key: what the key means at a stage is display.ts's business.
    for (const r of rows) expect(new Set(r.key.filter((k) => k !== null)).size, r.id).toBe(1);
  });

  it('the arrangement of the unified signal: entry controls and their repeaters, as the owner sets it out', () => {
    const at4 = (id: string): { keys: string[]; role: string | null } => ({
      keys: rows
        .filter((r) => r.group === id)
        .map((r) => r.key[3]!)
        .sort(),
      role: rows.find((r) => r.group === id)!.role[3],
    });
    expect(at4('sweetwater-sb-temple')).toEqual({ keys: ['SB', 'SB'], role: 'primary' });
    expect(at4('sweetwater-sb-us78')).toEqual({ keys: ['SB', 'SBL'], role: 'repeater' });
    expect(at4('sweetwater-nb-us78')).toEqual({ keys: ['NLA', 'XN'], role: 'primary' });
    expect(at4('sweetwater-nb-temple')).toEqual({ keys: ['XN'], role: 'repeater' });
    expect(at4('temple-wb')).toEqual({ keys: ['TL', 'TR'], role: 'primary' });
    expect(at4('us78-eb')).toEqual({ keys: ['EBL', 'M', 'M'], role: 'primary' });
    expect(at4('us78-wb')).toEqual({ keys: ['M', 'WBL', 'WBR'], role: 'primary' });
    // Where they hang: the southbound entry control and the northbound repeater at Temple Street, the others at US 78.
    expect(group('sweetwater-sb-temple').installation).toBe('temple-sweetwater');
    expect(group('sweetwater-nb-temple').installation).toBe('temple-sweetwater');
    expect(group('sweetwater-sb-us78').installation).toBe('us78-sweetwater');
    expect(group('sweetwater-nb-us78').installation).toBe('us78-sweetwater');
  });

  it('a repeater is driven by the same key as the entry control it repeats: a pair cannot disagree', () => {
    const pairs = SIGNAL_HEADS.filter((g) => g.repeats);
    expect(pairs.map((g) => [g.id, g.repeats])).toEqual([
      ['sweetwater-sb-us78', 'sweetwater-sb-temple'],
      ['sweetwater-nb-temple', 'sweetwater-nb-us78'],
    ]);
    for (const g of pairs) {
      const primary = group(g.repeats!);
      const balls = (id: string): Set<string> =>
        new Set(rows.filter((r) => r.group === id && r.kind === 'ball').map((r) => r.key[3]!));
      // One ball key on each side of the pair, and the same one.
      expect(balls(g.id).size, g.id).toBe(1);
      expect(balls(g.id)).toEqual(balls(primary.id));
      // The primary is no repeater itself, and controls a stop line of its own.
      expect(primary.repeats === undefined || primary.repeats === g.id).toBe(true);
      expect(rows.find((r) => r.group === primary.id)!.role[3]).toBe('primary');
    }
    // Whatever the heads' states, at stage 4 a repeater's ball shows what its entry control's ball shows, and the
    // southbound left-turn arrow at the repeater never invites a movement the entry control's ball stops.
    const heads9 = ['M', 'ML', 'XS', 'XN', 'TS', 'TN', 'TL', 'TR', 'NLA'] as const;
    let checked = 0;
    for (const ts of STATES)
      for (const xs of STATES)
        for (const xn of STATES)
          for (const nla of STATES) {
            const H = Object.fromEntries(heads9.map((k) => [k, { s: 'R', since: 0 }])) as unknown as Heads;
            H.TS.s = ts;
            H.XS.s = xs;
            H.XN.s = xn;
            H.NLA.s = nla;
            const shown = displayedIndications({ heads: H, stage: UNIFIED_STAGE });
            for (const g of pairs) {
              const key = (id: string): keyof typeof shown =>
                rows.find((r) => r.group === id && r.kind === 'ball')!.key[3]!;
              expect(shown[key(g.id)]).toBe(shown[key(g.repeats!)]);
            }
            // The unified signal's southbound head is TS: the US 78 head's own state (XS) shows nowhere at stage 4.
            expect(shown.SB).toBe(ts);
            expect(shown.SBL).toBe(ts === 'G' ? 'F' : ts === 'Y' ? 'Y' : 'R');
            expect(shown.XN).toBe(xn);
            checked++;
          }
    expect(checked).toBe(256);
  });
});

describe('what the place looks like at each stage', () => {
  it('stages 1 to 3: the stop sign and every painted stop bar; stage 4: no stop sign, no interior bar', () => {
    for (const stage of [1, 2, 3, null, undefined])
      expect(stageArrangement(stage)).toMatchObject({ unified: false, stopSign: true, hiddenStopBars: [] });
    expect(stageArrangement(4)).toEqual({
      stage: 4,
      unified: true,
      stopSign: false,
      hiddenStopBars: ['sww-x-sb-box', 'sww-x-sb-us78', 'sww-x-nb-bar'],
    });
    // The bars are lanes of the roadway with a painted bar, and the equipment file records the same list.
    for (const id of INTERIOR_STOP_BARS) expect(laneOf(roadway, id).spec.stop, id).toBeDefined();
    const removes = file.installations.find((i) => i.condition === 'proposed')!.removes!;
    expect(removes.stopBars).toEqual([...INTERIOR_STOP_BARS]);
    expect(removes.stopSign).toBe(true);
    // Thirteen lanes end at a stop line; the ten that are left at stage 4 are the entries of the unified intersection
    // and of US 78.
    expect(roadway.stopBars).toHaveLength(13);
    expect(
      roadway.stopBars
        .filter((b) => !INTERIOR_STOP_BARS.includes(b.lane))
        .map((b) => b.lane)
        .sort(),
    ).toEqual([
      'sww-n-sb',
      'sww-s-nb',
      'sww-s-nb-left',
      'temple-wb',
      'us78e-wb',
      'us78e-wb-left',
      'us78e-wb-right',
      'us78w-eb-left',
      'us78w-eb-right',
      'us78w-eb-through',
    ]);
  });

  it('the stop sign is one placement, estimated, and says the imagery does not show it', () => {
    const signs = placed.placements.filter((p) => p.type === 'stop-sign');
    expect(signs).toHaveLength(1);
    expect(signs[0]).toMatchObject({ basis: 'estimated', condition: 'existing' });
    expect(signs[0].rule).toMatch(/NOT FOUND in the imagery/);
    expect(placed.source).toMatch(/stop sign is not visible in the imagery: its position is estimated/);
    expect(placed.source).toMatch(/conceptual design assumption/);
    expect(placed.source).toMatch(/as the requester reports it/);
  });

  it('the bars that stay at stage 4 are the stop lines the engine uses there; the bars that go are not', () => {
    // Where the engine stops a vehicle for its signal (lineOf), as a point of the site, against the painted bars.
    const sim = createSim({ version: '3.0.1' });
    const paths = sitePaths(roadway);
    const barOf = (lane: string): number[] => {
      const l = laneOf(roadway, lane);
      return l.centre[l.centreStations.indexOf(l.exit)];
    };
    const lineAt = (stage: number, path: string, origin: string): number[] => {
      sim.setStage(stage);
      const at = lineOf(sim.context, { path, origin } as Vehicle);
      expect(at, `${path} at stage ${stage}`).not.toBeNull();
      const p = pose(paths[path], at!);
      return [p.x, p.y];
    };
    const near = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
    // Southbound: at US 78 at stages 1 to 3 (an interior bar at stage 4), north of Temple Street at stage 4.
    for (const stage of [1, 2, 3]) expect(near(lineAt(stage, 'SB', 'SB'), barOf('sww-x-sb-us78'))).toBeLessThan(2);
    expect(near(lineAt(4, 'SB', 'SB'), barOf('sww-n-sb'))).toBeLessThan(2);
    expect(near(lineAt(4, 'SB', 'SB'), barOf('sww-x-sb-us78'))).toBeGreaterThan(30);
    // Northbound at US 78 and Temple Street at its bar, at every stage: neither bar is taken away.
    for (const stage of [1, 4]) {
      expect(near(lineAt(stage, 'NB', 'NB'), barOf('sww-s-nb'))).toBeLessThan(2);
      expect(near(lineAt(stage, 'TL', 'TL'), barOf('temple-wb'))).toBeLessThan(2);
      expect(near(lineAt(stage, 'TR', 'TR'), barOf('temple-wb'))).toBeLessThan(2);
    }
    for (const id of ['sww-s-nb', 'sww-s-nb-left', 'temple-wb', 'sww-n-sb'])
      expect(INTERIOR_STOP_BARS).not.toContain(id);
  });
});
