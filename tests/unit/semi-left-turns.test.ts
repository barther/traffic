import { expect, it } from 'vitest';
import { siteContext } from '../../scripts/site/footprint-audit.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { limitFor } from '../../src/simulation/behavior.ts';
import { engineWith } from '../site/support/behavior.ts';
import { bodiesAt, touching } from '../../src/simulation/ground.ts';
import { createLiveView } from '../../src/site/live.ts';

const turns = { WL: 'NL', EL: 'SB', NL: 'EL', SL: 'WL' } as const;
type Left = keyof typeof turns;

function pair(path: Left, wide: boolean, back = 0) {
  const sim = engineWith('3.0.1', { remove: wide ? [] : ['KI-81'] });
  sim.setStage(1);
  const { S, K, TURN } = sim;
  S.flags.external = true;
  S.t = 10;
  const tc = TURN[path]!;
  S.ph = path === 'SL' ? 'SW' : path === 'NL' ? 'SWN' : 'ML';
  S.heads.M.s = 'R';
  S.heads[tc.head].s = 'G';
  if (path === 'NL') S.heads.NLA.s = 'G';
  S.heads[tc.head].since = S.lastL = S.lastExt = S.t;
  const truck = sim.add(path === 'SL' ? 'SB' : path, 'semi', path === 'SL' ? { turn: path } : null)!;
  truck.path = path === 'SL' ? 'SB' : path;
  truck.turn = path === 'SL' ? path : '';
  truck.x = tc.stop;
  truck.v = 0;
  const other = turns[path];
  const car = sim.add(other, 'car')!;
  car.path = other;
  car.turn = '';
  car.x = (other === 'SB' ? K.xLine : TURN[other]!.stop) - back;
  car.v = 0;
  car.stall = { x: car.x, until: 100 };
  return { sim, truck, car, tc };
}

const { paths, crossing, site } = siteContext();
for (const path of Object.keys(turns) as Left[]) {
  it('KI-81: ' + path + ' clears the stationary ' + turns[path] + ' car on its own green', () => {
    const old = pair(path, false);
    expect(limitFor(old.sim.context, old.truck)).toBe(old.tc.stop);
    if (path === 'WL') expect(old.truck._look?.found?.block).toBeCloseTo(419.56, 2);
    const { sim, truck, car, tc } = pair(path, true);
    const live = createLiveView(sim, paths, crossing, site.roadway);
    expect(limitFor(sim.context, truck)).toBeGreaterThan(tc.stop);
    const start = car.x;
    const obstacle = bodiesAt(sim.context, car, start)[0];
    let entered = false;
    for (let step = 0; step < 20 / sim.K.dt; step++) {
      sim.step();
      if (!entered && truck.x > tc.stop + 0.2) {
        expect(sim.S.heads[tc.head].s).toBe('G');
        entered = true;
      }
      const boxes = bodiesAt(sim.context, truck, truck.x);
      expect(boxes.some((b) => touching(b, obstacle, sim.G.standingClearance))).toBe(false);
      if (step % 10 === 0) {
        const drawn = live.view().vehicles.find((v) => v.id === truck.id)!.bodies!;
        expect(drawn.map((b) => b.position)).toEqual(boxes.map(({ x, y }) => ({ x, y })));
      }
    }
    expect(entered).toBe(true);
    expect(car.x).toBe(start);
    expect(truck.path).toBe(tc.to);
  });
}

it('KI-81: WL clears the queue back from the bar but still waits for an intruding car', () => {
  for (const back of [0, 1, 2, 3, 4, 5, 6, -5]) {
    const { sim, truck, tc } = pair('WL', true, back);
    expect(limitFor(sim.context, truck) > tc.stop).toBe(back >= 0);
  }
});

it('KI-81: the four left turns and northbound right miss standing cars and mapped equipment', () => {
  const left = (r: { movement: string; type: string }) =>
    r.type === 'semi' && (r.movement in turns || r.movement === 'NR');
  expect(sweptPathAudit(1, '3.0.1').filter((r) => left(r) && r.clearance === 0)).toEqual([]);
  expect(sweptObjects(1, '3.0.1').filter(left)).toEqual([]);
}, 20000);

it('KI-81: a northbound right already in motion clears a westbound semi at the bar', () => {
  for (const wide of [false, true]) {
    const sim = engineWith('3.0.1', { remove: wide ? [] : ['KI-81'] });
    sim.setStage(1);
    const left = sim.add('WL', 'semi')!;
    left.x = sim.TURN.WL!.stop;
    const right = sim.add('NB', 'semi', { turn: 'NR' })!;
    right.x = sim.K.nbLine;
    const stopped = bodiesAt(sim.context, left, left.x);
    let blocked = false;
    for (let x = right.x; x <= sim.TURN.NR!.end + right.len; x += 0.1) {
      const boxes = bodiesAt(sim.context, right, x);
      if (boxes.some((b) => stopped.some((a) => touching(b, a, sim.G.sideClearance)))) {
        blocked = true;
        break;
      }
    }
    expect(blocked).toBe(!wide);
  }
});
