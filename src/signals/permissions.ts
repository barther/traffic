// Movement permissions: what each turning movement is allowed to do right now, derived from the authoritative head
// states and the preemption / zone-hold state. Vehicle behaviour (behavior.ts) uses these predicates, so a movement's
// permission is defined in one place. They reproduce the legacy engine's inline expressions exactly.
//
// Note the deliberate difference from display.ts: the displayed indication for the eastbound US 78 left can show a
// flashing yellow arrow, and the westbound right a green ball, while turnLocked() prohibits the movement. This happens
// during railroad preemption and during a stage-4 zone hold (turnLocked reads S.pre || S.zoneHold). That is a
// preserved legacy defect; see docs/engineering/known-issues.md (KI-01, KI-02) and
// tests/regression/known-defects.test.ts. Under a lefts-prohibited plan at stage 4 the southbound and northbound left
// faces likewise show flashing yellow arrows for lefts the engine removes or holds (KI-24).
//
// Versions that correct KI-40 (3.0.1) close that difference from the display's side: each step the movements held
// here (heldMovements) are written beside the head states, and displayedIndications() shows red on their faces. The
// rules a vehicle obeys are the same in every version.
import { gateOn } from './crossing.ts';
import type { HeldMovements, Sim, TurnDef } from '../simulation/types.ts';

/** A green arrow is protected only while it is displayed (US 78 lefts: ML; northbound left: NLA). */
export function arrowProtected(sim: Sim, tc: TurnDef): boolean {
  const H = sim.S.heads;
  return tc.head === 'ML' ? H.ML.s === 'G' : !!tc.yieldSB && H.NLA.s === 'G';
}

/** Turns toward the railroad (eastbound left, westbound right) are held during preemption and while the zone is held. */
export function turnLocked(sim: Sim, tc: TurnDef): boolean {
  const S = sim.S;
  if (!tc.rr) return false;
  // Scenario K.preemptPermissive (off unless asked for; stages 1 to 3): preemption does not hold these turns, which
  // then follow what their faces display. The unified signal's own lock (stage 4) and the zone hold are not changed.
  if (S.pre && !(sim.K.preemptPermissive && S.stage < 4)) return true;
  // KI-44 (versions that correct it): the crossing stays closed until the gate arms are up again, some seconds after
  // preemption is released. Under the unified signal the turns toward it are held as long: released with the
  // preemption, a turn from US 78 reached the crossing under arms still on their way up. (At stages 1 to 3 such a
  // turn finds no receiving room while the crossing is closed, and waits for that reason.)
  if (S.stage === 4 && sim.B && sim.B.has('KI-44') && gateOn(sim)) return true;
  return !!S.zoneHold;
}

/** A US 78 left may turn permissively on the through green while its arrow is red (it still needs a gap). */
export function permissiveOnThroughGreen(sim: Sim, tc: TurnDef): boolean {
  const H = sim.S.heads;
  return !!tc.perm && H.M.s === 'G' && H.ML.s === 'R';
}

export type MovementPermission = 'protected' | 'permitted' | 'permissive' | 'stop' | 'prohibited';

/**
 * Lefts held by the plan's options under the unified signal (stage 4), whatever the faces show: the southbound left
 * onto US 78 when the plan prohibits it (K.noSBL or K.noSL; its arrivals are removed from demand, KI-05), and the
 * northbound left under K.nlProt except while its green arrow is displayed (behavior.ts holds it then). Not read by
 * the engine, which applies the same rules inline.
 */
function heldByPlan(sim: Sim, key: string, tc: TurnDef): boolean {
  const { S, K } = sim;
  if (S.stage !== 4) return false;
  if (key === 'SL' && (K.noSBL || K.noSL)) return true;
  return !!tc.yieldSB && K.nlProt && !arrowProtected(sim, tc);
}

/**
 * Summary of one turning movement's permission for displays, tests and reports. Not read by the engine.
 *   prohibited: held whatever the signal shows (turnLocked during preemption or a zone hold; a left the plan's
 *     options hold at stage 4, heldByPlan);
 *   protected: its green arrow is displayed;
 *   permissive: may turn after yielding (flashing yellow arrow, or a US 78 left on the through green);
 *   permitted: its controlling head is green (rights, shared-lane movements);
 *   stop: otherwise (red or yellow; right turn on red may still apply after a full stop).
 */
export function movementPermission(sim: Sim, key: string): MovementPermission {
  const tc = sim.TURN[key];
  if (!tc) throw new Error(`Unknown turning movement '${key}'`);
  const H = sim.S.heads;
  if (turnLocked(sim, tc) || heldByPlan(sim, key, tc)) return 'prohibited';
  if (arrowProtected(sim, tc)) return 'protected';
  if (permissiveOnThroughGreen(sim, tc)) return 'permissive';
  if (tc.yieldSB && H.NLA.s === 'F') return 'permissive';
  // KI-40 (versions that correct it): the southbound turns are served by the southbound head of the stage, which
  // under the unified signal is TS, north of Temple Street; the turn table names XS, which stays red at stage 4, so
  // this summary called them stopped while they ran. And the southbound left, which yields to northbound traffic on
  // its green ball, is permissive, as its flashing yellow arrow face says.
  const fixed = !!sim.B && sim.B.has('KI-40');
  const head = fixed && tc.head === 'XS' && sim.S.stage === 4 ? 'TS' : tc.head;
  if (fixed && key === 'SL' && H[head].s === 'G') return 'permissive';
  if (tc.head !== 'ML' && H[head].s === 'G') return 'permitted';
  return 'stop';
}

/**
 * The movements the engine holds whatever their heads show, as of now (HeldMovements): the two turns toward the
 * railroad while turnLocked holds them, and under the unified signal the lefts a plan prohibits or protects
 * (heldByPlan). Versions that correct KI-40 write it into the state each step for the displayed indications.
 */
export function heldMovements(sim: Sim): HeldMovements {
  const { S, K, TURN } = sim;
  const st4 = S.stage === 4;
  return {
    t: S.t,
    EL: !!TURN.EL && turnLocked(sim, TURN.EL),
    WR: !!TURN.WR && turnLocked(sim, TURN.WR),
    SL: st4 && !!(K.noSBL || K.noSL),
    NL: st4 && !!K.nlProt,
  };
}

/** Permissions of every US 78 turning movement. */
export function movementPermissions(sim: Sim): Record<string, MovementPermission> {
  const out: Record<string, MovementPermission> = {};
  for (const k of Object.keys(sim.TURN)) out[k] = movementPermission(sim, k);
  return out;
}
