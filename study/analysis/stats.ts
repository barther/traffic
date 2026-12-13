// Statistics and capacity formulas of the study (legacy stat, LOS_SIG, LOS_STOP, webster).
import type { Stat } from '../runner/types.ts';

/** Mean and 95 % confidence half-width (Student t) of the non-null values, rounded to 0.1 as the legacy study did. */
export function stat(xs: (number | null | undefined)[]): Stat {
  const v = xs.filter((x): x is number => x != null);
  const n = v.length;
  if (!n) return { mean: null, ci: null, n: 0 };
  const m = v.reduce((a, b) => a + b, 0) / n;
  if (n < 2) return { mean: +m.toFixed(1), ci: null, n };
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1));
  const tq = [0, 12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26][Math.min(n - 1, 9)];
  return { mean: +m.toFixed(1), ci: +((tq * sd) / Math.sqrt(n)).toFixed(1), n };
}

/** HCM level of service from control delay, signalized intersection. */
export const LOS_SIG = (d: number): string =>
  d <= 10 ? 'A' : d <= 20 ? 'B' : d <= 35 ? 'C' : d <= 55 ? 'D' : d <= 80 ? 'E' : 'F';
/** HCM level of service from control delay, stop-controlled approach. */
export const LOS_STOP = (d: number): string =>
  d <= 10 ? 'A' : d <= 15 ? 'B' : d <= 25 ? 'C' : d <= 35 ? 'D' : d <= 50 ? 'E' : 'F';

export interface WebsterOptions {
  sat?: number;
  satLeft?: number;
  split?: boolean;
  protectedShare?: number;
  lost?: number;
}

export interface WebsterResult {
  Y: number;
  lost: number;
  C0: number | null;
  C: number;
  ratios: Record<string, number>;
  greens: Record<string, number>;
}

/**
 * Webster's method for the unified signal from the documented volumes: critical flow ratios, optimum cycle and green
 * splits. Saturation flows in veh/h per lane (the model discharges about 2.15 s per vehicle).
 */
export function webster(vol: readonly number[], o: WebsterOptions = {}): WebsterResult {
  const s = o.sat || 1650;
  const sl = o.satLeft || 1550;
  const [EL, ET, , WL, WT, , NL, NT, NR, SL, ST, SR, , , , TL, TR] = vol;
  const ph: Record<string, number> = {
    main: Math.max(ET, WT + 0) / s,
    sb: (SL + ST + SR) / s,
    nb: Math.max((NT + NR) / s, NL / sl),
    temple: Math.max(TL / s, TR / s),
    lefts: (Math.max(EL, WL) / sl) * (o.protectedShare == null ? 0.5 : o.protectedShare),
  };
  if (!o.split) {
    ph.sw = Math.max(ph.sb, (NT + NR) / s);
    ph.nl = (NL / sl) * 0.6;
    delete ph.sb;
    delete ph.nb;
  }
  const Y = Object.values(ph).reduce((a, b) => a + b, 0);
  const n = Object.keys(ph).length;
  const L = n * (o.lost || 7.5); // yellow 3.5 + all-red 1.5 + start-up and zone clearance
  const C0 = Y < 0.95 ? (1.5 * L + 5) / (1 - Y) : null;
  const C = C0 ? Math.min(Math.max(C0, 60), 180) : 180;
  const g: Record<string, number> = {};
  for (const k in ph) g[k] = +(((C - L) * ph[k]) / Y).toFixed(1);
  return { Y: +Y.toFixed(3), lost: L, C0: C0 ? +C0.toFixed(0) : null, C: +C.toFixed(0), ratios: ph, greens: g };
}
