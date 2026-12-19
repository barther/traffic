// Roadside equipment of the site scene: the crossing gates with their flashers and crossbucks, the traffic signal
// heads with the span wire and poles they hang from, the stop sign. Where each stands comes from placements.ts (which
// says what is located, reported, estimated and assumed); what each SHOWS comes from the view and from nowhere else:
// the heads light the section the view's displayed indication names (src/signals/display.ts, displayedIndications),
// the gate arms stand where the view's arm position puts them and the flashers light as its flasher says
// (src/signals/crossing-sequence.ts, crossingSequence). Which equipment stands follows the view's plan stage
// (src/site/stage.ts): the proposed Temple Street signal at stage 4, the Temple Street stop sign at stages 1 to 3.
// There is no signal logic in this file, and the gates have no motion of their own: no easing, no clock.
//
// Heads are built here at the sizes of real hardware (300 mm lenses, sections 356 mm apart, backplates), because the
// supplied signal models have fixed round faces and a 6 m arm; the gates are the supplied crossing-gate model. A span
// is drawn as it is placed: the messenger and the tether as wires in their sag between the poles, each head on a
// hanger clamped to the messenger with its foot clamped to the tether. Wires are drawn 25 and 15 mm thick, about
// two and a half times their real size, so that they show at all.
import mounts from '../../../data/geometry/path-a-equipment.json' with { type: 'json' };
import { mastArms, staggeredArms, pathAEquipment } from '../path-a-drawing.ts';
import * as THREE from 'three';
import type { TempleLane } from '../temple-lane.ts';
import { registrationOf, type SiteData } from '../data.ts';
import { stageArrangement } from '../stage.ts';
import { insideRing, type Ground, type Line } from './ground.ts';
import { ModelLibrary, type LibraryStats } from './library.ts';
import {
  placementsFor,
  SECTION,
  sectionsOf,
  wireAt,
  type EquipmentFile,
  type GatePlacement,
  type HeadPlacement,
  type Placement,
  type PlacementCondition,
  type SpanPlacement,
} from './placements.ts';
import type { InstanceColours, InstancePose } from './template.ts';
import type { DisplayedIndications, SignalState, SiteView } from './types.ts';
import type { DrawContext } from './vehicles.ts';

const srgb = (hex: string | number): THREE.Color => new THREE.Color(hex).convertSRGBToLinear();

/** Lens colours, lit and dark. */
const LIT = { R: srgb('#ff2c1c'), Y: srgb('#ffb62a'), G: srgb('#1fe39a') };
const DARK = { R: srgb('#2b0806'), Y: srgb('#2b2006'), G: srgb('#05271b') };
const BLACK = srgb('#050505');
const FLASHER_ON = srgb('#ff2c1c');
const FLASHER_OFF = srgb('#3a0a08');

/** The radius of a 300 mm lens, metres (the spacing of the sections, SECTION, is in placements.ts). */
const LENS = 0.15;
/** Straight pieces a span's wire is drawn in between its poles, besides a joint at every hanger. */
const WIRE_PIECES = 28;
/** Radians a gate arm stands up from horizontal when raised. */
const ARM_UP = 1.43;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [cv, ctx];
}

/** A left arrow as a signal lens shows it: white on nothing, pointing to the viewer's left. */
function arrowTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas(64, 64);
  ctx.fillStyle = '#fff';
  ctx.fillRect(22, 26, 32, 12);
  ctx.beginPath();
  ctx.moveTo(8, 32);
  ctx.lineTo(30, 12);
  ctx.lineTo(30, 52);
  ctx.closePath();
  ctx.fill();
  return new THREE.CanvasTexture(cv);
}

function stopTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas(128, 128);
  ctx.translate(64, 64);
  const octagon = (r: number): void => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  };
  octagon(69);
  ctx.fillStyle = '#f2f2ee';
  ctx.fill();
  octagon(64);
  ctx.fillStyle = '#b3221c';
  ctx.fill();
  ctx.fillStyle = '#f2f2ee';
  ctx.font = '700 44px Overpass, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', 0, 3);
  const t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/** A gate arm's stripes: red and white, sixteen along its length. */
function armTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas(1024, 24);
  ctx.fillStyle = '#f4f4ee';
  ctx.fillRect(0, 0, 1024, 24);
  ctx.fillStyle = '#bd2117';
  ctx.transform(1, 0, -1, 1, 12, 0);
  for (let i = 0; i <= 16; i += 2) ctx.fillRect(i * 64, 0, 64, 24);
  const t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/** A crossbuck: two white blades crossed, RAILROAD on one and CROSSING on the other. */
function crossbuckTexture(): THREE.CanvasTexture {
  const [cv, ctx] = canvas(256, 256);
  ctx.translate(128, 128);
  for (const [angle, word] of [
    [-Math.PI / 4, 'RAILROAD'],
    [Math.PI / 4, 'CROSSING'],
  ] as const) {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = '#f2f2ee';
    ctx.fillRect(-124, -23, 248, 46);
    ctx.fillStyle = '#111';
    ctx.font = '700 30px Overpass, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (word === 'RAILROAD') {
      ctx.fillText('RAIL', -72, 2, 85);
      ctx.fillText('ROAD', 72, 2, 85);
    } else ctx.fillText(word, 0, 2, 228);
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding;
  return t;
}

/** Geometry with one colour baked into its vertices. */
function tinted(g: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const n = out.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([colour.r, colour.g, colour.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(c, 3));
  out.deleteAttribute('uv');
  return out;
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = new Float32Array(total * 3);
    let o = 0;
    for (const g of parts) {
      a.set(g.attributes[name].array as Float32Array, o);
      o += g.attributes[name].count * 3;
    }
    out.setAttribute(name, new THREE.BufferAttribute(a, 3));
  }
  for (const g of parts) g.dispose();
  return out;
}

/** The body of a signal head of n sections: housing, backplate and a visor over each lens. Faces +Z. */
function headGeometry(n: number): THREE.BufferGeometry {
  const housing = srgb('#1b1d1b');
  const plate = srgb('#0d0d0d');
  const h = n * SECTION;
  const parts = [
    tinted(new THREE.BoxGeometry(0.36, h, 0.2).translate(0, 0, -0.01), housing),
    tinted(new THREE.BoxGeometry(0.62, h + 0.26, 0.012).translate(0, 0, -0.105), plate),
  ];
  for (let i = 0; i < n; i++) {
    // A tunnel visor: three quarters of a tube, open underneath, standing out 0.26 m.
    const visor = new THREE.CylinderGeometry(
      LENS + 0.018,
      LENS + 0.018,
      0.26,
      14,
      1,
      true,
      Math.PI * 0.25,
      Math.PI * 1.5,
    )
      .rotateX(Math.PI / 2)
      .rotateZ(Math.PI)
      .translate(0, ((n - 1) / 2 - i) * SECTION, 0.22);
    parts.push(tinted(visor, housing));
  }
  return mergeAll(parts);
}

interface HeadState {
  placement: HeadPlacement;
  /** Index of each section's lens instance, and of its arrow instance (-1 for a round section). */
  lens: number[];
  arrow: number[];
}

/** What a set of signal equipment consists of as drawn, for tests: its parts, and how well they meet. */
export interface SupportSummary {
  /** How the heads are supported: 'span-wire' when every head hangs from a messenger wire between two poles. */
  type: 'span-wire' | 'mast-arm' | 'none';
  heads: number;
  messengers: number;
  tethers: number;
  /** Poles a wire is attached to. */
  strainPoles: number;
  hangers: number;
  /**
   * The widest gap, metres, between two parts that should meet, as drawn: the top of a hanger and its messenger, the
   * foot of a head and its tether, the end of a wire and its pole. 0 when nothing floats.
   */
  loose: number;
}

/** The signal equipment of one condition (existing, or proposed): its own meshes, so it can be shown and hidden. */
class SignalSet {
  readonly group = new THREE.Group();
  readonly summary: SupportSummary;
  private readonly moves: { mesh: THREE.InstancedMesh; index: number; before: THREE.Matrix4; after: THREE.Matrix4 }[] =
    [];
  relocate(proposed: boolean) {
    for (const { mesh, index, before, after } of this.moves) {
      mesh.setMatrixAt(index, proposed ? after : before);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  private readonly heads: HeadState[] = [];
  private readonly lenses: THREE.InstancedMesh;
  private readonly arrows: THREE.InstancedMesh | null;
  private readonly owned: { geometry: THREE.BufferGeometry; mesh: THREE.InstancedMesh }[] = [];

  constructor(
    placements: Placement[],
    ground: Ground,
    materials: { hardware: THREE.Material; lens: THREE.Material; arrow: THREE.Material },
    /** Colour of the poles: timber for what stands, galvanized steel for what is proposed. */
    poleColour: THREE.Color,
    arms = mastArms,
  ) {
    const heads = placements.filter((p): p is HeadPlacement => p.type === 'signal-head');
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, n: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n));
      mesh.count = n;
      mesh.frustumCulled = false;
      this.owned.push({ geometry, mesh });
      this.group.add(mesh);
      return mesh;
    };
    // Bars (wires, hangers, clamps, cabinets) and poles, as scaled unit shapes.
    const bars: THREE.Matrix4[] = [];
    const barColours: THREE.Color[] = [];
    const poles: THREE.Matrix4[] = [];
    const bar = (a: THREE.Vector3, b: THREE.Vector3, thick: number, colour: THREE.Color): void => {
      const d = new THREE.Vector3().subVectors(b, a);
      const len = d.length() || 1e-3;
      _q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.multiplyScalar(1 / len));
      bars.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
          _q,
          new THREE.Vector3(len, thick, thick),
        ),
      );
      barColours.push(colour);
    };
    const block = (at: THREE.Vector3, size: [number, number, number], colour: THREE.Color): void => {
      bars.push(new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(...size)));
      barColours.push(colour);
    };
    const steel = srgb('#7d8083');
    const wire = srgb('#2a2a2a');
    // Placements carry elevations in the datum of the terrain; the scene's Y is that less its base height.
    const scenePoint = (xy: number[], z: number): THREE.Vector3 => new THREE.Vector3(xy[0], z - ground.baseZ, -xy[1]);
    const spans = placements.filter((p): p is SpanPlacement => p.type === 'span');
    const strain = new Map<string, { foot: THREE.Vector3; top: number; junction?: number[] }>();
    const tied = new Set<string>();
    let loose = 0;
    let hangers = 0;
    for (const p of placements) {
      if (p.type === 'pole') {
        const foot = ground.place(p.xy[0], p.xy[1]);
        if (p.strain) strain.set(p.id, { foot: foot.clone(), top: foot.y + p.height, junction: p.junction });
        poles.push(
          new THREE.Matrix4().compose(
            foot.add(new THREE.Vector3(0, p.height / 2, 0)),
            new THREE.Quaternion(),
            new THREE.Vector3(1, p.height, 1),
          ),
        );
      } else if (p.type === 'cabinet') {
        const foot = ground.place(p.xy[0], p.xy[1]);
        block(foot.add(new THREE.Vector3(0, p.height / 2, 0)), [p.size[0], p.height, p.size[1]], srgb('#8e9296'));
      }
    }
    // A wire of each span: straight pieces along its sag, jointed where a head hangs so that the hanger meets it.
    for (const p of spans) {
      const us = new Set<number>();
      for (let i = 0; i <= WIRE_PIECES; i++) us.add(i / WIRE_PIECES);
      const messenger = p.kind === 'messenger' ? p.id : p.id.replace(/-tether$/, '');
      for (const h of heads) if (h.span === messenger) us.add(h.u);
      const points = [...us].sort((a, b) => a - b).map((u) => wireAt(p, u));
      for (let i = 1; i < points.length; i++)
        bar(
          scenePoint(points[i - 1].xy, points[i - 1].z),
          scenePoint(points[i].xy, points[i].z),
          p.kind === 'messenger' ? 0.025 : 0.015,
          wire,
        );
      // Each end on its pole: a band round the pole where the wire is made fast.
      for (const [id, end] of [
        [p.fromPole, points[0]],
        [p.toPole, points[points.length - 1]],
      ] as const) {
        const at = scenePoint(end.xy, end.z);
        const pole = strain.get(id);
        if (pole?.junction) {
          const corner = scenePoint(pole.junction, end.z);
          loose = Math.max(loose, corner.distanceTo(at));
          at.x = pole.foot.x;
          at.z = pole.foot.z;
          const key = id + p.kind;
          if (!tied.has(key)) {
            bar(corner, at, p.kind === 'messenger' ? 0.025 : 0.015, wire);
            block(corner, [0.13, 0.1, 0.13], steel);
            tied.add(key);
          }
        }
        // Off the pole's axis in plan, or above its top or below its foot: the wire would hang from nothing.
        loose = Math.max(
          loose,
          pole ? Math.hypot(at.x - pole.foot.x, at.z - pole.foot.z) : Infinity,
          pole ? Math.max(0, at.y - pole.top, pole.foot.y - at.y) : Infinity,
        );
        block(at, [0.36, 0.1, 0.36], steel);
      }
    }
    const mast = heads.length > 0 && heads.every((h) => h.span in mastArms);
    if (mast)
      for (const [from, to] of Object.values(arms)) {
        const foot = ground.place(from[0], from[1]);
        const top = foot.clone().add(new THREE.Vector3(0, mounts.armHeight.value, 0));
        const tip = new THREE.Vector3(to[0], top.y, -to[1]);
        poles.push(
          new THREE.Matrix4().compose(
            foot.clone().lerp(top, 0.5),
            new THREE.Quaternion(),
            new THREE.Vector3(mounts.poleScale.value, mounts.armHeight.value, mounts.poleScale.value),
          ),
        );
        block(
          foot.clone().add(new THREE.Vector3(0, mounts.pedestalHeight.value / 2, 0)),
          [mounts.pedestalWidth.value, mounts.pedestalHeight.value, mounts.pedestalWidth.value],
          steel,
        );
        bar(top, tip, mounts.armWidth.value, steel);
        bar(
          top.clone().add(new THREE.Vector3(0, -mounts.braceDrop.value, 0)),
          top.clone().lerp(tip, mounts.braceAt.value),
          mounts.braceWidth.value,
          steel,
        );
        for (const u of mounts.collars.value)
          block(
            top.clone().lerp(tip, u),
            [mounts.collarWidth.value, mounts.collarWidth.value, mounts.collarWidth.value],
            steel,
          );
      }
    const lensMatrices: THREE.Matrix4[] = [];
    const arrowMatrices: THREE.Matrix4[] = [];
    for (const n of [3, 4]) {
      const set = heads.filter((h) => sectionsOf(h.kind) === n);
      if (!set.length) continue;
      const mesh = instanced(headGeometry(n), materials.hardware, set.length);
      mesh.castShadow = true;
      set.forEach((h, i) => {
        const centre = scenePoint(h.xy, h.z);
        // The face looks back along the direction of travel: local +Z toward the driver.
        _q.setFromAxisAngle(UP, Math.atan2(-Math.cos(h.heading), Math.sin(h.heading)));
        _m.compose(centre, _q, _s.set(1, 1, 1));
        mesh.setMatrixAt(i, _m);
        const state: HeadState = { placement: h, lens: [], arrow: [] };
        for (let k = 0; k < n; k++) {
          _p.set(0, ((n - 1) / 2 - k) * SECTION, 0.092)
            .applyQuaternion(_q)
            .add(centre);
          state.lens.push(lensMatrices.length);
          lensMatrices.push(new THREE.Matrix4().compose(_p, _q, _s.set(1, 1, 1)));
          if (h.kind !== 'ball') {
            _p.set(0, ((n - 1) / 2 - k) * SECTION, 0.096)
              .applyQuaternion(_q)
              .add(centre);
            state.arrow.push(arrowMatrices.length);
            arrowMatrices.push(new THREE.Matrix4().compose(_p, _q, _s.set(1, 1, 1)));
          } else state.arrow.push(-1);
        }
        this.heads.push(state);
        // The hanger from the housing up to the messenger, its clamp on the wire, and the clamp of the tether at the
        // foot of the housing.
        const top = centre.clone().add(new THREE.Vector3(0, (n * SECTION) / 2, 0));
        const foot = centre.clone().add(new THREE.Vector3(0, -(n * SECTION) / 2, 0));
        const onWire = scenePoint(h.xy, h.zWire);
        bar(top, onWire, 0.05, steel);
        block(onWire, [0.12, 0.09, 0.12], steel);
        if (!mast) block(scenePoint(h.xy, h.zTether), [0.1, 0.06, 0.1], steel);
        hangers++;
        // As drawn against as placed: the hanger ends on its messenger, the foot of the housing on its tether.
        if (mast) return;
        const span = spans.find((x) => x.id === h.span);
        const tether = spans.find((x) => x.id === `${h.span}-tether`);
        loose = Math.max(
          loose,
          span ? onWire.distanceTo(scenePoint(wireAt(span, h.u).xy, wireAt(span, h.u).z)) : Infinity,
          tether ? foot.distanceTo(scenePoint(wireAt(tether, h.u).xy, wireAt(tether, h.u).z)) : Infinity,
        );
      });
    }
    this.summary = {
      type: mast ? 'mast-arm' : heads.length && Number.isFinite(loose) ? 'span-wire' : 'none',
      heads: heads.length,
      messengers: spans.filter((x) => x.kind === 'messenger').length,
      tethers: spans.filter((x) => x.kind === 'tether').length,
      strainPoles: strain.size,
      hangers,
      loose: Number.isFinite(loose) ? loose : -1,
    };
    this.lenses = instanced(new THREE.CircleGeometry(LENS, 20), materials.lens, lensMatrices.length);
    lensMatrices.forEach((m, i) => this.lenses.setMatrixAt(i, m));
    this.lenses.instanceColor = new THREE.BufferAttribute(new Float32Array(Math.max(1, lensMatrices.length) * 3), 3);
    this.arrows = arrowMatrices.length
      ? instanced(new THREE.PlaneGeometry(LENS * 1.8, LENS * 1.8), materials.arrow, arrowMatrices.length)
      : null;
    if (this.arrows) {
      arrowMatrices.forEach((m, i) => this.arrows!.setMatrixAt(i, m));
      this.arrows.instanceColor = new THREE.BufferAttribute(new Float32Array(arrowMatrices.length * 3), 3);
    }
    if (poles.length) {
      const mesh = instanced(
        tinted(new THREE.CylinderGeometry(0.13, 0.17, 1, 10), mast ? steel : poleColour),
        materials.hardware,
        poles.length,
      );
      mesh.castShadow = true;
      poles.forEach((m, i) => mesh.setMatrixAt(i, m));
      placements
        .filter((p) => p.type === 'pole')
        .forEach((p, index) => {
          if (!p.proposedXY) return;
          const foot = ground.place(p.proposedXY[0], p.proposedXY[1]);
          foot.y += p.height / 2;
          this.moves.push({ mesh, index, before: poles[index], after: poles[index].clone().setPosition(foot) });
        });
    }
    if (bars.length) {
      const mesh = instanced(tinted(new THREE.BoxGeometry(1, 1, 1), srgb('#ffffff')), materials.hardware, bars.length);
      mesh.instanceColor = new THREE.BufferAttribute(new Float32Array(bars.length * 3), 3);
      bars.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        mesh.instanceColor!.setXYZ(i, barColours[i].r, barColours[i].g, barColours[i].b);
      });
    }
    this.show(null, 0);
  }

  get count(): number {
    return this.heads.length;
  }

  /** Lights each head as the displayed indications say. `signals` null: every lens dark. */
  show(signals: DisplayedIndications | null, time: number): void {
    // A flashing indication is lit for the first half of every second of simulated time.
    const flashOn = Math.floor(time * 2) % 2 === 0;
    const lens = this.lenses.instanceColor!;
    const arrow = this.arrows?.instanceColor ?? null;
    for (const h of this.heads) {
      const state: SignalState | '' = signals ? signals[h.placement.face] : '';
      if (h.placement.kind === 'ball') {
        // Red, yellow, green from the top. A flashing state on a round face flashes its yellow.
        const lit = state === 'R' ? 0 : state === 'Y' || (state === 'F' && flashOn) ? 1 : state === 'G' ? 2 : -1;
        (['R', 'Y', 'G'] as const).forEach((c, k) => {
          const colour = k === lit ? LIT[c] : DARK[c];
          lens.setXYZ(h.lens[k], colour.r, colour.g, colour.b);
        });
      } else {
        // Only a four-section face has a flashing-yellow section.
        const sections =
          h.placement.kind === 'protected-left' ? (['R', 'Y', 'G'] as const) : (['R', 'Y', 'F', 'G'] as const);
        sections.forEach((code, k) => {
          const c = code === 'F' ? 'Y' : code;
          lens.setXYZ(h.lens[k], BLACK.r, BLACK.g, BLACK.b);
          const colour = code === state && (code !== 'F' || flashOn) ? LIT[c] : BLACK;
          arrow?.setXYZ(h.arrow[k], colour.r, colour.g, colour.b);
        });
      }
    }
    lens.needsUpdate = true;
    if (arrow) arrow.needsUpdate = true;
  }

  /** What each head shows now, by placement id: the lit section's colour, or '' when dark. For tests. */
  shown(): Record<string, string> {
    const out: Record<string, string> = {};
    const lens = this.lenses.instanceColor!;
    const arrow = this.arrows?.instanceColor ?? null;
    const c = new THREE.Color();
    for (const h of this.heads) {
      const names = h.placement.kind !== 'left-arrow' ? ['R', 'Y', 'G'] : ['R', 'Y', 'F', 'G'];
      let lit = '';
      names.forEach((name, k) => {
        const from = h.placement.kind === 'ball' ? lens : arrow!;
        const i = h.placement.kind === 'ball' ? h.lens[k] : h.arrow[k];
        c.setRGB(from.getX(i), from.getY(i), from.getZ(i));
        if (c.r + c.g + c.b > 0.5) lit = name;
      });
      out[h.placement.id] = lit;
    }
    return out;
  }

  /**
   * Frees what this set holds on the GPU while it is not shown. Nothing is lost: the renderer uploads the geometry
   * again the next time the set is drawn.
   */
  release(): void {
    for (const o of this.owned) {
      o.geometry.dispose();
      o.mesh.dispose();
    }
  }

  dispose(): void {
    for (const o of this.owned) {
      this.group.remove(o.mesh);
      o.geometry.dispose();
      o.mesh.dispose();
    }
    this.owned.length = 0;
  }
}

/** The signal equipment and the stop sign as drawn, for tests (Equipment.shown().signals). */
export interface SignalsShown {
  /** The plan stage of the view last drawn; null when it carried none. */
  stage: number | null;
  /** Whether the Temple Street stop sign is drawn. */
  stopSign: boolean;
  /** The key of displayedIndications each drawn head shows, by placement id. */
  faces: Record<string, string>;
  existing: SupportSummary;
  /** The proposed Temple Street signal, when it is drawn (stage 4). */
  proposed: SupportSummary | null;
}

const _world = new THREE.Matrix4();
const _f = new THREE.Vector3();
const _l = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _colours: InstanceColours = {
  body: new THREE.Color(1, 1, 1),
  tint: new THREE.Color(1, 1, 1),
  brake: new THREE.Color(),
  head: new THREE.Color(),
  lampA: new THREE.Color(),
  lampB: new THREE.Color(),
};
const _pose: InstancePose = { roll: 0, steer: 0, yaw: 0, stretch: 1 };

export class Equipment {
  readonly placements: Placement[];
  /** Where the placements came from, for the page. */
  readonly source: string;
  /** Whether any position came from data/site/equipment.json (otherwise every one is estimated by rule). */
  readonly located: boolean;
  readonly skipped: string[];
  /** 0 (arms up) to 1 (arms down): where the arms are drawn, which is where the view has them. */
  arm = 0;
  private readonly group = new THREE.Group();
  private readonly library: ModelLibrary;
  private readonly ground: Ground;
  private readonly sets: Record<PlacementCondition, SignalSet>;
  private readonly gates: GatePlacement[];
  private readonly materials: { hardware: THREE.Material; lens: THREE.Material; arrow: THREE.Material };
  private readonly textures: THREE.Texture[] = [];
  private readonly extra: { mesh: THREE.Mesh | THREE.InstancedMesh; when: PlacementCondition | 'always' }[] = [];
  private arms: THREE.InstancedMesh | null = null;
  /** Whether each gate is near enough for the detailed model (with hysteresis). */
  private readonly detail: boolean[] = [];
  private flasher = -1;
  private gateDrawn = 0;
  /** The plan stage of the view last drawn (null: none given, the existing arrangement). */
  private stage: number | null = null;

  constructor(
    parent: THREE.Object3D,
    data: SiteData,
    ground: Ground,
    track: Line,
    lane?: TempleLane | null,
    pathA = false,
    refined = false,
  ) {
    this.ground = ground;
    this.group.name = 'equipment';
    parent.add(this.group);
    // The detailed gate model is one small file: it is released soon after the camera has left the crossing.
    this.library = new ModelLibrary(this.group, 2);
    const file = equipmentFile();
    const found = placementsFor(data.roadway, track, file, registrationOf(file?.digitizedOn), (x, y) =>
      ground.terrain(x, y),
    );
    this.placements = pathA
      ? pathAEquipment(found.placements, (x, y) => ground.place(x, y).y + ground.baseZ, refined)
      : found.placements;

    if (lane)
      for (const p of this.placements) {
        if (p.type === 'pole' && !p.strain && insideRing(lane.ring, p.xy[0], p.xy[1])) {
          p.proposedXY = [p.xy[0] + lane.shift[0], p.xy[1] + lane.shift[1]];
        }
      }
    this.source = pathA
      ? 'Path A conceptual mast arms and relocated crossing equipment. Positions are assumed'
      : found.source;
    this.located = found.placements.some(
      (p) => p.rule.startsWith('data/site/equipment.json') || p.basis === 'measured',
    );
    this.skipped = found.skipped;
    const arrow = arrowTexture();
    this.textures.push(arrow);
    this.materials = {
      hardware: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
      lens: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      arrow: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, alphaMap: arrow, alphaTest: 0.5 }),
    };
    this.sets = {
      existing: new SignalSet(
        this.placements.filter((p) => p.condition === 'existing'),
        ground,
        this.materials,
        srgb('#6a5a48'),
      ),
      proposed: new SignalSet(
        this.placements.filter((p) => p.condition === 'proposed'),
        ground,
        this.materials,
        srgb('#8b9094'),
        refined ? staggeredArms : mastArms,
      ),
    };
    this.group.add(this.sets.existing.group, this.sets.proposed.group);
    this.sets.proposed.group.visible = false;
    this.gates = this.placements.filter((p): p is GatePlacement => p.type === 'gate');
    this.signs();
    this.library.preload(this.gates.length ? ['level-crossing-gate'] : []);
  }

  /** The stop signs and the crossbucks: a few textured faces on posts. */
  private signs(): void {
    const stops = this.placements.filter((p) => p.type === 'stop-sign');
    if (stops.length) {
      const texture = stopTexture();
      this.textures.push(texture);
      const face = new THREE.InstancedMesh(
        new THREE.CircleGeometry(0.41, 8, Math.PI / 8),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 }),
        stops.length,
      );
      const back = new THREE.InstancedMesh(
        mergeAll([
          tinted(
            new THREE.CircleGeometry(0.41, 8, Math.PI / 8).rotateY(Math.PI).translate(0, 0, -0.004),
            srgb('#8d9093'),
          ),
          tinted(new THREE.BoxGeometry(0.06, 2.95, 0.04).translate(0, -1.07, -0.03), srgb('#6f7275')),
        ]),
        this.materials.hardware,
        stops.length,
      );
      stops.forEach((p, i) => {
        if (p.type !== 'stop-sign') return;
        const centre = this.ground.place(p.xy[0], p.xy[1], 2.55);
        _q.setFromAxisAngle(UP, Math.atan2(-Math.cos(p.heading), Math.sin(p.heading)));
        _m.compose(centre, _q, _s.set(1, 1, 1));
        face.setMatrixAt(i, _m);
        back.setMatrixAt(i, _m);
      });
      back.castShadow = true;
      for (const mesh of [face, back]) {
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.extra.push({ mesh, when: 'existing' });
      }
    }
    if (this.gates.length) {
      const texture = crossbuckTexture();
      this.textures.push(texture);
      // Each crossbuck is two faces back to back, so that its words read from both sides.
      const mesh = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1.25, 1.25),
        new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.5, roughness: 0.6 }),
        this.gates.length * 2,
      );
      this.gates.forEach((p, i) => {
        for (const side of [0, 1]) {
          const centre = this.ground.place(p.xy[0], p.xy[1], 3.85);
          _q.setFromAxisAngle(UP, Math.atan2(-Math.cos(p.heading), Math.sin(p.heading)) + side * Math.PI);
          centre.add(_p.set(0, 0, 0.23).applyQuaternion(_q));
          mesh.setMatrixAt(i * 2 + side, _m.compose(centre, _q, _s.set(1, 1, 1)));
        }
      });
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.extra.push({ mesh, when: 'always' });
      // The gate arms: red and white, one unit long from the pivot, placed and raised every frame.
      const stripes = armTexture();
      this.textures.push(stripes);
      this.arms = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 0.11, 0.06).translate(0.5, 0, 0),
        new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }),
        this.gates.length,
      );
      this.arms.frustumCulled = false;
      this.arms.castShadow = true;
      this.group.add(this.arms);
      this.extra.push({ mesh: this.arms, when: 'always' });
    }
  }

  get unified() {
    return this.sets.proposed.group.visible;
  }
  /** Whether the gate model has loaded (the heads and signs are built at once). */
  get ready(): boolean {
    return !this.gates.length || this.library.ready('level-crossing-gate', 'lod2');
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }

  update(view: SiteView | null, ctx: DrawContext): void {
    const signals = view?.signals ?? null;
    const time = view?.time ?? 0;
    // What stands follows the plan stage the view carries: the unified signal's equipment at stage 4, the Temple
    // Street stop sign at the other stages. Nothing is inferred from the indications.
    this.stage = view?.stage ?? null;
    const unified = stageArrangement(this.stage).unified;
    if (this.sets.proposed.group.visible && !unified) this.sets.proposed.release();
    if (this.unified !== unified) this.sets.existing.relocate(unified);
    this.sets.proposed.group.visible = unified;
    for (const e of this.extra) e.mesh.visible = e.when === 'always' || (e.when === 'existing') !== unified;
    this.sets.existing.show(signals, time);
    this.sets.proposed.show(signals, time);

    // The arms are where the crossing sequence has them at the view's simulated time: nothing here moves them.
    this.arm = Math.max(0, Math.min(1, view?.gates?.arm ?? 0));
    this.flasher = view?.gates?.flasher ?? -1;
    this.library.begin();
    this.gateDrawn = 0;
    const raised = (1 - this.arm) * ARM_UP;
    this.gates.forEach((g, i) => {
      const foot = this.ground.place(g.xy[0], g.xy[1]);
      const distance = foot.distanceTo(ctx.eye) * ctx.lodScale;
      this.detail[i] = distance < (this.detail[i] ? 75 : 60);
      const detail = this.detail[i];
      const template = this.library.get('level-crossing-gate', detail ? 'lod1' : 'lod2', ctx.now);
      // The mast stands with its +X toward the driver's left, across the lane, and +Z along the direction of travel.
      _f.set(Math.cos(g.heading), 0, -Math.sin(g.heading));
      _l.set(-Math.sin(g.heading), 0, -Math.cos(g.heading));
      if (template) {
        _world.makeBasis(_l, UP, _f).setPosition(foot);
        _colours.lampA.copy(this.flasher === 0 ? FLASHER_ON : FLASHER_OFF);
        _colours.lampB.copy(this.flasher === 1 ? FLASHER_ON : FLASHER_OFF);
        template.add(_world, _pose, _colours);
        this.gateDrawn++;
      }
      // The arm, from where the model has its pivot: along the mast's +X when down, turned up about its +Z.
      const pivot = template?.omitted.get('barrier_arm') ?? ARM_PIVOT;
      _p.copy(foot).addScaledVector(_l, pivot.x).addScaledVector(UP, pivot.y).addScaledVector(_f, pivot.z);
      _a.copy(_l).multiplyScalar(Math.cos(raised)).addScaledVector(UP, Math.sin(raised));
      _b.copy(UP).multiplyScalar(Math.cos(raised)).addScaledVector(_l, -Math.sin(raised));
      this.arms?.setMatrixAt(
        i,
        _world
          .makeBasis(_a, _b, _f)
          .scale(_s.set(g.armLength, 1, 1))
          .setPosition(_p),
      );
    });
    if (this.arms) this.arms.instanceMatrix.needsUpdate = true;
    this.library.end(ctx.now);
  }

  /** Releases the detailed gate model if no gate was near enough to be drawn with it in the last frame. */
  trim(now: number): void {
    this.library.trim(now);
  }

  /** What the equipment shows now, for tests: each head's lit section, the arm, the lit flasher. */
  shown(): {
    heads: Record<string, string>;
    proposed: boolean;
    arm: number;
    flasher: number;
    gates: number;
    signals: SignalsShown;
  } {
    return {
      heads: { ...this.sets.existing.shown(), ...(this.sets.proposed.group.visible ? this.sets.proposed.shown() : {}) },
      proposed: this.sets.proposed.group.visible,
      arm: this.arm,
      flasher: this.flasher,
      gates: this.gateDrawn,
      signals: this.signalsShown(),
    };
  }

  /** The signal equipment and the stop sign as drawn now: what stands at this stage and how it is supported. */
  private signalsShown(): SignalsShown {
    const proposed = this.sets.proposed.group.visible;
    const faces: Record<string, string> = {};
    for (const p of this.placements)
      if (p.type === 'signal-head' && (p.condition === 'existing' || proposed)) faces[p.id] = p.face;
    return {
      stage: this.stage,
      stopSign: this.extra.some((e) => e.when === 'existing' && e.mesh.visible),
      faces,
      existing: this.sets.existing.summary,
      proposed: proposed ? this.sets.proposed.summary : null,
    };
  }

  stats(): LibraryStats {
    return this.library.stats();
  }

  dispose(): void {
    this.sets.existing.dispose();
    this.sets.proposed.dispose();
    for (const e of this.extra) {
      this.group.remove(e.mesh);
      e.mesh.geometry.dispose();
      const material = e.mesh.material as THREE.Material;
      if (material !== this.materials.hardware) material.dispose();
      if ((e.mesh as THREE.InstancedMesh).isInstancedMesh) (e.mesh as THREE.InstancedMesh).dispose();
    }
    this.extra.length = 0;
    for (const m of Object.values(this.materials)) m.dispose();
    for (const t of this.textures) t.dispose();
    this.library.clear();
    this.group.parent?.remove(this.group);
  }
}

/** Where the gate model has its arm's pivot, metres from the foot of the mast (used until the model has loaded). */
const ARM_PIVOT = new THREE.Vector3(0.55, 1.02, 0.27);

/**
 * data/site/equipment.json, when the repository has it: surveyed or digitized positions that replace the estimates.
 * The glob is resolved when the page is built, so a file that is not there is simply not there.
 */
function equipmentFile(): EquipmentFile | null {
  const found = import.meta.glob('../../../data/site/equipment.json', { eager: true, import: 'default' });
  return (Object.values(found)[0] as EquipmentFile | undefined) ?? null;
}
