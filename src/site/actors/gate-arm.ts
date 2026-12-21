// A crossing-gate arm, built to the length its placement gives (the models in public/models have a fixed length, the
// arms do not): a tapered blade with red and white bands 16 in (0.406 m) wide, as the US standard pattern has them,
// and three lamps. Metres. The pivot is the origin, the arm lies along +X when it is down, +Y is up, and the blade
// stands off along +Z, clear of the flashers of the crossing-gate model it is drawn with.
import * as THREE from 'three';

/** Width of a band, metres (16 in). */
export const BAND = 0.406;
/** Where the blade begins, held in the bracket; the bands are counted from here. */
const ROOT = 0.42;
/** Middle of the blade along Z, its thickness, and half its depth at the root and at the tip. */
const OFFSET = 0.482;
const THICK = 0.044;
const DEEP = 0.075;
const TIP = 0.038;

const WHITE = new THREE.Color('#dcdbd4').convertSRGBToLinear();
const RED = new THREE.Color('#c0261d').convertSRGBToLinear();
const LAMP = new THREE.Color('#d8291c').convertSRGBToLinear();

/** Geometry with a colour at every vertex, for a material with vertexColors. */
export function gateArmGeometry(length: number): THREE.BufferGeometry {
  const position: number[] = [];
  const colour: number[] = [];
  const half = (x: number): number => DEEP + ((TIP - DEEP) * (x - ROOT)) / (length - ROOT);
  /** A block between two sections along X, each given by its lowest and highest Y. */
  const block = (
    x0: number,
    [a0, b0]: number[],
    x1: number,
    [a1, b1]: number[],
    thick: number,
    c: THREE.Color,
  ): void => {
    const [near, far] = [OFFSET - thick / 2, OFFSET + thick / 2];
    const p = [
      [x0, a0, near],
      [x1, a1, near],
      [x1, b1, near],
      [x0, b0, near],
      [x0, a0, far],
      [x1, a1, far],
      [x1, b1, far],
      [x0, b0, far],
    ];
    for (const [i, j, k, l] of [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [7, 6, 2, 3],
      [0, 1, 5, 4],
      [5, 1, 2, 6],
      [0, 4, 7, 3],
    ])
      for (const v of [i, j, k, i, k, l]) {
        position.push(...p[v]);
        colour.push(c.r, c.g, c.b);
      }
  };
  for (let x = ROOT, i = 0; x < length - 1e-6; x += BAND, i++) {
    const end = Math.min(length, x + BAND);
    block(x, [-half(x), half(x)], end, [-half(end), half(end)], THICK, i % 2 ? RED : WHITE);
  }
  for (const x of [length - 0.08, length * 0.72, length * 0.45]) {
    const y = half(x);
    block(x - 0.055, [y, y + 0.12], x + 0.055, [y, y + 0.12], 0.18, LAMP);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colour), 3));
  g.computeVertexNormals();
  return g;
}
