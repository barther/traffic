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
import type { Sim, TurnDef } from '../simulation/types.ts';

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
  if (tc.head !== 'ML' && H[tc.head].s === 'G') return 'permitted';
  return 'stop';
}

/** Permissions of every US 78 turning movement. */
export function movementPermissions(sim: Sim): Record<string, MovementPermission> {
  const out: Record<string, MovementPermission> = {};
  for (const k of Object.keys(sim.TURN)) out[k] = movementPermission(sim, k);
  return out;
}
