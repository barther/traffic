import type { Counters } from '../simulation/types.ts';

type Snapshot = Pick<Counters, 'blockages' | 'stood' | 'boxStood' | 'protBad' | 'served'>;

// Use the raw elapsed value to flag overlap even when the displayed duration rounds down.
export function safetyRows(stage: number, current: Snapshot, baseline: Snapshot) {
  const row = (label: string, delta: number, value: string | number = delta) => ({ label, value, warning: delta > 0 });
  const overlap = current.protBad - baseline.protBad;
  return [
    row('Track stops', current.blockages - baseline.blockages),
    stage === 4 ? row('Clear-zone stops', current.stood - baseline.stood) : row('Clear-zone stops', 0, 'n/a'),
    row('US 78 box stops', current.boxStood - baseline.boxStood),
    row('Arrow overlap', overlap, overlap.toFixed(1) + ' s'),
    { label: 'Vehicles served', value: current.served - baseline.served, warning: false },
  ];
}
