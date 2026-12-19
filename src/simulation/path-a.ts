import stagger from '../../data/geometry/temple-stagger.json' with { type: 'json' };
import timing from '../../data/timing/path-a.json' with { type: 'json' };
import overlay from '../../data/geometry/path-a.json' with { type: 'json' };
import type { Sim, SimGeometry } from './types.ts';

// KI-88 keeps the large-vehicle yielding fixes but returns to the limited
// US 78 footprint and its original recovery caps. KI-90 pairs those
// Temple bars with the KI-87 highway geometry and recovery caps again.
export const widenedUS78 = (behavior: Sim['B']) =>
  behavior.has('KI-87') && (!behavior.has('KI-88') || behavior.has('KI-90'));
export const pathA = (sim: Sim) => sim.S.stage === 4 && sim.B.has('KI-84');
export const dual = (sim: Sim) => sim.S.stage === 4 && sim.B.has('KI-85');
export const leftFile = (turn?: string) => turn === 'SL' || turn === 'TW';

export function proposedGeometry(site: SimGeometry): SimGeometry {
  const ground = site.ground!;
  return {
    ...site,
    wlLoop: [site.wlLoop[0] - overlay.westLeftSetback.value, site.wlLoop[1] - overlay.westLeftSetback.value],
    ground: {
      ...ground,
      data: overlay.id + '@' + overlay.version,
      lines: { ...ground.lines, ...overlay.lines, 'TR@4': overlay.lines.TR },
    },
    templeRight: { open: overlay.templeOpen.value, full: overlay.templeFull.value, shift: [0, 0] },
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
  sim.TURN.WL!.stop = wl - (active ? overlay.westLeftSetback.value : 0);
  const refined = sim.B.has('KI-88');
  if (active && refined) sim.K.trStop = original.tStop - stagger.right.value;
  else delete sim.K.trStop;
  const overrides = {
    xWB: original.xWB - overlay.westLeftSetback.value,
    tStop: original.tStop - (refined ? stagger.left.value : overlay.templeSetback.value),
    trkN: Math.min(SB.value[0], SBL.value[0]) - margin,
    trkS: Math.max(SB.value[1], SBL.value[1]) + margin,
    nbTrkA: NB.value[0] - margin,
    nbTrkB: NB.value[1] + margin,
  };
  for (const key of Object.keys(overrides) as (keyof typeof overrides)[])
    sim.K[key] = active ? overrides[key] : original[key];
  if (tr)
    sim.SWITCH.TR = active ? { from: 'TL', at: overlay.templeOpen.value, full: overlay.templeFull.value } : { ...tr };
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
// Snapshot only the keys Path A owns. A plan can change between visits,
// and a Stage 4 restart must not replace the snapshot with its own plan.
export function pathATimingController(sim: Sim) {
  let saved: Partial<Sim['K']> | undefined;
  return () => {
    if (dual(sim)) {
      const plan = pathATiming(sim.S.profile, sim.B.has('KI-86'));
      const keys = Object.keys(plan) as (keyof typeof plan)[];
      saved ??= Object.fromEntries(keys.map((key) => [key, sim.K[key]]));
      Object.assign(sim.K, plan);
    } else if (saved) {
      Object.assign(sim.K, saved);
      saved = undefined;
    }
  };
}
