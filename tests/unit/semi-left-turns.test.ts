import { expect, it } from 'vitest';
import { siteContext } from '../../scripts/site/footprint-audit.ts';
import { sweptObjects, sweptPathAudit } from '../../scripts/site/swept-path-audit.ts';
import { limitFor } from '../../src/simulation/behavior.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { bodiesAt, touching } from '../../src/simulation/ground.ts';
import { createLiveView } from '../../src/site/live.ts';

const turns = { WL: 'NL', EL: 'SB', NL: 'EL', SL: 'WL' } as const;
type Left = keyof typeof turns;

function pair(path: Left, version: '3.0.3' | '3.0.4', back = 0) {
  const sim = createSim({ version });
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
    const old = pair(path, '3.0.3');
    expect(limitFor(old.sim.context, old.truck)).toBe(old.tc.stop);
    if (path === 'WL') expect(old.truck._look?.found?.block).toBeCloseTo(419.56, 2);
    const { sim, truck, car, tc } = pair(path, '3.0.4');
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
    const { sim, truck, tc } = pair('WL', '3.0.4', back);
    expect(limitFor(sim.context, truck) > tc.stop).toBe(back >= 0);
  }
});

it('KI-81: the four left turns miss standing cars and mapped equipment', () => {
  const left = (r: { movement: string; type: string }) => r.type === 'semi' && r.movement in turns;
  expect(sweptPathAudit(1, '3.0.4').filter((r) => left(r) && r.clearance === 0)).toEqual([]);
  expect(sweptObjects(1, '3.0.4').filter(left)).toEqual([]);
}, 20000);
