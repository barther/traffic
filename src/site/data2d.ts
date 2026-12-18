import buildings from '../../data/site/buildings.json' with { type: 'json' };
import frame from '../../data/site/frame.json' with { type: 'json' };
import railroad from '../../data/site/railroad.json' with { type: 'json' };
import roadway from '../../data/site/roadway.json' with { type: 'json' };
import { buildRoadway, type Registration, type RoadwaySpec } from './roadway.ts';
import equipment from '../../data/site/equipment.json' with { type: 'json' };
import pavement from '../../data/site/pavement.json' with { type: 'json' };
import { placementsFor, type EquipmentFile } from './actors/placements.ts';
import { Track } from './line.ts';
import { templeLane } from './temple-lane.ts';
/** The registration of a source to the site frame (data/site/frame.json); none for a source that needs none. */
export function registrationOf(source: string | undefined): Registration {
  const r = (frame.registrations as Record<string, Registration | undefined>)[source ?? ''];
  return r ? { dx: r.dx, dy: r.dy } : { dx: 0, dy: 0 };
}

export function registeredRoadway() {
  const spec = roadway as unknown as RoadwaySpec;
  return buildRoadway(spec, registrationOf(spec.digitizedOn));
}

export function loadSite2D() {
  const road = registeredRoadway();
  const tracks = railroad.tracks.map((t) => new Track(t.centreline, road.alignments.sweetwater.points));
  const file = equipment as unknown as EquipmentFile;
  const { placements } = placementsFor(road, tracks[0], file, registrationOf(equipment.digitizedOn));
  return {
    roadway: road,
    frame,
    tracks,
    buildings: buildings.buildings,
    pavement,
    placements,
    proposedLane: templeLane(road),
  };
}
export type Site2D = ReturnType<typeof loadSite2D>;
