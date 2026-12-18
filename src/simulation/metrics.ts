// Performance measures for the dashboard, the scorecard and the study (legacy served, perfStep, headMax, waitMax).
// Measurements only read the simulation; they never change what a vehicle or the controller does.
import { arrowFoul } from './conflicts.ts';
import { lineOf, PHASE_OF, type PhaseKey } from './routing.ts';
import type { Sim, Vehicle } from './types.ts';

/** Records a vehicle crossing its stop line: wait, first-in-line wait, vehicles per phase and approach delay. */
export function served(sim: Sim, v: Vehicle): void {
  const S = sim.S;
  const P = S.perf;
  const g = v.grp;
  const a = P.wait[g] || (P.wait[g] = []);
  a.push(v.w);
  if (a.length > 4000) a.shift();
  if (!(P.head[g] >= v.hw)) P.head[g] = v.hw;
  const k = PHASE_OF[v.path];
  if (k && P.cur === k) P.ph[k].served++;
  // Approach delay: time from arriving at the edge of the model to crossing the stop line, less the unimpeded travel time.
  const ln = v.fx != null ? v.fx : Math.max(0, lineOf(sim, v) as number);
  const d = Math.max(0, S.t - v.t0 - ln / v.T.vmax);
  const q = P.delay[v.app] || (P.delay[v.app] = { n: 0, s: 0 });
  q.n++;
  q.s += d;
}

/** Measurements for the performance panel and the tests: arrow response, queue discharge, vehicles per phase and unused green. */
export function perfStep(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const TURN = sim.TURN;
  const P = S.perf;
  const H = S.heads;
  const t = S.t;
  const dt = K.dt;
  const st4 = S.stage === 4;
  const C = S.counters;
  let i: number;
  let v: Vehicle;
  const near: Record<PhaseKey, boolean> = { SW: false, TEMPLE: false, ML: false };
  let key = S.pre ? 'PRE' : st4 ? S.st4 : S.ph;
  if (key === 'SWN') key = 'SW';
  if (key !== P.cur) {
    P.cur = key;
    if (P.ph[key]) P.ph[key].n++;
  }
  for (i = 0; i < S.veh.length; i++) {
    v = S.veh[i];
    const k = PHASE_OF[v.path];
    const ln = k && !v.out ? lineOf(sim, v) : null;
    if (ln != null && v.x > ln - 25) near[k as PhaseKey] = true;
  }
  const gs: Record<PhaseKey, boolean> = {
    SW: st4
      ? (!!H.TSL && (H.TSL.s === 'G' || H.NLA.s === 'G')) || H.TS.s === 'G' || H.XN.s === 'G'
      : H.XS.s === 'G' || H.XN.s === 'G',
    TEMPLE: st4 && (H.TL.s === 'G' || H.TR.s === 'G'),
    ML: H.ML.s === 'G',
  };
  for (const g in gs)
    if (gs[g as PhaseKey]) {
      P.ph[g].green += dt;
      if (!near[g as PhaseKey]) P.ph[g].unused += dt;
    }
  if ((H.NLA.s === 'G' && arrowFoul(sim, 'NLA')) || (H.ML.s === 'G' && arrowFoul(sim, 'ML'))) C.protBad += dt;
  // northbound protected arrow: how long a stopped first vehicle takes to move, and to cross its stop line
  const ag = H.NLA.s === 'G';
  const nlLine = TURN.NL!.stop;
  if (ag && !P.ag) {
    P.ev = null;
    for (i = 0; i < S.veh.length; i++) {
      v = S.veh[i];
      if (v.path === 'NL' && v.v < 0.05 && v.x <= nlLine + 0.3 && v.x > nlLine - 1.5) {
        P.ev = { v, t0: t, move: null, cross: null };
        break;
      }
    }
  }
  if (P.ev) {
    const e = P.ev;
    if (e.move == null && e.v.v > 0.05) e.move = t - e.t0;
    if (e.cross == null && e.v.x > nlLine + 0.3) e.cross = t - e.t0;
    if (e.cross != null || !ag) {
      if (e.move == null) P.nlFail++;
      P.nl.push({ move: e.move, cross: e.cross });
      if (P.nl.length > 200) P.nl.shift();
      P.ev = null;
    }
  }
  P.ag = ag;
  // US 78 protected lefts: when each queued vehicle starts and crosses
  const mg = H.ML.s === 'G';
  if (mg && !P.mg) {
    P.q = [];
    ['EL', 'WL'].forEach((p) => {
      const a = S.veh
        .filter((o) => o.path === p && o.v < 0.05 && o.x <= TURN[p]!.stop + 0.3 && o.x > TURN[p]!.stop - 30)
        .sort((x, y) => y.x - x.x);
      a.forEach((o, j) => {
        P.q!.push({ v: o, i: j, p, t0: t, m: null, c: null });
      });
    });
    P.lastQ = P.q;
  }
  if (P.q) {
    for (i = 0; i < P.q.length; i++) {
      const q = P.q[i];
      if (q.m == null && q.v.v > 0.05) {
        q.m = t - q.t0;
        if (q.i < 4) {
          P.mlStart[q.i].push(q.m);
          if (P.mlStart[q.i].length > 300) P.mlStart[q.i].shift();
        }
      }
      if (q.c == null && q.v.x > TURN[q.p]!.stop + 0.3) q.c = t - q.t0;
    }
    if (!mg && H.ML.s === 'R') P.q = null;
  }
  P.mg = mg;
  // southbound queue discharge at its own stop line
  const sg = (st4 ? H.TS : H.XS).s === 'G';
  const dl = st4 ? K.tLine : K.rrLine;
  if (sg && !P.sg) {
    P.gid++;
    P.sbIdx = 0;
    P.sbLast = null;
    P.sbT0 = t;
    for (i = 0; i < S.veh.length; i++) {
      v = S.veh[i];
      if (v.path === 'SB' && v.origin === 'SB' && v.v < 0.05 && v.x <= dl + 0.3 && v.x > dl - 70) v.qg = P.gid;
    }
  }
  P.sg = sg;
}

/** The longest first-in-line wait for a green, served or still waiting, and its group. */
export function headMax(sim: Sim): { s: number; g: string } {
  const S = sim.S;
  const P = S.perf;
  let m = 0;
  let g = '';
  let k: string;
  let i: number;
  let v: Vehicle;
  for (k in P.head)
    if (P.head[k] > m) {
      m = P.head[k];
      g = k;
    }
  for (i = 0; i < S.veh.length; i++) {
    v = S.veh[i];
    if (!v.out && v.hw > m) {
      m = v.hw;
      g = v.grp;
    }
  }
  return { s: m, g };
}

/** The longest total wait: served vehicles, vehicles still in the model, and arrivals still queued off its edge. */
export function waitMax(sim: Sim): number {
  const S = sim.S;
  const P = S.perf;
  let m = 0;
  let k: string;
  let i: number;
  for (k in P.wait) for (i = 0; i < P.wait[k].length; i++) if (P.wait[k][i] > m) m = P.wait[k][i];
  for (i = 0; i < S.veh.length; i++) if (!S.veh[i].out && S.veh[i].w > m) m = S.veh[i].w;
  for (i = 0; i < S.pend.length; i++) if (S.t - S.pend[i].t > m) m = S.t - S.pend[i].t;
  return m;
}
