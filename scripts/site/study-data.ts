import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { behaviorOf, CORRECTIONS, PAGE_SIMULATION_VERSION, type CorrectionId } from '../../src/simulation/version.ts';
import baseline from '../../study/results/published/baseline.json' with { type: 'json' };
import corrected from '../../study/results/corrected/2.0.0/baseline.json' with { type: 'json' };

export const read = (path: string) => readFileSync(path, 'utf8');
const doc = (name: string) => read('docs/engineering/' + name + '.md');
const report = doc('site-validation-301');
function rows(section: string) {
  const lines = report
    .split('## ' + section)[1]
    .split('\n## ')[0]
    .split('\n')
    .filter((l) => l.startsWith('|'));
  return lines.slice(2).map((line) =>
    line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
}
function number(pattern: RegExp) {
  const match = report.match(pattern);
  if (!match) throw Error('Check site-validation-301.md against ' + pattern);
  return Number(match[1].replaceAll(',', ''));
}
export const validation = {
  version: '3.0.1 dev',
  source: 'docs/engineering/site-validation-301.md',
  clearance: rows('Temple Street right turn'),
  recovery: rows('Full-demand train recovery'),
  audits: number(/The (\d+) footprint/),
  car846: number(/Car #846 stood for ([\d,.]+)/),
  zone: number(/runs, (\d+) vehicles stood/),
  zoneSeconds: number(/with ([\d.]+) vehicle-seconds stopped/),
  censored: number(/censored at ([\d,.]+) s/),
  track: report.includes('No vehicle stood on the track for two seconds') ? 0 : null,
  diversions: report.includes('All six combinations') ? 6 : null,
  stall: report.includes('produced two qualifying track stops') ? 2 : null,
  clean: report.includes('No overlaps or halts occurred'),
};
if (
  !validation.clean ||
  validation.track === null ||
  !validation.stall ||
  !validation.diversions ||
  validation.recovery.length !== 3
)
  throw Error('Review changed site acceptance results');
export const acceptance = [
  [
    'KI-21',
    false,
    `${validation.zone} vehicles stopped in the clearance zone for at least one second (${validation.zoneSeconds} vehicle-seconds).`,
  ],
  ['KI-21', true, `${validation.track} vehicles stopped on the track for two seconds in those same runs.`],
  [
    'KI-41',
    false,
    `A lone semitrailer diverted instead of completing the requested Temple left in all ${validation.diversions} cases at stages 1 and 3.`,
  ],
  [
    'KI-43',
    false,
    `A 90 s stall south of the track produced ${validation.stall} qualifying track stops across AM and PM. Neither stall scenario recorded a train meeting a vehicle.`,
  ],
] as const;
const register = doc('known-issues').replaceAll('Path A', 'proposed redesign');
const categories = new Map(
  register
    .split('\n')
    .filter((row) => row.startsWith('| KI-'))
    .map((row) => {
      const [, id, , category] = row.split('|');
      return [id.trim(), category.trim()];
    }),
);
// The pages show the results of one version. An issue that only a later version corrects is still open in them.
const shown = behaviorOf(PAGE_SIMULATION_VERSION);
export const issues = register
  .split('\n## Change log')[0]
  .split(/^## KI-/m)
  .slice(1)
  .map((section) => {
    const [heading, ...body] = section.trim().split('\n');
    const id = 'KI-' + heading.split(':')[0];
    const category = categories.get(id);
    if (!category) throw Error('Missing issue classification ' + id);
    const labels = [category];
    const fixed = id in CORRECTIONS || body.join(' ').includes('**Corrected in');
    const later = id in CORRECTIONS && !shown.has(id as CorrectionId);
    if (fixed) labels.push('Corrected');
    if (!fixed || later || acceptance.some(([ki, pass]) => ki === id && !pass)) labels.push('Open');
    return { id, title: heading.slice(heading.indexOf(':') + 1).trim(), labels, body: body.join('\n').trim() };
  });
if (issues.some(({ id }, i) => id !== 'KI-' + String(i + 1).padStart(2, '0')) || issues.length < 81)
  throw Error('Incomplete issue register');
// Stage 3 is the working detection case. Key the comparison by arrangement,
// independent of dataset order. Stage 1 has no upstream detection.
export const results = [baseline, corrected].map(({ rows }) =>
  ['2023AM', '2023PM'].flatMap((profile) =>
    [null, 'C', 'S', 'P'].map((variant) => {
      const matches = rows.filter(
        (r) => r.profile === profile && r.stage === (variant ? 4 : 3) && r.variant === variant,
      );
      if (matches.length !== 1 || matches[0].reps !== 5 || matches[0].dur !== 3600)
        throw Error('Review baseline for ' + profile + ' ' + variant);
      return matches[0];
    }),
  ),
);
export const sets = ['baseline', 'capacity', 'followup', 'geometry', 'rail', 'webster'];
// Supplemental controller audit. Keep the raw hold-audit output separate
// from the study runner's aggregated, manifest-backed design-hour rows.
interface HoldRow {
  version: string;
  seed: number;
  base: number;
  atRelease: number;
  studyRecovery: number | null;
}
function readHolds(version: string): HoldRow[] {
  const rows: HoldRow[] = read(`study/results/corrected/${version}/t3.jsonl`)
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  if (rows.length !== 6 || rows.some((r, i) => r.version !== version || r.seed !== 20261212 + i))
    throw Error(`Expected the six ${version} T3 study seeds in order`);
  return rows;
}

export const holds = readHolds('3.1.8');

export function downloads() {
  const files = new Map<string, string>();
  for (const [version, folder] of [
    ['1.0.0', 'published'],
    ['2.0.0', 'corrected/2.0.0'],
    ['3.1.5', 'corrected/3.1.5'],
    ['3.1.7', 'corrected/3.1.7'],
    ['3.1.8', 'corrected/3.1.8'],
  ]) {
    const audited = version === '3.1.7' || version === '3.1.8';
    if (audited) files.set(`downloads/${version}/peak-audit.csv`, read(`study/results/${folder}/peak-audit.csv`));
    for (const name of audited ? ['path-a', 't3'] : version === '3.1.5' ? ['path-a'] : sets) {
      const json =
        name === 't3'
          ? JSON.stringify(
              {
                id: 't3',
                title: 'Proposed redesign, 2023 PM train recovery',
                provenance: {
                  simulationVersion: version,
                  gitCommit: JSON.parse(read(`study/results/${folder}/path-a.json`)).provenance.gitCommit,
                  command: `node scripts/site/hold-audit.ts ${version} 0 6`,
                  stage: 4,
                  profile: '2023PM',
                  train: 'T3',
                  callSeconds: 300,
                  endSeconds: 1800,
                  measure:
                    'Seconds from release to the first check with active and pending demand at most two above the count at the call. Check at release and every five seconds on the simulation clock. Null means no recovery by the end.',
                },
                rows: readHolds(version),
              },
              null,
              2,
            )
          : read(`study/results/${folder}/${name}.json`);
      const path = `downloads/${version}/${name}`;
      files.set(path + '.json', json);
      const rows: Record<string, unknown>[] = JSON.parse(json).rows;
      const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
      const csv = (value: unknown) =>
        '"' + (typeof value === 'string' ? value : (JSON.stringify(value) ?? '')).replaceAll('"', '""') + '"';
      files.set(path + '.csv', [keys.join(','), ...rows.map((r) => keys.map((k) => csv(r[k])).join(','))].join('\r\n'));
    }
  }
  files.set('downloads/site-validation-301.json', JSON.stringify(validation, null, 2));
  files.set('downloads/known-issues.json', JSON.stringify(issues, null, 2));
  return files;
}

interface Trace {
  stage: number;
  px: number;
  py: number;
  footprints: number[][][];
  gaps: number[];
}
export function sweep() {
  const traces: Trace[] = execFileSync(
    process.execPath,
    ['scripts/site/temple-clearance.ts', '--trace', '--combined'],
    {
      encoding: 'utf8',
    },
  )
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  return traces
    .map(({ stage, px, py, footprints, gaps }) => {
      const clearance = gaps[1].toFixed(2);
      const rect = ([x, y, a, l, w]: number[]) =>
        `<rect transform="translate(${(x - px).toFixed(3)} ${(py - y).toFixed(3)}) rotate(${((-a * 180) / Math.PI).toFixed(2)})" x="${-l / 2}" y="${-w / 2}" width="${l}" height="${w}"/>`;
      return `<figure><figcaption>Stage ${stage} · ${stage === 1 ? 'Existing' : 'Proposed · relocated pole'}</figcaption><svg viewBox="-14 -17 36 27" role="img" aria-label="Stage ${stage} swept path at the Temple corner pole">
 <defs><pattern id="grid${stage}" patternUnits="userSpaceOnUse" width="2" height="2"><path d="M2 0H0V2" stroke="#cecac1" stroke-width=".06" fill="none"/></pattern></defs><rect x="-14" y="-17" width="36" height="27" fill="url(#grid${stage})"/>
 ${[0, 1].map((k) => `<g fill="${k ? '#3f5f7a' : '#1d4b3a'}" opacity=".65">${footprints.map((frame) => rect(frame[k])).join('')}</g>`).join('')}
 <circle r=".5" stroke="#a8261c" stroke-width=".13" fill="#fff"/><circle r=".23" fill="#a8261c"/><path d="M0 0L5 -6H12" stroke="#a8261c" stroke-width=".12" fill="none"/><text x="5" y="-6.5" fill="#a8261c" font-size="1.6">Pole</text><path d="M14 7h5" stroke="#222" stroke-width=".25"/><text x="14" y="6" font-size="1.4">5 m</text><text x="17" y="-13" font-size="1.6">N ↑</text></svg><b class="${gaps[1] < 0 ? 'bad' : ''}">${clearance} m</b> minimum trailer clearance</figure>`;
    })
    .join('');
}
