import { describe, expect, it } from 'vitest';
import { safetyRows } from '../../src/campaign/safety.ts';

describe('workspace counters since warm-up', () => {
  const warm = { blockages: 4, stood: 5, boxStood: 3, protBad: 1.2, served: 41 };
  const later = { blockages: 5, stood: 7, boxStood: 6, protBad: 1.6, served: 47 };

  it('excludes warm-up events and never treats service as a violation', () => {
    expect(safetyRows(4, warm, warm).map((r) => r.value)).toEqual([0, 0, 0, '0.0 s', 0]);
    const rows = safetyRows(4, later, warm);
    expect(rows.map((r) => r.value)).toEqual([1, 2, 3, '0.4 s', 6]);
    expect(rows.map((r) => r.warning)).toEqual([true, true, true, true, false]);
  });
  it.each([1, 2, 3])('has no clear-zone measurement at stage %i', (stage) => {
    expect(safetyRows(stage, later, warm)[1]).toMatchObject({ value: 'n/a', warning: false });
  });
});
