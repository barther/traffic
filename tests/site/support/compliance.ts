// What the compliance tests of the geographic suite share: the seeds and lengths of their runs, and one way of
// running a set of cases under the observer (scripts/site/compliance-audit.ts, src/site/compliance.ts).
import { audit, auditPaths, total, type AuditCase, type AuditSummary } from '../../../scripts/site/compliance-audit.ts';
import type { SimulationVersion } from '../../../src/simulation/version.ts';

/** The version under acceptance, and the one it is measured against. */
export const AFTER: SimulationVersion = '3.0.1';
export const BEFORE: SimulationVersion = '3.0.0';

/** Seeds of every sustained run: the engine's default and two others. */
export const SEEDS = [20261212, 71, 72] as const;
/** Simulated minutes of a sustained run, after a 120 s warm-up, and seconds between trains. */
export const MINUTES = 20;
export const TRAINS = 600;

export type Case = Omit<AuditCase, 'version' | 'seed' | 'minutes'> & { minutes?: number };

/** Runs one case on every seed (or the seeds given) and returns the runs and their sum. */
export function runs(version: SimulationVersion, c: Case, seeds: readonly number[] = SEEDS) {
  const list: AuditSummary[] = seeds.map(
    (seed) => audit({ trains: TRAINS, minutes: MINUTES, ...c, version, seed }, auditPaths()).summary,
  );
  return { list, sum: total(list) };
}

/** `2 x xLine: entered on red XS; ...`: the unauthorized crossings of a set of runs, for a failing assertion to show. */
export function unauthorizedOf(list: AuditSummary[]): string[] {
  return list.flatMap((s) =>
    s.unauthorizedRecords.map(
      (r) =>
        `seed ${s.case.seed} t=${r.t.toFixed(2)} #${r.id} ${r.type} ${r.movement} at ${r.line} (${r.path} ${r.x.toFixed(2)}): ${r.reason}; face ${r.face}=${r.displayed}, ${r.permission}, ${r.speed.toFixed(1)} m/s`,
    ),
  );
}

/** The overlaps of conflicting movements of a set of runs, one line each. */
export function overlapsOf(list: AuditSummary[]): string[] {
  return list.flatMap((s) =>
    s.yieldFailures.map(
      (f) =>
        `seed ${s.case.seed} t=${f.t.toFixed(2)} ${f.kind}: #${f.a.id} ${f.a.type} ${f.a.movement} [${f.a.entry}] into #${f.b.id} ${f.b.type} ${f.b.movement} [${f.b.entry}], ${f.depth.toFixed(2)} m for ${f.seconds.toFixed(2)} s`,
    ),
  );
}
