// Signal hardware of the 3D scene (legacy initGL: plate, mkHead, mkFya, signTex, signBoard, the corner poles and span
// wires, the hung heads, mkMast and the Temple stop sign). Heads and arrow faces are built here and lit every frame
// in render.ts from the displayed indications (signals/display.ts): each head records which displayed face it shows.
//
// Every placement here happens while the scene is being built, so it is unskewed (see geometry/coordinates.ts).
import * as THREE from 'three';
import { straight } from '../../geometry/coordinates.ts';
import type { DisplayedIndications } from '../../signals/display.ts';
import { lin, mat, type Kit, type Materials } from './materials.ts';

/** A round three-section head and the displayed face it shows. */
export interface HeadFace {
  /** Which displayed indication lights it (legacy key/key4: XS with TS under the unified signal both show SB). */
  face: 'EBT' | 'WBT' | 'WBR' | 'M' | 'XN' | 'SB' | 'TL' | 'TR';
  ls: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  glow: THREE.Sprite;
  /** Last state drawn ('' forces a redraw). */
  s: string;
}

/** A four-section flashing-yellow-arrow face and the displayed arrow face it shows. */
export interface FyaFace {
  ys: number[];
  arrow: THREE.Sprite;
  glow: THREE.Sprite;
  /** Which displayed arrow face lights it (legacy state callback: mlState, sbArrowState, nlaState). */
  face: Extract<keyof DisplayedIndications, 'EBL' | 'WBL' | 'SBL' | 'NLA'>;
}

/** A canvas-drawn sign texture, redrawn when the fonts have loaded. */
export interface SignTexture {
  tex: THREE.CanvasTexture;
  draw(): void;
}

/** A mast-arm signal shown only at some stages. */
export interface Mast {
  g: THREE.Group;
  stages: number[];
}

export interface SignalHardware {
  /** Lit lens colours: red, yellow, green. */
  COL: THREE.Color[];
  OFF: THREE.Color;
  /** Lens geometry, shared with the crossing-gate flashers. */
  sph: THREE.SphereGeometry;
  heads: HeadFace[];
  fyas: FyaFace[];
  signs: SignTexture[];
  masts: Mast[];
  stopSign: THREE.Group;
  materials: Pick<Materials, 'wood' | 'wire' | 'plate' | 'border'>;
}

/** Positions o at model (x, y), height h, heading a, without the leg skew (legacy at() while the scene was built). */
export function placeStraight(o: THREE.Object3D, x: number, y: number, h?: number, a?: number): THREE.Object3D {
  const w = straight(x, y, a || 0);
  o.position.set(w.x - 60, h || 0, w.y - 100);
  if (a != null) o.rotation.y = -w.a;
  return o;
}

export function buildSignals(
  scene: THREE.Scene,
  kit: Kit,
  m: Pick<Materials, 'housing' | 'pole' | 'red'>,
  glowTex: THREE.Texture,
): SignalHardware {
  const { box } = kit;
  const at = placeStraight;
  // signals at true size: 12 inch lenses
  const COL = [lin('#ff3a30'), lin('#ffc21a'), lin('#27d877')];
  const OFF = lin('#1c2124');
  const sph = new THREE.SphereGeometry(0.16, 14, 10);
  const heads: HeadFace[] = [];
  const masts: Mast[] = [];
  const wood = mat('#6a5a49');
  const wire = mat('#1e2022');
  const plateM = mat('#0c0e0f');
  const border = mat('#d9ad1a');
  function plate(g: THREE.Group, hgt: number, face: number): void {
    g.add(
      box(0.62, hgt + 0.3, 0.02, border, 0, 0, -face * 0.15, true),
      box(0.54, hgt + 0.22, 0.04, plateM, 0, 0, -face * 0.135, true),
      box(0.63, hgt + 0.31, 0.02, plateM, 0, 0, -face * 0.17, true),
    );
  }
  function mkHead(key: HeadFace['face'], faceX: boolean, face?: number): THREE.Group {
    const g = new THREE.Group();
    face = face || 1;
    plate(g, 1.2, face);
    g.add(box(0.4, 1.2, 0.22, m.housing, 0, 0, 0));
    const f = face;
    const ls = [0.38, 0, -0.38].map((y) => {
      const l = new THREE.Mesh(sph, new THREE.MeshBasicMaterial({ color: OFF.clone(), toneMapped: false }));
      l.position.set(0, y, f * 0.05);
      g.add(l);
      return l;
    });
    const gl = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    gl.scale.set(1.7, 1.7, 1);
    gl.position.z = face * 0.1;
    g.add(gl);
    if (faceX) g.rotation.y = Math.PI / 2;
    heads.push({ face: key, ls: ls, glow: gl, s: '' });
    return g;
  }
  // four-section flashing-yellow-arrow heads, as photographed on all four approaches
  const ac = document.createElement('canvas');
  ac.width = ac.height = 64;
  {
    const g = ac.getContext('2d');
    if (!g) throw new Error('2D canvas unavailable');
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(6, 32);
    g.lineTo(30, 10);
    g.lineTo(30, 24);
    g.lineTo(58, 24);
    g.lineTo(58, 40);
    g.lineTo(30, 40);
    g.lineTo(30, 54);
    g.closePath();
    g.fill();
  }
  const arrowTex = new THREE.CanvasTexture(ac);
  const fyas: FyaFace[] = [];
  function mkFya(face: number, faceX: boolean, rot: number, state: FyaFace['face']): THREE.Group {
    const g = new THREE.Group();
    const ys = [0.57, 0.19, -0.19, -0.57];
    plate(g, 1.58, face);
    g.add(box(0.4, 1.58, 0.22, m.housing, 0, 0, 0));
    ys.forEach((y) => {
      const l = new THREE.Mesh(sph, new THREE.MeshBasicMaterial({ color: OFF.clone(), toneMapped: false }));
      l.position.set(0, y, face * 0.05);
      g.add(l);
    });
    const ar = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: arrowTex,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        rotation: rot,
      }),
    );
    ar.scale.set(0.42, 0.42, 1);
    ar.position.z = face * 0.2;
    g.add(ar);
    const gl = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    gl.scale.set(1.5, 1.5, 1);
    gl.position.z = face * 0.12;
    g.add(gl);
    if (faceX) g.rotation.y = Math.PI / 2;
    fyas.push({ ys: ys, arrow: ar, glow: gl, face: state });
    return g;
  }
  function signTex(lines: string[], w: number, h: number, bg: string, fg: string, size: number): SignTexture {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    const sign: SignTexture = {
      tex: t,
      draw() {
        const g = c.getContext('2d');
        if (!g) return;
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = fg;
        g.lineWidth = 4;
        g.strokeRect(5, 5, w - 10, h - 10);
        g.fillStyle = fg;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '700 ' + size + 'px Overpass, "Segoe UI", sans-serif';
        lines.forEach((L, i) => {
          g.fillText(L, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.12);
        });
        t.needsUpdate = true;
      },
    };
    sign.draw();
    return sign;
  }
  const signs: SignTexture[] = [];
  function signBoard(
    sign: SignTexture,
    w: number,
    h: number,
    x: number,
    y: number,
    hgt: number,
    rot?: number,
  ): THREE.Group {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sign.tex }));
    b.position.z = 0.02;
    g.add(b, box(w, h, 0.03, m.pole, 0, 0, 0, true));
    at(g, x, y, hgt);
    g.rotation.y = rot || 0;
    scene.add(g);
    if (signs.indexOf(sign) < 0) signs.push(sign);
    return g;
  }
  {
    const c: Record<'NW' | 'NE' | 'SE' | 'SW', [number, number]> = {
      NW: [55.0, 100.2],
      NE: [69.6, 99.4],
      SE: [70.0, 120.8],
      SW: [54.2, 119.0],
    };
    (Object.keys(c) as (keyof typeof c)[]).forEach((k) => {
      const q = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 8.6, 8), wood);
      at(q, c[k][0], c[k][1], 4.3);
      q.castShadow = true;
      scene.add(q);
    });
    const span = (a: [number, number], b: [number, number]): void => {
      const A = straight(a[0], a[1], 0);
      const B = straight(b[0], b[1], 0);
      const dx = B.x - A.x;
      const dz = B.y - A.y;
      const L = Math.sqrt(dx * dx + dz * dz);
      const w = box(L, 0.05, 0.05, wire, (A.x + B.x) / 2 - 60, 6.75, (A.y + B.y) / 2 - 100, true);
      w.rotation.y = -Math.atan2(dz, dx);
      scene.add(w);
    };
    span(c.NW, c.NE);
    span(c.NE, c.SE);
    span(c.SE, c.SW);
    span(c.SW, c.NW);
    const hang = (x: number, y: number, key: HeadFace['face'], faceX: boolean, face: number): void => {
      const hd = mkHead(key, faceX, face);
      at(hd, x, y, 6.05);
      scene.add(hd);
    };
    const arrowHead = (
      x: number,
      y: number,
      face: number,
      faceX: boolean,
      rot: number,
      state: FyaFace['face'],
    ): void => {
      const f = mkFya(face, faceX, rot, state);
      at(f, x, y, 5.86);
      scene.add(f);
    };
    const yieldTex = signTex(['LEFT TURN', 'YIELD', 'ON FLASHING', 'YELLOW', 'ARROW'], 128, 176, '#f3f3f1', '#111', 24);
    const vmTex = signTex(['Veterans Memorial Hwy'], 512, 84, '#0a6a3c', '#ffffff', 40);
    const swTex = signTex(['Sweetwater Rd'], 384, 84, '#0a6a3c', '#ffffff', 42);
    // northbound faces (far side): sign, arrow head, round head, street name, round head
    signBoard(yieldTex, 0.62, 0.85, 60.75, 100.1, 6.15);
    arrowHead(61.7, 100.1, 1, false, 0, 'NLA');
    hang(64.0, 100.0, 'XN', false, 1);
    signBoard(vmTex, 2.5, 0.42, 65.6, 99.9, 6.42);
    hang(67.2, 99.8, 'XN', false, 1);
    // southbound faces: sign, shared arrow-and-ball cluster, street name, round head (legacy keys XS, TS at stage 4)
    signBoard(yieldTex, 0.62, 0.85, 60.6, 119.9, 6.15, Math.PI);
    arrowHead(59.75, 119.8, -1, false, Math.PI, 'SBL');
    hang(59.25, 119.8, 'SB', false, -1);
    signBoard(vmTex, 2.5, 0.42, 57.5, 119.6, 6.42, Math.PI);
    hang(55.7, 119.3, 'SB', false, -1);
    // eastbound faces: arrow head, sign, round head, street name, round head
    arrowHead(69.7, 107.75, -1, true, -Math.PI / 2, 'EBL');
    signBoard(yieldTex, 0.62, 0.85, 69.75, 108.75, 6.15, -Math.PI / 2);
    hang(69.8, 111.1, 'EBT', true, -1);
    signBoard(swTex, 1.9, 0.42, 69.85, 113, 6.42, -Math.PI / 2);
    hang(69.9, 114.8, 'M', true, -1);
    // westbound faces: arrow head, sign, round head, street name, round head
    arrowHead(54.75, 109.65, 1, true, Math.PI / 2, 'WBL');
    signBoard(yieldTex, 0.62, 0.85, 54.8, 108.65, 6.15, Math.PI / 2);
    hang(54.9, 106.1, 'WBT', true, 1);
    signBoard(swTex, 1.9, 0.42, 54.95, 104.4, 6.42, Math.PI / 2);
    hang(55.0, 102.75, 'WBR', true, 1);
  }
  function mkMast(
    px: number,
    py: number,
    hs: [number, number, HeadFace['face']][],
    faceX: boolean,
    stages: number[],
  ): void {
    const g = new THREE.Group();
    const far = hs[hs.length - 1];
    const dx = far[0] - px;
    const dy = far[1] - py;
    const L = Math.sqrt(dx * dx + dy * dy);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 6.6, 10), m.pole);
    at(pole, px, py, 3.3);
    pole.castShadow = true;
    g.add(pole);
    if (L > 0.3) {
      const arm = box(L + 0.4, 0.13, 0.13, m.pole, 0, 0, 0);
      at(arm, px + dx / 2, py + dy / 2, 6.4);
      arm.rotation.y = -Math.atan2(dy, dx);
      g.add(arm);
    }
    hs.forEach((h) => {
      const hd = mkHead(h[2], faceX, faceX ? 1 : -1);
      at(hd, h[0], h[1], 5.7);
      g.add(hd);
    });
    scene.add(g);
    masts.push({ g: g, stages: stages });
  }
  // Unified signal only: the southbound mast north of the tracks (legacy key TS) and the Temple mast.
  mkMast(55.2, 80.4, [[58.4, 80.4, 'SB']], false, [4]);
  mkMast(
    54.7,
    62.6,
    [
      [54.7, 65.2, 'TR'],
      [54.7, 68.4, 'TL'],
    ],
    true,
    [4],
  );
  const stopSign = new THREE.Group();
  stopSign.add(box(0.08, 2.3, 0.08, m.pole, 0, 1.15, 0));
  const oct = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 8), m.red);
  oct.rotation.z = Math.PI / 2;
  oct.rotation.x = Math.PI / 8;
  oct.position.y = 2.4;
  stopSign.add(oct);
  at(stopSign, 64.6, 65.4, 0);
  scene.add(stopSign);
  return {
    COL,
    OFF,
    sph,
    heads,
    fyas,
    signs,
    masts,
    stopSign,
    materials: { wood, wire, plate: plateM, border },
  };
}
