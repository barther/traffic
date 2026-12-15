/**
 * Builds data/geometry/site-geometry.json: the engine's geometry on the reconstructed site, the "site" geometry set.
 *
 *   node scripts/geometry/site-geometry.ts          write the data file
 *   node scripts/geometry/site-geometry.ts --check  exit 1 if the data file is out of date
 *   node scripts/geometry/site-geometry.ts --report print the paths and their distances (nothing is written)
 *
 * Every position the engine needs is derived here by its meaning, from the movement paths of the site
 * (src/site/paths.ts, built from data/site/roadway.json and data/site/movements.json) and the track
 * (data/site/railroad.json): stop lines from the lanes' stop stations, the track clearance zone from the rails, the
 * intersection edges from the junction outlines, the switch points from where the turn lanes open, the joins from where
 * the paths meet, the conflict positions from where the paths cross. Nothing is copied from the schematic model as if
 * it were a position on the ground. Where the engine needs a value that is a mechanism of the model and has no
 * counterpart on the ground (a detector the model assumes, a margin of a gap rule, the place a test stalls a vehicle),
 * the model's own DISTANCE from the feature it belongs to is taken from data/geometry/model-geometry.json and applied
 * to that feature on the site; such a value is marked `assumed` and cites the model. Positions of the proposed unified
 * signal are placed by the proposal's logic on the real geometry and are marked `proposed` and `assumed`.
 *
 * Every value records its unit, condition, basis, confidence and sources. Values are rounded to the centimetre: the
 * data they come from is good to about 0.3 m. The file is generated so that it cannot drift from the lane model:
 * tests/unit/site-geometry-set.test.ts fails when it is stale.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPaths,
  locateOn,
  pose,
  type MovementsSpec,
  type SitePath,
  type SitePaths,
  type TrackSpec,
} from '../../src/site/paths.ts';
import {
  buildRoadway,
  laneOf,
  stationOf,
  valueAt,
  width,
  type Roadway,
  type RoadwaySpec,
} from '../../src/site/roadway.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const SITE_GEOMETRY = join(ROOT, 'data/geometry/site-geometry.json');
const VERSION = '1.2.0';

const read = <T>(file: string): T => JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as T;

interface Value {
  value: number;
}
interface ModelGeometry {
  id: string;
  version: string;
  parameters: Record<string, Value>;
  turns: Record<string, { stop: number; at: number }>;
  switches: Record<string, { at: number }>;
  fixedPoints: Record<string, { value: number | number[] }>;
}

export interface Site {
  roadway: Roadway;
  movements: MovementsSpec;
  track: TrackSpec;
  paths: SitePaths;
  ids: { roadway: string; movements: string; frame: string; model: string };
}

/** The site's roadway (registered to the site frame), its movements, its track and the sixteen paths built from them. */
export function loadSite(): Site {
  const spec = read<RoadwaySpec>('data/site/roadway.json');
  const frame = read<{ id: string; version: string; registrations: Record<string, { dx: number; dy: number }> }>(
    'data/site/frame.json',
  );
  const reg = frame.registrations[spec.digitizedOn ?? ''] ?? { dx: 0, dy: 0 };
  const roadway = buildRoadway(spec, { dx: reg.dx, dy: reg.dy });
  const movements = read<MovementsSpec>('data/site/movements.json');
  const rail = read<{ tracks: { name: string; centreline: number[][]; gauge: number }[] }>('data/site/railroad.json');
  if (rail.tracks.length !== 1) throw new Error('The site geometry is written for one track');
  const t = rail.tracks[0];
  const track: TrackSpec = { name: t.name, centreline: t.centreline, gauge: t.gauge };
  const model = read<ModelGeometry>('data/geometry/model-geometry.json');
  return {
    roadway,
    movements,
    track,
    paths: buildPaths(roadway, movements, track),
    ids: {
      roadway: `${spec.id}@${spec.version}`,
      movements: `${movements.id}@${movements.version}`,
      frame: `${frame.id}@${frame.version}`,
      model: `${model.id}@${model.version}`,
    },
  };
}

const NAIP = 'usda-naip';
const LIDAR = 'usgs-lidar-ga-central-2018';
const MODEL = 'legacy-model';
const SITE_ASSUMPTION = 'site-model-assumption';
/** Clearance kept between two vehicles where one stands short of a crossing of two paths, metres. */
const CROSSING_CLEARANCE = 0.2;
/** Side clearance a driver is taken to need to stand beside another vehicle in the flare, metres in all. */
const FLARE_MARGIN = 0.6;

type Condition = 'existing' | 'proposed' | 'model';
type Basis = 'measured' | 'derived' | 'estimated' | 'assumed' | 'unresolved';

interface Entry {
  value: number | number[];
  unit: 'm';
  path: string;
  condition: Condition;
  basis: Basis;
  confidence: string;
  sources: string[];
  description: string;
}

const cm = (x: number): number => Math.round(x * 100) / 100;

function entry(
  value: number | number[],
  path: string,
  condition: Condition,
  basis: Basis,
  confidence: string,
  sources: string[],
  description: string,
): Entry {
  const v = Array.isArray(value) ? value.map(cm) : cm(value);
  if ((Array.isArray(v) ? v : [v]).some((x) => !Number.isFinite(x)))
    throw new Error(`No finite value for: ${description}`);
  return { value: v, unit: 'm', path, condition, basis, confidence, sources, description };
}

/** What each lane's stop line rests on, where that differs from the lane's own basis (see the lanes' notes). */
const STOP: Record<string, { basis: Basis; confidence: string; note: string }> = {
  'us78w-eb-right': {
    basis: 'unresolved',
    confidence: 'low',
    note: 'UNRESOLVED: no bar is visible in this lane; the lane model takes the station of the through lane beside it',
  },
  'us78e-wb-right': {
    basis: 'assumed',
    confidence: 'n/a',
    note: 'no stop bar is painted in this lane; taken level with the bar of the through lane beside it',
  },
};

export function buildSiteGeometry(site: Site = loadSite()): Record<string, unknown> {
  const P = site.paths;
  const model = read<ModelGeometry>('data/geometry/model-geometry.json');
  const mp = (k: string): number => model.parameters[k].value;
  const mf = (k: string): number => model.fixedPoints[k].value as number;
  const mfp = (k: string): number[] => model.fixedPoints[k].value as number[];

  const stopOf = (path: SitePath, lane: string): number => {
    const s = path.stops.find((x) => x.lane === lane);
    if (!s) throw new Error(`Path ${path.id} has no stop line of lane '${lane}'`);
    return s.at;
  };
  const stopEntry = (path: SitePath, lane: string, what: string, condition: Condition = 'existing'): Entry => {
    const special = STOP[lane];
    return entry(
      stopOf(path, lane),
      path.id,
      condition,
      special?.basis ?? 'measured',
      special?.confidence ?? 'medium',
      [NAIP],
      `${what}: the stop station of lane ${lane} (${special?.note ?? 'approach edge of its bar, read from the orthoimage to about 0.3 m'}), as a distance along the path`,
    );
  };
  const junction = (path: SitePath, id: string): { enter: number; leave: number } => {
    const j = path.junctions.find((x) => x.id === id);
    if (!j) throw new Error(`Path ${path.id} does not cross the outline of junction '${id}'`);
    return { enter: j.enter ?? NaN, leave: j.leave ?? NaN };
  };
  const rails = (path: SitePath): { first: number; second: number; centre: number } => {
    const r = path.rails.filter((x) => x.which === 'rail');
    const c = path.rails.find((x) => x.which === 'centre');
    if (r.length !== 2 || !c) throw new Error(`Path ${path.id} does not cross the two rails once each`);
    return { first: r[0].at, second: r[1].at, centre: c.at };
  };
  const crossing = (path: SitePath, other: string): { at: number; otherAt: number } => {
    const c = path.crossings.filter((x) => x.path === other);
    if (c.length !== 1) throw new Error(`Path ${path.id} crosses ${other} ${c.length} times, expected once`);
    return c[0];
  };
  const leave = (path: SitePath): NonNullable<SitePath['leaves']> => {
    if (!path.leaves) throw new Error(`Path ${path.id} leaves no path`);
    return path.leaves;
  };
  const join = (path: SitePath): NonNullable<SitePath['joins']> => {
    if (!path.joins) throw new Error(`Path ${path.id} joins no path`);
    return path.joins;
  };

  // The model's own distances for its mechanisms, each from the feature it belongs to (data/geometry/model-geometry.json).
  const clearance = mp('trkS') - mp('trkN') - site.track.gauge;
  const mech = {
    /** Clearance of the track zone beyond each rail: half of the model's zone less the gauge (7.5 ft). */
    clearance: clearance / 2,
    stopBarLoop: mp('xLine') - mp('cN'),
    nbLoop: mp('nbLine') - mp('nbLoop'),
    loopPast: mfp('elLoop')[1] - model.turns.EL.stop,
    leftLoop: model.turns.EL.stop - mfp('elLoop')[0],
    bBefore: mp('rrLine') - mp('bN'),
    bPast: mp('bS') - mp('rrLine'),
    aBefore: mp('tLine') - mp('aN'),
    aPast: mp('aS') - mp('tLine'),
    block: mp('blockAt') - mp('boxS'),
    switchPast: model.switches.SR.at - mp('xLine'),
    twWait: mf('twTurnPoint') - mf('twWaitPoint'),
    twReach: mf('twReach') - mf('twTurnPoint'),
    templeQueue: mf('templeConflictSB') - mf('templeQueueSB'),
    nbTempleReach: mf('nbTempleReach') - mf('nbTempleConflict'),
    wbReach: mf('wbOpposingReach') - mf('wbConflictForEL'),
    ebReach: mf('ebOpposingReach') - mf('ebConflictForWL'),
    rtorReach: mf('ebRightOnRedReach') - model.turns.NR.at,
    pastStop: mf('elPastStop') - model.turns.EL.stop,
    approach: model.turns.EL.stop - mf('elApproach'),
    stall: mp('rrLine') - mf('zoneStallPoint'),
  };
  const m2 = (x: number): string => cm(x).toFixed(2);

  const SB = P.SB;
  const NB = P.NB;
  const EB = P.EB0;
  const WB = P.WB0;
  const US = 'us78-sweetwater';
  const TEMPLE = 'sweetwater-temple';

  const tLine = stopOf(SB, 'sww-n-sb');
  const rrLine = stopOf(SB, 'sww-x-sb-box');
  const xLine = stopOf(SB, 'sww-x-sb-us78');
  const sbRails = rails(SB);
  const trkN = sbRails.first - mech.clearance;
  const trkS = sbRails.second + mech.clearance;
  const sbBox = junction(SB, US);
  const nbLine = stopOf(NB, 'sww-s-nb');
  const nbBox = junction(NB, US);
  const nbRails = rails(NB);
  const nbTemple = junction(NB, TEMPLE);
  const xEB = stopOf(EB, 'us78w-eb-through');
  const ebBox = junction(EB, US);
  const wbBox = junction(WB, US);
  const tStop = stopOf(P.TL, 'temple-wb');
  if (Math.abs(stopOf(P.TR, 'temple-wb') - tStop) > 1e-6)
    throw new Error('TL and TR share the Temple Street lane and must share its stop line');

  // The stop-bar loop of the southbound approach is, in the model, wholly past the tracks. On the site the model's
  // length would reach back over the track, so the loop is cut off at the edge of the track clearance zone.
  const cN = Math.max(xLine - mech.stopBarLoop, trkS);

  // Where the Temple Street left turn enters the southbound lane: the first point of its curve that is within half the
  // lane's width of the southbound path, as a distance along the southbound path.
  const box = laneOf(site.roadway, 'sww-x-sb-box');
  let templeEnters = NaN;
  for (let i = 0; i < P.TL.points.length; i++) {
    if (P.TL.dist[i] <= tStop) continue;
    const pr = locateOn(SB, P.TL.points[i]);
    const half = width(box.spec, stationOf(box.alignment, P.TL.points[i]).s) / 2;
    if (pr.off <= half) {
      templeEnters = pr.at;
      break;
    }
  }

  // The proposed right-turn lane of Temple Street: the existing approach lane displaced by its own width to the north.
  // Its turn is the existing right turn displaced with it, so it joins the northbound path that much further on,
  // measured along the northbound path.
  const templeLane = laneOf(site.roadway, 'temple-wb');
  const templeWidth = width(templeLane.spec, templeLane.spec.stop ?? templeLane.from);
  const trJoin = join(P.TR).at;
  const dirOf = (p: SitePath, at: number): number[] => {
    const i = Math.min(p.points.length - 2, Math.max(0, p.dist.findIndex((d) => d >= at) - 1));
    const a = p.points[i];
    const b = p.points[i + 1];
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
  };
  const dT = dirOf(P.TR, tStop - 1);
  const dN = dirOf(NB, trJoin + 0.5);
  const sinTemple = Math.abs(dT[0] * dN[1] - dT[1] * dN[0]);
  const trMerge = trJoin + templeWidth / sinTemple;

  const elx = crossing(P.EL, 'WB0');
  const wlx = crossing(P.WL, 'EB0');
  const twx = crossing(P.TW, 'NB');

  const parameters: Record<string, Entry> = {
    tLine: entry(
      tLine,
      'SB',
      'proposed',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      `Unified signal: southbound stop line north of Temple Street. Placed at the existing transverse bar north of Temple Street (stop station of lane sww-n-sb, read from the orthoimage to about 0.3 m); that the unified signal would stop southbound traffic at this bar is an assumption`,
    ),
    rrLine: stopEntry(SB, 'sww-x-sb-box', 'Southbound stop line before the railroad (stages 1 to 3)'),
    trkN: entry(
      trkN,
      'SB',
      'existing',
      'derived',
      'medium',
      [LIDAR, NAIP, MODEL],
      `North edge of the track clearance zone on the southbound path: where the path crosses the north rail (track centre line from the lidar, standard gauge), less the model's clearance of ${m2(mech.clearance)} m (7.5 ft; an assumption of the model, see trackClearance)`,
    ),
    trkS: entry(
      trkS,
      'SB',
      'existing',
      'derived',
      'medium',
      [LIDAR, NAIP, MODEL],
      `South edge of the track clearance zone on the southbound path: where the path crosses the south rail, plus the model's clearance of ${m2(mech.clearance)} m`,
    ),
    cN: entry(
      cN,
      'SB',
      'existing',
      'assumed',
      'n/a',
      [MODEL],
      `North end of the southbound stop-bar detection at US 78. The model assumes a loop ${m2(mech.stopBarLoop)} m long that lies wholly past the tracks; nothing is known of the real detection. On the site that length reaches back to ${m2(xLine - mech.stopBarLoop)} m, on the track (the stop bar is only ${m2(xLine - trkS)} m past the clearance zone), so the loop is cut off at the south edge of the track clearance zone (trkS)`,
    ),
    xLine: stopEntry(SB, 'sww-x-sb-us78', 'Southbound stop line at US 78'),
    boxN: entry(
      sbBox.enter,
      'SB',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'North edge of the US 78 intersection on the southbound path: where the path crosses the junction outline, whose north side is the far edge of the southbound stop bar (read to about 0.3 m)',
    ),
    boxS: entry(
      sbBox.leave,
      'SB',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'South edge of the US 78 intersection on the southbound path: where the path leaves the junction outline, whose south side is the far edge of the northbound stop bars (read to about 0.3 m)',
    ),
    blockAt: entry(
      sbBox.leave + mech.block,
      'SB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Where a blocked exit stops southbound traffic south of US 78 (blocked-exit scenario): the model's ${m2(mech.block)} m beyond the south edge of the intersection`,
    ),
    bN: entry(
      rrLine - mech.bBefore,
      'SB',
      'proposed',
      'assumed',
      'n/a',
      [MODEL],
      `Stage 3 and 4 advance detector 'b' north of the railroad, north end: the model's ${m2(mech.bBefore)} m before the stop line before the railroad`,
    ),
    bS: entry(
      rrLine + mech.bPast,
      'SB',
      'proposed',
      'assumed',
      'n/a',
      [MODEL],
      `Advance detector 'b', south end: the model's ${m2(mech.bPast)} m past the stop line before the railroad`,
    ),
    aN: entry(
      tLine - mech.aBefore,
      'SB',
      'proposed',
      'assumed',
      'n/a',
      [MODEL],
      `Stage 4 detector 'a' north of the Temple stop line, north end: the model's ${m2(mech.aBefore)} m before the stop line`,
    ),
    aS: entry(
      tLine + mech.aPast,
      'SB',
      'proposed',
      'assumed',
      'n/a',
      [MODEL],
      `Detector 'a', south end: the model's ${m2(mech.aPast)} m past the stop line`,
    ),
    nbLoop: entry(
      nbLine - mech.nbLoop,
      'NB',
      'existing',
      'assumed',
      'n/a',
      [MODEL],
      `Northbound stop-bar detection at US 78, south end: the model's ${m2(mech.nbLoop)} m before the stop line. Nothing is known of the real detection`,
    ),
    nbLine: stopEntry(NB, 'sww-s-nb', 'Northbound stop line at US 78 (through and right lane)'),
    nbBoxEnd: entry(
      nbBox.leave,
      'NB',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'North edge of the US 78 intersection on the northbound path: where the path leaves the junction outline (the far edge of the southbound stop bar, read to about 0.3 m)',
    ),
    nbRR: stopEntry(NB, 'sww-x-nb-bar', 'Northbound stop line before the railroad'),
    nbTrkA: entry(
      nbRails.first - mech.clearance,
      'NB',
      'existing',
      'derived',
      'medium',
      [LIDAR, NAIP, MODEL],
      `South edge of the track clearance zone on the northbound path: where the path crosses the south rail, less the model's clearance of ${m2(mech.clearance)} m`,
    ),
    nbTrkB: entry(
      nbRails.second + mech.clearance,
      'NB',
      'existing',
      'derived',
      'medium',
      [LIDAR, NAIP, MODEL],
      `North edge of the track clearance zone on the northbound path: where the path crosses the north rail, plus the model's clearance of ${m2(mech.clearance)} m`,
    ),
    nbTLine: entry(
      locateOn(NB, P.TL.points[P.TL.dist.findIndex((d) => d >= tStop)]).at,
      'NB',
      'existing',
      'derived',
      'low',
      [NAIP],
      'Northbound position abreast of the Temple Street stop line: the point of the northbound path nearest to it (kept for completeness; not read by the engine)',
    ),
    nbClear: entry(
      nbTemple.leave,
      'NB',
      'proposed',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      'Unified signal: north end of the clear zone on the northbound path. Placed where the path leaves the outline of the Temple Street junction, which is abreast of the bar north of Temple Street where the southbound stop line is placed (tLine); where the proposal would end its clear zone is an assumption',
    ),
    tStop: stopEntry(P.TL, 'temple-wb', 'Temple Street stop line'),
    tlEnd: entry(
      P.TL.length,
      'TL',
      'existing',
      'estimated',
      'low',
      [NAIP],
      'End of the Temple left turn on the TL path: the stop line plus the length of the turn. The turn is a construction (data/site/movements.json, TL): straight from the stop bar to the near edge of the northbound lane, then one arc into the southbound lane; nothing on the ground fixes it',
    ),
    tlMerge: entry(
      join(P.TL).at,
      'SB',
      'existing',
      'estimated',
      'low',
      [NAIP],
      'Where a Temple left turn joins the southbound path: the end of the same constructed turn',
    ),
    trEnd: entry(
      P.TR.length,
      'TR',
      'existing',
      'derived',
      'low',
      [NAIP],
      'End of the Temple right turn on the TR path: the stop line plus the length of the largest arc from the stop bar to the start of the northbound lane north of Temple Street',
    ),
    trMerge: entry(
      trMerge,
      'NB',
      'proposed',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      `Where a Temple right turn joins the northbound path under the unified signal. The proposal's separate right-turn lane does not exist: it is placed beside the existing approach lane, one width of that lane (${m2(templeWidth)} m at its stop bar) to the north, with the existing turn displaced with it, so it joins ${m2(templeWidth / sinTemple)} m further along the northbound path than the existing turn (fixedPoints.trMergeExisting)`,
    ),
    xEB: stopEntry(EB, 'us78w-eb-through', 'Eastbound US 78 stop line (through lane)'),
    xWB: stopEntry(WB, 'us78e-wb', 'Westbound US 78 stop line (through lane)'),
    boxW: entry(
      ebBox.leave - xEB,
      'EB0',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'Length of the intersection along eastbound US 78 from its stop line to where the path leaves the junction outline. The two directions differ on the site; the engine reads the far edges themselves (perPath.ebBoxEnd, perPath.wbBoxEnd), not this length',
    ),
    W: entry(
      EB.length,
      'EB0',
      'model',
      'derived',
      'n/a',
      [NAIP],
      'Length of the eastbound US 78 path: as far as its lanes go in the lane model. The paths differ in length on the site; the engine reads each path its own (pathLengths)',
    ),
    L: entry(
      SB.length,
      'SB',
      'model',
      'derived',
      'n/a',
      [NAIP],
      'Length of the southbound Sweetwater path: as far as its lanes go in the lane model. The engine reads each path its own (pathLengths)',
    ),
  };

  const length = (p: SitePath, what: string): Entry =>
    entry(
      p.length,
      p.id,
      'model',
      'derived',
      'n/a',
      [NAIP],
      `Length of the ${what} path: as far as its lanes go in the lane model (the extent of the model, not a feature of the ground)`,
    );
  const pathLengths = {
    SB: length(SB, 'southbound Sweetwater'),
    NB: length(NB, 'northbound Sweetwater'),
    EB0: length(EB, 'eastbound US 78'),
    WB0: length(WB, 'westbound US 78'),
    TE: length(P.TE, 'northbound right into Temple Street (measured from where it leaves the northbound path)'),
    TW: length(P.TW, 'southbound left into Temple Street (measured from where it leaves the southbound path)'),
  };

  const nlStop = stopOf(P.NL, 'sww-s-nb-left');
  // The flare of the one southbound approach lane between the track and US 78: the pavement beyond the edge a single
  // file keeps to (markedEdge), measured across the road at each quarter metre of the path from the south edge of the
  // track clearance zone to the stop bar. Its narrowest part is what a second vehicle has to stand in.
  const flareLane = laneOf(site.roadway, 'sww-x-sb-us78');
  if (!flareLane.spec.markedEdge)
    throw new Error('The southbound approach lane has no marked edge to measure a flare from');
  const beside = (d: number): number => {
    const at = pose(SB, d);
    const st = stationOf(flareLane.alignment, [at.x, at.y]).s;
    return valueAt(flareLane.spec.b, st) - valueAt(flareLane.spec.markedEdge!, st);
  };
  let flareWidth = Infinity;
  for (let d = trkS; d <= xLine; d += 0.25) flareWidth = Math.min(flareWidth, beside(d));

  const perPath = {
    flareFrom: entry(
      trkS,
      'SB',
      'existing',
      'derived',
      'low',
      [NAIP],
      `Where the flare of the southbound approach can hold a second vehicle beside the single file: from the south edge of the track clearance zone (trkS) to the stop bar at US 78, ${m2(xLine - trkS)} m. The pavement is wider than one lane from the crossing surface on, but a vehicle standing beside another must stand clear of the track, so the stretch is taken to start where the zone ends. Read only by the side-by-side scenario (K.abreast), which is off unless asked for`,
    ),
    flareWidth: entry(
      flareWidth,
      'SB',
      'existing',
      'estimated',
      'low',
      [NAIP],
      `Narrowest width of pavement beyond the single file's edge over that stretch (${m2(beside(trkS))} m at the track zone, ${m2(beside(xLine))} m at the stop bar): from the lane's far edge, a white kerb line read from the orthoimage, to the continuation of the box line north of the track, which is not painted here. The widening across the crossing surface is interpolated, not observed. Pavement, not a lane: no line, arrow or second stop bar marks it`,
    ),
    flareMargin: entry(
      FLARE_MARGIN,
      'SB',
      'model',
      'assumed',
      'n/a',
      [SITE_ASSUMPTION],
      'Side clearance, in all, that a driver is taken to need to stand beside another vehicle in the flare: a vehicle uses the flare only if its width plus this is no more than flareWidth. An assumption of the side-by-side scenario; nothing was measured',
    ),
    trackClearance: entry(
      mech.clearance,
      'SB/NB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      "Clearance of the track zone beyond each rail, along the path: the model's value (its zone of 6.0 m less the gauge, halved: 7.5 ft). It is an assumption of the model, not a dimension of this crossing",
    ),
    nbBoxStart: entry(
      nbBox.enter,
      'NB',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'South edge of the US 78 intersection on the northbound path: where the path crosses the junction outline (the far edge of the northbound stop bars, read to about 0.3 m)',
    ),
    ebBoxEnd: entry(
      ebBox.leave,
      'EB0',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'East edge of the US 78 intersection on the eastbound path: where the path leaves the junction outline (the far edge of the westbound stop bar, read to about 0.3 m)',
    ),
    wbBoxEnd: entry(
      wbBox.leave,
      'WB0',
      'existing',
      'derived',
      'medium',
      [NAIP],
      'West edge of the US 78 intersection on the westbound path: where the path leaves the junction outline (the far edge of the eastbound stop bars, read to about 0.3 m)',
    ),
    nlLoop: entry(
      [nlStop - mech.nbLoop, nlStop + mech.loopPast],
      'NL',
      'existing',
      'assumed',
      'n/a',
      [MODEL],
      `Northbound left-turn detector on the NL path: the model's ${m2(mech.nbLoop)} m before the left-turn lane's own stop line to ${m2(mech.loopPast)} m past it`,
    ),
  };

  // Every point where two paths cross, once for each pair: the distance along each, and how far short of the crossing
  // a vehicle on each stands clear of the other path. The engine's yielding rules read some of these crossings already
  // under other names (fixedPoints: wbConflictForEL, ebConflictForWL, nbTempleConflict); this is all of them, for the
  // rule that nobody drives into a vehicle standing across its path (KI-41).
  const widest = Math.max(
    ...Object.values(read<{ types: Record<string, { w: number }> }>('data/traffic/vehicle-types.json').types).map(
      (t) => t.w,
    ),
  );
  /**
   * How far before the crossing the front bumper of a vehicle on `a` must be for the vehicle to be clear of the path
   * `b`: the widest vehicle type on both paths, each taken as round at its front (a disc of its width), and
   * CROSSING_CLEARANCE between them. The paths meet at an angle and curve, so it is measured, not computed from one.
   */
  const clearOf = (a: SitePath, at: number, b: SitePath): number => {
    for (let back = 0; back <= 30; back += 0.05) {
      const p = pose(a, at - back - widest / 2);
      if (locateOn(b, [p.x, p.y]).off >= widest + CROSSING_CLEARANCE) return back;
    }
    throw new Error(`Path ${a.id} never stands clear of ${b.id} before their crossing`);
  };
  const constructed = new Set(['TL', 'TR', 'TE', 'TW']);
  const crossings: Record<string, Entry> = {};
  for (const a of Object.keys(P).sort())
    for (const c of P[a].crossings) {
      if (c.path < a) continue;
      const turns = [a, c.path].filter((id) => constructed.has(id));
      crossings[`${a}x${c.path}`] = entry(
        [c.at, c.otherAt, clearOf(P[a], c.at, P[c.path]), clearOf(P[c.path], c.otherAt, P[a])],
        `${a}/${c.path}`,
        'existing',
        turns.length ? 'estimated' : 'derived',
        'low',
        [NAIP],
        `Where the ${a} path and the ${c.path} path cross: the distance along ${a}, then along ${c.path}; then how far short of the crossing the front of a vehicle on ${a}, and on ${c.path}, stands clear of the other path (the widest vehicle type, ${m2(widest)} m, on both, and ${m2(CROSSING_CLEARANCE)} m between them)` +
          (turns.length
            ? `. The Temple Street turn (${turns.join(', ')}) has no marked line: the point is a property of its construction`
            : ''),
      );
    }

  // Turns at US 78: stop line, end of the turn on its own path, and where it joins the receiving path.
  const turnLane: Record<string, string | undefined> = {
    EL: 'us78w-eb-left',
    WL: 'us78e-wb-left',
    ER: 'us78w-eb-right',
    WR: 'us78e-wb-right',
    NL: 'sww-s-nb-left',
  };
  const parentStop: Record<string, { lane: string; what: string }> = {
    NR: { lane: 'sww-s-nb', what: 'northbound stop line at US 78 (shared with the through movement)' },
    SR: { lane: 'sww-x-sb-us78', what: 'southbound stop line at US 78 (the one approach lane)' },
    SL: { lane: 'sww-x-sb-us78', what: 'southbound stop line at US 78 (the one approach lane)' },
  };
  const turns: Record<string, { stop: Entry; end: Entry; at: Entry }> = {};
  for (const id of ['EL', 'WL', 'ER', 'WR', 'NL', 'NR', 'SR', 'SL']) {
    const p = P[id];
    const lane = turnLane[id];
    const stop = lane
      ? stopEntry(p, lane, `Stop line of ${site.movements.movements[id].description}`)
      : stopEntry(
          p,
          parentStop[id].lane,
          `Stop line of ${site.movements.movements[id].description}: the ${parentStop[id].what}`,
        );
    const curve = p.pieces[p.pieces.length - 1];
    turns[id] = {
      stop,
      end: entry(
        p.length,
        id,
        'existing',
        'derived',
        'low',
        [NAIP],
        `End of the turn on its own path: the stop line plus the length of the turn, one arc of radius ${m2(curve.radius ?? NaN)} m between straights, the largest that fits between the stop line and the start of the lane it enters`,
      ),
      at: entry(
        join(p).at,
        join(p).path,
        'existing',
        'derived',
        'medium',
        [NAIP],
        `Where the turn joins the ${join(p).path} path: the start of the lane it enters, at the edge of the junction outline`,
      ),
    };
  }

  const opening = (id: string, what: string): { from: string; at: Entry; full: Entry } => {
    const l = leave(P[id]);
    return {
      from: l.path,
      at: entry(
        l.at,
        l.path,
        'existing',
        'derived',
        'medium',
        [NAIP],
        `Where ${what} leaves the through path: where lane ${l.lane} opens (its width leaves zero; the lane model gives it to about 2 m)`,
      ),
      full: entry(
        l.clear ?? NaN,
        id,
        'existing',
        'derived',
        'medium',
        [NAIP],
        `Where lane ${l.lane} has its full width (3.0 m, or 95% of its width at the stop line where it is narrower), as a distance along the ${id} path: a vehicle whose rear has passed it is clear of the through lane`,
      ),
    };
  };
  const atStop = (id: string, line: number, what: string): { from: string; at: Entry } => ({
    from: leave(P[id]).path,
    at: entry(
      line + mech.switchPast,
      leave(P[id]).path,
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Where ${what} changes path: the model's ${m2(mech.switchPast)} m past the stop line it shares with the through movement (a mechanism of the model; the turn itself starts at the stop line)`,
    ),
  });
  const templeTurn = (id: string, what: string, basis: Basis, how: string): { from: string; at: Entry } => ({
    from: leave(P[id]).path,
    at: entry(leave(P[id]).parentAt, leave(P[id]).path, 'existing', basis, 'low', [NAIP], `Where ${what}: ${how}`),
  });
  const switches = {
    EL: opening('EL', 'an eastbound left turn'),
    WL: opening('WL', 'a westbound left turn'),
    WR: opening('WR', 'a westbound right turn'),
    NR: atStop('NR', nbLine, 'a northbound right turn'),
    SR: atStop('SR', xLine, 'a southbound right turn'),
    SL: atStop('SL', xLine, 'a southbound left turn'),
    TE: templeTurn(
      'TE',
      'a northbound right into Temple Street leaves the northbound path',
      'estimated',
      'the start of the one arc that is tangent to the northbound path and ends where the Temple Street lane starts. The turn has no marked start',
    ),
    TW: templeTurn(
      'TW',
      'a southbound left into Temple Street leaves the southbound path',
      'estimated',
      'the start of the one arc that is tangent to the southbound path and ends where the Temple Street lane starts. Nothing on the ground fixes this turn',
    ),
  };

  const twAt = leave(P.TW).parentAt;
  const elStop = stopOf(P.EL, 'us78w-eb-left');
  const wlStop = stopOf(P.WL, 'us78e-wb-left');
  const fx = (
    value: number | number[],
    path: string,
    condition: Condition,
    basis: Basis,
    confidence: string,
    sources: string[],
    description: string,
  ): Entry => entry(value, path, condition, basis, confidence, sources, description);
  const fixedPoints: Record<string, Entry> = {
    trMergeExisting: fx(
      trJoin,
      'NB',
      'existing',
      'derived',
      'low',
      [NAIP],
      'Where a Temple right turn joins northbound Sweetwater under stop control (stages 1 to 3): the start of the northbound lane north of Temple Street, at the north edge of the junction outline',
    ),
    templeExit: fx(
      P.TE.length,
      'TE',
      'model',
      'derived',
      'n/a',
      [NAIP],
      'Length of the Temple Street exit path of a northbound right turn. The two exit paths differ in length on the site; the engine reads each its own (pathLengths.TE, pathLengths.TW)',
    ),
    twTurnPoint: fx(
      twAt,
      'SB',
      'existing',
      'estimated',
      'low',
      [NAIP],
      'Southbound left into Temple: where the turn begins (the same position as switches.TW.at)',
    ),
    twWaitPoint: fx(
      twAt - mech.twWait,
      'SB',
      'existing',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      `Southbound left into Temple: where the driver waits for a northbound gap, and where a southbound driver stops to keep Temple Street clear. The model's ${m2(mech.twWait)} m short of the point where the turn begins; on the ground the bar north of Temple Street is ${m2(twAt - tLine)} m before that point`,
    ),
    twReach: fx(
      twAt + mech.twReach,
      'SB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Stages 1 to 3: a southbound vehicle at or before this point may stop to keep Temple Street clear. The model's ${m2(mech.twReach)} m past the point where the left into Temple begins`,
    ),
    keepClearTemple: fx(
      join(P.TL).at,
      'SB',
      'model',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      'Stages 1 to 3: a southbound queue whose end would reach past this point leaves Temple Street clear. Placed where the Temple left turn joins the southbound path (tlMerge): a vehicle whose rear is past it is out of the way of that turn. The threshold is a rule of the model',
    ),
    templeConflictSB: fx(
      templeEnters,
      'SB',
      'model',
      'assumed',
      'n/a',
      [NAIP, MODEL],
      'Stop-controlled Temple left: southbound vehicles past this point block the turn. Placed where the constructed Temple left turn enters the southbound lane (comes within half the lane width of the southbound path). The threshold is a rule of the model',
    ),
    templeQueueSB: fx(
      templeEnters - mech.templeQueue,
      'SB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Stop-controlled Temple left, courtesy check: moving southbound vehicles past this point block the turn. The model's ${m2(mech.templeQueue)} m before templeConflictSB`,
    ),
    nbTempleReach: fx(
      twx.otherAt + mech.nbTempleReach,
      'NB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Northbound vehicles whose rear is short of this point matter to a southbound left into Temple: the model's ${m2(mech.nbTempleReach)} m beyond the conflict point`,
    ),
    nbTempleConflict: fx(
      twx.otherAt,
      'NB',
      'existing',
      'estimated',
      'low',
      [NAIP],
      'Conflict point of a southbound left into Temple with northbound traffic: where the constructed turn crosses the northbound path',
    ),
    wbOpposingReach: fx(
      elx.otherAt + mech.wbReach,
      'WB0',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Westbound through vehicles short of this point are checked by a permissive eastbound left: the model's ${m2(mech.wbReach)} m beyond the conflict point`,
    ),
    wbConflictForEL: fx(
      elx.otherAt,
      'WB0',
      'existing',
      'derived',
      'low',
      [NAIP],
      'Conflict point of an eastbound left with westbound through traffic: where the EL path crosses the WB0 path',
    ),
    ebOpposingReach: fx(
      wlx.otherAt + mech.ebReach,
      'EB0',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Eastbound through vehicles short of this point are checked by a permissive westbound left: the model's ${m2(mech.ebReach)} m beyond the conflict point`,
    ),
    ebConflictForWL: fx(
      wlx.otherAt,
      'EB0',
      'existing',
      'derived',
      'low',
      [NAIP],
      'Conflict point of a westbound left with eastbound through traffic: where the WL path crosses the EB0 path',
    ),
    wrStop: {
      ...turns.WR.stop,
      description: `Westbound right stop position as read by the opposing-traffic check (the same value as turns.WR.stop). ${turns.WR.stop.description}`,
    },
    erStop: {
      ...turns.ER.stop,
      description: `Eastbound right stop position as read by the opposing-traffic check (the same value as turns.ER.stop). ${turns.ER.stop.description}`,
    },
    ebRightOnRedReach: fx(
      join(P.NR).at + mech.rtorReach,
      'EB0',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Northbound right on red: eastbound vehicles short of this point are checked. The model's ${m2(mech.rtorReach)} m beyond where the northbound right joins the eastbound path`,
    ),
    wlPastStop: fx(
      wlStop + mech.pastStop,
      'WL',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Eastbound right on red: a westbound left past this point blocks it. The model's ${m2(mech.pastStop)} m past the left-turn stop line`,
    ),
    wlApproach: fx(
      wlStop - mech.approach,
      'WL',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Eastbound right on red: a westbound left past this point blocks it while the arrow is not red. The model's ${m2(mech.approach)} m before the left-turn stop line`,
    ),
    elPastStop: fx(
      elStop + mech.pastStop,
      'EL',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Westbound right on red: an eastbound left past this point blocks it. The model's ${m2(mech.pastStop)} m past the left-turn stop line`,
    ),
    elApproach: fx(
      elStop - mech.approach,
      'EL',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Westbound right on red: an eastbound left past this point blocks it while the arrow is not red. The model's ${m2(mech.approach)} m before the left-turn stop line`,
    ),
    elLoop: fx(
      [elStop - mech.leftLoop, elStop + mech.loopPast],
      'EL',
      'existing',
      'assumed',
      'n/a',
      [MODEL],
      `Eastbound left-turn detector: the model's ${m2(mech.leftLoop)} m before the left-turn stop line to ${m2(mech.loopPast)} m past it. Nothing is known of the real detection`,
    ),
    wlLoop: fx(
      [wlStop - mech.leftLoop, wlStop + mech.loopPast],
      'WL',
      'existing',
      'assumed',
      'n/a',
      [MODEL],
      `Westbound left-turn detector: the model's ${m2(mech.leftLoop)} m before the left-turn stop line to ${m2(mech.loopPast)} m past it. Nothing is known of the real detection`,
    ),
    zoneStallPoint: fx(
      rrLine - mech.stall,
      'SB',
      'model',
      'assumed',
      'n/a',
      [MODEL],
      `Scorecard test 'zone-stall': where the stalled vehicle stops. The model's ${m2(mech.stall)} m before the stop line before the railroad`,
    ),
  };

  return {
    id: 'sweetwater-site-geometry',
    version: VERSION,
    description:
      'Geometry of the engine on the reconstructed site (the "site" geometry set of simulation 3.0.0): every position the engine reads, as a distance in metres along its sixteen paths, derived from the lane model of the site, its movements and the lidar track. GENERATED by scripts/geometry/site-geometry.ts; do not edit by hand. Nothing here was measured in the field: "measured" is a bar read from the public orthoimage to about 0.3 m. "derived" is computed from such features by the geometry of the paths. "estimated" rests on a construction where nothing on the ground fixes the path. "assumed" is a mechanism of the model (a detector, a margin of a rule, a test position), carried over as the model\'s own distance from the feature it belongs to, or a position of the proposed unified signal placed by the proposal\'s logic. "unresolved" is a placeholder. No value is a position copied from the schematic model.',
    sources: [NAIP, LIDAR, MODEL],
    generatedBy: 'scripts/geometry/site-geometry.ts',
    derivedFrom: site.ids,
    coordinateSystem: {
      unit: 'm',
      rounding: 'centimetre',
      paths:
        'Each path is measured from its first point along the line of src/site/paths.ts: SB, NB, EB0, WB0 and the Temple Street approaches (TL, TR) from where their first lane starts at the edge of the lane model; a turn at US 78 along its through path to where its lane opens and then along its own lane and curve; TE and TW from where they leave Sweetwater Road',
    },
    parameters,
    pathLengths,
    perPath,
    crossings,
    turns,
    switches,
    fixedPoints,
  };
}

/**
 * The data file as text: indented JSON, with a list of plain values on one line where it fits in 120 columns (the
 * project's formatting, so that the generated file passes the format check as written).
 */
export function siteGeometryText(site?: Site): string {
  const text = JSON.stringify(buildSiteGeometry(site), null, 2);
  const oneLine = text.replace(
    /^( *)("[^"]+": )?\[\n((?:\s+(?:"[^"\n]*"|-?[\d.e+-]+),?\n)+)\s*\](,?)$/gm,
    (all, indent, key, body, comma) => {
      const items = (body as string)
        .split('\n')
        .map((x) => x.trim().replace(/,$/, ''))
        .filter(Boolean);
      const line = `${indent as string}${(key as string | undefined) ?? ''}[${items.join(', ')}]${comma as string}`;
      return line.length <= 120 ? line : (all as string);
    },
  );
  return `${oneLine}\n`;
}

/** The paths and the distances along them, as text. */
export function report(site: Site = loadSite()): string {
  const f = (n: number | null | undefined): string => (n == null || Number.isNaN(n) ? '-' : n.toFixed(2));
  const lines: string[] = [];
  for (const p of Object.values(site.paths)) {
    lines.push(`${p.id}  length ${f(p.length)}  tightest curve ${f(p.minRadius.radius)} m at ${f(p.minRadius.at)}`);
    lines.push(
      `  pieces    ${p.pieces.map((x) => `${x.kind} ${f(x.from)}-${f(x.to)}${x.radius ? ` (R ${f(x.radius)})` : ''}`).join(', ')}`,
    );
    if (p.stops.length) lines.push(`  stops     ${p.stops.map((s) => `${s.lane} ${f(s.at)}`).join(', ')}`);
    if (p.rails.length) lines.push(`  track     ${p.rails.map((s) => `${s.which} ${f(s.at)}`).join(', ')}`);
    if (p.junctions.length)
      lines.push(`  junctions ${p.junctions.map((j) => `${j.id} ${f(j.enter)} to ${f(j.leave)}`).join(', ')}`);
    if (p.leaves)
      lines.push(
        `  leaves    ${p.leaves.path} at ${f(p.leaves.parentAt)} (own ${f(p.leaves.at)}), clear at ${f(p.leaves.clear)}`,
      );
    if (p.joins) lines.push(`  joins     ${p.joins.path} at ${f(p.joins.at)}`);
    if (p.crossings.length)
      lines.push(`  crosses   ${p.crossings.map((c) => `${c.path} ${f(c.at)} (its ${f(c.otherAt)})`).join(', ')}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--report')) console.log(report());
  else {
    const text = siteGeometryText();
    if (process.argv.includes('--check')) {
      const current = readFileSync(SITE_GEOMETRY, 'utf8');
      if (current !== text) {
        console.error('data/geometry/site-geometry.json is out of date: run node scripts/geometry/site-geometry.ts');
        process.exit(1);
      }
      console.log('data/geometry/site-geometry.json is up to date');
    } else {
      writeFileSync(SITE_GEOMETRY, text);
      console.log('wrote data/geometry/site-geometry.json');
    }
  }
}
