// The sixteen movement paths of the site (src/site/paths.ts), built from the real lane model, its movements and the
// track: that each is one unbroken, smooth line in its direction of travel, that it starts and ends on the lanes it
// should, that a turn leaves and joins its parents where it says, and that what one path records of another the
// other records of it. These check the paths against the lane model they are derived from; they do not check either
// against the ground.
import { describe, expect, it } from 'vitest';
import { loadSite } from '../../scripts/geometry/site-geometry.ts';
import { bearingOf, locateOn, pose, railsOf, type SitePath } from '../../src/site/paths.ts';
import { laneLengths, laneOf, locate, stationOf, valueAt, type Lane } from '../../src/site/roadway.ts';

const site = loadSite();
const P = site.paths;
const M = site.movements.movements;
const ids = ['SB', 'NB', 'EB0', 'WB0', 'EL', 'ER', 'WL', 'WR', 'NL', 'NR', 'SR', 'SL', 'TL', 'TR', 'TE', 'TW'];
const each = (fn: (p: SitePath) => void): void => ids.forEach((id) => fn(P[id]));
const lane = (id: string): Lane => laneOf(site.roadway, id);
const hyp = (a: number[], b: number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Distance of a point from the middle of a lane's pavement (or of its single file), across the lane. */
const offLane = (l: Lane, p: number[]): { station: number; across: number; inside: boolean } => {
  const st = stationOf(l.alignment, p);
  const a = valueAt(l.spec.a, st.s);
  const b = valueAt(l.spec.b, st.s);
  return {
    station: st.s,
    across: st.offset - (a + b) / 2,
    inside: st.offset >= Math.min(a, b) - 0.05 && st.offset <= Math.max(a, b) + 0.05,
  };
};

describe('site paths: the sixteen movements of the engine', () => {
  it('there are exactly the sixteen, and the outer southbound lane north of Temple Street belongs to none', () => {
    expect(Object.keys(P).sort()).toEqual([...ids].sort());
    expect(Object.keys(M).sort()).toEqual([...ids].sort());
    for (const p of Object.values(P))
      for (const piece of p.pieces) expect(piece.lanes ?? [], p.id).not.toContain('sww-n-sb-right');
    expect(JSON.stringify(M)).not.toContain('"sww-n-sb-right"');
  });

  it('every movement states the evidence for its lanes', () => {
    for (const id of ids) expect(M[id].evidence.length, id).toBeGreaterThan(40);
  });

  it('each path is one line: consecutive pieces meet, with no gap over 1 cm and no repeated point', () => {
    each((p) => {
      expect(p.points.length, p.id).toBe(p.dist.length);
      expect(p.pieces[0].from, p.id).toBe(0);
      expect(p.pieces[p.pieces.length - 1].to, p.id).toBeCloseTo(p.length, 9);
      for (let i = 1; i < p.pieces.length; i++)
        expect(Math.abs(p.pieces[i].from - p.pieces[i - 1].to), `${p.id} piece ${i}`).toBeLessThan(0.01);
      for (let i = 1; i < p.points.length; i++) {
        const step = hyp(p.points[i], p.points[i - 1]);
        // No two points further apart than a lane step and no point repeated: nothing is skipped or doubled.
        expect(step, `${p.id} at ${p.dist[i].toFixed(2)}`).toBeLessThan(0.6);
        expect(step, `${p.id} at ${p.dist[i].toFixed(2)}`).toBeGreaterThan(0.001);
      }
    });
  });

  it('distance increases along every path and is the length of the line travelled', () => {
    each((p) => {
      let sum = 0;
      for (let i = 1; i < p.points.length; i++) {
        expect(p.dist[i], `${p.id} ${i}`).toBeGreaterThan(p.dist[i - 1]);
        sum += hyp(p.points[i], p.points[i - 1]);
      }
      expect(p.length).toBeCloseTo(sum, 6);
    });
  });

  it('is tangent-continuous: no corner, no reversal, and no curve tighter than a vehicle can be steered round', () => {
    each((p) => {
      let worst = 0;
      for (let i = 1; i < p.points.length - 1; i++) {
        const a = p.points[i - 1];
        const b = p.points[i];
        const c = p.points[i + 1];
        const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
        let turn = Math.abs(h2 - h1);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        // The change of heading at a point, against the length of line either side of it: the radius it implies.
        const span = (hyp(a, b) + hyp(b, c)) / 2;
        const radius = turn > 1e-9 ? span / turn : Infinity;
        expect(turn, `${p.id} reverses at ${p.dist[i].toFixed(2)}`).toBeLessThan(Math.PI / 2);
        // A corner between two straight lanes would show as a radius of centimetres. Nothing is tighter than 3 m.
        expect(radius, `${p.id} has a corner at ${p.dist[i].toFixed(2)}`).toBeGreaterThan(3);
        worst = Math.max(worst, turn);
      }
      expect((worst * 180) / Math.PI, p.id).toBeLessThan(8);
      expect(p.minRadius.radius, p.id).toBeGreaterThan(4);
    });
  });

  it('a through path is nearly straight: nothing on it is tighter than 35 m', () => {
    for (const id of ['SB', 'NB', 'EB0', 'WB0']) expect(P[id].minRadius.radius, id).toBeGreaterThan(35);
  });

  it('every path starts where its first lane starts and runs in the lane', () => {
    const first: Record<string, string> = {
      SB: 'sww-n-sb-north',
      NB: 'sww-s-nb',
      EB0: 'us78w-eb-through',
      WB0: 'us78e-wb',
      EL: 'us78w-eb-through',
      ER: 'us78w-eb-through',
      WL: 'us78e-wb',
      WR: 'us78e-wb',
      NL: 'sww-s-nb',
      NR: 'sww-s-nb',
      SR: 'sww-n-sb-north',
      SL: 'sww-n-sb-north',
      TL: 'temple-wb',
      TR: 'temple-wb',
    };
    for (const [id, laneId] of Object.entries(first)) {
      const l = lane(laneId);
      const at = offLane(l, P[id].points[0]);
      expect(Math.abs(at.station - l.entry), `${id} station`).toBeLessThan(0.05);
      expect(at.inside, `${id} starts inside ${laneId}`).toBe(true);
      expect(Math.abs(at.across), `${id} across`).toBeLessThan(0.3);
      // and it heads the way the lane's traffic does
      const dir = locate(l.alignment, l.entry).dir;
      const want = bearingOf(l.spec.travel > 0 ? dir : [-dir[0], -dir[1]]);
      const got = pose(P[id], 0.5).heading;
      expect(Math.abs(((got - want + 540) % 360) - 180), `${id} heading`).toBeLessThan(3);
    }
  });

  it('every through path and every exit ends where its last lane ends', () => {
    const last: Record<string, string> = {
      SB: 'sww-s-sb',
      NB: 'sww-n-nb',
      EB0: 'us78e-eb',
      WB0: 'us78w-wb',
      TE: 'temple-eb',
      TW: 'temple-eb',
    };
    for (const [id, laneId] of Object.entries(last)) {
      const l = lane(laneId);
      const p = P[id];
      const at = offLane(l, p.points[p.points.length - 1]);
      const end = l.spec.travel > 0 ? l.to : l.from;
      expect(Math.abs(at.station - end), `${id} station`).toBeLessThan(0.05);
      expect(at.inside, `${id} ends inside ${laneId}`).toBe(true);
    }
  });

  it('stop lines are where the lanes put them, in the order travelled', () => {
    const want: Record<string, string[]> = {
      SB: ['sww-n-sb', 'sww-x-sb-box', 'sww-x-sb-us78'],
      NB: ['sww-s-nb', 'sww-x-nb-bar'],
      EB0: ['us78w-eb-through'],
      WB0: ['us78e-wb'],
      EL: ['us78w-eb-left'],
      ER: ['us78w-eb-right'],
      WL: ['us78e-wb-left'],
      WR: ['us78e-wb-right'],
      NL: ['sww-s-nb-left'],
      NR: ['sww-s-nb'],
      SR: ['sww-n-sb', 'sww-x-sb-box', 'sww-x-sb-us78'],
      SL: ['sww-n-sb', 'sww-x-sb-box', 'sww-x-sb-us78'],
      TL: ['temple-wb'],
      TR: ['temple-wb'],
      TE: [],
      TW: [],
    };
    each((p) => {
      expect(
        p.stops.map((s) => s.lane),
        p.id,
      ).toEqual(want[p.id]);
      for (const s of p.stops) {
        const l = lane(s.lane);
        const xy = pose(p, s.at);
        expect(Math.abs(stationOf(l.alignment, [xy.x, xy.y]).s - l.spec.stop!), `${p.id} ${s.lane}`).toBeLessThan(0.02);
        expect(offLane(l, [xy.x, xy.y]).inside, `${p.id} ${s.lane}`).toBe(true);
      }
    });
  });

  it('the southbound approach at US 78 follows the marked single file, not the middle of the flared pavement', () => {
    const l = lane('sww-x-sb-us78');
    const xy = pose(P.SB, P.SB.stops[2].at);
    const st = stationOf(l.alignment, [xy.x, xy.y]);
    const marked = valueAt(l.spec.markedEdge!, st.s);
    const a = valueAt(l.spec.a, st.s);
    // Midway between the centre line and the marked edge (about 1.8 m from the centre line), where the middle of the
    // pavement would be 3.7 m from it.
    expect(st.offset).toBeCloseTo((a + marked) / 2, 1);
    expect(Math.abs(st.offset - (a + valueAt(l.spec.b, st.s)) / 2)).toBeGreaterThan(1.5);
  });

  it('a turn with a lane of its own runs along its through path to where the lane opens, and is in the lane where it is full width', () => {
    for (const id of ['EL', 'ER', 'WL', 'WR', 'NL']) {
      const p = P[id];
      const parent = P[M[id].parent!];
      const l = lane(M[id].turnLane!);
      const L = laneLengths(l);
      const lv = p.leaves!;
      expect(lv.path).toBe(parent.id);
      expect(lv.at).toBe(lv.parentAt);
      // The same line as the through path up to the opening, point for point.
      for (let i = 0; p.dist[i] <= lv.at; i++)
        expect(locateOn(parent, p.points[i]).off, `${id} ${i}`).toBeLessThan(1e-9);
      // The opening and the full-width point are where the lane model puts them, measured back from the stop line.
      const stop = p.stops[0].at;
      const back = l.spec.travel > 0 ? -1 : 1;
      const at = (d: number) => stationOf(l.alignment, [pose(p, d).x, pose(p, d).y]).s;
      expect(Math.abs(at(lv.at) - (l.spec.stop! + back * L.opening!)), `${id} opening`).toBeLessThan(0.02);
      expect(Math.abs(at(lv.clear!) - (l.spec.stop! + back * L.fullWidth!)), `${id} full width`).toBeLessThan(0.02);
      expect(lv.clear!).toBeGreaterThan(lv.at);
      expect(stop).toBeGreaterThan(lv.clear!);
      // Along the path the length is the lane model's, which is measured along the alignment: a little longer for
      // the move across, and longer or shorter by the lane's offset on the outside or inside of the road's curve.
      expect(Math.abs(stop - lv.at - L.opening!), `${id} opening length`).toBeLessThan(L.opening! * 0.02 + 0.5);
      // From the full-width point to the stop line the path is inside the turn lane, about its middle; just after
      // the opening it is still in the through lane.
      for (let d = lv.clear!; d <= stop; d += 1) {
        const o = offLane(l, [pose(p, d).x, pose(p, d).y]);
        expect(o.inside, `${id} at ${d.toFixed(1)}`).toBe(true);
        expect(Math.abs(o.across), `${id} at ${d.toFixed(1)}`).toBeLessThan(0.35);
      }
      expect(
        locateOn(parent, [pose(p, lv.at + 1).x, pose(p, lv.at + 1).y]).off,
        `${id} just past the opening`,
      ).toBeLessThan(0.3);
      // It moves over steadily: never back toward the through lane by more than a few centimetres.
      let far = 0;
      for (let d = lv.at; d <= lv.clear!; d += 0.5) {
        const off = locateOn(parent, [pose(p, d).x, pose(p, d).y]).off;
        expect(off, `${id} at ${d.toFixed(1)}`).toBeGreaterThan(far - 0.05);
        far = Math.max(far, off);
      }
      expect(far, `${id} clear of the through lane`).toBeGreaterThan(2.5);
    }
  });

  it('a turn with no lane of its own leaves its through path at the stop line they share', () => {
    for (const id of ['NR', 'SR', 'SL']) {
      const p = P[id];
      const parent = P[M[id].parent!];
      const stop = p.stops[p.stops.length - 1].at;
      expect(p.leaves!.at).toBeCloseTo(stop, 9);
      expect(parent.stops.some((s) => Math.abs(s.at - stop) < 1e-9)).toBe(true);
      for (let i = 0; p.dist[i] <= stop; i++)
        expect(locateOn(parent, p.points[i]).off, `${id} ${i}`).toBeLessThan(1e-9);
      expect(p.leaves!.clear).toBeNull();
    }
  });

  it('every path that joins another ends on it, heading the way it runs', () => {
    for (const id of ['EL', 'ER', 'WL', 'WR', 'NL', 'NR', 'SR', 'SL', 'TL', 'TR']) {
      const p = P[id];
      const to = P[p.joins!.path];
      const end = p.points[p.points.length - 1];
      const on = locateOn(to, end);
      expect(on.off, `${id} ends on ${to.id}`).toBeLessThan(0.01);
      expect(Math.abs(on.at - p.joins!.at), `${id} joins where it says`).toBeLessThan(0.02);
      const h1 = pose(p, p.length - 0.05).heading;
      const h2 = pose(to, p.joins!.at + 0.3).heading;
      expect(Math.abs(((h1 - h2 + 540) % 360) - 180), `${id} is tangent to ${to.id}`).toBeLessThan(2.5);
    }
  });

  it('a US 78 turn joins at the start of the lane it enters, at the edge of the junction', () => {
    const into: Record<string, string> = {
      EL: 'sww-x-nb-bar',
      WR: 'sww-x-nb-bar',
      ER: 'sww-s-sb',
      WL: 'sww-s-sb',
      NL: 'us78w-wb',
      SR: 'us78w-wb',
      NR: 'us78e-eb',
      SL: 'us78e-eb',
    };
    for (const [id, laneId] of Object.entries(into)) {
      const l = lane(laneId);
      const end = P[id].points[P[id].points.length - 1];
      const o = offLane(l, end);
      expect(Math.abs(o.station - l.entry), id).toBeLessThan(0.05);
      expect(o.inside, id).toBe(true);
      // and that is where its receiving path leaves the outline of the US 78 junction
      const j = P[P[id].joins!.path].junctions.find((x) => x.id === 'us78-sweetwater')!;
      expect(Math.abs(j.leave! - P[id].joins!.at), id).toBeLessThan(0.1);
    }
  });

  it('the paths into Temple Street leave Sweetwater Road tangentially, where they say', () => {
    for (const id of ['TE', 'TW']) {
      const p = P[id];
      const from = P[p.leaves!.path];
      expect(p.leaves!.at).toBe(0);
      const on = locateOn(from, p.points[0]);
      expect(on.off, id).toBeLessThan(0.01);
      expect(Math.abs(on.at - p.leaves!.parentAt), id).toBeLessThan(0.02);
      const h1 = pose(p, 0.05).heading;
      const h2 = pose(from, p.leaves!.parentAt - 0.3).heading;
      expect(Math.abs(((h1 - h2 + 540) % 360) - 180), id).toBeLessThan(2.5);
    }
    expect(P.TE.leaves!.path).toBe('NB');
    expect(P.TW.leaves!.path).toBe('SB');
    // The northbound right into Temple Street leaves beyond the track; the southbound left before it.
    expect(P.TE.leaves!.parentAt).toBeGreaterThan(P.NB.rails[2].at);
    expect(P.TW.leaves!.parentAt).toBeLessThan(P.SB.rails[0].at);
  });

  it('the Temple Street left turn is complete before the stop bar at the track', () => {
    const bar = P.SB.stops.find((s) => s.lane === 'sww-x-sb-box')!.at;
    expect(P.TL.joins!.path).toBe('SB');
    expect(P.TL.joins!.at).toBeLessThan(bar - 4.6);
    expect(P.TR.joins!.path).toBe('NB');
  });

  it('each Sweetwater path crosses the north rail, the track centre line and the south rail once, a gauge apart', () => {
    const rails = railsOf(site.track);
    for (const id of ['SB', 'NB', 'SR', 'SL']) {
      const r = P[id].rails;
      expect(
        r.map((x) => x.which),
        id,
      ).toEqual(['rail', 'centre', 'rail']);
      // The crossing is about square (88 degrees), so the rails are about a gauge apart along the path.
      expect(r[2].at - r[0].at, id).toBeGreaterThan(site.track.gauge);
      expect(r[2].at - r[0].at, id).toBeLessThan(site.track.gauge * 1.02);
      expect(r[1].at - r[0].at, id).toBeCloseTo((r[2].at - r[0].at) / 2, 2);
      for (const x of r) expect(hyp([pose(P[id], x.at).x, pose(P[id], x.at).y], x.xy)).toBeLessThan(1e-6);
    }
    expect(rails.left.length).toBe(site.track.centreline.length);
    // No US 78 path and no Temple Street path reaches the track.
    for (const id of ['EB0', 'WB0', 'EL', 'ER', 'WL', 'WR', 'NL', 'NR', 'TL', 'TR', 'TE', 'TW'])
      expect(P[id].rails, id).toEqual([]);
  });

  it('through paths enter and leave the US 78 junction outline just beyond their stop lines', () => {
    for (const id of ['SB', 'NB', 'EB0', 'WB0']) {
      const p = P[id];
      const j = p.junctions.find((x) => x.id === 'us78-sweetwater')!;
      const stops = p.stops.filter((s) => s.at < j.enter!);
      const stop = stops[stops.length - 1].at;
      // The outline's straight sides are the far edges of the stop bars: 0.6 to 1 m past the approach edge.
      expect(j.enter! - stop, id).toBeGreaterThan(0.4);
      expect(j.enter! - stop, id).toBeLessThan(1.2);
      expect(j.leave! - j.enter!, id).toBeGreaterThan(20);
      expect(j.leave! - j.enter!, id).toBeLessThan(30);
    }
    // Northbound also crosses the Temple Street junction; southbound runs beside it in its own lane.
    expect(P.NB.junctions.map((j) => j.id)).toEqual(['us78-sweetwater', 'sweetwater-temple']);
    expect(P.SB.junctions.map((j) => j.id)).toEqual(['us78-sweetwater']);
  });

  it('crossings are symmetric: what one path records of another, the other records of it, at the same point', () => {
    let n = 0;
    each((p) => {
      for (const c of p.crossings) {
        n++;
        const back = P[c.path].crossings.filter((x) => x.path === p.id && Math.abs(x.at - c.otherAt) < 1e-9);
        expect(back.length, `${p.id} x ${c.path}`).toBe(1);
        expect(back[0].otherAt).toBe(c.at);
        const a = pose(p, c.at);
        const b = pose(P[c.path], c.otherAt);
        expect(hyp([a.x, a.y], [b.x, b.y]), `${p.id} x ${c.path}`).toBeLessThan(1e-6);
        expect(hyp([a.x, a.y], c.xy)).toBeLessThan(1e-6);
      }
    });
    expect(n).toBeGreaterThan(30);
  });

  it('the conflicts the engine reads are there, once each', () => {
    const once = (a: string, b: string) =>
      expect(P[a].crossings.filter((c) => c.path === b).length, `${a} x ${b}`).toBe(1);
    once('EL', 'WB0');
    once('WL', 'EB0');
    once('TW', 'NB');
    once('TL', 'NB');
    once('NL', 'SB');
    once('SL', 'NB');
    once('SB', 'EB0');
    once('SB', 'WB0');
    once('NB', 'EB0');
    once('NB', 'WB0');
    // A turn does not cross the path it leaves or the one it joins, and two turns from one lane do not cross.
    for (const id of ids) {
      const p = P[id];
      for (const c of p.crossings) {
        if (M[id].kind === 'turn') expect(c.path, id).not.toBe(M[id].parent);
        expect(c.path, id).not.toBe(p.joins?.path);
      }
    }
  });

  it('pose gives the place and the compass bearing of travel, and holds at the ends of a path', () => {
    // Southbound Sweetwater heads about south-south-east; eastbound US 78 about east-north-east.
    expect(pose(P.SB, 100).heading).toBeGreaterThan(150);
    expect(pose(P.SB, 100).heading).toBeLessThan(170);
    expect(pose(P.EB0, 300).heading).toBeGreaterThan(60);
    expect(pose(P.EB0, 300).heading).toBeLessThan(85);
    // A left turn from eastbound ends heading about north-north-west.
    expect(pose(P.EL, P.EL.length - 0.1).heading).toBeGreaterThan(325);
    expect(pose(P.EL, P.EL.length - 0.1).heading).toBeLessThan(345);
    const a = pose(P.NB, 10);
    const b = pose(P.NB, 11);
    expect(hyp([a.x, a.y], [b.x, b.y])).toBeCloseTo(1, 3);
    expect(pose(P.NB, -5)).toMatchObject({ x: P.NB.points[0][0], y: P.NB.points[0][1] });
    const end = P.NB.points[P.NB.points.length - 1];
    expect(pose(P.NB, 1e6)).toMatchObject({ x: end[0], y: end[1] });
  });

  it('is deterministic: building twice gives the same paths', () => {
    const again = loadSite().paths;
    for (const id of ids) {
      expect(again[id].points).toEqual(P[id].points);
      expect(again[id].dist).toEqual(P[id].dist);
      expect(again[id].crossings).toEqual(P[id].crossings);
    }
  });
});
