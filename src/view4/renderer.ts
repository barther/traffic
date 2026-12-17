import { cabin } from './cabin.ts';
import { tread } from './detail.ts';
import * as T from 'three4';
import type { SiteRenderer } from '../site/viewer.ts';
import { bridge } from './bridge.ts';
import { landscape } from './landscape.ts';
import { cinema } from './cinema.ts';

export function createRenderer(): SiteRenderer {
  const small = matchMedia('(pointer:coarse)').matches;
  const gpu = new T.WebGLRenderer({ antialias: !small, powerPreference: 'high-performance' });
  gpu.toneMapping = T.ACESFilmicToneMapping;
  gpu.toneMappingExposure = 0.94;
  gpu.shadowMap.enabled = true;
  gpu.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  const haze = new T.FogExp2(0xaec2cc, 0.0045);
  scene.background = new T.Color(0x9ec4e5);
  scene.environmentIntensity = 0.74;
  const sun = new T.DirectionalLight(0xffe6bd, 3.8);
  sun.position.set(-75, 49, -59);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  const sc = sun.shadow.camera;
  Object.assign(sc, { left: -68, right: 68, bottom: -68, top: 68, near: 0.5, far: 245 });
  sc.updateProjectionMatrix();
  sun.shadow.normalBias = 0.034;
  sun.shadow.bias = -0.00018;
  scene.add(sun, sun.target, new T.HemisphereLight(0xdcebff, 0xd9bf99, 0.63));
  new T.TextureLoader().load('/view4/sky.jpg', (t) => {
    t.colorSpace = T.SRGBColorSpace;
    t.mapping = T.EquirectangularReflectionMapping;
    scene.background = scene.environment = t;
    scene.backgroundRotation.y = scene.environmentRotation.y = -2.2;
    scene.backgroundIntensity = 0.93;
  });
  const lens = new T.PerspectiveCamera(),
    plan = new T.OrthographicCamera();
  let driver: (camera: T.Camera) => void = () => {};
  let sync = () => {},
    update = (_visible: boolean) => {};
  let equipment = true;
  let width = 0,
    height = 0,
    ratio = 1,
    scale = 1,
    frames = 0,
    start = 0;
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
      sync = bridge(site, scene, tread(actors.ground));
      update = landscape(scene, actors, site);
      cinema(gpu.domElement, actors, cam, debug);
    },
    showEquipment(visible) {
      equipment = visible;
    },
    render(source, cam) {
      sync();
      update(equipment);
      const camera = source.fog ? lens : plan;
      scene.fog = source.fog ? haze : null;
      camera.position.fromArray(cam.position.toArray());
      camera.quaternion.fromArray(cam.quaternion.toArray());
      camera.projectionMatrix.fromArray(cam.projectionMatrix.elements);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      driver(camera);
      gpu.render(scene, camera);
      const now = performance.now();
      if (++frames === 12) start = now;
      if (frames >= 42) {
        const ms = (now - start) / 30;
        const next = ms > 42 ? Math.max(0.68, scale - 0.1) : ms < 22 ? Math.min(1, scale + 0.1) : scale;
        if (next !== scale) {
          scale = next;
          resize();
        }
        frames = 12;
        start = now;
      }
    },
  };
}
