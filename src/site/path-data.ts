import movements from '../../data/site/movements.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import { buildPaths, type MovementsSpec, type SitePaths, type TrackSpec } from './paths.ts';
import type { Roadway } from './roadway.ts';
/** The site's one track, as the paths and the trains use it. */
export function siteTrack(): TrackSpec {
  const t = railroad.tracks[0];
  return { name: t.name, centreline: t.centreline, gauge: t.gauge };
}

// The live actors and stage paint share the same immutable roadway.
const byRoadway = new WeakMap<Roadway, SitePaths>();

/** The sixteen paths on a roadway (already registered to the site frame): the lines the engine's geometry is of. */
export function sitePaths(roadway: Roadway): SitePaths {
  let paths = byRoadway.get(roadway);
  if (!paths) {
    paths = buildPaths(roadway, movements as unknown as MovementsSpec, siteTrack());
    byRoadway.set(roadway, paths);
  }
  return paths;
}
