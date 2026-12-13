// Engine-agnostic scenario driver for regression traces.
//
// A trace drives an engine through a scripted session (stage, demand, user actions at fixed simulation times) and
// records: a fingerprint of the full canonical state and of the observable state at a fixed interval, every signal
// head transition, every change of the displayed indications, and the final counters and event log.
//
// The same driver runs the frozen legacy engine (to capture baselines) and the migrated engine (to verify parity),
// so both are exercised through identical code paths. User actions reproduce, statement for statement, what the
// legacy page's controls did to the simulation (see legacy/sweetwater-signal-demo.html, the second <script>).
import { canonicalState, observableState, fingerprint } from './state-digest.mjs';

/** Displayed indications exactly as the legacy page computed them in its rendering code (nlaState, mlState, sbArrowState). */
export function legacyDisplay(S) {
  const H = S.heads;
  const st4 = S.stage === 4;
  const a = H.ML.s;
  const b = H.M.s;
  const ml = a === 'G' ? 'G' : a === 'Y' || b === 'Y' ? 'Y' : b === 'G' ? 'F' : 'R';
  const x = H[st4 ? 'TS' : 'XS'].s;
  const sbArrow = x === 'G' ? 'F' : x === 'Y' ? 'Y' : 'R';
  return {
    M: H.M.s,
    ML: ml,
    SB: x,
    SBL: sbArrow,
    XN: H.XN.s,
    NLA: H.NLA.s,
    TL: st4 ? H.TL.s : '',
    TR: st4 ? H.TR.s : '',
  };
}

/** The legacy page's applyPlan(), applied to K. */
export function applyPlanUI(K, pl) {
  K.mainMax = pl.max[0];
  K.entryMax = pl.max[1];
  K.swMax = Math.max(28, pl.max[1]);
  if (pl.split) K.nbMax = pl.max[2];
  else K.nlMax = pl.max[2];
  K.templeMax = pl.max[3];
  K.leftMax = pl.max[4];
  K.split = !!pl.split;
  K.noSBL = !!pl.noSBL;
  K.noSL = !!pl.noSL;
  K.noTW = !!pl.noTW;
  K.twHold = !!pl.twHold;
  K.nlProt = !!(pl.noSBL || pl.nlProt);
}

/** Default controls: the legacy page's event handlers, which wrote straight into the simulation state. */
export function legacyControls(sim) {
  const S = sim.S;
  return {
    stage(n) {
      sim.setStage(n);
      sim.add('SB', 'car', { cautious: true, tracked: true }); // loneStart()
    },
    traffic(value) {
      if (String(value).indexOf('p:') === 0) {
        S.profile = String(value).slice(2);
        S.flags.traffic = 3;
      } else S.flags.traffic = +value;
    },
    load(x) {
      S.load = +x;
    },
    recall(x) {
      S.recallMin = +x;
    },
    plan(pl, label) {
      applyPlanUI(sim.K, pl);
      sim.log('Timing plan: ' + (label || pl.name || pl.id) + '.', 'ok');
    },
    blocked(on) {
      S.flags.blocked = on;
      sim.log(on ? 'Exit past US 78 is blocked.' : 'Exit past US 78 has cleared.', on ? 'warn' : 'ok');
    },
    fault(on) {
      S.flags.fault = on;
      sim.log(on ? 'Upstream detection has failed.' : 'Upstream detection restored.', on ? 'warn' : 'ok');
    },
    send(path, type, o) {
      if (!sim.add(path, type, o)) sim.log('No room to add that vehicle yet. Try again in a moment.', 'warn');
    },
    train(dir) {
      sim.addTrain(dir);
    },
    startTest(stage, id) {
      sim.setStage(stage);
      sim.startTest(id);
    },
    advance(sec) {
      sim.advance(sec);
    },
  };
}

function apply(controls, a) {
  switch (a.do) {
    case 'stage':
      return controls.stage(a.value);
    case 'traffic':
      return controls.traffic(a.value);
    case 'load':
      return controls.load(a.value);
    case 'recall':
      return controls.recall(a.value);
    case 'plan':
      return controls.plan(a.plan, a.label);
    case 'blocked':
      return controls.blocked(a.value);
    case 'fault':
      return controls.fault(a.value);
    case 'send':
      return controls.send(a.path, a.type, a.opts ? Object.assign({}, a.opts) : undefined);
    case 'train':
      return controls.train(a.dir);
    case 'startTest':
      return controls.startTest(a.stage, a.id);
    case 'advance':
      return controls.advance(a.value);
    default:
      throw new Error('unknown action ' + a.do);
  }
}

/**
 * Run one trace.
 * @param {() => any} createSim engine factory with the legacy public API
 * @param {object} spec {id, seed?, setup: Action[], actions: Action[] (each with at: seconds), duration, every}
 * @param {(sim:any)=>object} [makeControls] control adapter; defaults to the legacy page handlers
 */
export function runTrace(createSim, spec, makeControls) {
  const sim = createSim();
  const S = sim.S;
  const dt = sim.K.dt;
  if (spec.seed != null) S.seed = spec.seed;
  const controls = (makeControls || legacyControls)(sim);
  for (const a of spec.setup || []) apply(controls, a);
  const actions = (spec.actions || [])
    .map((a) => Object.assign({ step: Math.round(a.at / dt) }, a))
    .sort((x, y) => x.step - y.step);
  const steps = Math.round(spec.duration / dt);
  const every = Math.max(1, Math.round((spec.every || 5) / dt));
  const digests = [];
  const transitions = [];
  const display = [];
  const keys = Object.keys(S.heads).sort();
  let prevHeads = keys.map((k) => S.heads[k].s);
  let prevDisp = legacyDisplay(S);
  let ai = 0;
  for (let i = 0; i < steps; i++) {
    while (ai < actions.length && actions[ai].step === i) apply(controls, actions[ai++]);
    sim.step();
    for (let j = 0; j < keys.length; j++) {
      const s = S.heads[keys[j]].s;
      if (s !== prevHeads[j]) {
        transitions.push([+S.t.toFixed(2), keys[j], prevHeads[j], s]);
        prevHeads[j] = s;
      }
    }
    const d = legacyDisplay(S);
    for (const k of Object.keys(d)) if (d[k] !== prevDisp[k]) display.push([+S.t.toFixed(2), k, prevDisp[k], d[k]]);
    prevDisp = d;
    if ((i + 1) % every === 0)
      digests.push([+S.t.toFixed(2), fingerprint(canonicalState(S)), fingerprint(observableState(S))]);
  }
  return {
    id: spec.id,
    t: S.t,
    digests,
    transitions,
    display,
    counters: S.counters,
    pend: S.pend.length,
    veh: S.veh.length,
    nid: S.nid,
    log: S.log.map((e) => [+e.t.toFixed(2), e.text, e.kind]),
    test: S.test ? { id: S.test.id, done: S.test.done, status: S.test.status, note: S.test.note } : null,
    finalState: fingerprint(canonicalState(S)),
  };
}
