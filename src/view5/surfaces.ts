import * as T from 'three4';
import { tile } from '../view4/materials.ts';

// XY tangent normal, roughness and ambient occlusion. Keep data out of
// sRGB conversion. A neutral texel covers progressive loads and failures.
const packed = new Map<string, T.Texture>();
function detail(name: string) {
  const cached = packed.get(name);
  if (cached) return cached;
  const neutral = document.createElement('canvas');
  neutral.width = neutral.height = 1;
  const ctx = neutral.getContext('2d')!;
  ctx.fillStyle = '#8080d0';
  ctx.fillRect(0, 0, 1, 1);
  const map = new T.Texture(neutral);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  map.needsUpdate = true;
  new T.ImageLoader().load('/view5/' + name + '.webp', (image) => {
    map.dispose();
    map.image = image;
    map.needsUpdate = true;
  });
  packed.set(name, map);
  return map;
}

const pavement = `
  vec2 uvStone = st*.32;
  vec4 finish=texture2D(relief,uvStone);
  float aggregate = texture2D(grain,uvStone).r;
  float speck = texture2D(grain,st*1.65).r;
  float tire = masks.r * nearby;
  float paint = smoothstep(.40,.65,diffuseColor.r);
  float variation = smoothstep(.555,.585,weather);
  float grit = clamp((aggregate-.355)*1.75+(speck-.355)*.9,-.46,.58);
  float asphalt = (.94+grit+(weather-.52)*1.38)*(1.-.24*variation);
  asphalt *= 1.-.44*tire;
  vec3 mixColour = vec3(.64,.7,.785)*asphalt;
  // Preserve the painted canvas including yellow lines, arrows and stop bars.
  float scuff=smoothstep(.405,.52,speck)*.46+.14*tire;
  diffuseColor.rgb*=mix(mixColour,vec3(1.-scuff),paint);
  finish.b=clamp(finish.b-.025-.16*tire+.07*paint-.06*variation,.42,.95);
  finish.rg=mix(vec2(.5),finish.rg,.73-.24*paint);
  finish.a=mix(finish.a,1.,.6);
`;

const verge = `
  vec2 uvStone = st*.26;
  vec4 finish=texture2D(relief,uvStone);
  float blade=texture2D(grain,uvStone).r;
  float tufts=texture2D(grain,mat2(.071,.043,-.043,.071)*st).r;
  float slopeTint=texture2D(grain,st*.013).r;
  float loose=pow(texture2D(gravel,st*.56).r,.4545);
  float variation=clamp(.42+(weather-.52)*4.2+(tufts-.43)*3.+(slopeTint-.43)*4.3+(blade-.43)*1.6,0.,1.);
  float mottling=clamp(1.+(blade-.43)*4.+(tufts-.43)*2.6,.36,1.57);
  float scatter=(variation-.5)*.26+(loose-.31)*1.45+(blade-.43)*1.4;
  vec3 baseMask=texture2D(contact,st/204.8+.5).rgb;
  float stones = smoothstep(.06,.9,baseMask.r+scatter*.77)*smoothstep(.0,.07,baseMask.r);
  float shade = baseMask.b*2.;
  vec3 lawn=mix(vec3(.043,.083,.028),vec3(.188,.176,.064),variation)*mottling;
  vec3 soil=mix(vec3(.19,.078,.032),vec3(.225,.183,.127),variation)*(.42+loose*1.96);
  float roadside=smoothstep(.52,.97,masks.g+scatter);
  lawn=mix(lawn,soil,roadside*.94);
  vec3 stone=vec3(.131,.123,.111)*max(.23,1.+(loose-.31)*5.4);
  lawn=mix(lawn,stone,stones);
  vec3 aerial=diffuseColor.rgb*vec3(.56,.62,.41)*mottling;
  diffuseColor.rgb=mix(aerial,lawn,nearby*.91)*(1.-.67*shade*nearby);
  finish.rg=mix(vec2(.5),finish.rg,.89);
  finish.a*=1.-.45*shade*nearby;
`;

// Longer patches follow the rail alignment. The wear bands pick out
// clay at road edges and darker drainage margins. Keep the survey normal.
const field = `
  vec2 uvStone = st*.26;
  vec4 finish=texture2D(relief,uvStone);
  vec3 baseMask=texture2D(contact,st/204.8+.5).rgb*nearby;
  float blade=texture2D(grain,uvStone).r;
  float loose=pow(texture2D(gravel,st*.56).r,.4545);
  vec2 along=mat2(.92,.39,-.39,.92)*st;
  float tuft=texture2D(grain,along*vec2(.054,.115)).r;
  float field=texture2D(grain,along*vec2(.009,.018)).r;
  float dry=clamp(.37+(field-.43)*7.5+(weather-.52)*4.3+(tuft-.43)*1.6,0.,1.);
  float scatter=(loose-.31)*1.36+(blade-.43)*1.1+(tuft-.43)*1.7;
  float margin=masks.g*nearby;
  float ditch=smoothstep(.12,.36,margin)*(1.-smoothstep(.47,.71,margin));
  vec3 green=mix(vec3(.038,.079,.023),vec3(.213,.175,.071),dry);
  green*=clamp(1.+(blade-.43)*4.4+(tuft-.43)*1.7,.36,1.66);
  green*=1.-ditch*.43;
  vec3 clay=vec3(.215,.107,.057)*(.42+loose*1.85);
  float bare=smoothstep(.7,1.05,margin+scatter*.91+.116*dry);
  vec3 ground=mix(green,clay,bare);
  float litter=smoothstep(.057,.20,baseMask.b+scatter*.11);
  ground=mix(ground,vec3(.113,.066,.026)*clamp(.28+loose*2.+scatter,.28,2.),litter*.73);
  float stones=smoothstep(.12,.91,baseMask.r+scatter*.5)*smoothstep(0.,.1,baseMask.r);
  ground=mix(ground,vec3(.131,.123,.111)*max(.23,1.+(loose-.31)*5.4),stones);
  diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.53,.61,.4),ground,.34+.59*nearby)*(1.-1.15*baseMask.b);
  finish.a*=1.-.64*baseMask.b;
`;

// All tiles share the survey XZ basis. Add the micro-slopes in world
// coordinates, retaining the LiDAR normal underneath.
export function groundFinish(
  m: T.MeshStandardMaterial,
  layer: 'roadway' | 'ortho',
  wear: T.Texture,
  contact: T.Texture,
  natural = false,
) {
  const road = layer === 'roadway';
  const name = road ? 'asphalt_02' : 'grass_ground';
  const relief = detail(name),
    grain = tile(name),
    dust = tile('asphalt_04');
  m.customProgramCacheKey = () => (natural ? 'v51-' : 'v5-') + layer;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      wear: { value: wear },
      contact: { value: contact },
      relief: { value: relief },
      grain: { value: grain },
      dust: { value: dust },
      gravel: { value: tile('gravel_stones') },
    });
    s.vertexShader =
      'varying vec2 st;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nst=position.xz;');
    s.fragmentShader =
      'varying vec2 st;uniform sampler2D wear,relief,grain,dust,gravel,contact;\n' +
      s.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
      vec3 masks=texture2D(wear,st/204.8+.5).rgb;
      float nearby=1.-smoothstep(72.,102.,max(abs(st.x),abs(st.y)));
      float weather=texture2D(dust,st*.041).r;
      ${road ? pavement : natural ? field : verge}
      float roughnessFactor=finish.b;
    `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
      vec2 slope=finish.rg*2.-1.;
      normal=normalize(normal+mat3(viewMatrix)*vec3(slope.x,0.,slope.y));`,
        )
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
      reflectedLight.indirectDiffuse *= finish.a;
      reflectedLight.indirectSpecular *= finish.a;`,
        );
  };
}

export function stoneFinish(m: T.MeshStandardMaterial, layer: 'panel' | 'ballast') {
  const concrete = layer === 'panel';
  const relief = detail(concrete ? 'asphalt_04' : 'gravel_stones');
  m.normalMap = relief;
  m.color.set(concrete ? 0xd9d2bd : 0xffffff);
  m.customProgramCacheKey = () => 'v5-' + layer;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `
      vec4 finish=texture2D(normalMap,vNormalMapUv);
      float roughnessFactor=finish.b;
      ${
        concrete
          ? `
        float seam=min(fract(vMapUv.x/.96),1.-fract(vMapUv.x/.96));
        diffuseColor.rgb*=1.-.36*(1.-smoothstep(.005,.045,seam));
      `
          : `
        diffuseColor.rgb*=vec3(1.59,1.53,1.49)*mix(.54,1.17,finish.a);
        // Ribbon UVs use 0.48 repeats/m. Tie centres are spaced 0.5 m.
        vec2 bed=vMapUv/.48;
        float lateral=abs(bed.y);
        float tie=1.-smoothstep(.10,.195,abs(fract(2.*bed.x+.5)-.5)*.5);
        float rail=1.-smoothstep(.03,.23,abs(lateral-.7175));
        diffuseColor.rgb*=(1.-.53*rail)*(1.-.57*tie*(1.-smoothstep(1.29,1.41,lateral)));
      `
      }
    `,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
      normal=normalize(tbn * vec3(finish.rg*2.-1.,1.));`,
      )
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=finish.a;');
  };
}
