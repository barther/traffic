// Original, approximate covered hoppers for grain and cement: a rounded body with ribbed sides, slope sheets rising to
// the ends over open platforms, and a row of paired chutes below. Metres, top of rail at y = 0. A visual proxy of a
// common type, not of a car that was seen here.
import type { ModelAsset } from '../../rendering/three/model-assets.ts';
import { RailKit, type P2, type P3 } from './rail-kit.ts';

const STEEL = 0x54504c;
const DARK = 0x2f2e2f;
const CAST = 0x5c4a3e;
const RUST = 0x7a5642;
const SILL = 1.28;

/** One side of the body's section, from the floor up to the middle of the roof. */
const FLANK: P2[] = [
  [1.5, SILL],
  [1.54, 1.75],
  [1.56, 2.4],
  [1.56, 3.1],
  [1.54, 3.6],
  [1.47, 3.93],
  [1.3, 4.17],
  [1.02, 4.32],
  [0.6, 4.41],
  [0, 4.44],
];

/** Half width of the body at a height. */
function halfWidth(y: number): number {
  for (let i = 1; i < FLANK.length; i++)
    if (y <= FLANK[i][1]) {
      const [a, b] = [FLANK[i - 1], FLANK[i]];
      return a[0] + ((b[0] - a[0]) * Math.max(0, y - a[1])) / (b[1] - a[1]);
    }
  return 0;
}

/** `bays` 3 is a grain car 18.0 m over its couplers, 2 a cement car of 13.7 m. */
export function coveredHopper(detail: boolean, bays: 2 | 3): ModelAsset {
  const k = new RailKit(detail);
  const half = bays === 3 ? 9 : 6.85;
  const end = half - 0.75; // of the body, at the roof
  const platform = half - 0.45;
  const truck = half - 2.2;
  const level = truck - 1.45; // the floor is level to here, then rises
  const rise = 3.45;
  const floor = (z: number): number => SILL + ((rise - SILL) * Math.max(0, Math.abs(z) - level)) / (end - level);

  // Painted sheet, weathered: seams, rust and grain dust running down from the roof, road dirt along the sill. The
  // scene tints it by car.
  let seed = 17;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const skin = k.sign(2048, 512, '#d2d0c8', (c) => {
    // Each streak is a few faint strands side by side, so that it has no hard edge.
    for (let i = 0; i < 420; i++) {
      const x = random() * 2048;
      const y = random() * random() * 380;
      const h = 60 + random() * 330;
      const tone = random() < 0.4 ? '116,78,50' : random() < 0.6 ? '74,68,60' : '244,240,228';
      const strength = 0.03 + random() * 0.07;
      const w = 1 + random() * 3;
      for (let j = -2; j <= 2; j++) {
        const long = h * (1 - 0.16 * Math.abs(j) - 0.2 * random());
        const run = c.createLinearGradient(0, y, 0, y + long);
        run.addColorStop(0, `rgba(${tone},0)`);
        run.addColorStop(0.12, `rgba(${tone},${strength * (1 - 0.3 * Math.abs(j))})`);
        run.addColorStop(1, `rgba(${tone},0)`);
        c.fillStyle = run;
        c.fillRect(x + j * w, y, w + 1, long);
      }
    }
    const dirt = c.createLinearGradient(0, 0, 0, 512);
    dirt.addColorStop(0, 'rgba(84,76,66,.3)');
    dirt.addColorStop(0.14, 'rgba(84,76,66,.05)');
    dirt.addColorStop(0.62, 'rgba(84,70,56,.03)');
    dirt.addColorStop(1, 'rgba(84,64,46,.42)');
    c.fillStyle = dirt;
    c.fillRect(0, 0, 2048, 512);
  });
  const uv = ([, y, z]: P3): P2 => [z / (2 * half) + 0.5, (y - 0.4) / 4.1];

  /** The body's section at a station, cut off at the floor there and grown by `by`. */
  const ring = (z: number, by = 0): P3[] => {
    const f = floor(z);
    const side = FLANK.map(([x, y]): P2 => (y < f ? [halfWidth(f), f] : [x, y])).map(([x, y]): P2 => [
      x ? x + by : 0,
      y + (y > 4 ? by : 0),
    ]);
    return [
      ...side.map(([x, y]): P3 => [x, y, z]),
      ...side
        .slice(0, -1)
        .reverse()
        .map(([x, y]): P3 => [-x, y, z]),
    ];
  };
  k.loft(
    skin,
    [-end, -level, level, end].map((z) => ring(z)),
    { uv },
  );
  // Outside posts, and a heavier frame round each end of the body.
  const posts = bays === 3 ? 17 : 13;
  for (let i = 0; i < posts; i++) {
    const z = -end + 0.35 + ((2 * end - 0.7) * i) / (posts - 1);
    k.loft(skin, [ring(z - 0.035, 0.045), ring(z + 0.035, 0.045)], { uv });
  }
  for (const s of [-1, 1]) k.loft(skin, [ring(s * (end - 0.06), 0.06), ring(s * (end + 0.02), 0.06)], { uv });

  // Roof: a long trough hatch in sections, and a running board on each side of it.
  const hatches = bays === 3 ? 5 : 3;
  const run = 2 * end - 1.1;
  for (let i = 0; i < hatches; i++) {
    const z = -run / 2 + (run * (i + 0.5)) / hatches;
    k.block(skin, 0, 4.51, z, 0.66, 0.16, run / hatches - 0.09, 0.05);
    if (detail) for (const d of [-0.3, 0, 0.3]) k.box(STEEL, 0, 4.6, z + (d * run) / hatches, 0.74, 0.025, 0.05);
  }
  for (const s of [-1, 1]) {
    k.box(STEEL, s * 0.78, 4.55, 0, 0.46, 0.03, 2 * end + 0.5);
    if (detail) for (let z = -end + 0.3; z < end; z += 1.15) k.box(DARK, s * 0.78, 4.46, z, 0.42, 0.15, 0.05);
  }
  for (const s of [-1, 1]) k.box(STEEL, 0, 4.55, s * (end + 0.06), 1.4, 0.03, 0.38);

  // Side sills, centre sill, and the chutes: a pair in each bay, narrowing to an outlet gate.
  for (const s of [-1, 1]) {
    k.box(skin, s * 1.5, SILL - 0.04, 0, 0.12, 0.24, 2 * level + 0.7);
    k.box(STEEL, s * 1.42, 1.13, 0, 0.1, 0.17, 2 * platform);
    for (let z = -level + 0.6; z < level; z += 2.35) k.box(0xe6dfb4, s * 1.565, SILL - 0.02, z, 0.012, 0.1, 0.42);
  }
  k.box(DARK, 0, 1.02, 0, 0.34, 0.34, 2 * half - 1.3);
  const pitch = (2 * level) / bays;
  for (let b = 0; b < bays; b++) {
    const z = -level + pitch * (b + 0.5);
    for (const s of [-1, 1]) {
      const rect = (x0: number, x1: number, d: number, y: number): P3[] => [
        [s * x0, y, z - d],
        [s * x1, y, z - d],
        [s * x1, y, z + d],
        [s * x0, y, z + d],
      ];
      k.loft(skin, [rect(0.16, 1.47, pitch / 2 - 0.02, SILL + 0.02), rect(0.3, 1.12, 0.36, 0.56)], { uv });
      k.box(STEEL, s * 0.71, 0.53, z, 0.96, 0.07, 0.92);
      k.box(DARK, s * 0.71, 0.45, z, 0.72, 0.1, 0.62);
      if (detail) {
        // Rack and capstan of the gate.
        k.drum(STEEL, [s * 0.75, 0.46, z + 0.5], 'x', 0.035, 1.12);
        k.drum(CAST, [s * 1.31, 0.46, z + 0.5], 'x', 0.075, 0.06);
        k.box(STEEL, s * 0.71, 0.5, z + 0.62, 0.1, 0.04, 0.5);
      }
    }
  }

  for (const e of [-1, 1]) {
    // Open platform below the slope sheet, with the posts that carry the end of the body.
    k.box(STEEL, 0, 1.2, e * (platform - 0.55), 2.9, 0.05, 1.1);
    k.box(STEEL, 0, 1.1, e * platform, 2.96, 0.26, 0.08);
    for (const s of [-1, 1]) {
      k.box(skin, s * 1.36, (1.2 + rise) / 2 + 0.05, e * (end - 0.06), 0.13, rise - 1.1, 0.13);
      k.rod(STEEL, 0.045, [s * 1.3, 1.22, e * (level + 1.2)], [s * 1.3, 2.75, e * (end - 0.1)]);
      k.rod(STEEL, 0.045, [s * 0.3, 1.22, e * (platform - 0.12)], [s * 0.62, rise + 0.05, e * (end - 0.02)]);
    }
    // Slope-sheet stiffeners.
    for (const x of [-0.75, 0, 0.75])
      k.rod(skin, 0.05, [x, floor(level + 0.4) - 0.03, e * (level + 0.4)], [x, rise - 0.05, e * (end - 0.04)]);
    // Draft gear and coupler.
    k.box(DARK, 0, 0.92, e * (half - 0.62), 0.3, 0.26, 0.7);
    k.coupler(0.9, e, half);
    // Trucks: cast side frames with a spring nest each, on two wheelsets.
    const t = e * truck;
    k.box(DARK, 0, 0.72, t, 2.0, 0.3, 0.42);
    for (const s of [-1, 1]) {
      const [x0, x1] = [s * 0.93, s * 1.1];
      k.acrossX(
        CAST,
        [
          [t - 1.12, 0.62],
          [t - 0.72, 0.6],
          [t - 0.36, 0.86],
          [t + 0.36, 0.86],
          [t + 0.72, 0.6],
          [t + 1.12, 0.62],
          [t + 1.08, 0.76],
          [t + 0.5, 1.0],
          [t - 0.5, 1.0],
          [t - 1.08, 0.76],
        ],
        x0,
        x1,
      );
      k.acrossX(
        CAST,
        [
          [t - 0.36, 0.24],
          [t + 0.36, 0.24],
          [t + 0.86, 0.6],
          [t + 0.7, 0.68],
          [t + 0.3, 0.38],
          [t - 0.3, 0.38],
          [t - 0.7, 0.68],
          [t - 0.86, 0.6],
        ],
        x0,
        x1,
      );
      for (const d of [-1, 1]) {
        k.box(CAST, (x0 + x1) / 2, 0.62, t + d * 0.33, 0.17, 0.5, 0.09);
        k.drum(RUST, [s * 1.1, 0.457, t + d * 0.89], 'x', 0.11, 0.2);
        k.box(CAST, s * 1.02, 0.58, t + d * 0.89, 0.2, 0.2, 0.3);
      }
      for (const d of [-0.16, 0, 0.16]) k.drum(RUST, [s * 1.03, 0.5, t + d], 'y', 0.072, 0.24);
    }
    for (const d of [-0.89, 0.89]) k.wheelset(t + d, 0.457, 0x77716b, 0x4b443f);
    // Ladder at the right of each end, up to the running board, and the corner handholds.
    const x = e * 1.6;
    const z = e * (end - 0.62);
    for (const d of [-0.22, 0.22]) k.rod(STEEL, 0.022, [x, 1.0, z + d], [x, 3.85, z + d]);
    for (let y = 1.0; y < 3.9; y += detail ? 0.36 : 0.72) k.rod(STEEL, 0.016, [x, y, z - 0.22], [x, y, z + 0.22]);
    k.rod(STEEL, 0.02, [x, 3.85, z], [e * 1.05, 4.62, z]);
    if (detail)
      for (const s of [-1, 1]) {
        k.rod(STEEL, 0.02, [s * 1.36, 1.22, e * platform], [s * 1.36, 2.15, e * platform]);
        k.rod(STEEL, 0.02, [s * 1.36, 2.15, e * platform], [s * 0.45, 2.15, e * platform]);
        k.rod(STEEL, 0.02, [s * 0.45, 1.22, e * platform], [s * 0.45, 2.15, e * platform]);
        k.rod(
          DARK,
          0.024,
          [s * 0.4, 0.95, e * (half - 0.45)],
          [s * 0.46, 0.6, e * (half - 0.32)],
          [s * 0.3, 0.42, e * (half - 0.16)],
        );
      }
  }
  // Brake wheel and air reservoir at one end.
  k.drum(STEEL, [0.95, 2.2, end + 0.12], 'z', 0.28, 0.04);
  k.box(STEEL, 0.95, 1.7, end + 0.06, 0.09, 1.0, 0.09);
  k.drum(STEEL, [0.62, 1.42, -(level + 1.1)], 'x', 0.17, 0.95);

  // Reporting marks and data, left of the middle on each side; the letters are made up of a mark and a number.
  for (const [i, mark] of ['NS', 'NW', 'SOU'].entries()) {
    const m = k.sign(512, 256, null, (c) => {
      c.fillStyle = '#23262b';
      c.font = 'bold 84px sans-serif';
      c.fillText(mark, 6, 84);
      c.fillText(String(bays === 3 ? 253107 + i * 1862 : 89214 + i * 731), 6, 166);
      c.font = 'bold 28px sans-serif';
      c.fillText(bays === 3 ? 'LD LMT  219400' : 'LD LMT  206500', 8, 208);
      c.fillText(bays === 3 ? 'LT WT     66600' : 'LT WT     56500', 8, 242);
    });
    m.userData.railVariant = i;
    for (const s of [-1, 1]) k.decal(m, [s * 1.612, 2.95, s * (level - 0.4)], 2.2, 1.1, 'side', s);
  }
  return k.asset(`procedural:covered-hopper-${bays}`);
}
