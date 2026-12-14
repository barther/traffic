/**
 * Builds data/reference/traced-geometry.json from the requester's geometry handoff package.
 *
 *   node scripts/geometry/import-traced-geometry.ts <path to the unpacked Sweetwater-Geometry directory>
 *
 * The package itself is not in the repository: it holds imagery, agency material and other files whose reuse rights
 * have not been cleared. This script copies out of it only the traced vector geometry and what is needed to check
 * it, and records the SHA-256 of every package file it read, so the dataset can be traced back to the package.
 *
 * It refuses to write the dataset unless
 *   - every file it reads matches the package's own SHA256SUMS,
 *   - every vertex of the package's WGS84 GeoJSON lands on the same vertex of its local-frame JSON through
 *     src/geometry/traced.ts (so the frame the repository implements is the frame the package used),
 *   - the package's joins table and path lengths agree with the geometry,
 *   - the heights it samples from the terrain mesh reproduce the package's own path samples, and
 *   - the network passes topologyProblems().
 *
 * Nothing here runs the simulation, and the simulation does not read the dataset.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  distance,
  geodeticToLocal,
  insideTerrain,
  pointAt,
  polylineLength,
  topologyProblems,
  tracedCrossing,
  type TracedControlPoint,
  type TracedFrame,
  type TracedGeometry,
  type TracedJoin,
  type XY,
} from '../../src/geometry/traced.ts';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const DATASET = join(ROOT, 'data/reference/traced-geometry.json');

/** Version of the dataset file. Increase it whenever a new package, or a change to this import, changes the file. */
const DATASET_VERSION = '1.0.0';

/** Package files this import reads, relative to the package directory. */
const INPUTS = [
  'derived/local-geometry.json',
  'derived/sweetwater.geojson',
  'derived/joins.csv',
  'derived/path-lengths.csv',
  'derived/path-samples.csv',
  'terrain/ground.obj',
] as const;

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
  throw new Error(`import-traced-geometry: ${message}`);
}

function csv(text: string): Record<string, string>[] {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const keys = head.split(',');
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [keys[i], v])));
}

const ring = (f: { type: string }, coords: unknown): XY[] =>
  f.type === 'Polygon' ? (coords as XY[][])[0] : (coords as XY[]);

function main(dir: string): void {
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
  const frame: TracedFrame = {
    projection: local.frame.projection,
    originLonLat: [Number(origin[2]), Number(origin[1])],
    rotationDegrees: local.frame.rotation_degrees,
    xBearing: local.frame.x_bearing,
    yBearing: local.frame.y_bearing,
    originNavd88Ft: local.frame.origin_navd88_ft,
    units: local.frame.units,
    threejsXyz: local.frame.threejs_xyz,
  };
  if (frame.units !== 'm') fail(`unexpected units: ${frame.units}`);

  const lines = (layer: string): { name: string; xy: XY[] }[] =>
    local.layers[layer].map((f) => {
      if (f.type !== 'LineString') fail(`${layer}/${f.name} is a ${f.type}`);
      return { name: f.name, xy: f.xy_m as XY[] };
    });
  const lengths = new Map(csv(content['derived/path-lengths.csv'].toString('utf8')).map((r) => [r.path, r]));
  const paths = local.layers.travel_connected.map((f) => {
    const row = lengths.get(f.name) ?? fail(`no path-lengths row for ${f.name}`);
    return {
      name: f.name,
      reversed: f.reversed === 1,
      gridLengthUSft: Number(row.grid_USft),
      xy: f.xy_m as XY[],
    };
  });
  const layers: TracedGeometry['layers'] = {
    curbs: lines('curbs'),
    rails: lines('rails'),
    markings: lines('markings'),
    stopBars: local.layers.stop_bars.map((f) => {
      if (f.type !== 'Polygon' || (f.xy_m as XY[][]).length !== 1) fail(`stop bar ${f.name} is not a simple polygon`);
      return { name: f.name, ring: (f.xy_m as XY[][])[0] };
    }),
    paths,
  };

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
  const controlPoints: TracedControlPoint[] = [];
  for (const f of geo.features) {
    const mine = local.layers[f.properties.layer]?.find((x) => x.name === f.properties.name);
    if (!mine) fail(`GeoJSON feature ${f.properties.layer}/${f.properties.name} is not in the local geometry`);
    const lonLat = ring(f.geometry, f.geometry.coordinates);
    const xy = ring(mine, mine.xy_m);
    if (lonLat.length !== xy.length) fail(`${f.properties.name}: vertex counts differ`);
    lonLat.forEach((ll, i) => {
      const d = distance(geodeticToLocal(ll[0], ll[1], frame), xy[i]);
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
  if (worst > TRANSFORM_TOLERANCE)
    fail(`a GeoJSON vertex projects ${worst.toFixed(4)} m from its local vertex (limit ${TRANSFORM_TOLERANCE} m)`);

  // 4. Joins.
  const joins: TracedJoin[] = csv(content['derived/joins.csv'].toString('utf8')).map((r) => ({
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
    if (Math.abs(len - Number(row.local_m)) > 0.002) fail(`${p.name}: length ${len} m, package says ${row.local_m}`);
    const ratio = len / (p.gridLengthUSft * US_SURVEY_FOOT);
    if (Math.abs(ratio - 1) > 5e-4) fail(`${p.name}: local metres / grid feet ratio ${ratio}`);
  }

  // 6. Terrain: coverage of the mesh and heights along every path.
  const grid = new Map<string, number>();
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of content['terrain/ground.obj'].toString('utf8').split('\n')) {
    if (!l.startsWith('v ')) continue;
    const [, x, y, z] = l.split(/\s+/);
    grid.set(`${x},${y}`, Number(z));
    lo = Math.min(lo, Number(x), Number(y));
    hi = Math.max(hi, Number(x), Number(y));
  }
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
  if (sampleWorst > 2e-4) fail(`heights differ from the package's path samples by up to ${sampleWorst} m`);
  for (const p of paths)
    if ((outside.get(p.name) ?? 0) !== Number(lengths.get(p.name)!.samples_outside_terrain))
      fail(`${p.name}: samples outside the terrain differ from path-lengths.csv`);
  const pathHeights: Record<string, (number | null)[]> = {};
  for (const p of paths) {
    const n = Math.floor(polylineLength(p.xy));
    pathHeights[p.name] = Array.from({ length: n + 1 }, (_, k) => height(pointAt(p.xy, k).xy));
  }

  // 7. The track bed in the terrain against the traced rails. Away from the road the lidar ground surface shows the
  // top of the ballast as a flat ridge; its centre, across the track, is compared with the centreline of the two
  // traced rails. This is the only feature both sources show sharply enough to tell how well they register.
  const railY = (name: string, x: number): number => {
    const xy = layers.rails.find((r) => r.name === name)!.xy;
    for (let i = 1; i < xy.length; i++) {
      const [a, b] = xy[i - 1][0] <= xy[i][0] ? [xy[i - 1], xy[i]] : [xy[i], xy[i - 1]];
      if (x >= a[0] && x <= b[0]) return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
    }
    return fail(`${name} does not span x = ${x}`);
  };
  const crossingX = tracedCrossing({ layers } as TracedGeometry)[0];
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
    id: 'sweetwater-traced-geometry',
    version: DATASET_VERSION,
    description:
      'Optional reference geometry of the Sweetwater Road / Temple Street / railroad crossing 726570V / US 78 intersection: sixteen directed travel paths, curbs, the two rails, pavement markings and stop bars, digitized by the requester over aerial imagery and handed over as the Sweetwater geometry package of 14 December 2026. It is a tracing, not a survey: nothing in it has been measured or checked in the field, positions carry the unknown error of the imagery and of the tracing, and feature names reflect the tracing, not verified lane functions. The simulation engine does not read this file; it is drawn as an overlay on request and compared with the model geometry (docs/engineering/traced-geometry.md). Generated by scripts/geometry/import-traced-geometry.ts; do not edit by hand.',
    sources: ['traced-geometry-package', 'usgs-lidar-ga-central-2018'],
    unit: 'm',
    condition: 'existing',
    basis: 'estimated',
    confidence: 'low',
    package: {
      name: 'Sweetwater-Geometry',
      date: '2026-12-14',
      note: 'SHA-256 of each package file this import read. The package is kept outside the repository.',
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
    layers,
    joins,
    controlPoints,
    terrain: {
      description:
        'Ground heights from the package terrain mesh: a 1 m grid interpolated from class 2 (ground) returns of USGS airborne lidar flown in January 2020 according to its GPS times. Heights along each path are bilinear in that grid, in metres above the frame origin elevation; null where the path leaves the mesh. They approximate the 2020 ground surface; they are not rail heights, current pavement elevations or surveyed grades.',
      sources: ['usgs-lidar-ga-central-2018'],
      unit: 'm',
      condition: 'existing',
      basis: 'derived',
      confidence: 'low',
      coverage,
      pathHeightStep: 1,
      pathHeights,
      trackBed: {
        rule: `Across the track at every ${TRACK_BED.every} m of traced X, leaving out ${TRACK_BED.clearOfRoad} m either side of the Sweetwater crossing: the stretch of the terrain mesh, within ${TRACK_BED.halfWidth} m of the centreline of the two traced rails, that holds the highest point and stays within ${TRACK_BED.within} m of it. Each sample is [traced X, centre of that stretch minus the centreline of the traced rails in traced Y, width of the stretch], metres.`,
        samples: trackBed,
      },
    },
  };

  // The dataset carries provenance beside the fields TracedGeometry declares; the cast checks the declared ones.
  const typed: TracedGeometry = dataset;
  const problems = topologyProblems(typed);
  if (problems.length) fail(`topology:\n  ${problems.join('\n  ')}`);

  // One point or one list of heights per line; everything else indented.
  const text = JSON.stringify(dataset, null, 1).replace(
    /\[\n\s+(-?[\d.e+-]+|null)(,\n\s+(-?[\d.e+-]+|null))*\n\s+\]/g,
    (m) => m.replace(/\s+/g, '').replace(/,/g, ', '),
  );
  writeFileSync(DATASET, text + '\n');
  console.log(
    `Wrote ${DATASET}: ${paths.length} paths, ${joins.length} joins, ${checked} vertices projected within ${worst.toExponential(1)} m.`,
  );
}

const dir = process.argv[2];
if (!dir) fail('give the path of the unpacked Sweetwater-Geometry directory');
main(resolve(dir));
