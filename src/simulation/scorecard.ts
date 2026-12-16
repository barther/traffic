// The automated scenario scorecard (legacy TESTS, testApplies, at, startTest, finish, checkTest). Each test scripts
// arrivals and events, then judges the outcome against an engineering acceptance criterion. A failing test is an
// engineering finding about the arrangement being simulated, not a software defect; the regression suite checks
// that each test reaches the same verdict as the legacy engine (docs/architecture/regression-parity.md).
import { addTrain } from '../signals/preemption.ts';
import { headMax, waitMax } from './metrics.ts';
import { turnStep } from './routing.ts';
import { sbDir } from './occupancy.ts';
import { log, reset } from './state.ts';
import { add } from './vehicles.ts';
import type { AddOptions, Sim, TestStatus, Vehicle } from './types.ts';

export interface TestDef {
  id: string;
  name: string;
}

export const TESTS: readonly TestDef[] = [
  { id: 'lone-car', name: 'Lone car' },
  { id: 'lone-moto', name: 'Lone motorcycle' },
  { id: 'lone-bus', name: 'Lone bus' },
  { id: 'blocked', name: 'Blocked exit' },
  { id: 'train', name: 'Train and recovery' },
  { id: 'fault', name: 'Detector failure' },
  { id: 'temple', name: 'Temple movements' },
  { id: 'both', name: 'Temple and Sweetwater together' },
  { id: 'arrow-lead', name: 'Protected arrow response' },
  { id: 'arrow-queue', name: 'Left-turn queue discharge' },
  { id: 'arrow-clearing', name: 'Arrow while traffic clears' },
  { id: 'turn-blocked', name: 'Turns into a blocked exit' },
  { id: 'zone-stall', name: 'Vehicle stalled in the zone' },
  { id: 'fault-clear', name: 'Detector failure during clearance' },
  { id: 'heavy', name: 'Sustained heavy traffic' },
  { id: 'heavy-trains', name: 'Heavy traffic with trains' },
];

/** Whether a test applies at a stage (detector-failure tests need stage 3 detection; Temple tests need the unified signal). */
export function testApplies(stage: number, id: string): boolean {
  if (id === 'fault' || id === 'fault-clear') return stage >= 3;
  if (id === 'temple' || id === 'zone-stall') return stage === 4;
  return true;
}

/** Schedules fn to run sec seconds from now, in time order (stable for equal times). */
export function at(sim: Sim, sec: number, fn: () => void): void {
  const S = sim.S;
  S.script.push({ at: S.t + sec, fn });
  S.script.sort((a, b) => a.at - b.at);
}

/** Resets and scripts the test. */
export function startTest(sim: Sim, id: string): void {
  const S = sim.S;
  reset(sim);
  S.flags.traffic = 0;
  S.heads.M.since = 0;
  S.test = { id, t0: S.t, done: false, status: null, note: '', tr: [] };
  const type = id === 'lone-moto' ? 'moto' : id === 'lone-bus' ? 'bus' : 'car';
  let i: number;
  const T = S.test;
  const st4 = S.stage === 4;
  const addV = (path: string, ty: Vehicle['type'], o?: AddOptions | null) => add(sim, path, ty, o);
  const trk = (path: string, o?: AddOptions | null, turn?: string, key?: string): void => {
    const v = addV(path, 'car', turn && sim.B.has('KI-69') ? { ...o, turn } : o);
    if (!v) {
      at(sim, 0.4, () => {
        trk(path, o, turn, key);
      });
      return;
    }
    if (turn) v.turn = turn;
    T.tr.push(v);
    if (key) T[key] = v;
  };
  const blockExit = (): void => {
    S.flags.blocked = true;
    log(sim, 'Exit past US 78 is blocked.', 'warn');
  };
  const clearExit = (): void => {
    S.flags.blocked = false;
    log(sim, 'Exit past US 78 has cleared.', 'ok');
  };
  // KI-33 (versions that correct it): a test keeps the vehicle it sent (T.v) and judges that one, not S.tracked, which
  // any vehicle the page sends meanwhile replaces.
  const own = (v: Vehicle | null): void => {
    if (sim.B.has('KI-33')) T.v = v;
  };
  if (id.indexOf('lone') === 0) {
    own(addV('SB', type, { cautious: true, tracked: true }));
  } else if (id === 'blocked') {
    for (i = 0; i < 34; i++) {
      const n = i;
      at(sim, 1 + n * 4, () => {
        addV('SB', 'car', { cautious: n % 3 === 0 });
      });
    }
    for (i = 0; i < 7; i++)
      at(sim, 6 + i * 20, () => {
        addV('NB', 'car');
      });
    at(sim, 20, blockExit);
    at(sim, 140, clearExit);
  } else if (id === 'train') {
    own(addV('SB', 'car', { cautious: true, tracked: true }));
    at(sim, 1, () => {
      addTrain(sim, -1);
    });
  } else if (id === 'fault') {
    S.flags.fault = true;
    log(sim, 'Upstream detection has failed.', 'warn');
    at(sim, 8, () => {
      own(addV('SB', 'car', { cautious: true, tracked: true }));
    });
  } else if (id === 'temple') {
    at(sim, 0.5, () => {
      addV('SB', 'car');
    });
    at(sim, 4, () => {
      addV('SB', 'car');
    });
    at(sim, 8, () => {
      addV('SB', 'car');
    });
    at(sim, 1, () => {
      S.test!.vL = addV('TL', 'car', { tracked: true });
    });
    at(sim, 5, () => {
      addV('TL', 'car');
    });
    at(sim, 2, () => {
      S.test!.vR = addV('TR', 'car');
    });
  } else if (id === 'both') {
    at(sim, 1, () => {
      trk('SB', { tracked: true }, '', 'vA');
    });
    at(sim, 1.5, () => {
      trk('TL', st4 ? null : { turn: 'L' });
    });
    at(sim, 3.5, () => {
      trk(st4 ? 'TR' : 'TL', st4 ? null : { turn: 'R' });
    });
    at(sim, 2, () => {
      addV('NB', 'car');
    });
    at(sim, 8, () => {
      trk('SB');
    });
  } else if (id === 'arrow-lead' || id === 'arrow-clearing') {
    // A northbound left waits at its stop line while a steady southbound platoon runs against it, so there is no gap to take.
    at(sim, 38, () => {
      trk('NL', { tracked: true }, '', 'vN');
    });
    if (id === 'arrow-clearing')
      at(sim, 41, () => {
        trk('NL');
      });
    for (i = 0; i < 30; i++) {
      const n = i;
      at(sim, 0.5 + n * 3, () => {
        addV('SB', id === 'arrow-clearing' && n % 9 === 8 ? 'bus' : 'car');
      });
    }
    if (id === 'arrow-clearing') {
      at(sim, 1, () => {
        trk('EB0', null, 'EL');
      });
      at(sim, 3.5, () => {
        trk('EB0', null, 'EL');
      });
      for (i = 0; i < 34; i++)
        at(sim, 2 + i * 2.8, () => {
          addV('WB0', 'car');
        });
    }
  } else if (id === 'arrow-queue' && sim.B.has('KI-65')) {
    // Stage the queues at rest, front bumpers at the actual lines. Use normal
    // admission for routes and accounting. The controller runs from reset.
    for (const left of [true, false]) {
      const line = left ? sim.TURN.EL!.stop : sim.K.xWB;
      for (i = 0; i < (left ? 4 : 14); i++) {
        const v = addV(left ? 'EB0' : 'WB0', 'car', left ? { turn: 'EL' } : null);
        if (!v) throw new Error('Cannot stage the discharge queue');
        v.x = line - i * (v.len + v.T.gap);
        v.v = 0;
        if (left) {
          turnStep(sim, v, 0);
          T.tr.push(v);
        }
      }
    }
  } else if (id === 'arrow-queue') {
    for (i = 0; i < 4; i++)
      at(sim, 0.2 + i * 4.5, () => {
        trk('EB0', null, 'EL');
      });
    for (i = 0; i < 14; i++)
      at(sim, 1 + i * 2.7, () => {
        addV('WB0', 'car');
      });
  } else if (id === 'turn-blocked') {
    at(sim, 4, blockExit);
    for (i = 0; i < 4; i++) {
      at(sim, 1 + i * 6, () => {
        trk('WB0', null, 'WL');
      });
      at(sim, 3 + i * 6, () => {
        trk('ER');
      });
    }
    if (st4) {
      at(sim, 2, () => {
        trk('TL');
      });
      at(sim, 9, () => {
        trk('TL');
      });
    }
    at(sim, 110, clearExit);
  } else if (id === 'zone-stall') {
    at(sim, 0.2, () => {
      T.vS = addV('SB', 'car');
      T.vS!.stall = { x: sim.G.zoneStallPoint, until: 1e9 };
    });
    at(sim, 45, () => {
      T.vA = addV('SB', 'car', { tracked: true });
    });
    at(sim, 47, () => {
      T.vT = addV('TL', 'car');
    });
    at(sim, 115, () => {
      T.vS!.stall!.until = S.t;
      T.freed = S.t;
      log(sim, 'The stalled vehicle is moving again.', 'ok');
    });
  } else if (id === 'fault-clear') {
    for (i = 0; i < 5; i++) {
      const n = i;
      at(sim, 0.5 + n * 3, () => {
        addV('SB', n === 4 ? 'bus' : 'car');
      });
    }
    at(sim, 1, () => {
      addV('NB', 'car');
    });
    T.arm = true;
    at(sim, 50, () => {
      T.vA = addV('SB', 'car', { cautious: true, tracked: true });
    });
  } else if (id === 'heavy' || id === 'heavy-trains') {
    S.flags.traffic = 2;
    if (id === 'heavy-trains') {
      at(sim, 60, () => {
        addTrain(sim, 1);
      });
      at(sim, 420, () => {
        addTrain(sim, -1);
      });
    }
  }
}

function finish(sim: Sim, status: TestStatus, note: string): void {
  const T = sim.S.test!;
  T.done = true;
  T.status = status;
  T.note = note;
  log(sim, 'Test ' + (status === 'pass' ? 'passed' : 'failed') + '. ' + note, status === 'pass' ? 'ok' : 'bad');
}

/** Judges the running test after each step. */
export function checkTest(sim: Sim): void {
  const S = sim.S;
  const K = sim.K;
  const T = S.test!;
  const t = S.t;
  const el = t - T.t0;
  const v = sim.B.has('KI-33') ? (T.v ?? null) : S.tracked;
  const C = S.counters;
  const H = S.heads;
  const P = S.perf;
  const st4 = S.stage === 4;
  let i: number;
  const sbH = st4 ? H.TS : H.XS;
  if (T.done) return;
  if (S.halt) {
    finish(sim, 'fail', 'A vehicle was on the tracks when the train arrived.');
    return;
  }
  if (st4 && C.stood > 0) {
    finish(sim, 'fail', 'A vehicle stood inside the clear zone between Temple and US 78.');
    return;
  }
  if (sbH.s === 'Y') T.yT = sbH.since;
  if (T.id.indexOf('lone') === 0 || T.id === 'fault') {
    if (!v) return;
    if (v.second)
      finish(
        sim,
        'fail',
        'The vehicle was released, then had to stop between the tracks and US 78 because the green ended before it cleared.',
      );
    else if (v.done)
      finish(
        sim,
        'pass',
        (T.id === 'fault' ? 'Alarm raised and fallback recall took over. ' : '') +
          'Served after ' +
          Math.round(v.stopped) +
          ' s stopped, with no second vehicle and no entry onto the tracks.' +
          (st4 ? ' Nothing stood inside the clear zone.' : ''),
      );
    else if (v.waitClear >= K.maxWait)
      finish(
        sim,
        'fail',
        'No green after ' +
          K.maxWait +
          ' s. ' +
          (S.callSB ? 'A request was registered but not served.' : 'No request ever reached the controller.'),
      );
  } else if (T.id === 'blocked') {
    if (el >= 150) {
      const n = C.blockages;
      if (n === 0)
        finish(
          sim,
          'pass',
          st4
            ? 'No vehicle stopped on the tracks. The southbound green was withheld north of Temple while the exit was blocked.'
            : 'No vehicle stopped on the tracks in this run.',
        );
      else
        finish(
          sim,
          'fail',
          n +
            ' vehicle' +
            (n > 1 ? 's' : '') +
            ' stopped on the tracks. The signal kept releasing traffic toward an exit with no room.',
        );
    }
  } else if (T.id === 'train') {
    if (S.conflict) finish(sim, 'fail', 'A conflicting green was displayed while a train occupied the crossing.');
    else if (!S.pre && S.preEndT != null) {
      if (v!.second) finish(sim, 'fail', 'Released after the train, then had to stop between the tracks and US 78.');
      else if (v!.done)
        finish(
          sim,
          'pass',
          'Held clear while the train passed with no conflicting green, then served ' +
            Math.round(t - S.preEndT) +
            ' s after the gates rose.',
        );
      else if (t - S.preEndT >= K.maxWait)
        finish(
          sim,
          'fail',
          'The train cleared safely, but the waiting vehicle had no green ' + K.maxWait + ' s after the gates rose.',
        );
    }
  } else if (T.id === 'temple') {
    const a = T.vL;
    const b = T.vR;
    if (!a || !b) return;
    if (a.second || C.blockages > 0) finish(sim, 'fail', 'The left turn was released without usable service at US 78.');
    else if (a.done && b.done)
      finish(
        sim,
        'pass',
        'The left turn ran on a protected green past the tracks and through US 78 without stopping. The right turn was served without waiting on the left.',
      );
    else if (el >= 220) finish(sim, 'fail', 'A Temple Street movement was not served.');
  } else if (T.id === 'both') {
    if (T.tr.length < 4) return;
    let all = true;
    let mx = 0;
    for (i = 0; i < T.tr.length; i++) {
      if (!T.tr[i].out) all = false;
      if (T.tr[i].w > mx) mx = T.tr[i].w;
    }
    if (C.blockages > 0) finish(sim, 'fail', 'A vehicle stopped on the tracks.');
    else if (mx >= K.maxWait) finish(sim, 'fail', 'A vehicle waited ' + K.maxWait + ' s without being served.');
    else if (all && T.vA && T.vA.done)
      finish(
        sim,
        'pass',
        'Southbound and both Temple turns were all served. The longest wait among them was ' + Math.round(mx) + ' s.',
      );
  } else if (T.id === 'arrow-lead') {
    const e = P.nl[0];
    const lag = T.yT != null ? Math.max(0, H.NLA.since - T.yT) : 0;
    if (H.NLA.s === 'G' && T.lag == null) T.lag = lag;
    if (C.protBad > 0)
      finish(sim, 'fail', 'The green arrow was displayed while a southbound vehicle was still in the intersection.');
    else if (e) {
      if (e.move == null) finish(sim, 'fail', 'The first vehicle did not move during the protected arrow.');
      else
        finish(
          sim,
          e.move <= 2.5 && e.cross != null && e.cross <= 5 ? 'pass' : 'fail',
          'The first vehicle moved ' +
            e.move.toFixed(1) +
            ' s after the green arrow and crossed its stop line at ' +
            (e.cross == null ? 'no time' : e.cross.toFixed(1) + ' s') +
            '. The arrow came up ' +
            (T.lag || 0).toFixed(1) +
            ' s after the southbound yellow began, once southbound traffic had cleared.',
        );
    } else if (T.vN && T.vN.out) {
      if (sbH.s === 'R')
        finish(
          sim,
          'pass',
          'The first vehicle left on the flashing yellow arrow ' +
            (t - sbH.since).toFixed(1) +
            ' s after the southbound signal turned red, once the last southbound vehicle was through, and before the green arrow came up.',
        );
      else
        finish(
          sim,
          'fail',
          'The vehicle turned in a gap before the protected arrow came up, so the arrow was not exercised.',
        );
    } else if (el >= 200) finish(sim, 'fail', 'No protected arrow was displayed.');
  } else if (T.id === 'arrow-clearing') {
    let done = T.tr.length >= 4;
    for (i = 0; i < T.tr.length; i++) if (!T.tr[i].out) done = false;
    if (C.protBad > 0)
      finish(sim, 'fail', 'A green arrow was displayed while a conflicting vehicle was still in the intersection.');
    else if (P.nlFail > 0) finish(sim, 'fail', 'A vehicle facing the green arrow did not move during it.');
    else if (done && H.NLA.s !== 'G' && H.ML.s !== 'G')
      finish(
        sim,
        'pass',
        'Both green arrows stayed dark until the opposing traffic had physically left the intersection, the slow bus included. All four left turns were served.',
      );
    else if (el >= 260) finish(sim, 'fail', 'A left turn was not served.');
  } else if (T.id === 'arrow-queue') {
    const Q = P.lastQ ? P.lastQ.filter((x) => x.p === 'EL') : null;
    if (Q && H.ML.s === 'R') {
      if (Q.length < 4)
        finish(
          sim,
          'fail',
          'Only ' +
            Q.length +
            ' of the four vehicles were still queued when the arrow came up, so the discharge was not exercised.',
        );
      else {
        // Null start or crossing times take part in the arithmetic exactly as in the legacy engine (null counts as 0).
        let ok = Q[0].m != null && Q[0].m <= 2.5;
        let hs = 0;
        for (i = 1; i < 4; i++) {
          if (Q[i].m == null || Q[i].c == null || (Q[i].m as number) - (Q[i - 1].m as number) > 1.6) ok = false;
          else hs += ((Q[i].c as number) - (Q[i - 1].c as number)) / 3;
        }
        if (hs > 2.8) ok = false;
        finish(
          sim,
          ok ? 'pass' : 'fail',
          'Starts after the green arrow: ' +
            Q.map((x) => (x.m == null ? 'never' : x.m.toFixed(1) + ' s')).join(', ') +
            '. ' +
            (Q[3].c != null
              ? 'Average spacing at the stop line ' + hs.toFixed(1) + ' s.'
              : 'Not all four got through.'),
        );
      }
    } else if (el >= 200) finish(sim, 'fail', 'No protected arrow was displayed.');
  } else if (T.id === 'turn-blocked') {
    let out = 0;
    for (i = 0; i < T.tr.length; i++) if (T.tr[i].out) out++;
    if (C.boxStood > 0)
      finish(
        sim,
        'fail',
        C.boxStood +
          ' vehicle' +
          (C.boxStood > 1 ? 's' : '') +
          ' stood inside the US 78 intersection after turning toward an exit with no room.',
      );
    else if (C.blockages > 0) finish(sim, 'fail', 'A vehicle stopped on the tracks.');
    else if (el >= 150 && out === T.tr.length)
      finish(
        sim,
        'pass',
        'No vehicle stood in the intersection. ' +
          C.held +
          ' turning vehicle' +
          (C.held === 1 ? ' was' : 's were') +
          ' held at the stop line until the exit had room, then all ' +
          out +
          ' were served.',
      );
    else if (el >= 230)
      finish(
        sim,
        'fail',
        'Only ' + out + ' of ' + T.tr.length + ' turning vehicles were served after the exit cleared.',
      );
  } else if (T.id === 'zone-stall') {
    const s = T.vS;
    if (!s) return;
    const inside = sbDir(sim, s);
    if (inside && (H.TS.s === 'G' || H.TL.s === 'G' || H.TR.s === 'G') && s.v < 0.05 && s.st > 3)
      finish(sim, 'fail', 'Traffic was released toward the zone while a vehicle was standing in it.');
    else if (inside && S.zoneHold) {
      T.held = true;
      T.where = S.zoneHold.where;
      if (H.M.s === 'G') T.main = true;
    } else if (T.freed != null && !inside) {
      if (!T.held) finish(sim, 'fail', 'The standing vehicle was never reported.');
      // KI-30 (versions that correct it): both vehicles that waited behind the stall must have been served, the
      // southbound one and the Temple Street left turn; the legacy test checked only the southbound one.
      else if (T.vA && T.vA.done && (!sim.B.has('KI-30') || (T.vT && T.vT.done)))
        finish(
          sim,
          T.main ? 'pass' : 'fail',
          'The controller reported a vehicle standing ' +
            T.where +
            ', locked out Sweetwater and Temple, and ' +
            (T.main ? 'kept US 78 running because its own conflict area was empty' : 'held US 78 as well') +
            '. When the vehicle moved, US 78 was stopped to let it out, and the waiting traffic was served afterwards.',
        );
      else if (t - T.freed >= 150) finish(sim, 'fail', 'Waiting traffic was not served after the zone emptied.');
    } else if (el >= 100 && !T.held && T.freed == null) finish(sim, 'fail', 'The standing vehicle was never reported.');
  } else if (T.id === 'fault-clear') {
    if (T.arm && sbH.s === 'Y') {
      T.arm = false;
      S.flags.fault = true;
      log(sim, 'Upstream detection failed while the zone was still clearing.', 'warn');
    }
    if (C.falseClear > 0)
      finish(
        sim,
        'fail',
        'A movement was released while a vehicle the failed detection could not see was still in its path.',
      );
    else if (T.vA && T.vA.second) finish(sim, 'fail', 'The fallback green ended before the vehicle cleared.');
    else if (T.vA && T.vA.done)
      finish(
        sim,
        S.alarm ? 'pass' : 'fail',
        (S.alarm ? 'Alarm raised. ' : 'No alarm was raised. ') +
          (st4
            ? 'The zone was cleared on a fixed ' +
              K.faultClear +
              ' s timer because its north end could no longer be seen; every vehicle in this run was out before anything else was released. A vehicle stalled there would not be detected in this mode.'
            : 'Fallback recall served the approach.'),
      );
    else if (el >= 230) finish(sim, 'fail', 'The approach was not served after the detection failed.');
  } else if (T.id === 'heavy' || T.id === 'heavy-trains') {
    if (S.conflict) {
      finish(sim, 'fail', 'A conflicting green was displayed while a train occupied the crossing.');
      return;
    }
    if (el >= (T.id === 'heavy' ? 600 : 900)) {
      const hm = headMax(sim);
      const wm = Math.round(waitMax(sim));
      const q = S.pend.length;
      const why: string[] = [];
      if (C.blockages > 0) why.push(C.blockages + ' vehicle' + (C.blockages > 1 ? 's' : '') + ' stopped on the tracks');
      if (C.boxStood > 0) why.push(C.boxStood + ' stood inside the US 78 intersection');
      if (hm.s > K.maxWait)
        why.push('the first vehicle in line on ' + hm.g + ' waited ' + Math.round(hm.s) + ' s for a green');
      const tail =
        'Longest total delay ' +
        wm +
        ' s. ' +
        (q > 0
          ? q +
            ' arrivals were still queued off the edge of the model at the end, so demand exceeded what these timings served.'
          : 'All arrivals got in.');
      if (why.length) finish(sim, 'fail', why.join('; ').replace(/^./, (c) => c.toUpperCase()) + '. ' + tail);
      else
        finish(
          sim,
          'pass',
          'Nothing stood on the tracks or inside the intersection, and no approach went more than ' +
            K.maxWait +
            ' s without a green (longest ' +
            Math.round(hm.s) +
            ' s, ' +
            hm.g +
            '). ' +
            tail,
        );
    }
  }
}
