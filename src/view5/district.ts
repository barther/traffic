// Renderer-only additions. No site measurements or simulated controls are changed.
import * as T from 'three4';
import type { Actors } from '../site/actors/actors.ts';
import type { Ground } from '../site/actors/ground.ts';
import type { Placement } from '../site/actors/placements.ts';
import type { SiteScene } from '../site/scene.ts';
import { woodland as vegetation, materials as piedmont } from './piedmont.ts';
import { aprons, forecourtFinish, lotMap, masonry } from './forecourts.ts';
import { Fixtures } from './fixtures.ts';
import { storefronts } from './storefronts.ts';
import { roadside } from './roadside.ts';
export { daylight } from './daylight.ts';

export function materials(actors: Actors, wear: T.Texture) {
  const finish = piedmont(actors, wear);
  const mask = lotMap();
  return (m: T.MeshStandardMaterial, layer: string) => {
    if (layer === 'buildings') return masonry(m);
    finish(m, layer);
    if (layer === 'ortho') forecourtFinish(m, mask);
  };
}

export function woodland(actors: Actors, site: SiteScene, group: T.Group, r: () => number) {
  return vegetation(actors, site, group, r, aprons);
}

export function streets(g: Ground, placements: Placement[]) {
  const buildings = new T.Group();
  const kit = new Fixtures();
  storefronts(g, buildings, kit);
  const utilities = roadside(g, placements, kit);
  kit.mount(buildings);
  return { buildings, ...utilities };
}
