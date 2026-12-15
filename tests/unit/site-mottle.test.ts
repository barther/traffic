// The pavement's mottling is painted from one small image (mottleImage, src/site/scene.ts) in place of one rectangle a
// cell, which WebKit replayed so slowly that Safari stalled on the first frame. The image must hold exactly the cells
// the painter drew before: the same position on the site, the same shade, the same faint alpha.
import { describe, expect, it } from 'vitest';
import { MOTTLE_CELL, mottleImage, type Box } from '../../src/site/scene.ts';

/** The cell noise of scene.ts, as the painter used it per rectangle. */
function hash(i: number, j: number): number {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What the painter drew before for the cell whose south-west corner is (x, y): colour and alpha, 0 to 255. */
function before(x: number, y: number): [number, number] {
  const n = hash(Math.round(x / MOTTLE_CELL), Math.round(y / MOTTLE_CELL));
  return n > 0.5 ? [255, Math.round((n - 0.5) * 0.045 * 255)] : [0, Math.round((0.5 - n) * 0.06 * 255)];
}

describe('the mottling image of a roadway tile', () => {
  for (const box of [
    { x0: -160, y0: 0, x1: 0, y1: 160 },
    { x0: 160, y0: -320, x1: 301.3, y1: -160 },
  ] as Box[])
    it(`holds every cell the painter drew, for the tile at ${box.x0}, ${box.y0}`, () => {
      const { nx, ny, data } = mottleImage(box);
      expect([nx, ny]).toEqual([
        Math.ceil((box.x1 - box.x0) / MOTTLE_CELL),
        Math.ceil((box.y1 - box.y0) / MOTTLE_CELL),
      ]);
      // The painter stepped x and y by half a metre from the tile's corner; rows of the image run from the north.
      let j = 0;
      for (let y = box.y0; y < box.y1; y += MOTTLE_CELL, j++) {
        let i = 0;
        for (let x = box.x0; x < box.x1; x += MOTTLE_CELL, i++) {
          const k = ((ny - 1 - j) * nx + i) * 4;
          const [v, a] = before(x, y);
          expect([data[k], data[k + 1], data[k + 2], data[k + 3]], `cell ${x}, ${y}`).toEqual([v, v, v, a]);
        }
        expect(i).toBe(nx);
      }
      expect(j).toBe(ny);
    });

  it('depends on the position on the site only: two tiles that share cells give them the same shade', () => {
    const a = mottleImage({ x0: 0, y0: 0, x1: 20, y1: 20 });
    const b = mottleImage({ x0: 10, y0: 10, x1: 30, y1: 30 });
    // Cell (20, 20) of a (from its south-west corner) is cell (0, 0) of b.
    const ka = ((a.ny - 1 - 20) * a.nx + 20) * 4;
    const kb = ((b.ny - 1 - 0) * b.nx + 0) * 4;
    expect([...a.data.slice(ka, ka + 4)]).toEqual([...b.data.slice(kb, kb + 4)]);
  });
});
