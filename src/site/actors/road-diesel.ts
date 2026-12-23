// Original, approximate North American wide-cab road power. Metres, top of rail at y = 0, short hood at +z. A visual
// proxy of a common type, not of a locomotive that was seen here. Template batches the castings and the six live axles.
import type { ModelAsset } from '../../rendering/three/model-assets.ts';
import { octagon, RailKit, type P2, type P3 } from './rail-kit.ts';

const BODY = 0x3d4147;
const TRIM = 0x25272b;
const SHADE = 0x131519;
const FRAME = 0x2a2c2f;
const STEEL = 0x6a6966;
const CAST = 0x4d4a47;
const RUST = 0x755645;
const WHITE = 0xe4e2d8;
const GOLD = 0xe2ae38;
const GLASS = 0x5d7682;

/** Half width of the long hood, and the height of the deck it stands on. */
const HOOD = 0.98;
const DECK = 1.7;

export function roadDiesel(detail: boolean): ModelAsset {
  const k = new RailKit(detail);
  /** A plan outline (z against x, one side from front to back) as a ring at a height. */
  const plan = (side: readonly P2[], y: number, tilt = 0): P3[] => {
    const at = ([, z]: P2): number => y + tilt * z;
    return [...side.map((p): P3 => [p[0], at(p), p[1]]), ...[...side].reverse().map((p): P3 => [-p[0], at(p), p[1]])];
  };

  // Frame, deck and walkway, with a painted edge; step wells cut in at the four corners.
  k.alongZ(FRAME, octagon(-1.12, 1.12, 1.18, 1.62, 0.05), -10.3, 10.3);
  k.box(TRIM, 0, 1.655, 0, 3.02, 0.09, 18.6);
  for (const s of [-1, 1]) {
    k.box(TRIM, s * 1.46, 1.5, 0, 0.1, 0.3, 18.6);
    k.box(WHITE, s * 1.518, 1.655, 0, 0.016, 0.085, 18.6);
  }
  for (const e of [-1, 1]) {
    // End platform, anticlimber, pilot and plow.
    k.box(TRIM, 0, 1.655, e * 9.85, 2.1, 0.09, 1.2);
    k.block(TRIM, 0, 1.56, e * 10.5, 2.5, 0.26, 0.34, 0.06);
    if (detail) for (const y of [1.5, 1.58, 1.66]) k.box(STEEL, 0, y, e * 10.675, 2.36, 0.025, 0.02);
    k.box(TRIM, 0, 1.12, e * 10.36, 2.96, 0.72, 0.1);
    k.loft(TRIM, [
      [
        [-1.5, 0.98, e * 10.42],
        [0, 0.98, e * 10.56],
        [1.5, 0.98, e * 10.42],
        [1.5, 0.98, e * 10.36],
        [-1.5, 0.98, e * 10.36],
      ],
      [
        [-1.46, 0.2, e * 10.5],
        [0, 0.2, e * 10.88],
        [1.46, 0.2, e * 10.5],
        [1.46, 0.2, e * 10.44],
        [-1.46, 0.2, e * 10.44],
      ],
    ]);
    k.box(CAST, 0, 1.0, e * 10.62, 0.34, 0.3, 0.5);
    k.coupler(0.93, e, 11.15);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        k.box(STEEL, s * 1.29, 0.42 + 0.34 * i, e * (9.92 - 0.07 * i), 0.44, 0.04, 0.42);
        k.box(WHITE, s * 1.29, 0.42 + 0.34 * i, e * (10.135 - 0.07 * i), 0.44, 0.045, 0.012);
      }
      k.box(TRIM, s * 1.08, 0.95, e * 9.86, 0.05, 1.25, 0.6);
      // Grab irons beside the steps, end rails, uncoupling lever and hoses.
      k.rod(GOLD, 0.024, [s * 1.5, 0.75, e * 10.3], [s * 1.5, 2.72, e * 10.3], [s * 1.36, 2.8, e * 10.36]);
      k.rod(GOLD, 0.024, [s * 1.5, 0.9, e * 9.5], [s * 1.5, 2.72, e * 9.5]);
      k.rod(STEEL, 0.02, [s * 1.36, 2.8, e * 10.36], [s * 0.42, 2.8, e * 10.4], [s * 0.42, 1.7, e * 10.4]);
      k.rod(STEEL, 0.018, [s * 1.36, 2.28, e * 10.36], [s * 0.42, 2.28, e * 10.4]);
      k.rod(STEEL, 0.02, [s * 0.96, 2.8, e * 10.38], [s * 0.96, 1.7, e * 10.38]);
      if (detail) {
        k.rod(STEEL, 0.016, [s * 1.35, 1.3, e * 10.7], [s * 0.3, 1.18, e * 10.74]);
        for (const x of [0.5, 0.64, 0.78, 0.92])
          k.rod(
            SHADE,
            0.026,
            [s * x, 1.42, e * 10.68],
            [s * (x + 0.02), 1.12, e * 10.82],
            [s * (x + 0.06), 0.78, e * 10.78],
          );
      }
      // Ditch lights, on brackets above the anticlimber.
      k.drum(TRIM, [s * 0.98, 1.86, e * 10.42], 'z', 0.135, 0.2);
      k.lamp([s * 0.98, 1.86, e * 10.53], 0.105, e > 0);
    }
  }

  // Short hood: chamfered in plan, its top falling a little toward the front.
  const nose: P2[] = [
    [0.86, 9.72],
    [1.36, 9.3],
    [1.42, 9.16],
    [1.42, 8.3],
  ];
  const grown = (by: number): P2[] => nose.map(([x, z], i): P2 => [x + by * (i ? 1 : 0.6), i < 3 ? z + by * 0.8 : z]);
  k.loft(BODY, [
    plan(nose, DECK),
    plan(nose, 3.68, -0.03),
    plan(
      nose.map(([x, z], i): P2 => [x - 0.1, i < 3 ? z - 0.09 : z]),
      3.76,
      -0.03,
    ),
  ]);
  for (let i = 0; i < 5; i++)
    k.loft(WHITE, [plan(grown(0.012), 1.97 + 0.255 * i), plan(grown(0.012), 2.11 + 0.255 * i)]);
  k.block(TRIM, 0, 2.56, 9.72, 0.72, 1.56, 0.1, 0.03);
  const emblem = k.sign(256, 256, '#24262a', (c) => {
    c.fillStyle = '#e7e5d9';
    // White running horse silhouette over the black centre panel.
    c.fill(
      new Path2D(
        'M10 118 Q22 64 92 98 Q115 101 144 82 L171 58 L191 53 L201 34 L205 55 L240 91 L226 101 L199 87 L176 127 L239 130 L216 161 L210 157 L218 141 L169 145 L208 181 L200 186 L141 145 L94 142 L51 180 L17 187 L18 180 L47 167 L67 134 L23 154 L11 150 L58 120 Q49 90 10 118 Z',
      ),
    );
  });
  k.decal(emblem, [0, 2.52, 9.778], 0.62, 0.62, 'end');
  if (detail) for (const y of [1.95, 2.95]) k.box(STEEL, 0.31, y, 9.775, 0.06, 0.12, 0.03);

  // Cab: a sloped windshield, chamfered roof and corner posts.
  const cab = (x: number, front: number, back: number, c: number): P2[] => [
    [x - c, front],
    [x, front - c],
    [x, back],
  ];
  k.loft(BODY, [
    plan(cab(1.5, 8.52, 5.42, 0.12), DECK),
    plan(cab(1.5, 8.52, 5.42, 0.12), 3.42),
    plan(cab(1.47, 8.18, 5.42, 0.12), 4.36),
    plan(cab(1.2, 8.06, 5.46, 0.1), 4.6),
    plan(cab(0.7, 7.95, 5.5, 0.1), 4.66),
  ]);
  // The windshield leans back 0.34 m in 0.94 m.
  const lean = Math.atan2(0.34, 0.94);
  const glass = (z: number): number => 8.52 - ((z - 3.42) * 0.34) / 0.94;
  for (const s of [-1, 1]) {
    for (const [f, w, h, out] of [
      [SHADE, 1.2, 0.72, 0.006],
      [GLASS, 1.08, 0.6, 0.02],
    ] as const)
      k.box(f, s * 0.67, 3.9, glass(3.9) + out, w, h, 0.03).rotation.x = -lean;
    k.rod(SHADE, 0.014, [s * 0.3, 3.62, glass(3.62) + 0.05], [s * 0.72, 4.02, glass(4.02) + 0.05]);
    k.box(TRIM, s * 0.67, 4.33, 8.36, 1.26, 0.035, 0.36).rotation.x = 0.16;
    // Side windows, sill, sunshade, mirror and door louvers.
    k.box(SHADE, s * 1.487, 3.86, 6.72, 0.04, 0.8, 2.1);
    for (const z of [6.22, 7.24]) k.box(GLASS, s * 1.5, 3.86, z, 0.04, 0.66, 0.92);
    k.box(STEEL, s * 1.55, 3.42, 6.72, 0.12, 0.05, 1.7);
    k.box(TRIM, s * 1.6, 4.32, 6.72, 0.26, 0.03, 2.2).rotation.z = -s * 0.32;
    k.box(STEEL, s * 1.62, 3.88, 7.95, 0.2, 0.34, 0.03);
    if (detail) {
      for (let j = 0; j < 5; j++) k.box(TRIM, s * 1.503, 1.98 + j * 0.08, 5.95, 0.02, 0.04, 0.62);
      k.rod(STEEL, 0.016, [s * 1.56, 2.3, 8.2], [s * 1.56, 3.3, 8.2]);
      k.rod(STEEL, 0.016, [s * 1.56, 2.1, 5.55], [s * 1.56, 3.6, 5.55]);
    }
  }
  // Headlights in a recess over the windshield, number boards beside them, and the roof's fittings.
  k.block(TRIM, 0, 4.5, 8.1, 0.62, 0.32, 0.34, 0.05);
  for (const x of [-0.14, 0.14]) k.lamp([x, 4.5, 8.29], 0.105, true);
  k.block(STEEL, 0, 4.76, 6.35, 1.2, 0.22, 0.95, 0.06);
  k.drum(WHITE, [0.55, 4.72, 7.35], 'y', 0.16, 0.12);
  for (const [x, z] of [
    [-0.55, 0.42],
    [-0.42, 0.3],
    [-0.29, 0.36],
  ])
    k.drum(STEEL, [x, 4.8, 7.45 + z / 2], 'z', 0.045, z);
  k.rod(STEEL, 0.01, [-0.7, 4.66, 5.9], [-0.7, 5.02, 5.9]);

  // Long hood, with an equipment blower behind the cab, doors and grilles along it.
  const hood = octagon(-HOOD, HOOD, DECK, 4.32, 0.02, 0.3);
  k.alongZ(BODY, hood, -9.35, 5.44);
  k.loft(BODY, [
    octagon(-1.4, 1.4, 3.3, 4.42, 0.1, 0.26).map(([x, y]): P3 => [x, y, 5.44]),
    octagon(-1.4, 1.4, 3.3, 4.42, 0.1, 0.26).map(([x, y]): P3 => [x, y, 3.5]),
    octagon(-1.02, 1.02, 3.5, 4.36, 0.1, 0.26).map(([x, y]): P3 => [x, y, 3.15]),
  ]);
  for (const s of [-1, 1]) {
    k.box(SHADE, s * 1.395, 3.86, 4.5, 0.03, 0.62, 1.6);
    if (detail) for (let i = 0; i < 6; i++) k.box(STEEL, s * 1.41, 3.6 + i * 0.105, 4.5, 0.03, 0.025, 1.58);
    // Two rows of doors with latches and hinges.
    for (let i = 0; i < 10; i++) {
      const z = 2.55 - i * 0.82;
      for (const [y, h] of [
        [2.3, 1.08],
        [3.38, 0.98],
      ]) {
        k.box(SHADE, s * HOOD, y, z, 0.016, h, 0.8);
        k.box(BODY, s * (HOOD + 0.008), y, z, 0.02, h - 0.06, 0.73);
        if (detail) for (const d of [-0.3, 0.3]) k.box(STEEL, s * (HOOD + 0.022), y + d, z + 0.31, 0.02, 0.08, 0.04);
      }
    }
    k.box(SHADE, s * (HOOD + 0.005), 2.7, 4.2, 0.02, 1.0, 1.7);
    if (detail) for (let i = 0; i < 9; i++) k.box(TRIM, s * (HOOD + 0.02), 2.26 + i * 0.11, 4.2, 0.03, 0.045, 1.68);
  }
  // Exhaust, lifting eyes and roof hatches.
  k.block(SHADE, 0, 4.42, -0.9, 0.62, 0.3, 1.15, 0.05);
  k.box(0x050506, 0, 4.575, -0.9, 0.44, 0.01, 0.95);
  for (const z of [2.2, 0.75, -2.6, -4.1]) k.block(TRIM, 0, 4.34, z, 1.15, 0.1, 1.15, 0.03);

  // Radiators: wings that flare out over the walkway, with sloped intake screens below and fans on top.
  const wing = (x: number, y0: number, y1: number, z: number): P3[] =>
    [
      [HOOD - 0.02, y0],
      [x, y0 + (x - HOOD) * 1.05],
      [x, y1 - 0.16],
      [x - 0.2, y1],
      [-x + 0.2, y1],
      [-x, y1 - 0.16],
      [-x, y0 + (x - HOOD) * 1.05],
      [-HOOD + 0.02, y0],
    ].map(([a, b]): P3 => [a, b, z]);
  k.loft(BODY, [
    wing(1.0, 3.55, 4.4, -4.95),
    wing(1.5, 3.3, 4.66, -5.5),
    wing(1.5, 3.3, 4.66, -9.45),
    wing(1.42, 3.4, 4.58, -9.6),
  ]);
  for (const s of [-1, 1]) {
    k.box(SHADE, s * 1.495, 4.17, -7.48, 0.03, 0.5, 3.7);
    const screen = k.box(SHADE, s * 1.245, 3.56, -7.48, 0.72, 0.02, 3.7);
    screen.rotation.z = s * Math.atan(1.05);
    for (let i = 0; i < (detail ? 9 : 5); i++)
      k.box(TRIM, s * 1.512, 4.17, -5.72 - (i * 3.52) / (detail ? 8 : 4), 0.03, 0.52, 0.045);
    if (detail) for (let i = 0; i < 5; i++) k.box(STEEL, s * 1.51, 3.97 + i * 0.1, -7.48, 0.02, 0.018, 3.68);
  }
  for (const z of [-6.45, -8.5]) {
    k.drum(TRIM, [0, 4.7, z], 'y', 0.86, 0.12);
    k.drum(SHADE, [0, 4.765, z], 'y', 0.78, 0.01);
    k.drum(STEEL, [0, 4.78, z], 'y', 0.17, 0.03);
    if (detail) for (let i = 0; i < 9; i++) k.box(STEEL, 0, 4.775, z, 1.58, 0.012, 0.03).rotation.y = (i * Math.PI) / 9;
  }
  // Rear end: door, light and number boards.
  k.block(TRIM, 0, 2.7, -9.37, 0.66, 1.7, 0.08, 0.03);
  k.block(TRIM, 0, 3.98, -9.63, 0.6, 0.28, 0.14, 0.04);
  for (const x of [-0.13, 0.13]) k.lamp([x, 3.98, -9.72], 0.095, false);

  // Handrails along the walkways.
  for (const s of [-1, 1]) {
    for (let i = 0; i <= 11; i++)
      k.rod(STEEL, 0.019, [s * 1.47, DECK, 5.2 - i * 1.31], [s * 1.47, 2.76, 5.2 - i * 1.31]);
    k.rod(STEEL, 0.022, [s * 1.47, 2.76, 5.2], [s * 1.47, 2.76, -9.3]);
    k.rod(STEEL, 0.015, [s * 1.47, 2.24, 5.2], [s * 1.47, 2.24, -9.3]);
  }

  // Fuel tank, rounded below, with air reservoirs along its shoulders.
  const tank: P2[] = [
    [0.8, 0.3],
    [1.2, 0.42],
    [1.42, 0.68],
    [1.42, 1.0],
    [1.16, 1.2],
    [-1.16, 1.2],
    [-1.42, 1.0],
    [-1.42, 0.68],
    [-1.2, 0.42],
    [-0.8, 0.3],
  ];
  k.alongZ(TRIM, tank, -3.25, 3.25);
  if (detail)
    for (const z of [-3.2, -1.6, 0, 1.6, 3.2])
      k.alongZ(
        FRAME,
        tank.map(([x, y]): P2 => [x * 1.012, y < 0.5 ? y - 0.015 : y]),
        z - 0.04,
        z + 0.04,
      );
  for (const s of [-1, 1]) {
    k.drum(CAST, [s * 1.33, 1.27, 0], 'z', 0.15, 5.4);
    k.drum(STEEL, [s * 1.44, 0.86, 2.3], 'x', 0.08, 0.06);
    k.box(WHITE, s * 1.425, 0.8, -2.4, 0.012, 0.32, 0.12);
  }

  // Three-axle trucks: a cast frame with a pedestal over each axle box, springs, brake cylinders and dampers.
  for (const e of [-1, 1]) {
    const t = e * 6.72;
    k.box(CAST, 0, 0.92, t, 2.0, 0.3, 0.7);
    for (const s of [-1, 1]) {
      const [x0, x1] = [s * 1.0, s * 1.17];
      k.acrossX(
        CAST,
        (
          [
            [-2.78, 0.74],
            [-1.55, 0.7],
            [-1.3, 0.62],
            [-0.7, 0.62],
            [-0.45, 0.72],
            [0.45, 0.72],
            [0.7, 0.62],
            [1.3, 0.62],
            [1.55, 0.7],
            [2.78, 0.74],
            [2.82, 0.92],
            [2.45, 1.08],
            [1.4, 1.06],
            [0.6, 1.16],
            [-0.6, 1.16],
            [-1.4, 1.06],
            [-2.45, 1.08],
            [-2.82, 0.92],
          ] as P2[]
        ).map(([z, y]): P2 => [t + z, y]),
        x0,
        x1,
      );
      for (const d of [-2, 0, 2]) {
        for (const p of [-0.25, 0.25]) k.box(CAST, (x0 + x1) / 2, 0.58, t + d + p, 0.15, 0.36, 0.1);
        k.block(STEEL, s * 1.13, 0.55, t + d, 0.24, 0.36, 0.34, 0.07);
        k.drum(RUST, [s * 1.27, 0.55, t + d], 'x', 0.11, 0.06);
        for (const p of [-0.38, 0.38]) k.drum(RUST, [s * 1.1, 0.6, t + d + p], 'y', 0.075, 0.26);
      }
      for (const d of [-1, 1]) {
        k.drum(STEEL, [s * 1.23, 0.86, t + d], 'z', 0.1, 0.46);
        k.box(CAST, s * 1.1, 0.42, t + d, 0.12, 0.3, 0.12);
        if (detail) k.rod(STEEL, 0.03, [s * 1.24, 0.6, t + d * 2.25], [s * 1.24, 1.02, t + d * 1.75]);
      }
      if (detail) k.rod(STEEL, 0.02, [s * 0.98, 0.95, t + e * 2.75], [s * 0.85, 0.22, t + e * 2.62]);
    }
    for (const d of [-2, 0, 2]) k.wheelset(t + d, 0.535, 0x7f7a75, 0x3d3a38);
  }

  // Lettering, as on the model this replaces, now over the doors rather than on a panel of its own.
  const flank = k.sign(1024, 256, null, (c) => {
    c.fillStyle = '#e7e5d9';
    c.font = 'italic 1000 175px sans-serif';
    c.fillText('NS', 215, 184);
    for (let i = 0; i < 5; i++) c.fillRect(35 - i * 6, 58 + i * 27, 192, 14);
    c.font = 'bold 65px sans-serif';
    c.fillText('NORFOLK', 499, 113);
    c.fillText('SOUTHERN', 492, 185);
  });
  for (const s of [-1, 1]) k.decal(flank, [s * (HOOD + 0.036), 2.95, -1.3], 7.6, 1.9, 'side', s);
  for (const [i, text] of ['4276', '4138', '4381'].entries()) {
    const draw = (c: CanvasRenderingContext2D): void => {
      c.fillStyle = '#e7e5d9';
      c.font = 'bold 90px sans-serif';
      c.fillText(text, 22, 81);
    };
    const plain = k.sign(256, 96, null, draw);
    const board = k.sign(256, 96, '#17181b', draw);
    plain.userData.railVariant = board.userData.railVariant = i;
    for (const s of [-1, 1]) {
      k.decal(plain, [s * 1.512, 2.72, 6.95], 1.4, 0.52, 'side', s);
      k.decal(board, [s * 0.62, 4.5, 8.19], 0.58, 0.2, 'end');
      k.decal(board, [s * 0.62, 4.02, -9.625], 0.58, 0.2, 'end', -1);
    }
  }
  return k.asset('procedural:road-diesel');
}
