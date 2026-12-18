import timing from '../../data/timing/path-a.json' with { type: 'json' };
import overlay from '../../data/geometry/path-a.json' with { type: 'json' };
import type { Sim, SimGeometry } from './types.ts';

export const pathA = (sim: Sim) => sim.S.stage === 4 && sim.B.has('KI-84');
export const dual = (sim: Sim) => sim.S.stage === 4 && sim.B.has('KI-85');
export const leftFile = (turn?: string) => turn === 'SL' || turn === 'TW';

export function proposedGeometry(site: SimGeometry): SimGeometry {
  const ground = site.ground!;
  return {
    ...site,
    wlLoop: [site.wlLoop[0] - overlay.westLeftSetback, site.wlLoop[1] - overlay.westLeftSetback],
    ground: {
      ...ground,
      data: overlay.id + '@' + overlay.version,
      lines: { ...ground.lines, ...overlay.lines, 'TR@4': overlay.lines.TR },
    },
    templeRight: { open: overlay.templeOpen, full: overlay.templeFull, shift: [0, 0] },
  };
}

// The SB lanes share approach stationing and occupancy rules through the
// crossing. Use the union of their rail limits for train protection.
export function selectLayout(
  sim: Sim,
  site: SimGeometry,
  proposed: SimGeometry,
  original: Sim['K'],
  tr: Sim['SWITCH']['TR'],
  wl: number,
) {
  const active = pathA(sim);
  sim.G = active ? proposed : site;
  const { SB, SBL, NB } = overlay.rails;
  const margin = (original.trkS - original.trkN - 1.435) / 2;
  sim.TURN.WL!.stop = wl - (active ? overlay.westLeftSetback : 0);
  const overrides = {
    xWB: original.xWB - overlay.westLeftSetback,
    tStop: original.tStop - overlay.templeSetback,
    trkN: Math.min(SB[0], SBL[0]) - margin,
    trkS: Math.max(SB[1], SBL[1]) + margin,
    nbTrkA: NB[0] - margin,
    nbTrkB: NB[1] + margin,
  };
  for (const key of Object.keys(overrides) as (keyof typeof overrides)[])
    sim.K[key] = active ? overrides[key] : original[key];
  if (tr) sim.SWITCH.TR = active ? { from: 'TL', at: overlay.templeOpen, full: overlay.templeFull } : { ...tr };
}
export const bay = overlay;
export function pathATiming(profile: string, revised = false) {
  const [mainMax, entryMax, nlMax, templeMax, leftMax] = (revised ? timing.revised : timing)[
    profile === '2023AM' ? '2023AM' : '2023PM'
  ];
  return {
    mainMax,
    entryMax,
    nlMax,
    templeMax,
    leftMax,
    split: false,
    noSBL: false,
    noSL: false,
    noTW: false,
    twHold: true,
    nlProt: true,
  };
}
export function applyPathATiming(sim: Sim, original: Sim['K']) {
  const keys = pathATiming(sim.S.profile, sim.B.has('KI-86'));
  if (dual(sim)) Object.assign(sim.K, keys);
  else for (const key of Object.keys(keys) as (keyof typeof keys)[]) Object.assign(sim.K, { [key]: original[key] });
}
