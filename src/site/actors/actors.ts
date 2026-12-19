// Everything in the site scene that is not the place: road vehicles, trains, signal faces, crossing gates. One
// object, one call per frame: update(view, dt, camera) draws the view it is given (types.ts) and nothing else.
//
// It reads the view and never writes to it, holds no simulation state, and decides nothing a simulation decides:
// which model draws a vehicle, how wheels turn and where a gate arm is on its way down are picture, kept here.
import * as THREE from 'three';
import type { TempleLane } from '../temple-lane.ts';
import type { SiteData } from '../data.ts';
import { Equipment } from './equipment.ts';
import { Ground } from './ground.ts';
import { ModelLibrary, type LibraryStats } from './library.ts';
import { Track, TrainLayer, type DrawnUnit } from './trains.ts';
import type { SiteView } from './types.ts';
import { VehicleLayer, type DrawContext, type DrawnVehicle } from './vehicles.ts';

export interface ActorStats {
  vehicles: number;
  /** Vehicles by what they were drawn with in the last frame. */
  lod1: number;
  lod2: number;
  boxes: number;
  culled: number;
  /** Units of the trains in the view, and those drawn (on the site). */
  trainUnits: number;
  trainUnitsDrawn: number;
  /** Drawn rail bodies that are a stand-in for a type with no model. */
  standIns: number;
  /** Draw calls of the vehicles and trains in the last frame, without shadow passes, and their triangles. */
  calls: number;
  triangles: number;
  models: LibraryStats;
  equipment: LibraryStats;
  equipmentReady: boolean;
}

/** Field of view (degrees) at which the level-of-detail distances apply as written. */
const BASE_FOV = 38;

export class Actors {
  /** Holds every object this class adds to the scene. */
  readonly group = new THREE.Group();
  readonly ground: Ground;
  readonly track: Track;
  readonly pathA: boolean;
  private readonly original: Equipment;
  private readonly widened?: Equipment;
  private showProposed = false;
  private equipmentVisible = true;
  get equipment() {
    return this.showProposed && this.widened ? this.widened : this.original;
  }
  showEquipment(visible: boolean) {
    this.equipmentVisible = visible;
    this.original.visible = visible && !this.showProposed;
    if (this.widened) this.widened.visible = visible && this.showProposed;
  }
  private readonly library: ModelLibrary;
  private readonly vehicles: VehicleLayer;
  private readonly trains: TrainLayer;
  private readonly ctx: DrawContext = {
    eye: new THREE.Vector3(),
    lodScale: 1,
    frustum: new THREE.Frustum(),
    now: 0,
    dt: 0,
    hide: null,
  };
  private readonly projection = new THREE.Matrix4();
  private active = false;
  /** The vehicle the driver camera sits in, which is then not drawn. */
  hide: number | null = null;

  constructor(
    scene: THREE.Scene,
    data: SiteData,
    baseZ: number,
    lane?: TempleLane | null,
    pathA = false,
    refined = false,
  ) {
    this.pathA = pathA;
    this.group.name = 'actors';
    scene.add(this.group);
    this.ground = new Ground(data, baseZ);
    this.track = new Track(data.tracks[0].centreline, data.roadway.alignments.sweetwater.points);
    this.library = new ModelLibrary(this.group);
    this.vehicles = new VehicleLayer(this.library, this.ground, this.group);
    this.trains = new TrainLayer(
      this.library,
      this.ground,
      data.tracks.map((t, i) =>
        i === 0 ? this.track : new Track(t.centreline, data.roadway.alignments.sweetwater.points),
      ),
    );
    this.original = new Equipment(this.group, data, this.ground, this.track, lane);
    if (pathA) {
      this.widened = new Equipment(this.group, data, this.ground, this.track, null, true, refined);
      this.widened.visible = false;
      // The View 4 utility spans are built once, before the first stage update.
      for (const pole of this.original.placements)
        if (pole.type === 'pole' && pole.id === 'utility-pole-11') {
          const moved = this.widened.placements.find((p) => p.id === pole.id);
          if (moved?.type === 'pole') pole.proposedXY = moved.xy;
        }
    }
  }

  /**
   * Draws a view for one frame. `view` null (or an empty view never given) draws no vehicle and no train, with the
   * signal faces dark and the gates up. `dt` is the real time since the last frame, seconds; `camera` decides the
   * level of detail and what is left out as out of sight.
   */
  update(view: SiteView | null, dt: number, camera?: THREE.Camera): void {
    const ctx = this.ctx;
    ctx.dt = Math.max(0, Math.min(0.25, dt));
    ctx.now += ctx.dt;
    ctx.hide = this.hide;
    if (camera) {
      camera.updateMatrixWorld();
      ctx.eye.setFromMatrixPosition(camera.matrixWorld);
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      ctx.frustum.setFromProjectionMatrix(this.projection);
      const p = camera as THREE.PerspectiveCamera;
      const o = camera as THREE.OrthographicCamera;
      if (p.isPerspectiveCamera)
        ctx.lodScale = Math.tan((p.fov * Math.PI) / 360) / Math.tan((BASE_FOV * Math.PI) / 360) / (p.zoom || 1);
      else if (o.isOrthographicCamera) {
        // Looking straight down from far above: the distance that would show the same height of ground.
        const equivalent = (o.top - o.bottom) / 2 / Math.tan((BASE_FOV * Math.PI) / 360);
        ctx.lodScale = equivalent / Math.max(1, ctx.eye.y);
      }
    }
    const useWidening = this.pathA && view?.stage === 4;
    if (useWidening !== this.showProposed) {
      this.showProposed = useWidening;
      this.showEquipment(this.equipmentVisible);
    }
    this.equipment.update(view, ctx);
    if (!view) {
      if (this.active) this.clear();
      return;
    }
    this.active = true;
    this.library.begin();
    this.vehicles.draw(view, ctx);
    this.trains.draw(view, ctx);
    this.library.end(ctx.now);
  }

  /**
   * Forgets every vehicle and train and releases every model loaded for them. The equipment stays, with only what it
   * is being drawn with: a detailed gate model no camera is near is released too.
   */
  clear(): void {
    this.vehicles.clear();
    this.trains.clear();
    this.library.clear();
    this.equipment.trim(this.ctx.now);
    this.active = false;
  }

  /** Starts loading the light model of every vehicle and rail type, before any is in view. */
  preload(models: readonly string[]): void {
    this.library.preload(models);
  }

  vehicle(id: number): DrawnVehicle | null {
    return this.vehicles.get(id);
  }

  drawnVehicles(): DrawnVehicle[] {
    return this.vehicles.drawn();
  }

  drawnUnits(): DrawnUnit[] {
    return this.trains.drawn();
  }

  /** The vehicle and rail models loaded now: size, draw calls, triangles, and what of each can be moved. */
  models(): ReturnType<ModelLibrary['describe']> {
    return this.library.describe();
  }

  /** The id of the vehicle under a ray, or null. */
  pick(ray: THREE.Ray): number | null {
    return this.vehicles.pick(ray);
  }

  stats(): ActorStats {
    const drawn = this.vehicles.drawn();
    const models = this.library.stats();
    const count = (as: DrawnVehicle['drawnAs']): number => drawn.filter((v) => v.drawnAs === as).length;
    return {
      vehicles: drawn.length,
      lod1: count('lod1'),
      lod2: count('lod2'),
      boxes: count('box'),
      culled: count('culled'),
      trainUnits: this.trains.total,
      trainUnitsDrawn: this.trains.drawn().length,
      standIns: this.trains.standIns,
      calls: models.calls + this.vehicles.extraCalls,
      triangles: models.triangles,
      models,
      equipment: this.equipment.stats(),
      equipmentReady: this.equipment.ready,
    };
  }

  /** Releases everything, the equipment included, and takes this out of the scene. */
  dispose(): void {
    this.clear();
    this.original.dispose();
    this.widened?.dispose();
    this.group.parent?.remove(this.group);
  }
}
