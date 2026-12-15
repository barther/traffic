// Which converted model (public/models, docs/engineering/model-assets.md) draws which simulated vehicle or rail unit,
// and how it is made to fit. Pure tables and arithmetic: no rendering, no loading.
//
// The models are generic visual proxies. The simulation's dimensions stay authoritative: a road vehicle's model is
// deformed, once, so that it is as long and as wide as the simulated vehicle (fit.ts says how; fleetTable() says what
// each model takes). Until 3.0.1 a model was scaled evenly to the simulated length and its width was whatever its
// proportions gave: the tractor and trailer was drawn 1.06 m wider than the 2.6 m the engine gives it, the van
// standing for a single-unit truck 1.25 m wider (KI-45). A rail unit's model is stretched along the track only, to
// the unit's length over couplers.
import vehicleTypes from '../../../data/traffic/vehicle-types.json' with { type: 'json' };
import type { VehicleTypeName } from '../../simulation/types.ts';
import { fitModel, type Fit, type FitSpec, type ModelBox } from './fit.ts';

/** The parts of public/models/manifest.json used here. */
export interface ManifestModel {
  file: string;
  category: string;
  model: string;
  lod: string;
  triangles: number;
  textures: { image: number; mean: number[] | null }[];
  bbox: { min: number[]; max: number[] };
  size: { length: number; width: number; height: number };
  longAxis: string;
  front: { direction: string | null };
  lowestY: number;
}
export interface Manifest {
  models: ManifestModel[];
}

export type Lod = 'lod1' | 'lod2';

/** How a model's paint may vary between instances. */
export type TintMode =
  /** The body has its own paint material: each instance takes a colour of the palette in its place. */
  | 'paint'
  /** One texture covers the whole model: an instance can only be made a little lighter or darker as a whole. */
  | 'shade'
  /** Drawn as modelled (a school bus is yellow). */
  | 'none';

export interface FleetModel {
  /** `model` of the manifest. */
  model: string;
  /** What the model depicts, for the table. */
  label: string;
  /** Share of the vehicles of its type that take this model. */
  share: number;
  tint: TintMode;
  /** Palette the paint is taken from (tint 'paint'). */
  palette?: readonly PaintColour[];
  /**
   * What the fit needs to know about the model, in metres of the model, measured on its light file
   * (tests/unit/site-fleet-fit.test.ts checks each figure against the file). Left out: scaled evenly along its length
   * and across its overall width.
   */
  fit?: FitSpec;
  /** Positions along an articulated model (as FitSpec.kingpin: metres of the model, forward of its middle). */
  articulated?: {
    /** Rear end of the towing unit and front end of the trailer (they overlap over the fifth wheel). */
    tractorRear: number;
    trailerFront: number;
    /** The steered axle, the middle of the towing unit's driven axles, the middle of the trailer's axles. */
    frontAxle: number;
    rearAxles: number;
    trailerAxles: number;
  };
  /** Said in the table when the model is not really a vehicle of the simulated type. */
  mismatch?: string;
}

export interface PaintColour {
  name: string;
  /** sRGB hex. */
  hex: string;
  weight: number;
}

/** Car paint: mostly white, black, grey and silver, as on the road, with a few muted colours. */
export const CAR_PAINT: readonly PaintColour[] = [
  { name: 'white', hex: '#e4e5e2', weight: 24 },
  { name: 'black', hex: '#1b1c1e', weight: 17 },
  { name: 'grey', hex: '#6d7074', weight: 16 },
  { name: 'silver', hex: '#b4b7ba', weight: 14 },
  { name: 'dark grey', hex: '#3c3f43', weight: 8 },
  { name: 'blue', hex: '#2f4a6b', weight: 7 },
  { name: 'red', hex: '#7c2a26', weight: 6 },
  { name: 'beige', hex: '#b3a78f', weight: 3 },
  { name: 'green', hex: '#3d4f41', weight: 3 },
  { name: 'brown', hex: '#5a4636', weight: 2 },
];
const VAN_PAINT: readonly PaintColour[] = [
  { name: 'white', hex: '#e6e6e3', weight: 70 },
  { name: 'silver', hex: '#b4b7ba', weight: 15 },
  { name: 'blue', hex: '#2f4a6b', weight: 8 },
  { name: 'dark grey', hex: '#3c3f43', weight: 7 },
];
const BUS_PAINT: readonly PaintColour[] = [
  { name: 'white', hex: '#dfe1df', weight: 50 },
  { name: 'teal', hex: '#1d6f74', weight: 25 },
  { name: 'blue', hex: '#2c4f7c', weight: 25 },
];
/** Whole-model shades for single-texture models: lighter and darker, never a hue. */
export const SHADES: readonly number[] = [1, 0.93, 0.86, 0.97, 0.9];

/**
 * The representative mix. Shares are a drawing choice, not traffic data: nothing in the study classifies cars by body
 * style, and the simulation does not know or use the model.
 */
export const FLEET: Readonly<Record<VehicleTypeName, readonly FleetModel[]>> = {
  car: [
    { model: 'family-sedan', label: 'Sedan', share: 0.32, tint: 'paint', palette: CAR_PAINT },
    { model: 'suv', label: 'SUV', share: 0.3, tint: 'paint', palette: CAR_PAINT },
    { model: 'pickup-truck', label: 'Pickup', share: 0.24, tint: 'paint', palette: CAR_PAINT },
    {
      model: 'hatchback',
      label: 'Hatchback',
      share: 0.14,
      tint: 'paint',
      palette: CAR_PAINT,
      // A 4.1 m car drawn 4.6 m long: the two wheel arches keep their shape, the doors and overhangs take the rest.
      fit: {
        keep: [
          [-1.8, -0.96],
          [0.8, 1.64],
        ],
      },
    },
  ],
  // Its wheels are at the two ends of its length: the side view keeps its shape, the handlebars give the width.
  moto: [{ model: 'cruiser-motorcycle', label: 'Motorcycle (cruiser)', share: 1, tint: 'shade', fit: { side: true } }],
  bus: [
    // The body is 2.6 m wide; the mirrors on their arms reach 2.8 m, and 0.4 m ahead of the windscreen.
    { model: 'city-bus', label: 'City bus', share: 0.5, tint: 'paint', palette: BUS_PAINT, fit: { bodyHalf: 1.3 } },
    {
      model: 'school-bus',
      label: 'School bus',
      share: 0.5,
      tint: 'none',
      // Its wheels are part of its one mesh: the two axles keep their shape so that the wheels stay round.
      fit: {
        keep: [
          [-2.9, -1.7],
          [3.9, 5.1],
        ],
      },
    },
  ],
  // An articulated dump truck was half of this mix until 3.0.1. It is an off-road hauler that steers by bending in the
  // middle: no single-unit road truck, and nothing that stays inside a rigid footprint. It is no longer drawn (KI-45).
  su: [
    {
      model: 'delivery-van',
      label: 'Long van (a delivery van, lengthened)',
      share: 1,
      tint: 'paint',
      palette: VAN_PAINT,
      // The body is 2.03 m wide between mirrors that reach 2.46 m. Kept: the cab with the front axle, and the rear
      // wheel arch; the load space between and behind them is lengthened.
      fit: {
        bodyHalf: 1.015,
        keep: [
          [-2.15, -1.15],
          [0.6, 2.975],
        ],
      },
      mismatch:
        'a 6 m delivery van made 1.23 times larger across and up, its load space lengthened 1.9 times, to stand for the 9.1 m single-unit truck; no box truck model exists',
    },
  ],
  semi: [
    {
      model: 'semi-truck',
      label: 'Tractor and van trailer',
      share: 1,
      tint: 'shade',
      // Tractor and trailer are 2.65 m wide; the tractor's mirrors reach 3.27 m. The model's trailer is a 13.7 m
      // three-axle trailer: lengthened about the kingpin, it makes up the 22.4 m of the design vehicle.
      fit: { bodyHalf: 1.33, kingpin: 2.43 },
      articulated: { tractorRear: 1.08, trailerFront: 3.67, frontAxle: 8.63, rearAxles: 2.53, trailerAxles: -7.28 },
      mismatch: 'the trailer is a three-axle trailer of European outline, lengthened to 16.5 m',
    },
  ],
};

/** A well-mixed 32-bit hash of an integer id and a salt, in [0, 1). Deterministic: no Math.random anywhere here. */
export function unit(id: number, salt: number): number {
  let h = (Math.imul(id | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function pick<T extends { share?: number; weight?: number }>(list: readonly T[], u: number): T {
  const total = list.reduce((s, x) => s + (x.share ?? x.weight ?? 1), 0);
  let acc = 0;
  for (const x of list) {
    acc += (x.share ?? x.weight ?? 1) / total;
    if (u < acc) return x;
  }
  return list[list.length - 1];
}

export interface Appearance {
  model: FleetModel;
  /** sRGB hex of the paint (tint 'paint'), or a grey of the shade (tint 'shade'), or white. */
  colour: string;
  colourName: string;
}

/** The model and colour a simulated vehicle is drawn with: a function of its type and id only. */
export function appearanceOf(type: VehicleTypeName, id: number): Appearance {
  const model = pick(FLEET[type], unit(id, 1));
  if (model.tint === 'paint' && model.palette) {
    const c = pick(model.palette, unit(id, 2));
    return { model, colour: c.hex, colourName: c.name };
  }
  if (model.tint === 'shade') {
    const s = SHADES[Math.floor(unit(id, 3) * SHADES.length)];
    const v = Math.round(255 * s)
      .toString(16)
      .padStart(2, '0');
    return { model, colour: `#${v}${v}${v}`, colourName: `shade ${s}` };
  }
  return { model, colour: '#ffffff', colourName: 'as modelled' };
}

/** The file of a model at a level of detail. A model with one file (the school bus) has it at both. */
export function fileOf(manifest: Manifest, model: string, lod: Lod): ManifestModel {
  const all = manifest.models.filter((m) => m.model === model);
  const hit = all.find((m) => m.lod === lod) ?? all.find((m) => m.lod === 'lod2') ?? all[0];
  if (!hit) throw new Error(`The model manifest has no '${model}'`);
  return hit;
}

/** The simulated length and width of each vehicle type, metres (data/traffic/vehicle-types.json). */
export const SIMULATED: Readonly<Record<VehicleTypeName, { len: number; w: number }>> = vehicleTypes.types;

/** The entry of the mix a model belongs to, and the simulated type it draws; null for a model that draws no vehicle. */
export function fleetEntry(model: string): { type: VehicleTypeName; entry: FleetModel } | null {
  for (const type of Object.keys(FLEET) as VehicleTypeName[]) {
    const entry = FLEET[type].find((m) => m.model === model);
    if (entry) return { type, entry };
  }
  return null;
}

/**
 * The fit of a road vehicle model to the simulated vehicle it draws, given the overall size of the file at hand (the
 * two levels of detail of a model differ by millimetres); null for a model that draws no road vehicle.
 */
export function fitOf(
  model: string,
  box: ModelBox,
  types: Readonly<Record<VehicleTypeName, { len: number; w: number }>> = SIMULATED,
): Fit | null {
  const found = fleetEntry(model);
  if (!found) return null;
  const T = types[found.type];
  return fitModel(box, { length: T.len, width: T.w }, found.entry.fit);
}

export interface FleetRow {
  type: VehicleTypeName;
  model: string;
  label: string;
  share: number;
  simLength: number;
  simWidth: number;
  /** Overall size of the model as supplied; its width includes mirrors. */
  modelLength: number;
  modelWidth: number;
  modelHeight: number;
  /** Width of the model's body proper (equal to modelWidth where the mirrors count as part of the width). */
  modelBodyWidth: number;
  /** Factors of the fit: across (and up, and on the wheels), along the length, along its kept stretches or trailer. */
  across: number;
  along: number;
  kept: number | null;
  trailer: number | null;
  /** The greatest stretch of any part of the length relative to the cross-section: 1 is the model's own shape. */
  distortion: number;
  /** What is drawn: the body is simLength by simWidth; mirrors folded to a stub stand out by mirrorStub a side. */
  drawnLength: number;
  drawnWidth: number;
  mirrorStub: number;
  drawnHeight: number;
  /** drawnWidth - simWidth and drawnLength - simLength, metres: zero by construction. */
  widthExcess: number;
  lengthExcess: number;
  mismatch: string;
}

/** Model against simulated dimensions, per model of the mix (measured at lod2, the file every vehicle starts with). */
export function fleetTable(
  manifest: Manifest,
  types: Readonly<Record<VehicleTypeName, { len: number; w: number }>> = SIMULATED,
): FleetRow[] {
  const rows: FleetRow[] = [];
  for (const type of Object.keys(FLEET) as VehicleTypeName[])
    for (const m of FLEET[type]) {
      const f = fileOf(manifest, m.model, 'lod2');
      const fit = fitOf(m.model, f.size, types)!;
      const along = [
        fit.sz,
        ...(m.fit?.keep?.length ? [fit.kept] : []),
        ...(m.fit?.kingpin !== undefined ? [fit.trailer] : []),
      ];
      rows.push({
        type,
        model: m.model,
        label: m.label,
        share: m.share,
        simLength: types[type].len,
        simWidth: types[type].w,
        modelLength: f.size.length,
        modelWidth: f.size.width,
        modelHeight: f.size.height,
        modelBodyWidth: m.fit?.bodyHalf !== undefined ? m.fit.bodyHalf * 2 : f.size.width,
        across: fit.sx,
        along: fit.sz,
        kept: m.fit?.keep?.length ? fit.kept : null,
        trailer: m.fit?.kingpin !== undefined ? fit.trailer : null,
        distortion: Math.max(...[...along, fit.sy].map((a) => Math.max(a / fit.sx, fit.sx / a))),
        drawnLength: fit.drawn.length,
        drawnWidth: fit.drawn.bodyWidth,
        mirrorStub: (fit.drawn.width - fit.drawn.bodyWidth) / 2,
        drawnHeight: fit.drawn.height,
        widthExcess: fit.drawn.bodyWidth - types[type].w,
        lengthExcess: fit.drawn.length - types[type].len,
        mismatch: m.mismatch ?? '',
      });
    }
  return rows;
}

/** A body of an articulated vehicle as drawn, metres along the vehicle from its front bumper back. */
export interface ArticulatedBody {
  /** Front and rear end of the body. */
  front: number;
  rear: number;
  length: number;
}

export interface Articulation {
  /** Overall length and width of the combination, metres: the simulated vehicle's. */
  length: number;
  width: number;
  tractor: ArticulatedBody;
  trailer: ArticulatedBody;
  /** Metres behind the front bumper: the kingpin, the steered axle, the tractor's rear axles, the trailer's axles. */
  kingpin: number;
  frontAxle: number;
  rearAxles: number;
  trailerAxles: number;
}

/**
 * The two bodies of an articulated vehicle type as the scene draws them, by distance behind the front bumper (the
 * engine's position of a vehicle), or null for a type drawn as one body. A footprint of the combination is these two
 * rectangles of the simulated width, the trailer turning about the kingpin. The figures follow from the model and its
 * fit; the simulation knows only the overall length and width.
 */
export function articulationOf(
  type: VehicleTypeName,
  manifest: Manifest,
  types: Readonly<Record<VehicleTypeName, { len: number; w: number }>> = SIMULATED,
): Articulation | null {
  const m = FLEET[type].find((x) => x.articulated && x.fit?.kingpin !== undefined);
  if (!m?.articulated) return null;
  const fit = fitOf(m.model, fileOf(manifest, m.model, 'lod2').size, types)!;
  const L = types[type].len;
  // Distance behind the front bumper of a point of the model.
  const behind = (z: number, trailer = false): number => L / 2 - fit.z(z, trailer);
  const a = m.articulated;
  const tractor = { front: 0, rear: behind(a.tractorRear) };
  const trailer = { front: behind(a.trailerFront, true), rear: L };
  return {
    length: L,
    width: types[type].w,
    tractor: { ...tractor, length: tractor.rear - tractor.front },
    trailer: { ...trailer, length: trailer.rear - trailer.front },
    kingpin: behind(m.fit!.kingpin!),
    frontAxle: behind(a.frontAxle),
    rearAxles: behind(a.rearAxles),
    trailerAxles: behind(a.trailerAxles, true),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Rail
// ---------------------------------------------------------------------------------------------------------------

export interface RailModel {
  model: 'diesel-locomotive' | 'covered-freight-wagon' | 'rail-tank-wagon';
  /** Whether the model depicts the equipment type, or only stands in for it because no model of the type exists. */
  standIn: boolean;
  /** Separate bodies the unit is drawn as: the platforms of an articulated well car, otherwise 1. */
  bodies: number;
  /** What a proper model would be, for the list of assets still needed. */
  needed?: string;
}

/**
 * Rail equipment types (data/traffic/rail-equipment.json) to the three rail models there are. Only the locomotive,
 * the boxcars and the tank car have a model of their kind (generic ones: the wagons are European in outline). Every
 * other type is drawn with the covered wagon as a stand-in.
 */
export const RAIL_MODELS: Readonly<Record<string, RailModel>> = {
  locomotive: { model: 'diesel-locomotive', standIn: false, bodies: 1 },
  'boxcar-50': { model: 'covered-freight-wagon', standIn: false, bodies: 1 },
  'boxcar-60': { model: 'covered-freight-wagon', standIn: false, bodies: 1 },
  'tank-car': { model: 'rail-tank-wagon', standIn: false, bodies: 1 },
  'hopper-short': { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'two-bay hopper' },
  'covered-hopper': { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'three-bay covered hopper' },
  'coal-gondola': { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'coal gondola / open hopper' },
  gondola: { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'mill gondola' },
  centerbeam: { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'centerbeam flat car' },
  autorack: { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: 'enclosed autorack' },
  'well-3': { model: 'covered-freight-wagon', standIn: true, bodies: 3, needed: 'articulated well car + containers' },
  'well-5': { model: 'covered-freight-wagon', standIn: true, bodies: 5, needed: 'articulated well car + containers' },
};

/** The model of an equipment type; an unknown type is a stand-in too. */
export function railModelOf(type: string): RailModel {
  return RAIL_MODELS[type] ?? { model: 'covered-freight-wagon', standIn: true, bodies: 1, needed: type };
}

/**
 * Shade of a rail unit (sRGB grey multiplier, 0 to 1), by type and position in the train: stand-ins are drawn a shade
 * darker than the models of their own kind, so that a train of them does not read as a train of boxcars.
 */
export function railShade(type: string, index: number): number {
  const m = railModelOf(type);
  const vary = 0.9 + 0.1 * unit(index, 7);
  return (m.standIn ? 0.8 : 1) * vary;
}

export interface TrainBody {
  /** Index of the unit in the consist and of the body within the unit. */
  unit: number;
  body: number;
  type: string;
  model: RailModel;
  /** Distance from the head of the train to the middle of the body, metres. */
  mid: number;
  /** Length of the body over its ends, metres. */
  length: number;
}

/**
 * The bodies of a consist that lie within [from, to] metres behind the head of the train, each with the distance of
 * its own middle from the head. A 2.5 km train has some 140 units; only those on the site are ever returned.
 * `offsets` are the cumulative lengths of trainOffsets(units), computed once per consist.
 */
export function bodiesWithin(
  units: readonly { type: string; length: number }[],
  offsets: Float64Array,
  from: number,
  to: number,
): TrainBody[] {
  const out: TrainBody[] = [];
  // First unit whose rear end is at or beyond `from` (binary search on the cumulative lengths).
  let lo = 0;
  let hi = units.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] < from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < units.length && offsets[i] <= to; i++) {
    const u = units[i];
    const model = railModelOf(u.type);
    const each = u.length / model.bodies;
    for (let b = 0; b < model.bodies; b++) {
      const mid = offsets[i] + each * (b + 0.5);
      if (mid + each / 2 < from || mid - each / 2 > to) continue;
      out.push({ unit: i, body: b, type: u.type, model, mid, length: each });
    }
  }
  return out;
}

/** Distance from the head of the train to the front of each unit, and (last entry) the train's length. */
export function trainOffsets(units: readonly { length: number }[]): Float64Array {
  const out = new Float64Array(units.length + 1);
  for (let i = 0; i < units.length; i++) out[i + 1] = out[i] + units[i].length;
  return out;
}
