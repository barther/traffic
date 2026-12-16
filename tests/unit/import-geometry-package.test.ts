import { describe, expect, it } from 'vitest';
import { terrainGrid, within } from '../../scripts/geometry/import-geometry-package.ts';

describe('the geometry-package import checks', () => {
  it('never counts NaN as within a limit', () => {
    expect(within(0.001, 0.002)).toBe(true);
    expect(within(0.002, 0.002)).toBe(true);
    expect(within(0.003, 0.002)).toBe(false);
    // An unreadable number in the package reaches the checks as NaN, through Math.max and Math.abs alike.
    expect(within(Math.max(0, NaN), 0.002)).toBe(false);
    expect(within(Math.abs(12.5 - Number('12.5m')), 0.002)).toBe(false);
  });

  it('reads the terrain mesh as a whole-metre grid whatever the number format', () => {
    const { grid, lo, hi } = terrainGrid(
      ['# mesh', 'v -1 -1 2.5', 'v 1.0 -1 3', 'v -1 1.000 4', 'v 1 1 5', 'f 1 2 3'].join('\n'),
    );
    expect([lo, hi]).toEqual([-1, 1]);
    expect(grid.get('1,-1')).toBe(3);
    expect(grid.get('-1,1')).toBe(4);
  });

  it('stops on a vertex off the grid, a height that is not a number, or a repeated vertex', () => {
    expect(() => terrainGrid('v 0.5 0 1')).toThrow(/whole-metre grid/);
    expect(() => terrainGrid('v 0 0 high')).toThrow(/whole-metre grid/);
    expect(() => terrainGrid('v 0 0 1\nv 0.0 0 2')).toThrow(/two vertices at 0,0/);
  });
});
