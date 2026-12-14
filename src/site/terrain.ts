// The ground surface of the site: a regular grid of heights in the site frame (docs/engineering/site-reconstruction.md),
// and what is read from it: the height, slope and surface normal at a point, and the profile along a line.
//
// The site frame is one frame for everything in simulation 3.0.0: x east, y north, z up, in metres, one unit one
// physical metre, about a fixed geographic origin. This module has no rendering in it, so that the same surface that
// is drawn is the surface vehicles, paths and measurements stand on.

/** A point of the site frame, [x east, y north], metres. */
export type XY = readonly [number, number] | number[];

export interface TerrainGrid {
  /** Site x of column 0 and site y of row 0, metres. Row 0 is the SOUTH edge; rows run north. */
  x0: number;
  y0: number;
  /** Spacing of the grid, metres. */
  cell: number;
  /** Columns (west to east) and rows (south to north). */
  nx: number;
  ny: number;
  /** Height of sample (ix, iy), metres NAVD88: heights[iy * nx + ix]. */
  heights: Float32Array;
}

/** Height at a point, metres: bilinear in the grid, clamped to its edge outside it. */
export function heightAt(t: TerrainGrid, x: number, y: number): number {
  const fx = Math.min(Math.max((x - t.x0) / t.cell, 0), t.nx - 1);
  const fy = Math.min(Math.max((y - t.y0) / t.cell, 0), t.ny - 1);
  const ix = Math.min(Math.floor(fx), t.nx - 2);
  const iy = Math.min(Math.floor(fy), t.ny - 2);
  const u = fx - ix;
  const v = fy - iy;
  const h = t.heights;
  const i = iy * t.nx + ix;
  return (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + t.nx] * (1 - u) + h[i + t.nx + 1] * u) * v;
}

/** Whether a point lies inside the grid. */
export function inside(t: TerrainGrid, x: number, y: number): boolean {
  return x >= t.x0 && y >= t.y0 && x <= t.x0 + (t.nx - 1) * t.cell && y <= t.y0 + (t.ny - 1) * t.cell;
}

/** Slope of the surface at a point as [dz/dx, dz/dy] (rise per metre east and north), by central difference. */
export function gradientAt(t: TerrainGrid, x: number, y: number, step = t.cell): [number, number] {
  return [
    (heightAt(t, x + step, y) - heightAt(t, x - step, y)) / (2 * step),
    (heightAt(t, x, y + step) - heightAt(t, x, y - step)) / (2 * step),
  ];
}

/** Grade along a direction of travel at a point: rise per metre travelled (positive uphill). */
export function gradeAlong(t: TerrainGrid, x: number, y: number, dx: number, dy: number, span = 2): number {
  const len = Math.hypot(dx, dy) || 1;
  const ux = (dx / len) * span;
  const uy = (dy / len) * span;
  return (heightAt(t, x + ux, y + uy) - heightAt(t, x - ux, y - uy)) / (2 * span);
}

export interface ProfilePoint {
  /** Distance along the line from its start, metres. */
  s: number;
  x: number;
  y: number;
  z: number;
}

/** Heights along a polyline at a fixed spacing (and at its last point). */
export function profile(t: TerrainGrid, line: XY[], spacing = 1): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  let s = 0;
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = carry; d < len; d += spacing) {
      const x = a[0] + ((b[0] - a[0]) * d) / len;
      const y = a[1] + ((b[1] - a[1]) * d) / len;
      out.push({ s: s + d, x, y, z: heightAt(t, x, y) });
      carry = d + spacing - len;
    }
    s += len;
  }
  const last = line[line.length - 1];
  out.push({ s, x: last[0], y: last[1], z: heightAt(t, last[0], last[1]) });
  return out;
}

/**
 * Decodes a height grid stored as little-endian 16-bit integers of centimetres above z0 (public/site/*.bin). The
 * stored rows may run north to south; the result always has row 0 at the south edge.
 */
export function decodeTerrain(
  buffer: ArrayBuffer,
  meta: {
    x0: number;
    y0: number;
    cell: number;
    nx: number;
    ny: number;
    z0: number;
    rowOrder: 'south-first' | 'north-first';
  },
): TerrainGrid {
  const { nx, ny } = meta;
  if (buffer.byteLength !== nx * ny * 2)
    throw new Error(`Terrain grid is ${buffer.byteLength} bytes, expected ${nx * ny * 2}`);
  const view = new DataView(buffer);
  const heights = new Float32Array(nx * ny);
  for (let row = 0; row < ny; row++) {
    const iy = meta.rowOrder === 'south-first' ? row : ny - 1 - row;
    for (let ix = 0; ix < nx; ix++) heights[iy * nx + ix] = meta.z0 + view.getInt16((row * nx + ix) * 2, true) / 100;
  }
  return { x0: meta.x0, y0: meta.y0, cell: meta.cell, nx, ny, heights };
}
