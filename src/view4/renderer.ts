import type { streets } from './streets.ts';
import type { woodland } from '../view5/piedmont.ts';
import type * as View5 from '../view5/daylight.ts';
import { resolutionControl } from './resolution.ts';
import { cabin } from './cabin.ts';
import { tread } from './detail.ts';
import * as T from 'three4';
import type { SiteRenderer } from '../site/viewer.ts';
import { bridge } from './bridge.ts';
import { landscape } from './landscape.ts';
import { storyCamera, type StoryCamera } from './story.ts';
import { cinema } from './cinema.ts';

export interface RendererOptions {
  look?: typeof View5 & { woodland?: typeof woodland; streets?: typeof streets };
  embed?: boolean;
  fixedResolution?: boolean;
  onReady?: (camera: StoryCamera) => void;
  onFrame?: (camera: StoryCamera) => void;
}

export function createRenderer(options: RendererOptions = {}): SiteRenderer {
  let story: StoryCamera | undefined;
  const small = matchMedia('(pointer:coarse)').matches;
  const gpu = new T.WebGLRenderer({ antialias: !small, powerPreference: 'high-performance' });
  gpu.toneMapping = T.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 0.94;
  gpu.shadowMap.enabled = true;
  gpu.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const haze = new T.FogExp2(0xb6c7ce, 0.0054);
  scene.background = new T.Color(0x9ec4e5);
  scene.environmentIntensity = 0.74;
  const sun = new T.DirectionalLight(0xffe2b3, 3.55);
  sun.position.set(-75, 49, -59);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  const sc = sun.shadow.camera;
  Object.assign(sc, { left: -68, right: 68, bottom: -68, top: 68, near: 0.5, far: 245 });
  sc.updateProjectionMatrix();
  sun.shadow.normalBias = 0.034;
  sun.shadow.bias = -0.00018;
  const fill = new T.HemisphereLight(0xdcebff, 0xd9bf99, 0.63);
  scene.add(sun, sun.target, fill);
  scene.backgroundRotation.y = scene.environmentRotation.y = -2.2;
  scene.backgroundIntensity = 0.93;
  options.look?.daylight(scene, sun, fill, haze, gpu);
  new T.TextureLoader().load('/view4/sky.jpg', (t) => {
    t.colorSpace = T.SRGBColorSpace;
    t.mapping = T.EquirectangularReflectionMapping;
    scene.background = t;
    if (!scene.environment) scene.environment = t;
  });
  const lens = new T.PerspectiveCamera(),
    plan = new T.OrthographicCamera();
  let driver: (camera: T.Camera) => void = () => {};
  let sync = () => {},
    update = (_visible: boolean, _position: T.Vector3) => {};
  let equipment = true;
  let width = 0,
    height = 0,
    ratio = 1,
    scale = 1;
  const quality = resolutionControl();
  const resize = () => {
    gpu.setPixelRatio(Math.min(ratio, small ? 1.35 : 1.75, Math.sqrt(3200000 / (width * height))) * scale);
    gpu.setSize(width, height, false);
  };
  return {
    unionPaint: true,
    domElement: gpu.domElement,
    info: gpu.info,
    capabilities: gpu.capabilities,
    setPixelRatio(r) {
      ratio = r;
    },
    setSize(w, h) {
      width = w;
      height = h;
      resize();
    },
    setup(site, actors, cam, debug) {
      driver = cabin(scene, actors);
      const wear = tread(actors.ground);
      const finish = options.look?.materials(actors, wear);
      sync = bridge(site, scene, wear, finish);
      update = landscape(scene, actors, site, finish, options.look?.woodland, options.look?.streets);
      if (options.embed) {
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        story = storyCamera(
          cam,
          gpu.domElement,
          () => debug.select(null),
          () => motion.matches,
        );
        options.onReady?.(story);
      } else
        cinema(
          gpu.domElement,
          cam,
          debug,
          options.look?.streets ? '5.2' : options.look?.woodland ? '5.1' : options.look ? '5.0' : '4.0',
        );
    },
    beforeCamera(dt) {
      story?.frame(dt);
    },
    showEquipment(visible) {
      equipment = visible;
    },
    render(source, cam) {
      sync();
      const camera = source.fog ? lens : plan;
      scene.fog = source.fog ? haze : null;
      camera.position.fromArray(cam.position.toArray());
      camera.quaternion.fromArray(cam.quaternion.toArray());
      camera.projectionMatrix.fromArray(cam.projectionMatrix.elements);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      driver(camera);
      update(equipment, camera.position);
      gpu.render(scene, camera);
      if (story) {
        cam.updateMatrixWorld();
        options.onFrame?.(story);
      }
      if (options.fixedResolution) return;
      const next = quality(performance.now(), document.hidden);
      if (next !== scale) {
        scale = next;
        resize();
      }
    },
  };
}
