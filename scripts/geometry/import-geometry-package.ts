/**
 * Builds a private reference dataset from the requester's geometry handoff package of 14 December 2026.
 *
 *   node scripts/geometry/import-geometry-package.ts <unpacked Sweetwater-Geometry directory> [output file]
 *
 * The output defaults to private/reference/traced-geometry.json. The private/ directory is ignored by git, and that
 * is the point: the package's paths, curbs, rails, markings and stop bars were digitized over Google Earth imagery,
 * and whether coordinates derived that way may be redistributed is not settled. Neither the package nor anything
 * derived from its tracing (the dataset this script writes, a review of it, a screenshot of it) belongs in the
 * public repository until it is. The dataset is still usable: open the page with ?overlay=local and choose the file,
 * which is read in the browser and sent nowhere, and review it with scripts/geometry/reference-geometry-review.ts.
 *
 * What the script does is the method, and that is kept here: it copies out of the package only the vector geometry
 * and what is needed to check it, gives every layer its own provenance, records the SHA-256 of every package file
 * it read, and refuses to write the dataset unless
 *   - every file it reads matches the package's own SHA256SUMS,
 *   - every vertex of the package's WGS84 GeoJSON lands on the same vertex of its local-frame JSON through
 *     src/geometry/reference-geometry.ts (so the frame this repository implements is the frame the package used),
 *   - the package's joins table and path lengths agree with the geometry,
 *   - the heights it samples from the terrain mesh reproduce the package's own path samples, and
 *   - the paths form a complete network of the sixteen simulation paths (networkProblems()).
 *
 * Nothing here runs the simulation, and the simulation does not read the dataset.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REFERENCE_SCHEMA,
  distance,
  geodeticToLocal,
  insideTerrain,
  networkProblems,
  pointAt,
  polylineLength,
  referenceCrossing,
  type ControlPoint,
  type GeodeticFrame,
  type LayerProvenance,
  type ReferenceGeometry,
  type ReferenceJoin,
  type XY,
} from '../../src/geometry/reference-geometry.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const DEFAULT_OUTPUT = join(ROOT, 'private/reference/traced-geometry.json');

/** Version of the dataset file. Increase it whenever a new package, or a change to this import, changes the file. */
const DATASET_VERSION = '2.0.0';

/** Package files this import reads, relative to the package directory. */
const INPUTS = [
  'derived/local-geometry.json',
  'derived/sweetwater.geojson',
  'derived/joins.csv',
  'derived/path-lengths.csv',
  'derived/path-samples.csv',
  'terrain/ground.obj',
] as const;

/** The simulation path each of the package's travel paths corresponds to (src/geometry/paths.ts). */
const MODEL_OF: Record<string, string> = {
  'North Travel': 'NB',
  'South Travel': 'SB',
  'East Travel': 'EB0',
  'West Travel': 'WB0',
  'East to North Travel': 'EL',
  'East to South Travel': 'ER',
  'West to South Travel': 'WL',
  'West to North Travel': 'WR',
  'South to West Travel': 'SR',
  'South to East Travel': 'SL',
  'North to West Travel': 'NL',
  'North to East Travel': 'NR',
  'North to Temple Travel': 'TE',
  'Temple to South Travel': 'TL',
  'Temple to North Travel': 'TR',
  'South to Temple Travel': 'TW',
};

/**
 * The role (ROLES of reference-geometry.ts) of each package feature the review measures. The names are the
 * tracer's labels; they reflect the tracing, not verified lane functions.
 */
const ROLE_OF: Record<string, string> = {
  'north rail': 'rail.north',
  'south rail': 'rail.south',
  'centerline sweetwater 2': 'centreline.sweetwater.north',
  'centerline sweetwater 3': 'centreline.sweetwater.south',
  'centerline temple': 'centreline.temple',
  '78 east to north': 'laneLine.EL',
  '78 east to south': 'laneLine.ER',
  '78 west to south': 'laneLine.WL',
  '78 west to north': 'laneLine.WR',
  'sweetwater north to west': 'laneLine.NL',
  'northwest curb': 'curb.us78.northwest',
  'northeast curb 1': 'curb.us78.northeast',
  'stop bar south RR': 'stop.SB.rr',
  'stop bar south 78': 'stop.SB.us78',
  'stop bar north RR': 'stop.NB.rr',
  'stop bar north 78': 'stop.NB.us78',
  'stop bar north to west': 'stop.NL',
  'stop bar 78E': 'stop.EB',
  'stop bar 78W': 'stop.WB',
  'stop bar temple': 'stop.temple',
};

/** Provenance of every layer digitized over imagery in the package. */
const TRACED = (what: string): LayerProvenance => ({
  sources: ['traced-geometry-package'],
  basis: 'estimated',
  condition: 'existing',
  confidence: 'low',
  unit: 'm',
  method: `${what} digitized by the requester over Google Earth aerial imagery (package layer in geometry/Sweetwater-v2.gpkg, coordinates from derived/local-geometry.json). A tracing, not a survey: nothing was measured or checked in the field.`,
  reuse:
    'NOT CLEARED. Derived from Google Earth imagery; whether these coordinates may be redistributed has not been established. Keep private.',
});

/** How the import locates the track bed in the terrain mesh (see step 7). Metres. */
const TRACK_BED = { every: 4, clearOfRoad: 22, halfWidth: 7, step: 0.25, within: 0.25 } as const;

/** Largest distance, metres, allowed between a projected GeoJSON vertex and the package's local vertex. */
const TRANSFORM_TOLERANCE = 0.001;
/** US survey foot, metres. */
const US_SURVEY_FOOT = 1200 / 3937;

interface PackageFeature {
  name: string;
  type: 'LineString' | 'Polygon';
  reversed?: number;
  xy_m: XY[] | XY[][];
}

interface PackageLocal {
  frame: {
    projection: string;
    rotation_degrees: number;
    x_bearing: number;
    y_bearing: number;
    origin_navd88_ft: number;
    units: string;
    threejs_xyz: string[];
  };
  layers: Record<string, PackageFeature[]>;
}

interface GeoJsonFeature {
  properties: { layer: string; name: string };
  geometry: { type: 'LineString' | 'Polygon'; coordinates: number[][] | number[][][] };
}

function fail(message: string): never {
  throw new Error(`import-geometry-package: ${message}`);
}

/**
 * Whether a measured difference is within its limit. Written so that NaN (an unreadable number in the package, which
 * Math.max and Math.abs carry through) is never within it: `NaN > limit` is false and would let the check pass.
 */
export const within = (value: number, limit: number): boolean => value <= limit;

/**
 * Reads the vertices of the package's terrain mesh as a 1 m grid: heights keyed by integer "x,y". A vertex whose
 * coordinates are not whole metres or whose height is not a number stops the import; keying by the parsed number means
 * "3" and "3.0" in the file are the same grid point, as the bilinear lookup expects.
 */
export function terrainGrid(obj: string): { grid: Map<string, number>; lo: number; hi: number } {
  const grid = new Map<string, number>();
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of obj.split('\n')) {
    if (!l.startsWith('v ')) continue;
    const [x, y, z] = l.trim().split(/\s+/).slice(1).map(Number);
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isFinite(z))
      fail(`terrain mesh vertex is not a height on a whole-metre grid: ${l.trim()}`);
    const key = `${x},${y}`;
    if (grid.has(key)) fail(`terrain mesh has two vertices at ${key}`);
    grid.set(key, z);
    lo = Math.min(lo, x, y);
    hi = Math.max(hi, x, y);
  }
  return { grid, lo, hi };
}

function csv(text: string): Record<string, string>[] {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const keys = head.split(',');
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v])));
}

const ring = (f: { type: string }, coords: unknown): XY[] =>
  f.type === 'Polygon' ? (coords as XY[][])[0] : (coords as XY[]);

function main(dir: string, output: string): void {
  const read = (rel: string): Buffer => readFileSync(join(dir, rel));
  const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

  // 1. The package's own checksums.
  const sums = new Map(
    read('SHA256SUMS')
      .toString('utf8')
      .trim()
      .split('\n')
      .map((l) => {
        const m = /^([0-9a-f]{64})\s+\*?(?:\.\/)?(.+)$/.exec(l.trim());
        if (!m) fail(`unreadable SHA256SUMS line: ${l}`);
        return [m[2], m[1]] as const;
      }),
  );
  const files: Record<string, string> = {};
  const content = {} as Record<(typeof INPUTS)[number], Buffer>;
  for (const rel of INPUTS) {
    const b = read(rel);
    if (sums.get(rel) !== sha(b)) fail(`${rel} does not match the package's SHA256SUMS`);
    files[rel] = sha(b);
    content[rel] = b;
  }
  files.SHA256SUMS = sha(read('SHA256SUMS'));

  // 2. Frame and layers.
  const local = JSON.parse(content['derived/local-geometry.json'].toString('utf8')) as PackageLocal;
  const origin = /\+lat_0=(-?[\d.]+) \+lon_0=(-?[\d.]+)/.exec(local.frame.projection);
  if (!origin || !/^\+proj=aeqd .*\+datum=WGS84 \+units=m/.test(local.frame.projection))
    fail(`unexpected projection: ${local.frame.projection}`);
  if (local.frame.units !== 'm') fail(`unexpected units: ${local.frame.units}`);
  const geodetic: GeodeticFrame = {
    projection: local.frame.projection,
    originLonLat: [Number(origin[2]), Number(origin[1])],
    rotationDegrees: local.frame.rotation_degrees,
    originNavd88Ft: local.frame.origin_navd88_ft,
  };
  const frame = {
    units: 'm',
    xBearing: local.frame.x_bearing,
    yBearing: local.frame.y_bearing,
    geodetic,
    note: `Three.js axis order given by the package: (${local.frame.threejs_xyz.join(', ')}).`,
  };

  const withRole = <T extends { name: string }>(f: T): T & { role?: string } =>
    ROLE_OF[f.name] ? { ...f, role: ROLE_OF[f.name] } : f;
  const lines = (layer: string): { name: string; role?: string; xy: XY[] }[] =>
    local.layers[layer].map((f) => {
      if (f.type !== 'LineString') fail(`${layer}/${f.name} is a ${f.type}`);
      return withRole({ name: f.name, xy: f.xy_m as XY[] });
    });
  const lengths = new Map(csv(content['derived/path-lengths.csv'].toString('utf8')).map((r) => [r.path, r]));
  const paths = local.layers.travel_connected.map((f) => {
    const row = lengths.get(f.name) ?? fail(`no path-lengths row for ${f.name}`);
    return {
      name: f.name,
      model: MODEL_OF[f.name] ?? fail(`no simulation path is known for ${f.name}`),
      reversed: f.reversed === 1,
      gridLengthUSft: Number(row.grid_USft),
      xy: f.xy_m as XY[],
    };
  });
  const layers: ReferenceGeometry['layers'] = {
    curbs: { provenance: TRACED('Curb lines'), features: lines('curbs') },
    rails: { provenance: TRACED('The two rails'), features: lines('rails') },
    markings: { provenance: TRACED('Pavement markings'), features: lines('markings') },
    stopBars: {
      provenance: TRACED('Stop-bar polygons'),
      features: local.layers.stop_bars.map((f) => {
        if (f.type !== 'Polygon' || (f.xy_m as XY[][]).length !== 1) fail(`stop bar ${f.name} is not a simple polygon`);
        return withRole({ name: f.name, ring: (f.xy_m as XY[][])[0] });
      }),
    },
    paths: {
      provenance: TRACED('Sixteen directed travel paths (lane centres as the tracer drew them)'),
      features: paths,
    },
  };
  const missing = Object.keys(ROLE_OF).filter(
    (n) =>
      ![
        ...layers.curbs.features,
        ...layers.rails.features,
        ...layers.markings.features,
        ...layers.stopBars.features,
      ].some((f) => f.name === n),
  );
  if (missing.length) fail(`the package has no feature named: ${missing.join(', ')}`);

  // The audit copy (travel_original) is not imported. Check that leaving it out loses nothing but the vertex order:
  // every original vertex is a vertex of the connected path, in the same or the reversed order.
  for (const o of local.layers.travel_original) {
    const c = paths.find((p) => p.name === o.name) ?? fail(`travel_original has ${o.name}, travel_connected does not`);
    const seq = (c.reversed ? [...(o.xy_m as XY[])].reverse() : (o.xy_m as XY[])).map((p) => p.join(','));
    const have = c.xy.map((p) => p.join(','));
    let at = -1;
    for (const v of seq) {
      // An endpoint the package snapped to its join moved by under a metre; every other vertex is kept exactly.
      const i = have.indexOf(v, at + 1);
      if (i >= 0) at = i;
      else if (v !== seq[0] && v !== seq[seq.length - 1]) fail(`${o.name}: an original interior vertex is missing`);
    }
  }

  // 3. The transform: every GeoJSON vertex projects onto its local vertex.
  const geo = JSON.parse(content['derived/sweetwater.geojson'].toString('utf8')) as { features: GeoJsonFeature[] };
  let worst = 0;
  let checked = 0;
  const controlPoints: ControlPoint[] = [];
  for (const f of geo.features) {
    const mine = local.layers[f.properties.layer]?.find((x) => x.name === f.properties.name);
    if (!mine) fail(`GeoJSON feature ${f.properties.layer}/${f.properties.name} is not in the local geometry`);
    const lonLat = ring(f.geometry, f.geometry.coordinates);
    const xy = ring(mine, mine.xy_m);
    if (lonLat.length !== xy.length) fail(`${f.properties.name}: vertex counts differ`);
    lonLat.forEach((ll, i) => {
      const d = distance(geodeticToLocal(ll[0], ll[1], geodetic), xy[i]);
      worst = Math.max(worst, d);
      checked++;
    });
    // Control points for the unit test: both ends of the four through paths and of the two rails.
    const through = f.properties.layer === 'travel_connected' && !f.properties.name.includes(' to ');
    if (through || f.properties.layer === 'rails')
      for (const i of [0, xy.length - 1])
        controlPoints.push({
          layer: f.properties.layer === 'rails' ? 'rails' : 'paths',
          name: f.properties.name,
          vertex: i,
          lonLat: lonLat[i],
          xy: xy[i],
        });
  }
  if (!within(worst, TRANSFORM_TOLERANCE))
    fail(`a GeoJSON vertex projects ${worst.toFixed(4)} m from its local vertex (limit ${TRANSFORM_TOLERANCE} m)`);

  // 4. Joins.
  const joins: ReferenceJoin[] = csv(content['derived/joins.csv'].toString('utf8')).map((r) => ({
    turn: r.turn,
    endpoint: r.endpoint,
    sharedPath: r.shared_path,
    vertex: Number(r.vertex_index_zero_based),
    xy: [Number(r.x_m), Number(r.y_m)],
  }));

  // 5. Units: the local lengths are metres, the grid lengths US survey feet of the same lines.
  for (const p of paths) {
    const row = lengths.get(p.name)!;
    const len = polylineLength(p.xy);
    if (!within(Math.abs(len - Number(row.local_m)), 0.002))
      fail(`${p.name}: length ${len} m, package says ${row.local_m}`);
    const ratio = len / (p.gridLengthUSft * US_SURVEY_FOOT);
    if (!within(Math.abs(ratio - 1), 5e-4)) fail(`${p.name}: local metres / grid feet ratio ${ratio}`);
  }

  // 6. Terrain: coverage of the mesh and heights along every path.
  const { grid, lo, hi } = terrainGrid(content['terrain/ground.obj'].toString('utf8'));
  const side = hi - lo + 1;
  if (grid.size !== side * side || lo !== -hi) fail(`terrain mesh is not a square 1 m grid about the origin`);
  const coverage = { xMin: lo, xMax: hi, yMin: lo, yMax: hi };
  const terrainStub = { coverage, pathHeightStep: 1, pathHeights: {}, trackBed: { rule: '', samples: [] } };
  const height = (p: XY): number | null => {
    if (!insideTerrain(p, terrainStub)) return null;
    const i = Math.min(hi - 1, Math.floor(p[0]));
    const j = Math.min(hi - 1, Math.floor(p[1]));
    let h = 0;
    for (const a of [0, 1])
      for (const b of [0, 1])
        h += grid.get(`${i + a},${j + b}`)! * (1 - Math.abs(p[0] - i - a)) * (1 - Math.abs(p[1] - j - b));
    return Math.round(h * 1e4) / 1e4;
  };
  // The package's own samples, as a check on this reading of the mesh.
  let sampleWorst = 0;
  const outside = new Map<string, number>();
  for (const r of csv(content['derived/path-samples.csv'].toString('utf8'))) {
    const h = height([Number(r.x_m), Number(r.y_m)]);
    const theirs = r.height_m_above_origin === '' ? null : Number(r.height_m_above_origin);
    if ((h === null) !== (theirs === null)) fail(`${r.path} at ${r.station_m} m: coverage differs from the package`);
    if (h === null) outside.set(r.path, (outside.get(r.path) ?? 0) + 1);
    else sampleWorst = Math.max(sampleWorst, Math.abs(h - theirs!));
  }
  if (!within(sampleWorst, 2e-4)) fail(`heights differ from the package's path samples by up to ${sampleWorst} m`);
  for (const p of paths)
    if ((outside.get(p.name) ?? 0) !== Number(lengths.get(p.name)!.samples_outside_terrain))
      fail(`${p.name}: samples outside the terrain differ from path-lengths.csv`);
  const pathHeights: Record<string, (number | null)[]> = {};
  for (const p of paths) {
    const n = Math.floor(polylineLength(p.xy));
    pathHeights[p.name] = Array.from({ length: n + 1 }, (_, k) => height(pointAt(p.xy, k).xy));
  }

  // 7. The track bed in the terrain against the rails of the tracing. Away from the road the lidar ground surface shows the
  // top of the ballast as a flat ridge; its centre, across the track, is compared with the centreline of the two
  // rails. This is the only feature both sources show sharply enough to tell how well they register.
  const railY = (name: string, x: number): number => {
    const xy = layers.rails.features.find((r) => r.name === name)!.xy;
    for (let i = 1; i < xy.length; i++) {
      const [a, b] = xy[i - 1][0] <= xy[i][0] ? [xy[i - 1], xy[i]] : [xy[i], xy[i - 1]];
      if (a[0] === b[0]) continue; // No unique y here. Use an adjoining segment.
      if (x >= a[0] && x <= b[0]) return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
    return fail(`${name} does not span x = ${x}`);
  };
  const crossingX = referenceCrossing({ layers, alignment: { type: 'crossing' } } as ReferenceGeometry)[0];
  const trackBed: number[][] = [];
  for (let x = lo + 3; x <= hi - 3; x += TRACK_BED.every) {
    if (Math.abs(x - crossingX) < TRACK_BED.clearOfRoad) continue;
    const centre = (railY('north rail', x) + railY('south rail', x)) / 2;
    const ys: number[] = [];
    for (let y = centre - TRACK_BED.halfWidth; y <= centre + TRACK_BED.halfWidth + 1e-9; y += TRACK_BED.step)
      ys.push(y);
    const hs = ys.map((y) => height([x, y]) ?? -Infinity);
    const top = Math.max(...hs);
    let from = hs.indexOf(top);
    let to = from;
    while (from > 0 && hs[from - 1] >= top - TRACK_BED.within) from--;
    while (to < hs.length - 1 && hs[to + 1] >= top - TRACK_BED.within) to++;
    trackBed.push([
      x,
      Math.round(((ys[from] + ys[to]) / 2 - centre) * 100) / 100,
      Math.round((ys[to] - ys[from]) * 100) / 100,
    ]);
  }

  const dataset = {
    schema: REFERENCE_SCHEMA,
    id: 'sweetwater-traced-geometry',
    version: DATASET_VERSION,
    title: 'Private tracing of 14 December 2026 (not cleared for redistribution)',
    description:
      'Reference geometry of the Sweetwater Road / Temple Street / railroad crossing 726570V / US 78 intersection: sixteen directed travel paths, curbs, the two rails, pavement markings and stop bars, digitized by the requester over Google Earth aerial imagery and handed over as the Sweetwater geometry package of 14 December 2026, with ground heights along the paths from the USGS lidar the package gridded. It is a tracing, not a survey: nothing in it has been measured or checked in the field, positions carry the unknown error of the imagery and of the tracing, and feature names reflect the tracing, not verified lane functions. PRIVATE: the traced layers are derived from Google Earth imagery and their redistribution is not cleared; do not commit, publish or deploy this file, a review of it, or images of it. The simulation engine does not read it. Generated by scripts/geometry/import-geometry-package.ts; do not edit by hand.',
    package: {
      name: 'Sweetwater-Geometry',
      date: '2026-12-14',
      note: 'SHA-256 of each package file this import read.',
      files,
    },
    checks: {
      note: 'Recorded by the import when it wrote this file.',
      geojsonVerticesProjected: checked,
      largestProjectionErrorM: Number(worst.toExponential(2)),
      largestHeightDifferenceFromPackageSamplesM: Number(sampleWorst.toExponential(2)),
      notImported:
        'The travel_original layer (the audit copy in traced vertex order); every interior vertex of it is a vertex of the imported path.',
    },
    frame,
    alignment: { type: 'crossing' as const },
    layers,
    joins,
    controlPoints,
    terrain: {
      provenance: {
        sources: ['usgs-lidar-ga-central-2018', 'traced-geometry-package'],
        basis: 'derived',
        condition: 'existing',
        confidence: 'low',
        unit: 'm',
        method:
          'Ground heights from the package terrain mesh: a 1 m grid interpolated from class 2 (ground) returns of USGS airborne lidar flown in January 2020 according to its GPS times. Heights along each path are bilinear in that grid, in metres above the frame origin elevation; null where the path leaves the mesh. They approximate the 2020 ground surface; they are not rail heights, current pavement elevations or surveyed grades.',
        reuse:
          "The lidar is a public USGS product. The heights here are sampled along the traced paths and the track bed is located against the traced rails, so this block carries the tracing's restriction: keep private.",
      } satisfies LayerProvenance,
      coverage,
      pathHeightStep: 1,
      pathHeights,
      trackBed: {
        rule: `Across the track at every ${TRACK_BED.every} m of dataset X, leaving out ${TRACK_BED.clearOfRoad} m either side of the Sweetwater crossing: the stretch of the terrain mesh, within ${TRACK_BED.halfWidth} m of the centreline of the two rails, that holds the highest point and stays within ${TRACK_BED.within} m of it. Each sample is [dataset X, centre of that stretch minus the centreline of the rails in dataset Y, width of the stretch], metres.`,
        samples: trackBed,
      },
    },
  };

  // The dataset carries a few fields beside those ReferenceGeometry declares; the assignment checks the declared ones.
  const typed: ReferenceGeometry = dataset;
  const problems = networkProblems(typed);
  if (problems.length) fail(`topology:\n  ${problems.join('\n  ')}`);

  // One point or one list of heights per line; everything else indented.
  const text = JSON.stringify(dataset, null, 1).replace(
    /\[\n\s+(-?[\d.e+-]+|null)(,\n\s+(-?[\d.e+-]+|null))*\n\s+\]/g,
    (m) => m.replace(/\s+/g, '').replace(/,/g, ', '),
  );
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, text + '\n');
  console.log(
    `Wrote ${output}: ${paths.length} paths, ${joins.length} joins, ${checked} vertices projected within ${worst.toExponential(1)} m.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) fail('give the path of the unpacked Sweetwater-Geometry directory, and optionally the output file');
  main(resolve(dir), resolve(process.argv[3] ?? DEFAULT_OUTPUT));
}
