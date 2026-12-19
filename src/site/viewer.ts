// The scene of simulations 3.0.x: the reconstructed site, drawn from public data, in place of the schematic scene. It
// is loaded only for a version on the site geometry (main.ts), so the pages of 1.0.0 and 2.0.0 download none of it.
//
// It draws the place (ground, roadway, track, buildings, vegetation, and the roadside equipment, some of it at
// estimated positions) and whatever view it is given (a SiteView, actors/types.ts): vehicles, trains, signal
// indications and gate movements. It reads no engine itself. The 3.0.0 page (app.ts) connects its simulation through
// connect(), and the notice then says that what moves is simulated; opened with ?site=only the viewer is given no
// view, the equipment stays dark and the notice says that no simulation runs. The debug hook can hand it a scripted
// view for tests and screenshots; the page then says that what it shows is a test fixture.
import type { PlanSource } from './path-a-drawing.ts';
import * as THREE from 'three';
import { behaviorOf, isSimulationVersion } from '../simulation/version.ts';
import { Actors, type ActorStats } from './actors/actors.ts';
import { fixtureView, type FixtureOptions } from './actors/fixture.ts';
import { fleetTable, type FleetRow } from './actors/fleet.ts';
import { ROAD_LIFT, type Line } from './actors/ground.ts';
import type { SiteView as ActorView, VehicleTypeName } from './actors/types.ts';
import { LOD } from './actors/vehicles.ts';
import { SITE_VIEWS, SiteCamera, type SiteView, type Subject } from './camera.ts';
import { loadSiteData, type SiteData } from './data.ts';
import { RIDES, rideLine, type RideSpec } from './rides.ts';
import { buildSiteScene, type SiteLayer, type SiteScene } from './scene.ts';
import vehicleTypes from '../../data/traffic/vehicle-types.json' with { type: 'json' };
import '../styles/site.css';

type Layer = SiteLayer | 'equipment';

export interface SiteViewerState {
  ready: boolean;
  error?: string;
  view: SiteView;
  layers: Record<Layer, boolean>;
  stats: Record<string, number>;
  frames: number;
  /** What the data says about itself: sources and versions shown in the panel. */
  dataset: string;
  /** Whether a view is being drawn, and whether it is the debug hook's scripted fixture. */
  source: 'none' | 'connected' | 'fixture';
  /** The selected vehicle, and the ride the driver's view takes when none is selected. */
  selected: number | null;
  ride: string;
  actors: ActorStats | null;
  /** renderer.info after the last frame. */
  info: { geometries: number; textures: number; programs: number; calls: number; triangles: number };
  /** Mean time between the last frames, milliseconds. */
  frameMs: number;
  /** Where the camera is, site metres (z above the scene's base height), for tests. */
  camera: { x: number; y: number; z: number };
}

/** For tests and screenshots only. Nothing here is used by the page itself. */
export interface SiteDebug {
  /** A scripted view (actors/fixture.ts) at a time: nothing is drawn by calling this. */
  fixture(options?: FixtureOptions): ActorView;
  /** Draws a view from now on, or (null) stops and releases every vehicle and train model. */
  setSnapshot(view: ActorView | null): void;
  /** Draws the scripted fixture with its time running, or (null) stops. */
  playScript(options: FixtureOptions | null): void;
  /** The view being drawn. */
  snapshot(): ActorView | null;
  vehicles(): {
    id: number;
    type: string;
    model: string;
    colour: string;
    drawnAs: string;
    x: number;
    y: number;
    z: number;
    scale: number;
    length: number;
    roll: number;
    steer: number;
    trailer: number;
    braking: boolean;
    /** Overall size of the model as drawn, metres (mirror stubs included in the width). */
    drawnLength: number;
    drawnWidth: number;
    drawnHeight: number;
    /** Drawn from the view's two bodies, and the gap at the kingpin between them, metres. */
    bodies: boolean;
    hitch: number;
  }[];
  units(): {
    unit: number;
    body: number;
    type: string;
    model: string;
    standIn: boolean;
    station: number;
    x: number;
    y: number;
    z: number;
    length: number;
    drawnAs: string;
  }[];
  equipment(): ReturnType<Actors['equipment']['shown']> & { source: string; placements: number };
  /** The vehicle and rail models loaded now: draw calls, triangles and moving parts of each. */
  models(): ReturnType<Actors['models']>;
  /** Model against simulated dimensions (actors/fleet.ts). */
  fleetTable(): Promise<FleetRow[]>;
  /**
   * Does nothing any more: the gate arms are always where the view has them (GateView.arm), with no motion of the
   * scene's own to wait for. Kept so that a script written for the eased arms still runs.
   */
  settleGates(): void;
  /** Puts the free camera at a distance from a site point. */
  lookAt(x: number, y: number, range: number, bearing?: number, elevation?: number): void;
  select(id: number | null): void;
  /** Puts the driver's-view ride on an approach at a distance along it, and holds it there (or lets it run). */
  ride(id: string, distance: number, hold?: boolean): { length: number };
  track(): { length: number; crossing: number };
  lod: typeof LOD;
}

export interface SiteViewer {
  state(): SiteViewerState;
  /**
   * Where the engine's view comes in: a function called once per frame that returns the view to draw (or null).
   * src/site/app.ts connects the page's simulation here.
   */
  connect(source: (() => ActorView | null) | null): void;
  /** The site's data and the station of the road crossing along the track, once the scene is built. */
  loaded: Promise<{ data: SiteData; crossing: number }>;
  debug: SiteDebug;
}

export interface SiteRenderer {
  unionPaint?: boolean;
  domElement: HTMLCanvasElement;
  capabilities: { getMaxAnisotropy(): number };
  info: {
    memory: { geometries: number; textures: number };
    render: { calls: number; triangles: number };
    programs?: unknown[] | null;
  };
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, style: boolean): void;
  beforeCamera?(dt: number): void;
  showEquipment?(visible: boolean): void;
  setup?(site: SiteScene, actors: Actors, camera: SiteCamera, debug: SiteDebug): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
}

export interface SiteViewerOptions {
  planSource?: PlanSource;
  embed?: boolean;
  renderer?: () => SiteRenderer;
  /**
   * The page runs a simulation and will connect it: the notice then says that what moves is simulated, in place of
   * saying that nothing runs.
   */
  live?: boolean;
  /** The simulation version the page runs (named in the notice); 3.0.0 when left out. */
  version?: string;
}

const LAYER_LABELS: Record<Layer, string> = {
  ortho: 'Orthoimage on the ground',
  roadway: 'Reconstructed roadway and markings',
  rail: 'Railroad track',
  buildings: 'Buildings',
  vegetation: 'Trees',
  equipment: 'Signals, gates and signs (positions estimated)',
};

const VIEW_LABELS: Record<SiteView, string> = {
  overhead: 'Overhead',
  oblique: 'Oblique',
  crossing: 'Crossing',
  free: 'Free',
  driver: 'Driver',
  follow: 'Follow',
};

const NOTICE =
  'Simulation VERSION, in development. This is the reconstructed site, built from public lidar, public orthoimagery and agency drawings. Traffic and signals do not run on this geometry yet; nothing shown here is a simulated result.';
/** What the notice adds about the roadside equipment, by where its positions came from. */
const EQUIPMENT_NOTICE = {
  located:
    'The crossing gates and the poles stand where the lidar and the image show them; the signal heads, their supports and the stop sign stand at estimated positions. All are dark: no simulation drives them.',
  estimated:
    'Signal heads, crossing gates and the stop sign stand at estimated positions and are dark: no simulation drives them.',
};
const LIVE_NOTICE =
  'Simulation VERSION, in development. The place is the reconstructed site, built from public lidar, public orthoimagery and agency drawings. The vehicles, the signal indications, the gates and the trains are simulated on that geometry: model output, not observations of the real intersection, and nothing here is a published or validated result. Trains are drawn from eight observed trains; when one comes is chosen on this page, not observed. The acceptance tests are not on this page, and the study results further down are of the earlier versions, on the schematic model geometry, not of this one.';
const LIVE_EQUIPMENT_NOTICE = {
  located:
    'The crossing gates and the poles stand where the lidar and the image show them; the signal heads, their supports and the stop sign stand at estimated positions.',
  estimated: 'Signal heads, crossing gates and the stop sign stand at estimated positions.',
};
const FIXTURE_NOTICE =
  'Test fixture. The vehicles, the train, the signal indications and the gates now shown were placed by a script through the debug hook. No simulation is running; none of this is traffic or a result.';

export function mountSiteViewer(root: HTMLElement, options: SiteViewerOptions = {}): SiteViewer {
  const doc = root.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  if (!options.embed) doc.body.classList.add('site-mode');
  const box = options.embed ? root : root.querySelector<HTMLElement>('#mapbox');
  if (!box) throw new Error('Page markup missing (#mapbox)');
  // The earlier page's canvas, labels and view buttons go; its "simulation stopped" box stays for a page that runs one.
  const halt = box.querySelector('#halt');
  box.replaceChildren();
  if (halt) box.append(halt);
  box.classList.add('site');
  const notice = el('p', 'site-notice');
  notice.id = 'site-notice';
  const named = (text: string): string => text.replace('VERSION', options.version ?? '3.0.0');
  notice.textContent = named(options.live ? LIVE_NOTICE : NOTICE);
  const fixtureNotice = el('p', 'site-notice site-fixture');
  fixtureNotice.id = 'site-fixture';
  fixtureNotice.textContent = FIXTURE_NOTICE;
  fixtureNotice.hidden = true;
  const bar = el('div', 'site-bar');
  const status = el('p', 'hint');
  status.id = 'site-status';
  status.textContent = 'Loading the site…';
  const help = el('p', 'hint');
  help.id = 'site-help';
  if (!options.embed) {
    const viewport = root.querySelector('.viewport');
    if (!viewport) throw new Error('Page markup missing (.viewport)');
    viewport.before(notice, fixtureNotice);
    box.after(bar, help, status);
  }

  const state: SiteViewerState = {
    ready: false,
    view: 'oblique',
    layers: { ortho: true, roadway: true, rail: true, buildings: true, vegetation: true, equipment: true },
    stats: {},
    frames: 0,
    dataset: '',
    source: 'none',
    selected: null,
    ride: RIDES[0].id,
    actors: null,
    info: { geometries: 0, textures: 0, programs: 0, calls: 0, triangles: 0 },
    frameMs: 0,
    camera: { x: 0, y: 0, z: 0 },
  };

  // What is drawn: the debug hook's view when there is one, otherwise the connected source's.
  let source: (() => ActorView | null) | null = null;
  let fixed: ActorView | null = null;
  let script: { options: FixtureOptions; t0: number } | null = null;
  let current: ActorView | null = null;
  // Simulated time of the last view drawn.
  let viewTime = -Infinity;
  let actors: Actors | null = null;
  let camera: SiteCamera | null = null;
  let site: SiteScene | null = null;
  let pendingLook: [number, number, number, number, number] | null = null;
  let clock = 0;

  const never = (): never => {
    throw new Error('The site has not loaded');
  };
  const debug: SiteDebug = {
    fixture: (options) => (actors ? fixtureView(dataRef!.roadway, actors.track.crossing, options) : never()),
    setSnapshot(view) {
      fixed = view;
      script = null;
    },
    playScript(options) {
      script = options ? { options, t0: clock - (options.time ?? 0) } : null;
      fixed = null;
    },
    snapshot: () => current,
    vehicles: () =>
      (actors?.drawnVehicles() ?? []).map((v) => ({
        id: v.id,
        type: v.type,
        model: v.model,
        colour: v.colour,
        drawnAs: v.drawnAs,
        x: v.position.x,
        y: -v.position.z,
        z: v.position.y + (actors?.ground.baseZ ?? 0),
        scale: v.scale,
        length: v.length,
        roll: v.roll,
        steer: v.steer,
        trailer: v.trailer,
        braking: v.braking,
        drawnLength: v.drawnLength,
        drawnWidth: v.drawnWidth,
        drawnHeight: v.drawnHeight,
        bodies: v.bodies,
        hitch: v.hitch,
      })),
    units: () =>
      (actors?.drawnUnits() ?? []).map((u) => ({
        unit: u.unit,
        body: u.body,
        type: u.type,
        model: u.model,
        standIn: u.standIn,
        station: u.station,
        x: u.position.x,
        y: -u.position.z,
        z: u.position.y + (actors?.ground.baseZ ?? 0),
        length: u.length,
        drawnAs: u.drawnAs,
      })),
    equipment: () =>
      actors
        ? {
            ...actors.equipment.shown(),
            source: actors.equipment.source,
            placements: actors.equipment.placements.length,
          }
        : never(),
    models: () => actors?.models() ?? [],
    async fleetTable() {
      const response = await fetch('/models/manifest.json');
      return fleetTable(
        (await response.json()) as Parameters<typeof fleetTable>[0],
        vehicleTypes.types as Record<VehicleTypeName, { len: number; w: number }>,
      );
    },
    settleGates() {},
    lookAt(x, y, range, bearing = 325, elevation = 30) {
      if (camera) camera.place(x, y, range, bearing, elevation);
      else pendingLook = [x, y, range, bearing, elevation];
    },
    select: (id) => select(id),
    ride(id, distance, hold = true) {
      if (!dataRef) return never();
      ride.spec = RIDES.find((r) => r.id === id) ?? RIDES[0];
      ride.line = rideLine(dataRef.roadway, ride.spec);
      ride.s = distance;
      ride.hold = hold;
      state.ride = ride.spec.id;
      if (rideSelect) rideSelect.value = ride.spec.id;
      describe();
      return { length: ride.line.length };
    },
    track: () => (actors ? { length: actors.track.length, crossing: actors.track.crossing } : never()),
    lod: LOD,
  };
  let dataRef: SiteData | null = null;

  let renderer: SiteRenderer;
  try {
    if (options.renderer) renderer = options.renderer();
    else {
      const legacy = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      legacy.outputEncoding = THREE.sRGBEncoding;
      legacy.toneMapping = THREE.ACESFilmicToneMapping;
      legacy.toneMappingExposure = 0.82;
      legacy.shadowMap.enabled = true;
      legacy.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer = legacy;
    }
  } catch {
    state.error = 'WebGL is not available';
    status.textContent = 'The reconstructed site needs WebGL, which this browser does not provide.';
    const failed = Promise.reject<{ data: SiteData; crossing: number }>(new Error(state.error));
    failed.catch(() => undefined);
    return { state: () => state, connect: () => undefined, loaded: failed, debug };
  }
  renderer.domElement.id = 'site-gl';
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute(
    'aria-label',
    'Three-dimensional reconstruction of Sweetwater Road, Temple Street, the railroad crossing and US 78',
  );
  box.append(renderer.domElement);

  const viewButtons = new Map<SiteView, HTMLButtonElement>();
  let ring: THREE.Mesh | null = null;
  let rideSelect: HTMLSelectElement | null = null;
  const ride: { spec: RideSpec; line: Line; s: number; hold: boolean } = {
    spec: RIDES[0],
    line: null as unknown as Line,
    s: 0,
    hold: false,
  };
  let rideSubject: Subject = {
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    left: new THREE.Vector3(0, 0, -1),
    length: 4.6,
    height: 1.5,
  };

  function select(id: number | null): void {
    state.selected = id;
    if (id === null && ring) {
      site?.scene.remove(ring);
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      ring = null;
    }
    describe();
  }

  /** The line under the view: what the camera is attached to and how to move. */
  function describe(): void {
    const v = camera?.view ?? state.view;
    const picked = state.selected !== null ? `vehicle ${state.selected}` : null;
    help.textContent =
      v === 'driver'
        ? picked
          ? `Driver's view from ${picked} (eye 1.2 m above the road). Drag to look around.`
          : state.source !== 'none'
            ? 'Waiting for a simulated car.'
            : `Driver's view riding ${ride.spec.label} along the lane centreline at ${(ride.spec.speed / 0.44704).toFixed(0)} mph: ${ride.spec.speedBasis}. A camera ride, not a simulated vehicle. Drag to look around.`
        : v === 'follow'
          ? picked
            ? `Following ${picked}. Drag to orbit, wheel to change the distance.`
            : 'Follow: click a vehicle to follow it. There are no vehicles until a simulation is connected.'
          : v === 'free'
            ? 'Free camera: drag to orbit, shift-drag or right-drag to pan, wheel to zoom; W A S D or the arrow keys move, Q and E turn, R and F raise and lower (click the view first).'
            : 'Drag to orbit, shift-drag to pan, wheel to zoom. Click a vehicle to select it.';
    if (rideSelect) rideSelect.hidden = v !== 'driver' || picked !== null || state.source !== 'none';
  }

  function start(data: SiteData): void {
    dataRef = data;
    const proposedLane = isSimulationVersion(options.version) && behaviorOf(options.version).has('KI-36');
    const pathA = options.planSource?.behavior.has('KI-84') ? options.planSource : undefined;
    site = buildSiteScene(data, renderer, proposedLane && !pathA, pathA);
    const stage = new Actors(site.scene, data, site.baseZ, site.proposedLane, !!pathA, pathA?.behavior.has('KI-88'));
    actors = stage;
    ride.line = rideLine(data.roadway, ride.spec);
    const cam = new SiteCamera(
      (x, y) => stage.ground.y(x, y),
      (view) => {
        state.view = view;
        // Looking straight down from far above, haze would only wash the plan out.
        site!.scene.fog = view === 'overhead' ? null : site!.fog;
        if (options.embed) return;
        for (const [v, b] of viewButtons) b.setAttribute('aria-pressed', v === view ? 'true' : 'false');
        describe();
      },
    );
    camera = cam;
    if (pendingLook) cam.place(...pendingLook);
    const raycaster = new THREE.Raycaster();
    cam.onClick = (x, y) => {
      raycaster.setFromCamera({ x, y }, cam.active);
      select(stage.pick(raycaster.ray));
    };
    const views = el('div', 'seg');
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Camera view');
    for (const v of SITE_VIEWS) {
      const b = el('button', '', VIEW_LABELS[v]);
      b.id = 'site-view-' + v;
      b.setAttribute('aria-pressed', v === cam.view ? 'true' : 'false');
      b.addEventListener('click', () => cam.setView(v));
      viewButtons.set(v, b);
      views.append(b);
    }
    const zoom = el('div', 'seg');
    zoom.setAttribute('role', 'group');
    zoom.setAttribute('aria-label', 'Zoom');
    const zin = el('button', '', '+');
    zin.setAttribute('aria-label', 'Zoom in');
    zin.addEventListener('click', () => cam.zoom(0.8));
    const zout = el('button', '', '−');
    zout.setAttribute('aria-label', 'Zoom out');
    zout.addEventListener('click', () => cam.zoom(1.25));
    zoom.append(zin, zout);
    rideSelect = el('select');
    rideSelect.id = 'site-ride';
    rideSelect.setAttribute('aria-label', "Approach the driver's view rides");
    for (const r of RIDES) {
      const o = el('option', '', r.label);
      o.value = r.id;
      rideSelect.append(o);
    }
    rideSelect.addEventListener('change', () => {
      ride.spec = RIDES.find((r) => r.id === rideSelect!.value) ?? RIDES[0];
      ride.line = rideLine(data.roadway, ride.spec);
      // A new subject resets camera heading smoothing, including opposite rides.
      rideSubject = { ...rideSubject };
      ride.s = 0;
      ride.hold = false;
      state.ride = ride.spec.id;
      describe();
    });
    bar.append(views, zoom, rideSelect);
    for (const id of Object.keys(LAYER_LABELS) as Layer[]) {
      const label = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.id = 'site-layer-' + id;
      input.checked = true;
      input.addEventListener('change', () => {
        state.layers[id] = input.checked;
        if (id === 'equipment') {
          stage.showEquipment(input.checked);
          renderer.showEquipment?.(input.checked);
        } else site!.layers[id].visible = input.checked;
      });
      label.append(input, el('span', '', LAYER_LABELS[id]));
      bar.append(label);
    }
    cam.attach(renderer.domElement);
    renderer.setup?.(site, stage, cam, debug);
    state.stats = { ...site.stats, equipment: stage.equipment.placements.length };
    state.dataset = data.label;
    const where = stage.equipment.located ? 'located' : 'estimated';
    notice.textContent = named(
      options.live
        ? `${LIVE_NOTICE} ${pathA ? 'Path A is a Stage 4 concept. Widening, mast arms and equipment relocations are design assumptions.' : LIVE_EQUIPMENT_NOTICE[where]}`
        : `${NOTICE} ${EQUIPMENT_NOTICE[where]}`,
    );
    const nextStatus = (source: string) => `${data.credits} Signals, gates and signs: ${source}.`;
    status.textContent = nextStatus(stage.equipment.source);
    describe();
    const resize = (): void => {
      const w = box!.clientWidth || 800;
      const h = box!.clientHeight || 450;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      cam.resize(w, h);
    };
    resize();
    window.addEventListener('resize', resize);
    let last: number | null = null;
    const frame = (now: number): void => {
      if (options.embed && box!.hidden) {
        last = null;
        requestAnimationFrame(frame);
        return;
      }
      const dt = last === null ? 0 : Math.min(0.25, (now - last) / 1000);
      if (last !== null) state.frameMs += (now - last - state.frameMs) * (state.frameMs ? 0.1 : 1);
      last = now;
      clock += dt;
      if (box!.clientWidth !== renderer.domElement.clientWidth) resize();

      renderer.beforeCamera?.(dt);
      current = script
        ? fixtureView(data.roadway, stage.track.crossing, { ...script.options, time: clock - script.t0 })
        : (fixed ?? source?.() ?? null);
      const oldSource = state.source;
      state.source = script || fixed ? 'fixture' : source ? 'connected' : 'none';
      if (oldSource !== state.source) describe();
      // Simulated time gone back (a restart or a change of stage): the vehicle selected is gone, and its id may come
      // back on another vehicle, which the driver and follow views are not to take for it.
      if (current && current.time < viewTime && state.selected !== null) select(null);
      if (current) viewTime = current.time;
      fixtureNotice.hidden = state.source !== 'fixture';
      // The place as it is at the view's plan stage: the stop bars the unified signal removes (scene.ts).
      const arranged = site!.setStage(current?.stage);
      if (arranged) state.stats = { ...state.stats, ...arranged };
      // Bind before drawing, including on the first frame and after a car leaves the network.
      if (cam.view === 'driver' && current && !current.vehicles.some((v) => v.id === state.selected)) {
        let best = Infinity,
          id: number | null = null;
        for (const v of current.vehicles) {
          if (v.type !== 'car') continue;
          const { x, y } = v.position;
          const score = Math.hypot(x + 10, y - 12) + (Math.sin(v.heading) < -0.65 && y > -3 ? 0 : 100);
          if (score < best) {
            best = score;
            id = v.id;
          }
        }
        if (id !== state.selected) select(id);
      }
      stage.hide = cam.view === 'driver' ? state.selected : null;
      stage.update(current, dt, cam.active);
      if (pathA && arranged) {
        state.stats.equipment = stage.equipment.placements.length;
        status.textContent = nextStatus(stage.equipment.source);
      }

      // What the driver and follow views ride with: the selected vehicle, or (driver only) a ride along a lane.
      let subject: Subject | null = null;
      const picked = state.selected === null ? null : stage.vehicle(state.selected);
      if (state.selected !== null && !picked) select(null);
      if (picked) subject = picked;
      else if (cam.view === 'driver' && state.source === 'none') {
        if (!ride.hold) ride.s = (ride.s + ride.spec.speed * dt) % ride.line.length;
        const at = ride.line.at(ride.s);
        const g = stage.ground;
        const rise = g.terrain(at.x + at.tx * 2, at.y + at.ty * 2) - g.terrain(at.x - at.tx * 2, at.y - at.ty * 2);
        const pitch = Math.atan2(rise, 4);
        g.place(at.x, at.y, ROAD_LIFT, rideSubject.position);
        rideSubject.forward.set(at.tx * Math.cos(pitch), Math.sin(pitch), -at.ty * Math.cos(pitch));
        rideSubject.left.set(-at.ty, 0, -at.tx);
        rideSubject.up.crossVectors(rideSubject.forward, rideSubject.left).normalize();
        subject = rideSubject;
      }
      cam.update(dt, subject);
      if (picked && cam.view !== 'driver') {
        if (!ring) {
          ring = new THREE.Mesh(
            new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.9, depthWrite: false }),
          );
          ring.renderOrder = 3;
          site!.scene.add(ring);
        }
        ring.visible = true;
        ring.position.copy(picked.position).addScaledVector(picked.up, 0.06);
        ring.scale.setScalar(picked.length / 2 + 1.2);
      } else if (ring) ring.visible = false;

      renderer.render(site!.scene, cam.active);
      state.frames++;
      state.actors = stage.stats();
      const info = renderer.info;
      state.info = {
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
        calls: info.render.calls,
        triangles: info.render.triangles,
      };
      const eye = cam.active.position;
      state.camera = { x: eye.x, y: -eye.z, z: eye.y };
      state.ready = true;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  const loaded = loadSiteData().then(
    (data) => {
      start(data);
      return { data, crossing: actors!.track.crossing };
    },
    (e: unknown) => {
      state.error = e instanceof Error ? e.message : String(e);
      status.textContent = `The site could not be loaded: ${state.error}`;
      throw e;
    },
  );
  // A page that does not wait for the site still must not leave a rejection unhandled; the status line reports it.
  loaded.catch(() => undefined);
  return {
    state: () => ({ ...state, view: camera?.view ?? state.view }),
    connect(fn) {
      source = fn;
    },
    loaded,
    debug,
  };
}
