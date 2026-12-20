import * as T from 'three4';

// All positions use the site's (east, north, elevation relative to baseZ).
// Local +Z faces out of a counterclockwise footprint. Batch by shape and finish.
export class Fixtures {
  readonly paint = new T.MeshStandardMaterial({ roughness: 0.71 });
  private box = new T.BoxGeometry();
  private round = new T.CylinderGeometry(0.5, 0.5, 1, 12);
  private parts = new Map<T.BufferGeometry, Map<T.Material, { matrix: T.Matrix4; color: T.Color }[]>>();
  private dummy = new T.Object3D();

  add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    color: number,
    material: T.Material = this.paint,
    pitch = 0,
    geometry: T.BufferGeometry = this.box,
  ) {
    let materials = this.parts.get(geometry);
    if (!materials) this.parts.set(geometry, (materials = new Map()));
    const list = materials.get(material) ?? [];
    materials.set(material, list);
    this.dummy.position.set(x, z, -y);
    this.dummy.rotation.set(pitch, yaw, 0, 'YXZ');
    this.dummy.scale.set(w, h, d);
    this.dummy.updateMatrix();
    list.push({ matrix: this.dummy.matrix.clone(), color: new T.Color(color) });
  }
  beam(a: T.Vector3, b: T.Vector3, d: number, c: number) {
    const mid = a.clone().lerp(b, 0.5);
    const v = b.clone().sub(a);
    this.add(
      mid.x,
      -mid.z,
      mid.y,
      d,
      d,
      v.length(),
      Math.atan2(v.x, v.z),
      c,
      undefined,
      -Math.atan2(v.y, Math.hypot(v.x, v.z)),
    );
  }
  cylinder(x: number, y: number, z: number, width: number, h: number, color: number, material?: T.Material) {
    this.add(x, y, z, width, h, width, 0, color, material, 0, this.round);
  }
  mount(parent: T.Group) {
    for (const [geom, materials] of this.parts)
      for (const [material, parts] of materials) {
        const mesh = new T.InstancedMesh(geom, material, parts.length);
        parts.forEach(({ matrix, color }, i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color);
        });
        mesh.castShadow = mesh.receiveShadow = true;
        parent.add(mesh);
      }
  }
}

export function canvasMap(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// A single texture and draw for the painted fascia panels. Generic illustrative
// lettering only. No attempt to identify tenants from the aerial survey.
const panels = ['MARKET', 'HARDWARE', 'BARBER', 'COFFEE', 'ANTIQUES', 'PRINT & COPY', 'DRY GOODS', 'OPEN'];
export class Lettering {
  private points: number[] = [];
  private uv: number[] = [];
  private indices: number[] = [];
  sign(x: number, y: number, z: number, width: number, h: number, a: number, row: number) {
    const i = this.points.length / 3;
    for (const up of [0, 1])
      for (const side of [-1, 1]) {
        const dx = (side * width) / 2;
        this.points.push(x + Math.cos(a) * dx, z + (up - 0.5) * h, -y - Math.sin(a) * dx);
        this.uv.push(0.5 + side * 0.49, 1 - (row + 0.5 - (up - 0.5) * 0.96) / panels.length);
      }
    this.indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  mount(parent: T.Group) {
    const map = canvasMap(1024, 1024, (ctx) => {
      panels.forEach((text, i) => {
        ctx.fillStyle = ['#14413c', '#842e24', '#223340', '#383531', '#344542', '#712f25', '#253c46', '#91352c'][i];
        ctx.fillRect(0, 0, 1024, 128);
        ctx.fillStyle = '#fff3cc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = i % 2 ? 'bold 89px Arial,sans-serif' : 'bold 98px Georgia,serif';
        ctx.letterSpacing = '12px';
        ctx.fillText(text, 512, 68, 818);
        ctx.fillStyle = '#dca258';
        for (const x of [64, 960]) {
          ctx.beginPath();
          ctx.moveTo(x, 48);
          ctx.lineTo(x + 16, 64);
          ctx.lineTo(x, 80);
          ctx.lineTo(x - 16, 64);
          ctx.fill();
        }
        ctx.fillRect(20, 7, 984, 4);
        ctx.fillRect(20, 117, 984, 4);
        ctx.translate(0, 128);
      });
    });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.points, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    parent.add(
      new T.Mesh(geometry, new T.MeshStandardMaterial({ map, roughness: 0.63, emissive: 0x555555, emissiveMap: map })),
    );
  }
}

// Diffuse shop interiors behind a reflective glass surface. Alternate drawn
// blinds, lit ceiling strips and shelves without adding translucent layers.
export function displayGlass(style: string, reflection: T.Texture) {
  const map = canvasMap(512, 256, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 256);
    for (const [offset, tint] of [
      [0, '#1d282e'],
      [0.28, '#66818b'],
      [0.52, '#374447'],
      [1, '#15232a'],
    ] as const)
      sky.addColorStop(offset, tint);
    c.fillStyle = sky;
    c.fillRect(0, 0, 512, 256);
    c.fillStyle = '#10191a92';
    for (let j = 0; j < 12; j++) {
      const top = 95 + Math.sin(j * 1.34) * 11;
      c.fillRect(46 * j, top, 47, 68);
    }
    c.fillStyle = '#141f24a8';
    for (let i = 0; i < 7; i++) c.fillRect(12 + i * 79, 0, 4, 256);
    c.fillStyle = '#f6e8bd';
    for (let i = 0; i < 4; i++) c.fillRect(34 + i * 122, 34 + (i % 2) * 4, 74, 3);
    if (style === 'blinds') {
      for (let j = 47; j < 183; j += 5) {
        c.fillStyle = '#c8c4ac90';
        c.fillRect(0, j, 512, 3);
        c.fillStyle = '#1e232540';
        c.fillRect(0, j + 3, 512, 2);
      }
    } else if (style === 'entry') {
      c.fillStyle = '#171d24c0';
      c.fillRect(155, 29, 201, 227);
      c.fillStyle = '#b39e72';
      c.fillRect(177, 62, 150, 4);
      c.fillStyle = '#4e4643';
      c.fillRect(0, 201, 512, 55);
      c.fillStyle = '#aaaca9';
      c.fillRect(307, 96, 29, 35);
    } else {
      for (let j = 0; j < (style === 'display' ? 1 : 3); j++) {
        const y = 161 + j * 29;
        c.fillStyle = '#a5a18d8a';
        c.fillRect(0, y, 512, 3);
        for (let k = 0; k < 36; k++) {
          const h = 10 + 6 * Math.sin(k * 3.78 + j);
          c.fillStyle = ['#bb994d87', '#a08a6577', '#94362489', '#aba49086', '#314644b8'][(k + j) % 5];
          c.fillRect(14 * k, y - h, 11, h);
        }
      }
      for (const x of style === 'stock' ? [42] : [322, 390]) {
        c.fillStyle = '#d4c899';
        c.fillRect(x, 98, 53, 62);
        c.fillStyle = '#91412d';
        c.fillRect(x + 3, 102, 47, 21);
        for (let y = 128; y < 155; y += 6) c.fillRect(x + 8, y, 37, 2);
      }
    }
    const edge = c.createLinearGradient(0, 0, 512, 0);
    for (const v of [0, 0.5, 1]) edge.addColorStop(v, v === 0.5 ? '#0000' : '#050f1960');
    c.fillStyle = edge;
    c.fillRect(0, 0, 512, 256);
  });
  const glass = new T.MeshStandardMaterial({
    map,
    roughness: 0.17,
    metalness: 0.36,
    envMapIntensity: 1.12,
    emissiveMap: map,
    emissive: 0xa99c87,
  });
  glass.customProgramCacheKey = () => 'v52-display';
  glass.onBeforeCompile = (s) => {
    s.uniforms.skyline = { value: reflection };
    s.fragmentShader =
      'uniform sampler2D skyline;\n' +
      s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      vec2 uvStreet=vec2(atan(ray.z,ray.x)*.15915,.42+ray.y*1.45);
      vec3 reflected=texture2D(skyline,uvStreet).rgb;
      outgoingLight+=reflected*(.17+.55*pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.));
      #include <opaque_fragment>
    `,
      );
  };
  return glass;
}

// Low-cost view-dependent roadside reflection, shared across the windows.
// A painted treeline avoids rendering additional cameras on mobile.
export function skyline() {
  const map = canvasMap(1024, 256, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#7aa1c2');
    sky.addColorStop(0.52, '#e3e4ce');
    sky.addColorStop(0.65, '#615c4a');
    sky.addColorStop(1, '#303637');
    c.fillStyle = sky;
    c.fillRect(0, 0, 1024, 256);
    c.fillStyle = '#303732';
    for (let i = 0; i < 30; i++) {
      const x = i * 36;
      c.fillRect(x, 115, 2, 50);
      for (let j = 0; j < 17; j++) {
        c.beginPath();
        c.arc(
          x + 16 * Math.sin(j * 3.65),
          102 + 20 * Math.sin(i * 2.8) + 18 * Math.sin(j * 1.68),
          7 + 5 * Math.cos(i + j),
          0,
          2 * Math.PI,
        );
        c.fill();
      }
    }
    c.fillStyle = '#19242c';
    for (let x = 14; x < 1024; x += 147) {
      c.fillRect(x, 46, 3, 134);
      c.fillRect(x - 12, 50, 27, 3);
      c.beginPath();
      c.moveTo(x, 52);
      c.quadraticCurveTo(x + 73, 67, x + 147, 52);
      c.stroke();
    }
  });
  map.wrapS = T.RepeatWrapping;
  return map;
}
