import * as T from 'three4';
import { tile } from '../view4/materials.ts';

// Illustrative hardscape in site metres. Extents follow the aprons and
// parking areas visible on the registered USDA NAIP 2025 orthoimage
// (public/site/ortho.jpg). No connection to drivable paths or stall counts.
export const aprons = [
  [
    [-93, -65],
    [-92, -46],
    [-63, -43],
    [-26, -31],
    [-9, -28],
    [7, -34],
    [17, -65],
    [2, -72],
    [-76, -95],
    [-90, -83],
  ],
  [
    [19, -24],
    [47, -13],
    [54, -25],
    [56, -40],
    [48, -57],
    [55, -79],
    [42, -87],
    [30, -65],
    [20, -36],
  ],
  [
    [-9, 93],
    [17, 103],
    [37, 55],
    [12, 42],
    [5, 47],
    [-4, 69],
  ],
  [
    [-89, 41],
    [-74, 80],
    [-52, 94],
    [-44, 96],
    [-58, 56],
    [-69, 38],
  ],
];

export function lotMap() {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(10, 0, 0, -10, 1024, 1024);
  ctx.fillStyle = '#ff0000';
  for (const ring of aprons) {
    ctx.beginPath();
    for (const [x, y] of ring) ctx.lineTo(x, y);
    ctx.fill();
  }
  // Blue carries concrete walks, green the worn parking paint. Clip both
  // to the aprons and leave the roadway's separate paint layer alone.
  ctx.beginPath();
  for (const ring of aprons) {
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (const [x, y] of ring) ctx.lineTo(x, y);
    ctx.closePath();
  }
  ctx.clip();
  const strip = (x: number, y: number, a: number, w: number, d: number, count: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = '#ff00ff';
    ctx.fillRect(0, -1.2, w, 3.2);
    ctx.fillStyle = '#ffff00';
    for (let i = 0; i < count; i++) {
      ctx.fillRect(i * 2.78, 2.35, 0.13, d);
      ctx.fillRect(i * 2.78, 2.35, 2.82, 0.1);
    }
    ctx.restore();
  };
  strip(-88, -64, 0.305, 80, 4.45, 26);
  strip(-10.9, -38, 0.31, 7.45, 0, 0);
  strip(-10, -45, 0.31, 16.3, 0, 0);
  strip(22, -28, 0.38, 26.5, 0, 0);
  strip(32, -54, 1.95, 27, 0, 0);
  strip(16, 103, -2.77, 26, 4.9, 9);
  strip(-69.5, 73.7, -1.216, 25, 4.6, 8);
  strip(34, -66, 1.94, 10, 0, 0);
  const map = new T.CanvasTexture(c);
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

export function forecourtFinish(m: T.MeshStandardMaterial, mask: T.Texture) {
  const base = m.onBeforeCompile;
  m.customProgramCacheKey = () => 'v52-lots';
  m.onBeforeCompile = (s, gpu) => {
    base.call(m, s, gpu);
    s.uniforms.apron = { value: mask };
    s.fragmentShader =
      'uniform sampler2D apron;\n' +
      s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `
      vec3 lot=texture2D(apron,st/204.8+.5).rgb;
      float cover=lot.r*(1.-smoothstep(96.,102.,max(abs(st.x),abs(st.y))));
      vec2 slabs=mat2(.942,.335,-.335,.942)*st/1.45;
      float seam=min(abs(fract(slabs.x)-.5),abs(fract(slabs.y)-.5));
      float dirt=texture2D(dust,st*.32).r;
      float stain=smoothstep(.48,.61,weather);
      vec3 walk=vec3(.33,.301,.249)*(1.-.37*(1.-smoothstep(.001,.014,seam)));
      vec3 tar=vec3(.13,.129,.124)*(1.-stain*.52);
      vec3 yard=mix(tar,walk,lot.b)*clamp(1.+(dirt-.53)*2.1+(loose-.31)*.87,.4,1.45);
      yard=mix(yard,vec3(.59,.55,.44),lot.g*smoothstep(.38,.56,dirt));
      diffuseColor.rgb=mix(diffuseColor.rgb,yard*(1.-baseMask.b*.95),cover);
      finish.rg=mix(finish.rg,vec2(.5),cover*.76);
      roughnessFactor=mix(roughnessFactor,.89,cover);
      #include <normal_fragment_begin>
    `,
      );
  };
}

// Project masonry onto the actual wall plane and suppress subpixel mortar
// at long range. Roofing uses the same world axes as the commercial strip.
export function masonry(m: T.MeshStandardMaterial) {
  m.customProgramCacheKey = () => 'v52-masonry';
  m.onBeforeCompile = (s) => {
    s.uniforms.grit = { value: tile('asphalt_04') };
    s.vertexShader =
      'varying vec3 site,wallNormal;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsite=position;wallNormal=normal;');
    s.fragmentShader =
      'varying vec3 site,wallNormal;uniform sampler2D grit;\n' +
      s.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
      vec3 n=normalize(wallNormal);
      float roof=step(.65,abs(n.y));
      vec2 wall=vec2(dot(site.xz,vec2(n.z,-n.x)),site.y);
      vec2 row=wall*vec2(4.45,12.1);
      vec2 aa=max(fwidth(row)*.5,vec2(.001));
      float fade=1.-smoothstep(.28,1.2,aa.y);
      row.x+=.5*mod(floor(row.y),2.);
      vec2 edge=abs(fract(row)-.5);
      vec2 coverage=smoothstep(vec2(.478,.445)-aa,vec2(.478,.445)+aa,edge);
      float joint=mix(.085,.76*max(coverage.x,coverage.y),fade);
      float delta=fract(sin(dot(floor(row),vec2(56.7,21.1)))*4096.);
      float streak=texture2D(grit,wall*vec2(.37,.054)).r;
      float coarse=texture2D(grit,wall*.7).r;
      vec3 red=mix(vec3(.26,.092,.057),vec3(.17,.064,.047),delta);
      vec3 brick=mix(red,vec3(.318,.235,.18),joint)*(.58+.9*coarse+1.7*(streak-.52));
      vec2 plan=mat2(.94,.34,-.34,.94)*site.xz;
      float dust=texture2D(grit,plan*.064).r;
      float lap=abs(fract(plan.x*.77)-.5);
      float rib=(1.-smoothstep(.002,.024,lap))*(1.-smoothstep(.12,.4,fwidth(plan.x)));
      float weather=clamp(.9+1.72*(dust-.52)+.96*(texture2D(grit,plan*.43).r-.52),.51,1.2);
      vec3 metal=mix(diffuseColor.rgb,vec3(.39,.374,.33),.57)*weather*(1.-rib*.46);
      diffuseColor.rgb=mix(mix(brick,diffuseColor.rgb*.64,smoothstep(82.,150.,length(site.xz))),metal,roof);
      float roughnessFactor=mix(.9,.75,roof);
    `,
      );
  };
}
