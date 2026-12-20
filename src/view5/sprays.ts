// Original procedural textures. Draw one branching spray per species and one
// tussock, then reuse these across every placement, including the shadow pass.
import * as T from 'three4';

export type Habit = 'oak' | 'gum' | 'pine';

function texture(paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  paint(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function spray(kind: Habit, r: () => number) {
  const pine = kind === 'pine';
  return texture((ctx) => {
    ctx.lineCap = 'round';
    const tips: number[][] = [];
    function twig(x: number, y: number, u: number, v: number, depth: number) {
      ctx.strokeStyle = '#605140';
      ctx.lineWidth = 1 + depth ** 2 * 0.63;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo((x + u) * 0.5 + r() * 18 - 9, (y + v) * 0.5 + r() * 28, u, v);
      ctx.stroke();
      if (!depth) {
        tips.push([u, v]);
        return;
      }
      for (let j = -1; j <= 1; j++) {
        const spread = depth * 32;
        twig(
          u,
          v,
          Math.max(72, Math.min(440, u + j * spread + (r() - 0.5) * spread + (u - 256) * 0.16)),
          Math.max(76, v - (36 + r() * 68) * (1 - 0.64 * Math.abs(j)) + (pine ? 15 : 0)),
          depth - 1,
        );
      }
    }
    twig(256, 509, 250, 327, 3);
    // Build the spray from shaded inner leaves towards exposed outer tips.
    for (const [u, v] of tips.sort((a, b) => b[1] - a[1])) {
      for (let i = 0; i < 7; i++) {
        const x = u + (r() - 0.5) * 67,
          y = v + (r() - 0.5) * 70;
        const light = (0.68 + r() * 0.5) * (1.08 - y * 0.001);
        for (let k = 0; k < 23; k++) {
          const angle = r() * 6.28,
            d = r() ** 0.62 * 35;
          const px = x + Math.cos(angle) * d,
            py = y + Math.sin(angle) * d;
          const f = light * (0.45 + r() * 0.82 + Math.max(0, (y - py) / 55));
          ctx.fillStyle = 'rgb(' + [100 * f, 126 * f, 76 * f].map(Math.round).join(',') + ')';
          ctx.beginPath();
          ctx.ellipse(
            px,
            py,
            pine ? 7 + r() * 8 : 3 + r() * 6,
            pine ? 1.5 : kind === 'gum' ? 4.1 : 3.2,
            pine ? angle + r() * 0.6 : r() * Math.PI,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }
    }
  });
}

export function tussock(r: () => number) {
  return texture((ctx) => {
    for (let i = 0; i < 108; i++) {
      const x = 100 + r() * 312,
        y = 495 - r() * 35,
        h = 72 + r() ** 2 * 354;
      const lean = (x - 256) * 0.68 + (r() - 0.5) * 135;
      const u = x + lean,
        v = y - h + Math.abs(lean) * 0.29;
      const gold = i % 7 === 0;
      const gradient = ctx.createLinearGradient(x, y, x, v);
      gradient.addColorStop(0, '#5a5436');
      gradient.addColorStop(0.55, gold ? '#ba9c5b' : '#778543');
      gradient.addColorStop(1, gold ? '#d9be75' : '#b3bc60');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x - 2, y);
      ctx.quadraticCurveTo(x + lean * 0.24, v - 30, u, v);
      ctx.quadraticCurveTo(x + lean * 0.24 + 5, v - 18, x + 2, y);
      ctx.fill();
      if (gold && h > 290) {
        for (let j = 0; j < 12; j++) {
          ctx.beginPath();
          ctx.ellipse(u + (r() - 0.5) * 14, v - j * 3, 2, 6, r() - 0.5, 0, 6.29);
          ctx.fill();
        }
      }
    }
  });
}
