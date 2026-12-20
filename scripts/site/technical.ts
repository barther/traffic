import { pathStudy, peakSummary, tradeoff } from '../../src/campaign/path-study.ts';
import { acceptance, holds, issues, results, sets, sweep, validation as v, read } from './study-data.ts';
import { studyMark, versionBadge } from '../../src/campaign/shell.ts';
import delay from '../../data/reference/gdot-no-build-delay.json' with { type: 'json' };
import trains from '../../data/scenarios/train-observations.json' with { type: 'json' };

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const text = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/gs, '<strong>$1</strong>')
    .replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
const table = (heads: string[], rows: (string | number)[][]) =>
  `<div class="scrolltable"><table><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((x, i) => (i ? `<td>${x}</td>` : `<th scope="row">${x}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
const bad = (s: number | string, fail = true) => (fail ? `<strong class="bad">${s}</strong>` : s);
const dev = versionBadge('3.0.1 dev'),
  published = versionBadge('1.0.0'),
  sim = studyMark('Simulated');
const toc = [
  'Executive summary',
  'Site and geometry',
  'Demand and calibration',
  'Proposed signal',
  'Findings and limitations',
  'Engineering workspace',
  'Data and sources',
];
const urls = [
  '/study',
  '/study/site',
  '/study/demand',
  '/study/proposal',
  '/study/findings',
  '/simulation',
  '/study#data',
];
const nav = (current: number) =>
  `<nav aria-label="Study sections">${toc.map((title, i) => `<a href="${urls[i]}" ${i + 1 === current ? 'aria-current="page"' : ''}><b>§${i + 1}</b> ${title}</a>`).join('')}</nav>`;
const link = (id: string) => `<a href="/study/findings#${id.toLowerCase()}">${id}</a>`;
const versions = ['1.0.0', '2.0.0', '3.0.0', '3.0.1', '3.1.5', '3.1.7', '3.1.8'];
const source = (path: string) =>
  `<a href="https://github.com/barther/traffic/blob/main/${path}">${path.split('/').pop()}</a>`;
const data = `<section id="data"><div class="k">§7 · /data</div><h2>Data, sources and reproducibility</h2>
<p>Each dataset records its simulation version, commit, seeds and configuration. JSON retains the full provenance. CSV contains one row per case, with nested statistics in JSON cells.</p>
${['3.1.8', '3.1.7']
  .map(
    (version, i) => `<h3>${i ? 'Earlier revision' : 'Proposed redesign'} · ${version}</h3>
<p>2023 AM and PM, five seeds per layout · <a download href="/downloads/${version}/path-a.json">JSON</a> · <a download href="/downloads/${version}/path-a.csv">CSV</a></p>
<p>Peak audit · <a download href="/downloads/${version}/peak-audit.csv">Individual runs (CSV)</a> · <a href="https://github.com/barther/traffic/pull/${i ? 39 : 44}">Controller checks</a></p>
<p>Evening train recovery · six T3 calls · <a download href="/downloads/${version}/t3.json">JSON</a> · <a download href="/downloads/${version}/t3.csv">CSV</a></p>`,
  )
  .join('')}
<h3>Earlier signal timing · 3.1.5</h3><p>2023 AM and PM · <a download href="/downloads/3.1.5/path-a.json">JSON</a> · <a download href="/downloads/3.1.5/path-a.csv">CSV</a></p>
<h3>Earlier schematic studies</h3>
${table(
  ['Dataset', '1.0.0 · published', '2.0.0 · corrected'],
  sets.map((set) => [
    set,
    ...versions
      .slice(0, 2)
      .map((version) =>
        ['json', 'csv']
          .map((ext) => `<a download href="/downloads/${version}/${set}.${ext}">${ext.toUpperCase()}</a>`)
          .join(' · '),
      ),
  ]),
)}
<p>${dev} <a download href="/downloads/site-validation-301.json">Site validation JSON</a> · <a download href="/downloads/known-issues.json">Known issues JSON</a></p>
<h3>Reproduce the runs</h3><p>The model advances in seeded 0.05 s steps. Study commands default to 2.0.0. Use the recorded configuration and version for a historical comparison.</p>
<pre>npm ci
npm run study:path-a
node scripts/site/peak-audit.ts 3.1.8 2023AM
node scripts/site/peak-audit.ts 3.1.8 2023PM
node scripts/site/hold-audit.ts 3.1.8 0 6
node scripts/site/temple-clearance.ts --combined

# Earlier schematic studies
npm run study:baseline
npm run study:rail
npm run study:all
node scripts/site/temple-clearance.ts
node scripts/site/recovery-check.ts</pre>
<h3 id="sensitivity">Check sensitivity to different traffic arrivals</h3>
<p>Run both layouts with all ten registered seeds, then check the proposed signal’s first-in-line waits at full precision. The first five seeds are also in the published comparison. To reproduce the <a href="/study/findings#wait-sensitivity">sensitivity results</a>, pair the checkpoint rows by peak and seed. Subtract Stage 4 <code>delayAll</code> from Stage 1 for each pair. The 95% half-width is the sample standard deviation of those differences times 2.26 divided by √10 (2.78 and √5 for five pairs). The <code>leftBy</code> field counts unserved demand by approach.</p>
<pre>npm run study:path-a -- --seeds 10
node scripts/site/peak-audit.ts 3.1.8 2023AM 20261212 71 815 2137 4099 90210 31337 5150 777 123457
node scripts/site/peak-audit.ts 3.1.8 2023PM 20261212 71 815 2137 4099 90210 31337 5150 777 123457</pre>
<p>${studyMark('Public source')} USGS 3DEP lidar and USDA NAIP imagery · ${source('docs/engineering/site-reconstruction.md')}</p>
<p>${studyMark('Agency data')} GDOT P.I. 0013563 · ${source('data/reference/gdot-no-build-delay.json')}</p>
<p>${studyMark('Unverified')} Reported train scenarios · ${source('data/scenarios/train-observations.json')}</p>
<p>${source('docs/engineering/site-validation-301.md')} · ${source('docs/engineering/known-issues.md')} · ${source('docs/findings/2.0.0-discrepancy-report.md')}</p>
<p class="notice"><strong>Petition signatures are not research data.</strong> Names, emails and ZIP codes are separate from this study and excluded from these downloads.</p></section>`;
const labels = [
  'Existing signal, detection working',
  'As proposed, both directions together',
  'Split, southbound then northbound',
  'Together, southbound lefts prohibited',
];
const intro = `<div class="k">Living technical study · draft for independent review</div>
<h1>Temple Street, Sweetwater Road, US 78 and Norfolk Southern crossing 726570V: a unified-signal feasibility study</h1>
<p class="leadtext">A microscopic traffic simulation of the intersection complex in Lithia Springs, Georgia, comparing the existing signals with a proposed unified signal, first on a schematic model and now on a geographic reconstruction of the site.</p>
<dl>${[
  ['Site model', 'Simulation 3.1.8 · frozen'],
  ['Studies', '3.1.8 · Proposed and existing signals · earlier studies archived'],
  ['Ground', 'USGS 3DEP lidar, 26 Jan 2020 · USDA NAIP, 15 Oct 2025'],
  ['Demand', 'GDOT P.I. 0013563 design hours, 2023 to 2053'],
  ['Trains', trains.observations.length + ' reported scenarios, T1 to T8'],
  ['Reproduce', 'npm run study:path-a · seeded, deterministic'],
  ['Download', '<a href="#data">Datasets (JSON, CSV)</a> · <button data-print>Print / PDF</button>'],
]
  .map(([k, s]) => `<div><dt>${k}</dt><dd>${s}</dd></div>`)
  .join('')}</dl>
<p class="notice"><strong>This is a model, not field data.</strong> The site is rebuilt from public remote sensing and has not been checked on the ground. Signal timing and railroad warning times are assumed. Nothing has been validated against observed traffic. Read the <a href="/study/findings#s5-5">known issues</a> before quoting any figure.</p>
<section><h2>§1 Executive summary and version map</h2>
<p>Open the current design or compare it with an earlier model.</p>
<div class="versions">${['Published · schematic', 'Corrected · schematic', 'Site model · development', 'Corrected site · development', 'Earlier timing · frozen', 'Earlier revision · frozen', 'Proposed redesign · frozen'].map((s, i) => `<a href="/?simulation=${versions[i]}"><b>${versions[i]}</b>${s}</a>`).join('')}</div>
<h3>What changes at Temple Street?</h3><p>The proposed redesign keeps every turn legal. It combines a signal on Temple Street, protected left turns and wider turn bays on US 78. The study compares that design with the existing signal under the same requested demand. The geometry and railroad coordination still need field review.</p>
${peakSummary}${tradeoff}<p><a href="/study/findings#s5-1">Read the comparison →</a> · <a href="/demo">Try both layouts →</a></p></section>
<section id="contents"><h2>Seven sections</h2>${nav(0)}</section>
<section><h2>How to read the evidence</h2><div class="marks">${(['Measured', 'Agency data', 'Public source', 'Field observation', 'Derived', 'Assumed', 'Simulated', 'Unverified', 'Unresolved'] as const).map((m, i) => `<div>${studyMark(m)} ${['Read from survey or drawing', 'Supplied by an agency', 'Public imagery or records', 'Observed on site', 'Calculated from inputs', 'Modeling choice', 'Versioned model output', 'Awaiting verification', 'Open question or failed test'][i]}</div>`).join('')}</div></section>${data}`;

function register() {
  return `<p>Search issue titles and full notes. Corrected includes engine and drawing fixes. An issue may also have an open acceptance failure.</p><div class="filters"><input type="search" aria-label="Search issues" placeholder="Search by number or text">${['Open', 'Engineering failure', 'Unverified input', 'Corrected', 'All ' + issues.length].map((s, i) => `<button data-filter="${i === 4 ? '' : s}" aria-pressed="${i === 4}">${s}</button>`).join('')}<output aria-live="polite"></output></div>
 ${issues.map(({ id, title, body, labels }) => `<details id="${id.toLowerCase()}" data-labels="${labels.join('|')}"><summary><b>${id}</b> ${esc(title)} <small>${labels.join(' · ')}</small></summary><p>${link(id)} · <button data-copy>Copy link</button></p><div class="notes">${text(body).replace(/\n([^\n])/g, ' $1')}</div></details>`).join('')}`;
}
type Section = [string, string];
function recoveryTable() {
  const times = holds.flatMap((r) => (r.studyRecovery === null ? [] : [r.studyRecovery])).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  return `<div id="train-recovery"><p>In the evening simulation, demand returned to within two vehicles of its pre-train count in <strong>${times.length} of ${holds.length} runs</strong> by 30 minutes from the start. ${times.length ? `After release, the median recovery time among those runs was <strong>${median.toFixed(1)} s</strong>. The longest was ${times.at(-1)} s.` : ''}</p>
  ${table(
    ['Seed', 'Vehicles at call', 'At release', 'Recovery after release (s)'],
    holds.map((r) => [r.seed, r.base, r.atRelease, r.studyRecovery ?? 'Still waiting']),
  )}
  <p>The model calls train T3 at five minutes. Counts include moving vehicles, stopped vehicles and arrivals waiting outside the model. The controller audit checks the count at release and every five seconds on the simulation clock. <a href="/data#data">Download the six runs →</a></p></div>`;
}
const findings = (): Section[] => [
  [
    'Existing signal and proposed redesign under 2023 demand',
    `${pathStudy}<p><a href="/data#data">Download results and reproduce this study →</a></p><h3>Archived schematic comparisons</h3><p>Average delay over the entire trip, with the reported confidence interval. Unserved vehicles remain in the results. Stop counts cover all five hours. The earlier restricted alternative removed southbound left turns without rerouting them. The proposed redesign keeps those turns.</p>${results
      .map(
        (rows, i) =>
          `<h3>Table 5-1${i ? 'b' : 'a'} · ${versions[i]} · ${i ? 'Corrected' : 'Published'} ${sim}</h3>${table(
            [
              'Hour',
              'Arrangement',
              'Avg delay (s)',
              'Unserved, 1 h',
              'Longest lead wait (s)',
              'Zone stops',
              'Track stops',
            ],
            rows.map((r, j) => [
              r.profile,
              labels[j % 4],
              bad(Math.round(r.delayAll.mean) + ' ± ' + Math.round(r.delayAll.ci), r.delayAll.mean > 55),
              Math.round(r.left.mean),
              bad(r.lead, r.lead > 90),
              r.stage === 3 ? 'n/a' : bad(r.zoneStops, r.zoneStops > 0),
              bad(r.trackStops, r.trackStops > 0),
            ]),
          )}`,
      )
      .join(
        '',
      )}<p>Five seeded one-hour runs per row. Red marks delays above 55 s, lead waits above 90 s and any stops. Zone stops are counted only under the unified signal (${link('KI-26')}).</p>`,
  ],
  [
    'WB-67 swept-path audit',
    `${versionBadge('3.1.8')} ${sim}<p>The proposed redesign assumes relocation of the northeast utility pole. The available clearance depends on that move. Temple Street right turn, sampled every 0.05 s. Green traces the tractor and blue the trailer. The red point marks the utility pole, with a 0.5 m uncertainty ring. Both plans use the same scale.</p><div class="pair">${sweep()}</div><h3>Table 5-2 · Archived 3.0.1 minimum signed gap, metres</h3>${table(
      ['Vehicle body', 'Stage 1', 'Stage 4'],
      v.clearance.map(([a, b, c]) => [a, b, bad(c, c.startsWith('−'))]),
    )}<p class="notice">${studyMark('Unverified')} The 3.0.1 comparison above uses the former pole position. The pole was digitized from a shadow in the 2025 aerial photo. Negative clearance places the pole point inside the modeled vehicle. Survey the pole before designing this lane.</p>`,
  ],
  [
    'Full-demand train recovery',
    `${versionBadge('3.1.8')} ${sim}${recoveryTable()}
<h3>Earlier test of US 78 turn lanes</h3><p>The <a href="https://github.com/barther/traffic/pull/36">earlier paired test</a> used different timing and more seeds. The proposed redesign with US 78 turn-bay storage (3.1.5) recovered in 12 of 12 evening runs. The Sweetwater/Temple-only alternative with the existing US 78 footprint (3.1.4) recovered in 3 of 12. The historical queue test below uses a different measure.</p>
<h3>Archived recovery test</h3>${dev} ${sim}<p>Stage 1 · 2023 PM · seed 20261212 · 300 s warm-up · 3,600 s measurement. Standstill uses the site suite’s half-metre criterion.</p><h3>Table 5-3 · Paired recovery runs</h3>${table(
      ['Case', 'Cycles', 'Longest standstill (s)', 'Unserved', 'Drain after demand ends (s)'],
      v.recovery.map(([a, b, c, d, e]) => [a, b, bad(c, c.includes(',')), d, bad(e, e.startsWith('Still'))]),
    )}
 <p><b>Recovery was censored at ${v.censored} s after clearance.</b> The queue never returned to its size at the call during measurement. The separate drain starts after arrivals stop.</p><p>Across ${v.audits} footprint audits there were no overlaps or halts. Car #846 stood for ${bad(v.car846 + ' s')} behind a queue waiting on a permissive left, exceeding the 600 s criterion.</p>`,
  ],
  [
    'Site acceptance tests',
    `${dev} <p>The earlier 3.0.1 Stage 4 layout was tested in three 22-minute runs. A clear track alone does not establish a clear zone. These engineering criteria are separate from software regression tests.</p>${table(
      ['Issue', 'Result', 'Evidence'],
      acceptance.map(([id, pass, s]) => [link(id), pass ? 'Pass' : bad('Fail'), s]),
    )}`,
  ],
  ['Known issues', register()],
];

const siteFile = 'docs/engineering/site-reconstruction.md';
const proposalFile = 'docs/findings/2026-12-unified-signal-feasibility-findings.md';
const changes = 'docs/findings/2.0.0-discrepancy-report.md';
function section(file: string, heading: string) {
  const body = read(file)
    .split('# ' + heading + '\n')[1]
    ?.split('\n#')[0]
    .trim();
  if (!body) throw Error('Missing ' + heading);
  return body.split('\n\n');
}
const para = (file: string, h: string, count = 1) =>
  section(file, h)
    .slice(0, count)
    .map((p) => `<p>${text(p)}</p>`)
    .join('');
const cells = (s: string) =>
  s
    .split('\n')
    .slice(2)
    .map((row) =>
      row
        .split('|')
        .slice(1, -1)
        .map((s) => text(s.trim())),
    );
const chapters: Record<string, () => Section[]> = {
  site: () => [
    ['A common survey frame', studyMark('Public source') + para(siteFile, 'One frame')],
    [
      'The posted 33 feet',
      studyMark('Measured') +
        para(siteFile, 'The sign') +
        table(['Reading along Sweetwater', 'Distance'], cells(section(siteFile, 'The sign')[1])),
    ],
    ['Movement paths', para(siteFile, 'Movement paths') + source(siteFile)],
  ],
  demand: () => [
    [
      'GDOT no-build delays',
      `${studyMark('Agency data')} <p>Concept report, page 57. Seconds per vehicle and level of service. These agency estimates have not been independently checked against the original PDF.</p>${table(
        ['Hour', 'East', 'West', 'North', 'South', 'Intersection', 'Temple'],
        Object.entries(delay.gdot.hours).map(([h, d]) => [
          h,
          ...[d.EB, d.WB, d.NB, d.SB, d.delayInt, d.Temple].map((p) => p.join(' ')),
        ]),
      )}`,
    ],
    [
      'Calibration limits',
      `${published} ${sim}<p>Compare the schematic model’s reported intersection delay with the GDOT estimates above. Neither series measures traffic observed in the field. ${link('KI-09')}</p>${table(
        ['Hour', 'Model intersection delay (s)', 'Temple (s)'],
        Object.entries(delay.modelAsReported.hours).map(([h, d]) => [h, d.delayInt, d.Temple]),
      )}${source('data/reference/gdot-no-build-delay.json')}`,
    ],
    [
      'Train scenarios',
      `${studyMark('Unverified')}<p>The model uses eight reported examples for crossing 726570V. Each scenario keeps the supplied direction, speed, car count and length together. The project has no measurement method or timestamps for these examples and has not checked them against railroad records. They cannot establish train frequency or a typical wait. The simulation sets arrival times separately.</p>`,
    ],
  ],
  proposal: () => [
    [
      'Proposed redesign · all turns retained',
      versionBadge('3.1.8') +
        ' ' +
        sim +
        `<p>Stage 4 puts the southbound stop line north of Temple Street. A separate left-turn lane carries across the crossing. Two independently clearing protected left arrows give way to the opposing through movements. Temple’s left and right stop bars move back 11 m and 6 m respectively.</p>
<p>Extended US 78 turn lanes include 150 m for eastbound lefts, 110 m for westbound lefts and 95 m for westbound rights, tapers included. Opposing lanes shift by up to 3.6 m. The truck apron, two mast arms, relocated equipment and land availability are assumptions.</p>
<p>The proposed controller can release westbound US 78 traffic in the evening and eastbound traffic in the morning once the opposing left arrow ends and the intersection clears. Through traffic and right turns need independent signal control. An engineer would need to verify the equipment, detection and clearance times. See ${link('KI-91')} through ${link('KI-94')}.</p>
<p>In 3.1.8, a through truck can pass the rear of a semi entering the eastbound turn bay once the lanes separate (${link('KI-95')}). Northbound right turns on red yield to protected left turns (${link('KI-96')}). The controller reserves time for clearance and for drivers who must start one after another beside a large vehicle (${link('KI-97')}).</p>
<p>The evening plan assumes a queue detector covering the 35 m immediately upstream of the northbound left-turn bay. If the stop bar is occupied and a vehicle has stopped in that stretch for at least 3 s, the controller requests a phase change after the US 78 minimum green. The detector location and timing need field testing (${link('KI-98')}).</p>
<p>During a train hold both turns toward the crossing stay locked. The evening controller can stop both through directions for one protected westbound left interval. After release it can extend service while queues clear. See ${link('KI-87')}, ${link('KI-88')}, ${link('KI-89')} and ${link('KI-90')}.</p><a href="/simulation?stage=4&amp;profile=2023PM">Open the evening design →</a>`,
    ],
    ['Earlier schematic proposal', published + ' ' + sim + para(proposalFile, 'Finding', 2) + source(proposalFile)],
    ['What changed on 2.0.0', para(changes, 'Do the published conclusions change?') + source(changes)],
    [
      'What remains open',
      `<p>Verify the westbound turn bay, account for displaced traffic and test stalled vehicles before selecting a plan. ${link('KI-07')} · ${link('KI-05')} · ${link('KI-43')}</p><a href="/study/findings">Review every failure →</a>`,
    ],
  ],
  findings,
};
export const routes = ['study', 'site', 'demand', 'proposal', 'findings', 'simulation', 'data'];
export function technical(route: string) {
  const n = routes.indexOf(route) + 1;
  const toolbar = `<div class="docbar"><a href="/study#contents">Contents</a><a href="/study/findings#s5-5">Search issues</a><span>Site model 3.1.8 · Proposed redesign</span><button data-copy>Copy link</button><button data-print>Print</button></div>`;
  if (n === 1 || n === 7) return `<main class="doc overview">${toolbar}${n === 1 ? intro : data}</main>`;
  const sections = chapters[route]();
  return `<main class="doc">${toolbar}<div class="folio"><aside><div class="k">Technical study</div>${nav(n)}</aside><article><div class="k">§${n} of 7 · Lithia Springs, Georgia</div><h1>${n === 5 ? 'Findings, swept-path audits and limitations' : toc[n - 1]}</h1>
 ${n === 5 ? '<p>Results include unfavorable findings. Each table identifies the model that produced it. Red weight indicates a failed criterion or adverse result.</p>' : ''}
 ${sections.map(([title, body], i) => `<section id="s${n}-${i + 1}"><h2>${n}.${i + 1} ${title}</h2>${body}</section>`).join('')}<a class="action" href="${urls[n]}">§${n + 1} ${toc[n]} →</a></article>
 <aside><div class="k">On this page</div><nav>${sections.map(([title], i) => `<a href="#s${n}-${i + 1}">${n}.${i + 1} ${title}</a>`).join('')}</nav><a href="/study#data">Data and sources</a></aside></div></main>`;
}

export function workspaceShell() {
  return (
    '<main class="campaign workspace" data-page="simulation"><aside id="criteria"><p>Historical results below apply to the 3.0.1 layout. <a href="/study/findings">View 3.1.8 results</a>.</p>' +
    acceptance
      .map(
        ([id, pass, label]) =>
          `<p><b class="${pass ? 'pass' : 'bad'}">${pass ? 'Pass' : 'Fail'}</b> ${label} <a href="/study/findings#${id.toLowerCase()}">${id}</a></p>`,
      )
      .join('') +
    `<p><a href="/study/findings#s5-2"><b class="bad">Fail</b> Archived 3.0.1 WB-67 · Stage 4 · ${v.clearance.at(-1)![2]} m</a></p><p><b class="pass">Pass</b> No footprint overlaps in ${v.audits} audits.</p></aside></main>`
  );
}
