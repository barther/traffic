import * as T from 'three4';
const maps = new Map<string, T.Texture>();
export function tile(name: string) {
  let tex = maps.get(name);
  if (!tex) {
    tex = new T.TextureLoader().load('/view4/' + name + '.jpg');
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 6;
    maps.set(name, tex);
  }
  return tex;
}
export function surface(m: T.MeshStandardMaterial, layer: string, tracks: T.Texture) {
  if (layer === 'actors' && !m.map && !m.vertexColors && m.metalness > 0.15) {
    m.metalness = 0.42;
    m.roughness = 0.235;
    m.envMapIntensity = 1.35;
  }
  // The fleet packs glass, tires and rims into the same vertex-colour batch.
  if (layer === 'actors' && m.vertexColors && m.metalness === 0.05) {
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
 float glassMask=1.-smoothstep(.005,.035,distance(diffuseColor.rgb,vec3(.22,.24,.25)));
 float tireMask=1.-smoothstep(.001,.004,distance(diffuseColor.rgb,vec3(.035,.035,.037)));
 roughnessFactor=mix(roughnessFactor,.095,glassMask);
 roughnessFactor=mix(roughnessFactor,.94,tireMask);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.068,.102,.131),glassMask);
 `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
 metalnessFactor=mix(metalnessFactor,.68,glassMask);
 `,
        );
    };
    m.customProgramCacheKey = () => 'fleet';
  }
  if (layer === 'rail') {
    if (m.metalness > 0.5) {
      m.color.set(0xccc9c5);
      m.roughness = 0.24;
      m.flatShading = true;
      m.onBeforeCompile = (s) => {
        s.uniforms.oxide = { value: tile('rust_coarse_01') };
        s.vertexShader =
          'varying vec3 rail;\n' +
          s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrail=position;');
        s.fragmentShader =
          'varying vec3 rail; uniform sampler2D oxide;\n' +
          s.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
 float topFace=step(.7,abs(normalize(cross(dFdx(rail),dFdy(rail))).y));
 diffuseColor.rgb=mix(vec3(.36,.15,.055)*texture2D(oxide,vec2(rail.x,rail.y)*1.4).r,diffuseColor.rgb,topFace);
 `,
          );
      };
      m.customProgramCacheKey = () => 'steel';
    } else {
      m.map = tile('rough_wood');
      m.map.colorSpace = T.SRGBColorSpace;
      m.map.repeat.set(1, 0.18);
      m.color.set(0xb9a98e);
      m.bumpMap = m.map;
      m.bumpScale = 0.017;
    }
  }
  if (layer !== 'roadway' && layer !== 'ortho' && layer !== 'buildings') return;
  m.onBeforeCompile = (s) => {
    const road = layer === 'roadway';
    const building = layer === 'buildings';
    s.uniforms.ruts = { value: tracks };
    s.uniforms.grain = { value: tile(road ? 'asphalt_02' : building ? 'asphalt_04' : 'grass_ground') };
    s.uniforms.gravel = { value: tile('gravel_stones') };
    s.uniforms.wear = { value: tile('asphalt_04') };
    s.vertexShader =
      'varying vec3 vSite;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSite=position;');
    s.fragmentShader =
      'varying vec3 vSite; uniform sampler2D grain,wear,ruts,gravel;\n' +
      s.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
 vec2 st=vSite.xz;
 float n=texture2D(grain,st*.21).r;
 float dust=texture2D(wear,st*.048).r;
 ${
   road
     ? `
 float tire=texture2D(ruts,st/204.8+.5).r*(1.-smoothstep(99.,102.4,max(abs(st.x),abs(st.y))));
 diffuseColor.rgb*=1.-.46*tire;
 float fine=texture2D(grain,st*1.84).r;
 float stripe=smoothstep(.32,.62,diffuseColor.r);
 float repair=smoothstep(.50,.52,dust);
 diffuseColor.rgb*=max(.14,(n*2.5+.14)*(fine*1.6+.5)*(dust+.54));
 diffuseColor.rgb*=mix(vec3(.80,.83,.86),vec3(.66,.68,.72),repair);
 diffuseColor.rgb*=1.-stripe*smoothstep(.34,.43,fine)*.38;
 `
     : building
       ? `
 float side=step(.65,abs(normalize(cross(dFdx(vSite),dFdy(vSite))).y));
 vec2 wall=vec2(dot(st,vec2(.94,.34))+dot(st,vec2(-.34,.94)),vSite.y);
 vec2 brick=wall*vec2(4.,12.);
 brick.x+=.5*mod(floor(brick.y),2.);
 float joint=max(smoothstep(.91,.99,fract(brick.x)),smoothstep(.85,.97,fract(brick.y)));
 float weather=texture2D(grain,wall*.34).r;
 float variation=fract(sin(dot(floor(brick),vec2(12.31,6.47)))*4375.);
 vec3 masonry=mix(vec3(.25,.103,.059)*(.69+.51*variation),vec3(.29,.235,.19),joint);
 float seam=dot(st,vec2(.94,.34))*1.8;
 float rib=smoothstep(.84,.99,fract(seam))*(1.-smoothstep(.18,.48,fwidth(seam)));
 vec3 roof=mix(diffuseColor.rgb,vec3(.23,.235,.219),.61)*(.57+dust+.28*rib);
 vec3 finish=mix(masonry,diffuseColor.rgb*.59,smoothstep(58.,98.,length(st)))*(.55+weather);
 diffuseColor.rgb=mix(finish,roof,side);
 `
       : `
 diffuseColor.rgb*=vec3(.49,.54,.32)*(.36+n*1.52);
 float edge=texture2D(ruts,st/204.8+.5).g;
 float grit=texture2D(gravel,st*.67).r;
 float verge=edge+(grit-.2)*.36+(dust-.4)*.52+(n-.43)*.41;
 float local=1.-smoothstep(45.,93.,length(st));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.149,.158,.079)*(.29+n*1.35)*(.6+dust),local*.69);
 vec3 soil=mix(vec3(.215,.093,.049),vec3(.23,.20,.16),smoothstep(.6,.94,verge));
 vec3 shoulder=mix(vec3(.125,.141,.056)*(.35+n*1.42),soil*(.74+grit*2.3),smoothstep(.38,.76,verge));
 diffuseColor.rgb=mix(diffuseColor.rgb,shoulder,smoothstep(.01,.59,verge)*(1.-smoothstep(91.,102.,max(abs(st.x),abs(st.y)))));
 `
 }
 `,
      );
  };
  m.customProgramCacheKey = () => layer;
}
