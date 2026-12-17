// The data of the reconstructed site, and how the page loads it.
//
// Everything is in the site frame (x east, y north, metres; heights in metres NAVD88) and comes from data/site/ and
// public/site/, which scripts/site/ builds from public sources (data/site/sources.json): the ground from USGS lidar,
// the orthoimage from USDA NAIP, buildings and trees from the lidar's classified returns, the track from the lidar's
// track bed. The roadway geometry (data/site/roadway.json) is the reconstruction's own: digitized from those sources
// and agency drawings, each feature recording what it rests on.
import buildings from '../../data/site/buildings.json' with { type: 'json' };
import frame from '../../data/site/frame.json' with { type: 'json' };
import ortho from '../../data/site/ortho.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import roadway from '../../data/site/roadway.json' with { type: 'json' };
import sources from '../../data/site/sources.json' with { type: 'json' };
import terrain from '../../data/site/terrain.json' with { type: 'json' };
import vegetation from '../../data/site/vegetation.json' with { type: 'json' };
import { buildRoadway, type Registration, type Roadway, type RoadwaySpec } from './roadway.ts';
import { decodeTerrain, type TerrainGrid } from './terrain.ts';

/** A line, as points [x, y]. */
export type Polyline = number[][];
/** A polygon as rings: the first is the outline, the rest are holes. Rings are not closed. */
export type Polygon = Polyline[];

export interface SiteData {
  /** Id and version of the data, for the page and the tests. */
  label: string;
  /** One line crediting every source drawn. */
  credits: string;
  terrain: TerrainGrid;
  /** A finer grid over the core of the site, when there is one. */
  terrainFine: TerrainGrid | null;
  ortho: HTMLImageElement;
  orthoExtent: { x0: number; y0: number; x1: number; y1: number };
  roadway: Roadway;
  tracks: { name: string; centreline: Polyline }[];
  buildings: { footprint: Polyline; groundZ: number; height: number; eaveHeight?: number }[];
  trees: { x: number; y: number; radius: number; height: number }[];
}

interface GridMeta {
  file: string;
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  z0: number;
  encoding: string;
  rowOrder: string;
}

async function grid(meta: GridMeta): Promise<TerrainGrid> {
  if (meta.encoding !== 'int16-cm-le') throw new Error(`Unknown terrain encoding '${meta.encoding}'`);
  if (meta.rowOrder !== 'south-first' && meta.rowOrder !== 'north-first')
    throw new Error(`Unknown terrain row order '${meta.rowOrder}'`);
  const response = await fetch(`/site/${meta.file}`);
  if (!response.ok) throw new Error(`/site/${meta.file} answered ${response.status}`);
  return decodeTerrain(await response.arrayBuffer(), { ...meta, rowOrder: meta.rowOrder });
}

function image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`${url} did not load`));
    img.src = url;
  });
}

/** The registration of a source to the site frame (data/site/frame.json); none for a source that needs none. */
export function registrationOf(source: string | undefined): Registration {
  const r = (frame.registrations as Record<string, Registration | undefined>)[source ?? ''];
  return r ? { dx: r.dx, dy: r.dy } : { dx: 0, dy: 0 };
}

/** The key of the orthoimage's registration: the NAIP image of its year. */
export const ORTHO_SOURCE = `usda-naip-${String(ortho.acquired).slice(0, 4)}`;

/** Loads the site: the JSON is part of this chunk; the grids and the orthoimage are fetched from the site itself. */
export async function loadSiteData(): Promise<SiteData> {
  const grids = terrain.grids as { site: GridMeta; core?: GridMeta };
  const [site, core, img] = await Promise.all([
    grid(grids.site),
    grids.core ? grid(grids.core) : Promise.resolve(null),
    image(`/site/${ortho.file}`),
  ]);
  const spec = roadway as unknown as RoadwaySpec;
  const shift = registrationOf(ORTHO_SOURCE);
  return {
    label: `${terrain.frame} / ${roadway.id}@${roadway.version}`,
    credits: sources.credits,
    terrain: site,
    terrainFine: core,
    ortho: img,
    orthoExtent: {
      x0: ortho.extent.x0 + shift.dx,
      y0: ortho.extent.y0 + shift.dy,
      x1: ortho.extent.x1 + shift.dx,
      y1: ortho.extent.y1 + shift.dy,
    },
    roadway: buildRoadway(spec, registrationOf(spec.digitizedOn)),
    tracks: railroad.tracks,
    buildings: buildings.buildings,
    trees: vegetation.trees,
  };
}
