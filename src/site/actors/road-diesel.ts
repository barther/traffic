// Original, approximate North American wide-cab road power. Metres, railhead
// at y=0, pilot at +z. Template batches the static castings and six live axles.
import * as T from 'three';
import type { ModelAsset } from '../../rendering/three/model-assets.ts';

export function roadDiesel(detail: boolean): ModelAsset {
  const scene = new T.Group();
  const black = 0x202226,
    hood = 0x292b2e,
    steel = 0x494746,
    shadow = 0x121418,
    white = 0xe1dfd2,
    gold = 0xe7b135;
  const paints = new Map<number, T.MeshStandardMaterial>();
  const textures: ModelAsset['textures'] = [];
  const cube = new T.BoxGeometry();
  const round = new T.CylinderGeometry(1, 1, 1, detail ? 16 : 8);
  function paint(hex: number) {
    let m = paints.get(hex);
    if (!m) {
      m = new T.MeshStandardMaterial({ color: new T.Color(hex).convertSRGBToLinear() });
      if (hex === 0xfff7db) m.name = 'lamp';
      paints.set(hex, m);
    }
    return m;
  }
  function part(
    g: T.BufferGeometry,
    color: number | T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    parent: T.Object3D = scene,
  ) {
    const m = new T.Mesh(g, typeof color === 'number' ? paint(color) : color);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    parent.add(m);
    return m;
  }
  function box(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    return part(cube, c, x, y, z, w, h, d);
  }
  function axle(c: number, x: number, y: number, z: number, r: number, width: number, parent: T.Object3D = scene) {
    const m = part(round, c, x, y, z, r, width, r, parent);
    m.rotation.z = Math.PI / 2;
  }
  function sign(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#242629';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e7e5d9';
    draw(ctx);
    const map = new T.CanvasTexture(canvas);
    map.encoding = T.sRGBEncoding;
    map.anisotropy = 4;
    textures.push({ texture: map, image: textures.length });
    return new T.MeshStandardMaterial({ map, roughness: 0.79 });
  }
  const flank = sign(1024, 256, (c) => {
    c.font = 'italic 1000 175px sans-serif';
    c.fillText('NS', 215, 184);
    for (let i = 0; i < 5; i++) c.fillRect(35 - i * 6, 58 + i * 27, 192, 14);
    c.font = 'bold 65px sans-serif';
    c.fillText('NORFOLK', 499, 113);
    c.fillText('SOUTHERN', 492, 185);
    for (let i = 0; i < 15; i++) {
      const x = 7 + i * 70;
      c.fillStyle = '#0006';
      c.fillRect(x, 0, 3, 256);
      c.fillStyle = '#fff3';
      c.fillRect(x + 3, 0, 2, 256);
      c.fillStyle = '#111';
      c.fillRect(x + 9, 204, 15, 4);
    }
    const dirt = c.createLinearGradient(0, 0, 0, 256);
    dirt.addColorStop(0, '#100e0a66');
    dirt.addColorStop(0.4, '#17130f00');
    dirt.addColorStop(1, '#63402855');
    c.fillStyle = dirt;
    c.fillRect(0, 0, 1024, 256);
  });
  const numbers = ['4276', '4138', '4381'].map((text, i) => {
    const number = sign(256, 96, (c) => {
      c.font = 'bold 90px sans-serif';
      c.fillText(text, 10, 81);
    });
    number.userData.railVariant = i;
    return number;
  });
  const emblem = sign(256, 256, (c) => {
    // White running horse silhouette over the black centre panel.
    c.fill(
      new Path2D(
        'M10 118 Q22 64 92 98 Q115 101 144 82 L171 58 L191 53 L201 34 L205 55 L240 91 L226 101 L199 87 L176 127 L239 130 L216 161 L210 157 L218 141 L169 145 L208 181 L200 186 L141 145 L94 142 L51 180 L17 187 L18 180 L47 167 L67 134 L23 154 L11 150 L58 120 Q49 90 10 118 Z',
      ),
    );
  });
  const panel = new T.PlaneGeometry();
  // Frame, walkway, belly tank and air reservoirs.
  box(black, 0, 1.46, 0, 3.06, 0.34, 20.8);
  box(steel, 0, 1.66, 0, 3.12, 0.09, 20.85);
  box(black, 0, 0.87, 0, 2.57, 1.03, 6.84);
  box(hood, 0, 1.15, 0, 2.96, 0.4, 6.84);
  for (const z of [-2.81, -1.94, 1.94, 2.81]) box(steel, 0, 0.87, z, 2.6, 1.04, 0.09);
  // Long hood, dynamic brake blister, exhaust, cooling section.
  box(hood, 0, 3.04, -2.02, 2.12, 2.72, 15.1);
  box(black, 0, 4.29, -1, 2.31, 0.46, 11.9);
  box(shadow, 0, 4.56, 0.6, 0.72, 0.32, 0.95);
  box(black, 0, 4.38, -7.39, 3.03, 0.62, 4.55);
  box(steel, 0, 4.72, -7.39, 3.11, 0.08, 4.66);
  for (const z of [-8.42, -6.36]) {
    part(round, shadow, 0, 4.76, z, 0.95, 0.06, 0.95);
    part(round, steel, 0, 4.81, z, 0.21, 0.07, 0.21);
    if (detail) for (let i = 0; i < 12; i++) box(black, 0, 4.8, z, 1.91, 0.025, 0.025).rotation.y = (i * Math.PI) / 12;
  }
  // Cab, sloped shoulders, broad low nose and peaked sunshade.
  box(black, 0, 2.79, 6.92, 3.04, 2.2, 3.14);
  box(hood, 0, 4, 6.95, 2.96, 0.94, 3.05);
  box(black, 0, 4.58, 6.91, 2.37, 0.38, 3.43);
  box(black, 0, 4.49, 8.63, 2.96, 0.09, 0.51);
  box(hood, 0, 2.57, 8.82, 2.84, 1.76, 0.98);
  box(hood, 0, 2.57, 9.49, 2.04, 1.76, 0.44);
  for (const s of [-1, 1]) {
    box(hood, s * 1.2, 2.57, 9.49, 0.56, 1.76, 0.08).rotation.y = (s * Math.PI) / 4;
    for (let i = 0; i < 5; i++)
      box(white, 1.23 * s, 2.04 + 0.255 * i, 9.525, 0.56, 0.139, 0.024).rotation.y = (s * Math.PI) / 4;
  }
  box(hood, 0, 3.44, 9.52, 2.07, 0.09, 0.42);
  box(black, 0, 3.44, 8.91, 2.89, 0.09, 1.15);
  for (let i = 0; i < 5; i++) box(white, 0, 2.04 + 0.255 * i, 9.717, 2.04, 0.139, 0.023);
  box(black, 0, 2.59, 9.738, 0.68, 1.52, 0.05);
  part(panel, emblem, 0, 2.53, 9.77, 0.68, 0.68, 1);
  for (const y of [3.06, 3.31]) {
    part(round, steel, 0, y, 9.79, 0.142, 0.12, 0.142).rotation.x = Math.PI / 2;
    part(round, 0xfff7db, 0, y, 9.86, 0.109, 0.04, 0.109).rotation.x = Math.PI / 2;
  }
  for (const s of [-1, 1]) {
    box(black, s * 1.542, 2.64, 7.95, 0.03, 1.65, 0.03);
    box(steel, s * 1.56, 3.16, 7.81, 0.045, 0.036, 0.19);
    for (let j = 0; j < 4; j++) box(steel, s * 1.54, 2.02 + j * 0.085, 6.06, 0.03, 0.036, 0.65);
    box(black, 1.3 * s, 4.46, 6.92, 0.53, 0.15, 3.32).rotation.z = -s * 0.71;
    box(shadow, 0.69 * s, 3.98, 8.5, 1.28, 0.89, 0.09);
    box(0x405966, 0.69 * s, 3.99, 8.555, 1.14, 0.72, 0.04);
    box(0x65808a, 0.69 * s, 4.25, 8.58, 1.13, 0.15, 0.018);
    box(black, 0.64 * s, 3.86, 8.6, 0.036, 0.65, 0.025).rotation.z = s * 0.84;
    box(shadow, 1.51 * s, 3.91, 6.98, 0.055, 1.03, 2.2);
    box(0x354952, 1.544 * s, 3.93, 6.98, 0.02, 0.84, 2.03);
    box(black, 1.56 * s, 3.93, 7.29, 0.04, 0.92, 0.07);
    box(black, 1.59 * s, 4.38, 7, 0.28, 0.064, 2.3);
    box(steel, 1.66 * s, 3.86, 8.19, 0.1, 0.4, 0.23);
    part(panel, flank, 1.065 * s, 2.93, -0.47, 8.65, 2.17, 1).rotation.y = (s * Math.PI) / 2;
    for (const number of numbers) {
      part(panel, number, 1.529 * s, 2.75, 6.96, 1.47, 0.55, 1).rotation.y = (s * Math.PI) / 2;
      part(panel, number, 0.79 * s, 4.61, 8.636, 0.76, 0.25, 1);
    }
    for (let i = 0; i < 5; i++) box(white, 1.426 * s, 2.04 + 0.255 * i, 8.89, 0.025, 0.139, 0.83);
    box(white, 1.54 * s, 1.54, 0, 0.036, 0.098, 19.8);
    box(black, 1.29 * s, 3.87, -7.38, 0.14, 0.91, 4.48).rotation.z = -s * 0.49;
    box(shadow, 1.52 * s, 4.34, -7.38, 0.04, 0.5, 4.4);
    box(shadow, 1.16 * s, 4.27, -0.44, 0.035, 0.37, 10.7);
    for (let i = 0; i < 6; i++) box(steel, 1.55 * s, 4.11 + i * 0.088, -7.38, 0.03, 0.022, 4.36);
    for (let i = 0; i < 9; i++) box(black, 1.555 * s, 4.34, -9.55 + i * 0.54, 0.04, 0.56, 0.05);
    for (let i = 0; i < 4; i++) box(steel, 1.19 * s, 4.12 + i * 0.087, -0.44, 0.035, 0.02, 10.7);
    for (let i = 0; i < 5; i++) box(black, 1.07 * s, 2.57, -9.12 + i * 0.92, 0.09, 1.63, 0.87);
    box(steel, 1.46 * s, 1.14, 0, 0.19, 0.26, 5.9);
    // Stanchions and horizontal handrails.
    for (let i = 0; i <= 13; i++) box(steel, 1.5 * s, 2.21, -9.94 + i * 1.16, 0.044, 1.08, 0.044);
    for (const y of [2.18, 2.74]) box(steel, 1.5 * s, y, -2.4, 0.05, 0.047, 15.17);
    for (const e of [-1, 1]) {
      for (let j = 0; j < 4; j++) box(steel, s * 1.3, 0.54 + 0.31 * j, e * (10.21 - 0.16 * j), 0.52, 0.085, 0.32);
      box(gold, 1.57 * s, 1.84, 9.98 * e, 0.055, 1.99, 0.055).rotation.x = -e * 0.48;
      for (const x of [0.58, 1.42]) box(gold, s * x, 2.2, 10.32 * e, 0.05, 1.01, 0.05);
      box(gold, s, 2.71, 10.32 * e, 0.9, 0.055, 0.055);
      box(gold, s, 2.22, 10.32 * e, 0.9, 0.04, 0.04);
    }
    box(steel, 1.06 * s, 1.46, 10.45, 0.35, 0.33, 0.13);
    part(round, 0xfff7db, 1.06 * s, 1.46, 10.54, 0.118, 0.08, 0.118).rotation.x = Math.PI / 2;
  }
  let wheel = 0;
  for (const e of [-1, 1]) {
    box(black, 0, 0.77, e * 10.23, 2.96, 1.15, 0.37).rotation.x = -e * 0.18;
    box(steel, 0, 0.91, e * 10.74, 0.32, 0.26, 0.64);
    box(0x694737, 0, 0.92, e * 11.01, 0.51, 0.34, 0.28);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++)
        box(shadow, s * (0.44 + i * 0.132), 0.69, e * 10.55, 0.079, 0.71, 0.083).rotation.z = 0.2 * s;
      box(black, 1.045 * s, 0.94, 6.72 * e, 0.43, 0.48, 5.75);
      for (const j of [-1, 1]) {
        box(steel, 1.19 * s, 0.69, 6.72 * e + j, 0.27, 0.56, 0.86);
        if (detail) for (let k = 0; k < 7; k++) box(shadow, 1.2 * s, 0.48 + k * 0.074, 6.72 * e + j, 0.3, 0.031, 0.81);
      }
    }
    for (const dz of [-2, 0, 2]) {
      const z = e * 6.72 + dz;
      const node = new T.Group();
      node.name = 'wheelset_' + ++wheel;
      node.position.set(0, 0.535, z);
      scene.add(node);
      axle(shadow, 0, 0, 0, 0.14, 2.29, node);
      for (const s of [-1, 1]) {
        axle(steel, s * 0.75, 0, 0, 0.535, 0.16, node);
        axle(shadow, s * 0.84, 0, 0, 0.455, 0.08, node);
        axle(steel, s * 1.16, 0.535, z, 0.24, 0.44);
        axle(0x746256, s * 1.4, 0.535, z, 0.145, 0.08);
        box(black, s * 1.155, 0.78, z, 0.31, 0.46, 0.65);
      }
    }
  }
  return {
    scene,
    textures,
    extensionsUsed: [],
    url: 'procedural:road-diesel',
    dispose() {
      for (const { texture } of textures) texture.dispose();
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose();
          o.material.dispose();
        }
      });
    },
  };
}
