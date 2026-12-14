// Which converted model (public/models, docs/engineering/model-assets.md) draws which simulated vehicle or rail unit,
// and at what scale. Pure tables and arithmetic: no rendering, no loading.
//
// The models are generic visual proxies. The simulation's dimensions stay authoritative: a road vehicle's model is
// scaled uniformly so that its length is the simulated length, and its width then is whatever the model's proportions
// give (fleetTable() says by how much that differs from the simulated width). A rail unit's model is stretched along
// the track only, to the unit's length over couplers.
import type { VehicleTypeName } from '../../simulation/types.ts';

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
    { model: 'hatchback', label: 'Hatchback', share: 0.14, tint: 'paint', palette: CAR_PAINT },
  ],
  moto: [{ model: 'cruiser-motorcycle', label: 'Motorcycle (cruiser)', share: 1, tint: 'shade' }],
  bus: [
    { model: 'city-bus', label: 'City bus', share: 0.5, tint: 'paint', palette: BUS_PAINT },
    { model: 'school-bus', label: 'School bus', share: 0.5, tint: 'none' },
  ],
  su: [
    {
      model: 'delivery-van',
      label: 'Delivery van',
      share: 0.5,
      tint: 'paint',
      palette: VAN_PAINT,
      mismatch: 'a 6 m van enlarged to the 9.1 m single-unit truck: far too wide and tall; no box truck model exists',
    },
    {
      model: 'dump-truck',
      label: 'Articulated dump truck',
      share: 0.5,
      tint: 'shade',
      mismatch: 'an off-road articulated hauler, wider than a road truck; no box truck model exists',
    },
  ],
  semi: [{ model: 'semi-truck', label: 'Tractor and van trailer', share: 1, tint: 'shade' }],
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

export interface FleetRow {
  type: VehicleTypeName;
  model: string;
  label: string;
  share: number;
  simLength: number;
  simWidth: number;
  modelLength: number;
  /** Overall width of the model, mirrors included. */
  modelWidth: number;
  /** Uniform scale that makes the model's length the simulated length. */
  scale: number;
  /** Overall width of the model as drawn. */
  drawnWidth: number;
  /** drawnWidth - simWidth, metres. */
  widthExcess: number;
  drawnHeight: number;
  mismatch: string;
}

/** Model against simulated dimensions, per model of the mix (measured at lod2, the file every vehicle starts with). */
export function fleetTable(
  manifest: Manifest,
  types: Readonly<Record<VehicleTypeName, { len: number; w: number }>>,
): FleetRow[] {
  const rows: FleetRow[] = [];
  for (const type of Object.keys(FLEET) as VehicleTypeName[])
    for (const m of FLEET[type]) {
      const f = fileOf(manifest, m.model, 'lod2');
      const scale = types[type].len / f.size.length;
      rows.push({
        type,
        model: m.model,
        label: m.label,
        share: m.share,
        simLength: types[type].len,
        simWidth: types[type].w,
        modelLength: f.size.length,
        modelWidth: f.size.width,
        scale,
        drawnWidth: f.size.width * scale,
        widthExcess: f.size.width * scale - types[type].w,
        drawnHeight: f.size.height * scale,
        mismatch: m.mismatch ?? '',
      });
    }
  return rows;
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
