// Builds the engine's parameter objects from the data files in data/. The arithmetic that derives a value (an arc
// length, for example) is the same expression the legacy engine evaluated, so every number is bit-for-bit identical.
// tests/unit/parameters.test.ts checks the result against the frozen legacy engine.
import geometry from '../../data/geometry/model-geometry.json' with { type: 'json' };
import controller from '../../data/timing/controller-defaults.json' with { type: 'json' };
import railroad from '../../data/timing/railroad.json' with { type: 'json' };
import demandMix from '../../data/traffic/demand-mix.json' with { type: 'json' };
import driver from '../../data/traffic/driver-behavior.json' with { type: 'json' };
import vehicleTypes from '../../data/traffic/vehicle-types.json' with { type: 'json' };
import type {
  HeadKey,
  SimConstants,
  SwitchDef,
  SwitchTable,
  TurnDef,
  TurnTable,
  VehicleType,
  VehicleTypeName,
} from './types.ts';

export interface ArcSpec {
  start: number;
  angle: string;
  radius: number;
}

/** end = start + angle * radius, written exactly as the legacy engine wrote each one. */
export function arcEnd(a: ArcSpec): number {
  if (a.angle === 'pi') return a.start + Math.PI * a.radius;
  if (a.angle === 'halfPi') return a.start + (Math.PI / 2) * a.radius;
  throw new Error(`Unknown arc angle '${a.angle}'`);
}

/** The engine constants K, as the legacy createSim() initialised them. A fresh, independent object on every call. */
export function buildConstants(): SimConstants {
  const g = geometry.parameters;
  const c = controller.parameters;
  const d = driver.parameters;
  const tr = railroad.train;
  return {
    dt: controller.simulation.dt.value,
    yellow: c.yellow.value,
    allRed: c.allRed.value,
    mainMin: c.mainMin.value,
    swMin: c.swMin.value,
    gap: c.gap.value,
    swMax: c.swMax.value,
    carry: c.carry.value,
    clearGreen: c.clearGreen.value,
    warn: railroad.parameters.warn.value,
    maxWait: d.maxWait.value,
    fbMin: c.fbMin.value,
    creep: d.creep.value,
    entryMin: c.entryMin.value,
    entryMax: c.entryMax.value,
    mainMax: c.mainMax.value,
    nlMax: c.nlMax.value,
    templeMax: c.templeMax.value,
    leftMax: c.leftMax.value,
    nbMax: c.nbMax.value,
    split: c.split.value,
    noSBL: c.noSBL.value,
    nlProt: c.nlProt.value,
    gapLeft: d.gapLeft.value,
    brake: d.brake.value,
    follow: d.follow.value,
    zoneStill: c.zoneStill.value,
    faultClear: c.faultClear.value,
    tLine: g.tLine.value,
    rrLine: g.rrLine.value,
    trkN: g.trkN.value,
    trkS: g.trkS.value,
    cN: g.cN.value,
    xLine: g.xLine.value,
    boxN: g.boxN.value,
    boxS: g.boxS.value,
    blockAt: g.blockAt.value,
    bN: g.bN.value,
    bS: g.bS.value,
    aN: g.aN.value,
    aS: g.aS.value,
    nbLoop: g.nbLoop.value,
    nbLine: g.nbLine.value,
    nbBoxEnd: g.nbBoxEnd.value,
    nbRR: g.nbRR.value,
    nbTrkA: g.nbTrkA.value,
    nbTrkB: g.nbTrkB.value,
    nbTLine: g.nbTLine.value,
    nbClear: g.nbClear.value,
    tStop: g.tStop.value,
    tlEnd: arcEnd(geometry.arcs.tlEnd),
    tlMerge: g.tlMerge.value,
    trEnd: arcEnd(geometry.arcs.trEnd),
    trMerge: g.trMerge.value,
    xEB: g.xEB.value,
    xWB: g.xWB.value,
    boxW: g.boxW.value,
    W: g.W.value,
    L: g.L.value,
    train: {
      locos: tr.locos.value,
      loco: tr.loco.value,
      car: tr.car.value,
      cars: tr.cars.value,
      gap: tr.gap.value,
      east: tr.east.value,
      west: tr.west.value,
    },
  };
}

/** Vehicle classes (legacy TYPES). Fresh objects on every call. */
export function buildVehicleTypes(): Record<VehicleTypeName, VehicleType> {
  const t = vehicleTypes.types;
  return {
    car: { ...t.car },
    moto: { ...t.moto },
    bus: { ...t.bus },
    su: { ...t.su },
    semi: { ...t.semi },
  };
}

const TURN_KEYS = ['EL', 'WL', 'ER', 'WR', 'NL', 'NR', 'SR', 'SL'] as const;
export type TurnKey = (typeof TURN_KEYS)[number];

/** Turning movements at US 78 (legacy TURN). */
export function buildTurns(): TurnTable {
  const out: TurnTable = {};
  for (const k of TURN_KEYS) {
    const src = geometry.turns[k] as {
      stop: number;
      arc: ArcSpec;
      head: string;
      to: string;
      at: number;
      lane: string;
      rr?: number;
      perm?: number;
      rtor?: number;
      yieldSB?: number;
    };
    const t: TurnDef = {
      stop: src.stop,
      end: arcEnd(src.arc),
      head: src.head as HeadKey,
      to: src.to,
      at: src.at,
      lane: src.lane as TurnDef['lane'],
    };
    if (src.rr !== undefined) t.rr = src.rr;
    if (src.perm !== undefined) t.perm = src.perm;
    if (src.rtor !== undefined) t.rtor = src.rtor;
    if (src.yieldSB !== undefined) t.yieldSB = src.yieldSB;
    out[k] = t;
  }
  return out;
}

const SWITCH_KEYS = ['EL', 'WL', 'WR', 'NR', 'SR', 'SL', 'TE', 'TW'] as const;

/** Where a vehicle leaves a through path (legacy SWITCH). The study's turn-bay options move EL.at and WL.at. */
export function buildSwitches(): SwitchTable {
  const out: SwitchTable = {};
  for (const k of SWITCH_KEYS) {
    const s = geometry.switches[k];
    const sw: SwitchDef = { from: s.from, at: s.at };
    out[k] = sw;
  }
  return out;
}

/** Positions the legacy engine wrote as literals in its rules (see data/geometry/model-geometry.json, fixedPoints). */
export interface FixedPoints {
  trMergeExisting: number;
  templeExit: number;
  twTurnPoint: number;
  twWaitPoint: number;
  twReach: number;
  keepClearTemple: number;
  templeConflictSB: number;
  templeQueueSB: number;
  nbTempleReach: number;
  nbTempleConflict: number;
  wbOpposingReach: number;
  wbConflictForEL: number;
  ebOpposingReach: number;
  ebConflictForWL: number;
  wrStop: number;
  erStop: number;
  ebRightOnRedReach: number;
  wlPastStop: number;
  wlApproach: number;
  elPastStop: number;
  elApproach: number;
  elLoop: readonly [number, number];
  wlLoop: readonly [number, number];
  zoneStallPoint: number;
}

function pair(v: number[]): readonly [number, number] {
  if (v.length !== 2) throw new Error('Expected a [from, to] pair');
  return [v[0], v[1]];
}

const f = geometry.fixedPoints;
export const FIXED: Readonly<FixedPoints> = Object.freeze({
  trMergeExisting: f.trMergeExisting.value,
  templeExit: f.templeExit.value,
  twTurnPoint: f.twTurnPoint.value,
  twWaitPoint: f.twWaitPoint.value,
  twReach: f.twReach.value,
  keepClearTemple: f.keepClearTemple.value,
  templeConflictSB: f.templeConflictSB.value,
  templeQueueSB: f.templeQueueSB.value,
  nbTempleReach: f.nbTempleReach.value,
  nbTempleConflict: f.nbTempleConflict.value,
  wbOpposingReach: f.wbOpposingReach.value,
  wbConflictForEL: f.wbConflictForEL.value,
  ebOpposingReach: f.ebOpposingReach.value,
  ebConflictForWL: f.ebConflictForWL.value,
  wrStop: f.wrStop.value,
  erStop: f.erStop.value,
  ebRightOnRedReach: f.ebRightOnRedReach.value,
  wlPastStop: f.wlPastStop.value,
  wlApproach: f.wlApproach.value,
  elPastStop: f.elPastStop.value,
  elApproach: f.elApproach.value,
  elLoop: pair(f.elLoop.value),
  wlLoop: pair(f.wlLoop.value),
  zoneStallPoint: f.zoneStallPoint.value,
});

/** Railroad timing the legacy engine wrote as literals (data/timing/railroad.json). */
export const RAIL = Object.freeze({
  unifiedWarn: railroad.parameters.unifiedWarn.value,
  gateDelay: railroad.parameters.gateDelay.value,
  unifiedGateDelay: railroad.parameters.unifiedGateDelay.value,
});

/**
 * The arrival mix and the headway rule of the documented demand, which the legacy engine wrote as literals in
 * spawnProfile and spawnAuto (data/traffic/demand-mix.json). A key ending in Below or Above is the threshold a uniform
 * draw is compared with (draw < value, or draw > value); src/simulation/demand.ts compares each draw with it exactly as
 * the legacy engine compared the literal, so the same draws give the same arrivals.
 */
export interface DemandMix {
  readonly profile: {
    readonly motoBelow: number;
    readonly busBelow: number;
    readonly busLegs: readonly string[];
    readonly cautiousAbove: number;
    readonly minHeadway: number;
    readonly evenSpacingMax: number;
  };
  readonly synthetic: {
    readonly EB0: { readonly busBelow: number; readonly leftBelow: number };
    readonly WB0: { readonly busBelow: number; readonly leftBelow: number; readonly rightBelow: number };
    readonly SB: { readonly busBelow: number; readonly motoBelow: number; readonly cautiousBelow: number };
    readonly TP: { readonly leftBelow: number };
  };
}

const dp = demandMix.profile;
const ds = demandMix.synthetic;
export const DEMAND_MIX: DemandMix = Object.freeze({
  profile: Object.freeze({
    motoBelow: dp.motoBelow.value,
    busBelow: dp.busBelow.value,
    busLegs: Object.freeze([...dp.busLegs.value]),
    cautiousAbove: dp.cautiousAbove.value,
    minHeadway: dp.minHeadway.value,
    evenSpacingMax: dp.evenSpacingMax.value,
  }),
  synthetic: Object.freeze({
    EB0: Object.freeze({ busBelow: ds.EB0.busBelow.value, leftBelow: ds.EB0.leftBelow.value }),
    WB0: Object.freeze({
      busBelow: ds.WB0.busBelow.value,
      leftBelow: ds.WB0.leftBelow.value,
      rightBelow: ds.WB0.rightBelow.value,
    }),
    SB: Object.freeze({
      busBelow: ds.SB.busBelow.value,
      motoBelow: ds.SB.motoBelow.value,
      cautiousBelow: ds.SB.cautiousBelow.value,
    }),
    TP: Object.freeze({ leftBelow: ds.TP.leftBelow.value }),
  }),
});

/** Versions of the data sets the engine was built from, for study reproducibility metadata. */
export const DATA_VERSIONS = Object.freeze({
  geometry: `${geometry.id}@${geometry.version}`,
  controller: `${controller.id}@${controller.version}`,
  railroad: `${railroad.id}@${railroad.version}`,
  driver: `${driver.id}@${driver.version}`,
  vehicleTypes: `${vehicleTypes.id}@${vehicleTypes.version}`,
  demandMix: `${demandMix.id}@${demandMix.version}`,
});
