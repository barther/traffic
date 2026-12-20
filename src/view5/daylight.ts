import * as T from 'three4';
import type { Actors } from '../site/actors/actors.ts';
import { surface, tile } from '../view4/materials.ts';
import { groundFinish, stoneFinish } from './surfaces.ts';

// Art-directed morning, not a solar-position model. +X east, +Z south.
export function daylight(
  scene: T.Scene,
  sun: T.DirectionalLight,
  fill: T.HemisphereLight,
  haze: T.FogExp2,
  gpu: T.WebGLRenderer,
) {
  sun.position.set(85, 58, -37);
  sun.color.set(0xffe6c4);
  sun.intensity = 4.55;
  sun.shadow.normalBias = 0.022;
  sun.shadow.bias = -0.0001;
  fill.color.set(0xb3d8ff);
  fill.groundColor.set(0xe2bc91);
  fill.intensity = 0.97;
  scene.environmentIntensity = 0.68;
  gpu.toneMappingExposure = 0.91;
  haze.color.set(0xc4daee);
  haze.density = 0.00365;
  // Orient the visible sky and the reflection probe together. The 1K
  // original has its brightest point at longitude 34 degrees.
  scene.backgroundRotation.y = scene.environmentRotation.y = 1.01;
  // Keep the lower-cost sky as a fallback on WebGL2 devices without
  // renderable float textures. Only this view requests the HDR probe.
  if (gpu.extensions.has('EXT_color_buffer_float') || gpu.extensions.has('EXT_color_buffer_half_float')) {
    new T.FileLoader().setResponseType('arraybuffer').load('/view5/morning.rgba16f', (bytes) => {
      if (typeof bytes === 'string' || bytes.byteLength !== 512 * 256 * 8) return;
      const probe = new T.DataTexture(new Uint16Array(bytes), 512, 256, T.RGBAFormat, T.HalfFloatType);
      probe.flipY = true;
      probe.mapping = T.EquirectangularReflectionMapping;
      probe.colorSpace = T.LinearSRGBColorSpace;
      probe.minFilter = probe.magFilter = T.LinearFilter;
      probe.needsUpdate = true;
      scene.environment = probe;
    });
  }
}

// A local, static mask avoids an extra depth pass every frame. One texel
// covers 20 cm in the same site frame as the lane wear texture.
function contacts({ ground, track }: Actors) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(5, 0, 0, -5, 512, 512);
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighten';
  const path = (points: number[][]) => {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
  };
  // Red carries the track bed, blue shade from foundations and trees.
  path(track.points);
  for (let i = 14; i >= 0; i--) {
    ctx.lineWidth = 4.28 + i * 0.23;
    ctx.strokeStyle = 'rgb(' + (255 - 17 * i) + ',0,0)';
    ctx.stroke();
  }
  for (const { footprint } of ground.data.buildings) {
    path(footprint);
    ctx.closePath();
    for (let i = 10; i > 0; i--) {
      ctx.lineWidth = i * 0.67;
      ctx.strokeStyle = 'rgb(0,0,' + Math.round(120 * Math.exp(-0.27 * i)) + ')';
      ctx.stroke();
    }
  }
  for (const { x, y, radius } of ground.data.trees) {
    if (Math.max(Math.abs(x), Math.abs(y)) > 110) continue;
    const r = Math.max(1, radius * 1.18);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, '#00007d');
    grad.addColorStop(0.15, '#00003c');
    grad.addColorStop(0.72, '#00001d');
    grad.addColorStop(1, '#000000');
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const mask = new T.CanvasTexture(c);
  mask.flipY = false;
  return mask;
}

// GLBs combine glass, tires and trim into one vertex-colour batch. The four
// glass swatches are from the fleet's original linear baseColorFactors.
function fleet(m: T.MeshStandardMaterial) {
  m.customProgramCacheKey = () => 'v5-fleet';
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      vec3 c = diffuseColor.rgb;
      float glass = 1.-step(.005,min(
        min(distance(c,vec3(.20,.22,.23)),distance(c,vec3(.22,.24,.25))),
        min(distance(c,vec3(.36,.40,.40)),distance(c,vec3(.15,.18,.18)))));
      float tire = 1.-step(.004,distance(c,vec3(.035,.035,.037)));
      roughnessFactor=mix(roughnessFactor,.85,tire);
      roughnessFactor=mix(roughnessFactor,.075,glass);
      diffuseColor.rgb=mix(c,vec3(.06,.086,.108),glass);
      diffuseColor.rgb*=1.-.48*tire;
    `,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
      metalnessFactor=mix(metalnessFactor,.46,glass);`,
      );
  };
}

function rail(m: T.MeshStandardMaterial) {
  m.flatShading = true;
  m.customProgramCacheKey = () => 'v5-steel';
  m.onBeforeCompile = (s) => {
    s.uniforms.oxide = { value: tile('rust_coarse_01') };
    s.vertexShader =
      'varying vec3 rail;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrail=position;');
    s.fragmentShader =
      'varying vec3 rail;uniform sampler2D oxide;\n' +
      s.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
      float crown=step(.72,abs(normalize(cross(dFdx(rail),dFdy(rail))).y));
      float grains=texture2D(oxide,vec2(rail.x+rail.z*.31,rail.y)*2.5).r;
      float stains=texture2D(oxide,vec2(rail.x*.27,rail.z*19.)).r;
      vec3 web=mix(vec3(.036,.017,.009),vec3(.216,.081,.034),smoothstep(.20,.61,grains));
      diffuseColor.rgb=mix(web,vec3(.46,.46,.45)*(.75+.63*stains),crown);
      float roughnessFactor=mix(.82-.22*grains,.14+.15*stains,crown);`,
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(.24,.87,crown);');
  };
}

export function materials(actors: Actors, tracks: T.Texture, natural = false) {
  const contact = contacts(actors);
  return (m: T.MeshStandardMaterial, layer: string) => {
    if (layer === 'roadway' || layer === 'ortho') {
      groundFinish(m, layer, tracks, contact, natural);
    } else if (layer === 'ballast' || layer === 'panel') {
      stoneFinish(m, layer);
    } else if (layer === 'rubber') {
      m.color.set(0x252525);
      m.roughness = 0.84;
    } else if (layer === 'bark') {
      m.map = tile('rough_wood');
      m.map.colorSpace = T.SRGBColorSpace;
      m.color.set(0xbdb4a5);
    } else if (layer === 'canopy') {
      m.color.setRGB(1.05, 1.33, 1.0);
      m.alphaTest = 0.63;
      m.envMapIntensity = 0.55;
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
        // Diffuse transmission through the sunlit side of each leaf cluster.
        float through = max(0.,-dot(normal,directionalLights[0].direction));
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.33,.41,.16)*through;`,
        );
      };
    } else if (layer === 'rail' && m.metalness > 0.5) {
      rail(m);
    } else if (layer === 'rail') {
      surface(m, layer, tracks);
      // The local X axis of the instanced ties runs across the track.
      m.customProgramCacheKey = () => 'v5-sleepers';
      m.onBeforeCompile = (s) => {
        s.vertexShader =
          'varying vec2 sleeper;\n' +
          s.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
          float offset=fract(float(gl_InstanceID)*.618034);
          sleeper=vec2(abs(position.x),offset);
          vMapUv+=vec2(offset,fract(offset*9.));`,
          );
        s.fragmentShader =
          'varying vec2 sleeper;\n' +
          s.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
          float chair=1.-smoothstep(.135,.27,abs(sleeper.x-.7175));
          diffuseColor.rgb*=(.73+.58*sleeper.y)*(1.-.52*chair);`,
          );
      };
    } else if (layer === 'actors' && m.vertexColors && m.metalness === 0.05) {
      fleet(m);
    } else {
      surface(m, layer, tracks);
      if (layer === 'buildings') {
        // Weather the roof membranes, leaving the footprint and trim alone.
        const base = m.onBeforeCompile;
        m.customProgramCacheKey = () => 'v5-masonry';
        m.onBeforeCompile = (s, gpu) => {
          base.call(m, s, gpu);
          s.fragmentShader = s.fragmentShader.replace(
            '#include <roughnessmap_fragment>',
            `
            diffuseColor.rgb*=mix(1.08,.59+(dust-.52)*1.4,side);
            float roughnessFactor=mix(.94,.67,side);`,
          );
        };
      }
      if (layer === 'actors' && !m.map && !m.vertexColors && m.metalness > 0.15) {
        m.metalness = 0.32;
        m.roughness = 0.19;
        m.envMapIntensity = 1.55;
      }
    }
  };
}
