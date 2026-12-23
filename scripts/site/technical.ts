import { PAGE_SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { corrected, pathStudy, peakSummary, tradeoff } from '../../src/campaign/path-study.ts';
import { acceptance, holds, issues, results, sets, sweep, validation as v, read } from './study-data.ts';
import { workspaceNav, studyMark, versionBadge } from '../../src/campaign/shell.ts';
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
const link = (id: string) => `<a href="/study/findings#${id.toLowerCase()}">${id}</a>`;
const versions = ['1.0.0', '2.0.0', '3.0.0', '3.0.1', '3.1.5', '3.1.7', '3.1.8'];
const source = (path: string) =>
  `<a href="https://github.com/barther/traffic/blob/main/${path}">${path.split('/').pop()}</a>`;
const releaseDownloads = (version: '3.1.8' | '3.1.7') => `
<p>2023 AM and PM, five seeds per layout · <a download href="/downloads/${version}/path-a.json">JSON</a> · <a download href="/downloads/${version}/path-a.csv">CSV</a></p>
<p>Peak audit · <a download href="/downloads/${version}/peak-audit.csv">Individual runs (CSV)</a> · <a href="https://github.com/barther/traffic/pull/${version === '3.1.8' ? 44 : 39}">Controller checks</a></p>
<p>Evening train recovery · six T3 calls · <a download href="/downloads/${version}/t3.json">JSON</a> · <a download href="/downloads/${version}/t3.csv">CSV</a></p>`;
const data = `<section id="data"><h1>Data and reproduction</h1>
<p>JSON includes the simulation version and source commit. CSV contains one row per case, with nested statistics in JSON cells.</p>
<h3>Proposed redesign · 3.1.8</h3>${releaseDownloads('3.1.8')}
<p class="notice"><strong>Before you use the rows for the existing signal.</strong> A truck got stuck in two of the five morning runs, and the comparison overstates the time saved. <a href="/study/findings#time-saved">What we found →</a></p>
<p><a download href="/downloads/known-issues.json">Known issues (JSON)</a> · <a href="/study/findings#s5-5">Read the register</a></p>
<h3>Reproduce the runs</h3><p>The model advances in seeded 0.05 s steps. The design-hour command selects 3.1.8 explicitly. The general study runner defaults to 2.0.0.</p>
<pre>npm ci
npm run study:path-a
node scripts/site/peak-audit.ts 3.1.8 2023AM
node scripts/site/peak-audit.ts 3.1.8 2023PM
node scripts/site/hold-audit.ts 3.1.8 0 6
node scripts/site/temple-clearance.ts --combined</pre>
<h3 id="sensitivity">Check sensitivity to different traffic arrivals</h3>
<p>Run both layouts with all ten registered seeds, then check the proposed signal’s first-in-line waits at full precision. The first five seeds are also in the published comparison. To reproduce the <a href="/study/findings#wait-sensitivity">sensitivity results</a>, pair the checkpoint rows by peak and seed. Subtract Stage 4 <code>delayAll</code> from Stage 1 for each pair. The 95% half-width is the sample standard deviation of those differences times 2.26 divided by √10 (2.78 and √5 for five pairs). The <code>leftBy</code> field counts unserved demand by approach. Seeds 1001 to 1005 give the ten further hours. The last two commands print the longest time any vehicle stood still at the existing signal. Ten minutes or more counts as stuck.</p>
<pre>npm run study:path-a -- --seeds 10
node scripts/site/peak-audit.ts 3.1.8 2023AM 20261212 71 815 2137 4099 90210 31337 5150 777 123457
node scripts/site/peak-audit.ts 3.1.8 2023PM 20261212 71 815 2137 4099 90210 31337 5150 777 123457
node scripts/site/peak-audit.ts 3.1.8 2023AM 1001 1002 1003 1004 1005
node scripts/site/peak-audit.ts 3.1.8 2023PM 1001 1002 1003 1004 1005
node scripts/site/standstill.ts 3.1.8 1 2023AM 20261212 71 815 2137 4099 90210 31337 5150 777 123457
node scripts/site/standstill.ts 3.1.8 1 2023PM 20261212 71 815 2137 4099 90210 31337 5150 777 123457</pre>
<details class="archive"><summary>Earlier archived datasets (3.1.7, 3.1.5, 2.0.0 and 1.0.0)</summary>
<h3>Earlier revision · 3.1.7</h3>${releaseDownloads('3.1.7')}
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
<p>${dev} <a download href="/downloads/site-validation-301.json">Site validation JSON</a></p>
<pre># Earlier schematic studies
npm run study:baseline
npm run study:rail
npm run study:all
node scripts/site/temple-clearance.ts
node scripts/site/recovery-check.ts</pre></details>
<h2>Historical simulator builds</h2>
<p>These links open the standalone simulator. The 1.0.0 and 2.0.0 builds include the legacy schematic scorecard. For the current design, use the <a href="/simulation">engineering workspace</a>.</p>
<div class="versions">${['Published · schematic', 'Corrected · schematic', 'Site model · development', 'Corrected site · development', 'Earlier timing · frozen', 'Earlier revision · frozen', 'Proposed redesign · frozen'].map((s, i) => `<a href="/?simulation=${versions[i]}"><b>${versions[i]}</b>${s}</a>`).join('')}</div>
<h2>Sources</h2>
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
const actions = [
  [
    '/simulation',
    'Engineering workspace',
    'Run 3.1.8, change stages, send a train or WB-67, and test detector faults.',
  ],
  ['/demo', 'Side-by-side comparison', 'Compare today’s signal and the redesign under the same seeded demand.'],
  [
    '/study/findings',
    'Findings &amp; issue register',
    'Check design hours, ten-seed sensitivity, truck turns and T3 recovery.',
  ],
  ['/data', 'Datasets &amp; reproduction', 'Get the 3.1.8 files, audit commands and historical simulator builds.'],
];
const intro = `<div class="k">Lithia Springs, Georgia · Crossing 726570V</div>
<h1>Engineering brief</h1>
<p class="leadtext">Can one controller serve Temple Street, Sweetwater Road and US 78 while keeping the Norfolk Southern crossing clear?</p>
<div class="workflows">${actions.map(([href, title, description]) => `<a href="${href}"><strong>${title}</strong><span>${description}</span></a>`).join('')}</div>
<p class="notice"><strong>Simulation 3.1.8 · frozen.</strong> The results are model estimates, not field data. Signal timings and railroad warning times are assumed. The design needs an independent survey and observed traffic counts.</p>`;

const summary = `<p>The redesign gives Temple Street its own signal phase, protects left turns and widens turn bays on US 78. Every turn stays legal. The comparison uses the same requested demand for both layouts, with five simulated hours per peak and no train.</p>
<p class="notice"><strong>Simulation 3.1.8 overstates the time saved.</strong> In two of the five mornings a truck got stuck at the existing signal in a way real traffic would not. The model also holds a driver turning left from Sweetwater behind the stop line until a gap opens. Drivers often pull into the intersection and finish the turn as the light changes. ${corrected} <a href="/study/findings#time-saved">What we found →</a></p>
${peakSummary}${tradeoff}
<p>In the <a href="/study/findings#wait-sensitivity">ten-seed check</a>, morning mean delay exceeded the 55-second target and the confidence interval for time saved included zero. Eastbound delay increased in both peaks.</p>
<dl><div><dt>Ground</dt><dd>USGS 3DEP lidar · 26 Jan 2020<br>USDA NAIP imagery · 15 Oct 2025</dd></div>
<div><dt>Demand</dt><dd>GDOT P.I. 0013563 · 2023 design hours</dd></div>
<div><dt>Rail</dt><dd>${trains.observations.length} reported train scenarios · T1–T8</dd></div>
<div><dt>Download</dt><dd><a href="/data">Datasets (JSON, CSV)</a></dd></div></dl>
<h3>How to read the evidence</h3><div class="marks">${(['Measured', 'Agency data', 'Public source', 'Field observation', 'Derived', 'Assumed', 'Simulated', 'Unverified', 'Unresolved'] as const).map((m, i) => `<div>${studyMark(m)} ${['Read from survey or drawing', 'Supplied by an agency', 'Public imagery or records', 'Observed on site', 'Calculated from inputs', 'Modeling choice', 'Versioned model output', 'Awaiting verification', 'Open question or failed test'][i]}</div>`).join('')}</div>`;

function register() {
  return `<p>Search issue titles and full notes. Corrected includes engine and drawing fixes. A corrected issue stays open while an acceptance check fails, or while only a version after ${PAGE_SIMULATION_VERSION} corrects it.</p><div class="filters"><input type="search" aria-label="Search issues" placeholder="Search by number or text">${['Open', 'Engineering failure', 'Unverified input', 'Corrected', 'All ' + issues.length].map((s, i) => `<button data-filter="${i === 4 ? '' : s}" aria-pressed="${i === 0}">${s}</button>`).join('')}<output aria-live="polite"></output></div>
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
  <p>The model calls train T3 at five minutes. Counts include moving vehicles, stopped vehicles and arrivals waiting outside the model. The controller audit checks the count at release and every five seconds on the simulation clock. <a href="/data">Download the six runs →</a></p></div>`;
}
const findings = (): Section[] => [
  [
    '2023 design hours and ten-seed sensitivity',
    `${pathStudy}<p>In the register below, the stuck vehicles are ${link('KI-99')}, ${link('KI-102')} and ${link('KI-104')}. The left turn is ${link('KI-101')}.</p><p><a href="/data">Download results and reproduce this study →</a></p><details class="archive"><summary>Archived schematic comparisons (1.0.0 and 2.0.0)</summary><p>Average delay over the entire trip, with the reported confidence interval. Unserved vehicles remain in the results. Stop counts cover all five hours. The earlier restricted alternative removed southbound left turns without rerouting them. The proposed redesign keeps those turns.</p>${results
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
      )}<p>Five seeded one-hour runs per row. Red marks delays above 55 s, lead waits above 90 s and any stops. Zone stops are counted only under the unified signal (${link('KI-26')}).</p></details>`,
  ],
  [
    'WB-67 swept-path audit',
    `${versionBadge('3.1.8')} ${sim}<p>The proposed redesign assumes relocation of the northeast utility pole. The available clearance depends on that move. Temple Street right turn, sampled every 0.05 s. Green traces the tractor and blue the trailer. The red point marks the utility pole, with a 0.5 m uncertainty ring. Both plans use the same scale.</p><div class="pair">${sweep()}</div><p class="notice">${studyMark('Unverified')} Survey the pole and confirm a relocation site before designing the lane. The existing pole position was estimated from a shadow in the 2025 aerial photo.</p>
<details class="archive"><summary>Table 5-2 · Archived 3.0.1 minimum signed gap (former pole position)</summary>
<p>Distances in metres. A negative gap places the pole point inside the modeled vehicle.</p>${table(
      ['Vehicle body', 'Stage 1', 'Stage 4'],
      v.clearance.map(([a, b, c]) => [a, b, bad(c, c.startsWith('−'))]),
    )}</details>`,
  ],
  [
    'Full-demand train recovery',
    `${versionBadge('3.1.8')} ${sim}${recoveryTable()}
<details class="archive"><summary>Earlier turn-bay tests and 3.0.1 train recovery</summary><p>The <a href="https://github.com/barther/traffic/pull/36">earlier paired test</a> used different timing and more seeds. The proposed redesign with US 78 turn-bay storage (3.1.5) recovered in 12 of 12 evening runs. The Sweetwater/Temple-only alternative with the existing US 78 footprint (3.1.4) recovered in 3 of 12. The historical queue test below uses a different measure.</p>
<h3>Archived recovery test</h3>${dev} ${sim}<p>Stage 1 · 2023 PM · seed 20261212 · 300 s warm-up · 3,600 s measurement. Standstill uses the site suite’s half-metre criterion.</p><h3>Table 5-3 · Archived 3.0.1 Stage 1 recovery test</h3>${table(
      ['Case', 'Cycles', 'Longest standstill (s)', 'Unserved', 'Drain after demand ends (s)'],
      v.recovery.map(([a, b, c, d, e]) => [a, b, bad(c, c.includes(',')), d, bad(e, e.startsWith('Still'))]),
    )}
 <p><b>Recovery was censored at ${v.censored} s after clearance.</b> The queue never returned to its size at the call during measurement. The separate drain starts after arrivals stop.</p><p>Across ${v.audits} footprint audits there were no overlaps or halts. Car #846 stood for ${bad(v.car846 + ' s')} behind a queue waiting on a permissive left, exceeding the 600 s criterion.</p></details>`,
  ],
  [
    'Archived 3.0.1 acceptance baseline (earlier 2-lane Stage 4)',
    `<p>Version 3.0.1 tested unified signaling without the three-lane Sweetwater, Temple and US 78 changes, and its failed clear-zone and WB-67 checks prompted the 3.1.x redesign.</p>
<details class="archive"><summary>3.0.1 site acceptance tests</summary>${dev} <p>The earlier 3.0.1 Stage 4 layout was tested in three 22-minute runs. A clear track alone does not establish a clear zone. These engineering criteria are separate from software regression tests.</p>${table(
      ['Issue', 'Result', 'Evidence'],
      acceptance.map(([id, pass, s]) => [link(id), pass ? 'Pass' : bad('Fail'), s]),
    )}</details>`,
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
const chapters = {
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
      `<p>Field counts and the actual controller timings are needed to calibrate the model (${link('KI-09')}).</p>
<details class="archive"><summary>Archived 1.0.0 schematic delay comparison</summary>${published} ${sim}<p>Compare the schematic model’s reported intersection delay with the GDOT estimates above. Neither series measures traffic observed in the field. ${link('KI-09')}</p>${table(
        ['Hour', 'Model intersection delay (s)', 'Temple (s)'],
        Object.entries(delay.modelAsReported.hours).map(([h, d]) => [h, d.delayInt, d.Temple]),
      )}${source('data/reference/gdot-no-build-delay.json')}</details>`,
    ],
    [
      'Train scenarios',
      `${studyMark('Unverified')}<p>The model uses eight reported scenarios (T1–T8) for crossing 726570V. Each scenario keeps the supplied direction, speed, car count and length together. The project has no measurement method or timestamps for these examples and has not checked them against railroad records. They cannot establish train frequency or a typical wait. The simulation sets arrival times separately.</p>${table(
        ['Train', 'Direction', 'Speed (mph)', 'Reported cars', 'Length (ft)'],
        trains.observations.map((t) => [t.id, t.direction, t.speedMph, t.cars, t.lengthFt]),
      )}`,
    ],
  ],
  proposal: () => [
    [
      'Proposed redesign · all turns retained',
      versionBadge('3.1.8') +
        ' ' +
        sim +
        `<p>The proposed three-lane continuation of GDOT P.I. 0013563 widens North Sweetwater Road to the east and Temple Street to the south. It assumes relocation of the northeast utility pole for truck clearance. Both Sweetwater left turns get protected arrows.</p>
<p>Stage 4 puts the southbound stop line north of Temple Street. A separate left-turn lane carries across the crossing. Two independently clearing protected left arrows give way to the opposing through movements. Temple’s left and right stop bars move back 11 m and 6 m respectively.</p>
<p>Extended US 78 turn lanes include 150 m for eastbound lefts, 110 m for westbound lefts and 95 m for westbound rights, tapers included. Opposing lanes shift by up to 3.6 m. The truck apron, two mast arms, relocated equipment and land availability are assumptions.</p>
<p>The proposed controller can release westbound US 78 traffic in the evening and eastbound traffic in the morning once the opposing left arrow ends and the intersection clears. Through traffic and right turns need independent signal control. An engineer would need to verify the equipment, detection and clearance times. See ${link('KI-91')} through ${link('KI-94')}.</p>
<p>In 3.1.8, a through truck can pass the rear of a semi entering the eastbound turn bay once the lanes separate (${link('KI-95')}). Northbound right turns on red yield to protected left turns (${link('KI-96')}). The controller reserves time for clearance and for drivers who must start one after another beside a large vehicle (${link('KI-97')}).</p>
<p>The evening plan assumes a queue detector covering the 35 m immediately upstream of the northbound left-turn bay. If the stop bar is occupied and a vehicle has stopped in that stretch for at least 3 s, the controller requests a phase change after the US 78 minimum green. The detector location and timing need field testing (${link('KI-98')}).</p>
<p>Rail preemption clears the crossing before the train arrives. During the hold, both turns toward the crossing stay locked. The evening controller can stop both through directions for one protected westbound left interval (WL). After release it can extend service while queues clear. See ${link('KI-87')}, ${link('KI-88')}, ${link('KI-89')} and ${link('KI-90')}.</p><a href="/simulation?stage=4&amp;profile=2023PM">Open the evening design →</a>`,
    ],
    [
      'Earlier designs',
      `<details class="archive"><summary>Earlier schematic proposal and 2.0.0 review</summary>
${published} ${sim}${para(proposalFile, 'Finding', 2)}${source(proposalFile)}
<h3>What changed in 2.0.0</h3>${para(changes, 'Do the published conclusions change?')}${source(changes)}</details>`,
    ],
  ],
} satisfies Record<string, () => Section[]>;

const questions = `<ul>
<li><strong>Douglas County and GDOT.</strong> Survey the property boundaries, utilities, curbs and northeast pole. Can a WB-67 make the turn with the pole relocated? <a href="/study/findings#s5-2">Inspect the swept paths</a>.</li>
<li><strong>GDOT.</strong> Compare turning counts, queues and actual signal timings with the model (${link('KI-09')}). Measure available westbound turn storage on US 78 (${link('KI-07')}).</li>
<li><strong>GDOT and Douglas County.</strong> Check longer northbound and eastbound delays and test the proposed detector location beside the northbound queue (${link('KI-98')}). Count where drivers would go if any turn were restricted (${link('KI-05')}).</li>
<li><strong>Norfolk Southern and road agencies.</strong> Verify warning times and the signal interconnection. What happens if a vehicle stalls on the crossing or the exit stays blocked (${link('KI-43')})?</li>
</ul>`;
const chapter = (rows: Section[]) => rows.map(([heading, body]) => `<h3>${heading}</h3>${body}`).join('');
const brief = (): Section[] => [
  ['Executive summary', summary],
  ['Site and geometry', chapter(chapters.site())],
  ['Demand, calibration limits and train scenarios', chapter(chapters.demand())],
  ['Proposed 3-lane redesign and unified controller', chapter(chapters.proposal())],
  ['Open questions for agency field review', questions],
];
export function technical(route: string) {
  const toolbar = `<div class="docbar"><span>Technical study · 3.1.8 · Frozen</span><button data-copy>Copy link</button><button data-print>Print</button></div>`;
  if (route === 'data') return `<main class="doc overview">${toolbar}${data}</main>`;
  const isBrief = route === 'study';
  const ids = ['summary', 'site', 'demand', 'proposal', 'open-questions'];
  const sections = (isBrief ? brief() : findings()).map(([title, body], i) => ({
    title,
    body,
    id: isBrief ? ids[i] : 's5-' + (i + 1),
  }));
  return `<main class="doc">${toolbar}<div class="folio">
 <aside id="contents"><div class="k">On this page</div><nav aria-label="On this page">${sections.map(({ title, id }, i) => `<a href="#${id}"><b>0${i + 1}</b>${title}</a>`).join('')}</nav></aside>
 <article>${isBrief ? intro : '<h1>Findings and limitations</h1><p>Each table identifies its model. Red marks a missed criterion or an adverse result. Expand the archived comparisons to review earlier designs.</p>'}
 ${sections.map(({ id, title, body }) => `<section id="${id}"><h2>${title}</h2>${body}</section>`).join('')}
 ${isBrief ? '<a class="action" href="/study/findings">Review the findings →</a>' : '<a class="action" href="/simulation">Open the workspace →</a>'}
 </article></div></main>`;
}

export function workspaceShell() {
  return `<main class="campaign workspace" data-page="simulation"><header>${workspaceNav}
 <div><h1>Engineering workspace</h1><div id="scenario"></div></div>
 <strong>Simulation ${PAGE_SIMULATION_VERSION} · Live run</strong><button id="full">Full screen</button></header>
 <noscript>Enable JavaScript to run the simulation or <a href="/study/findings">read the findings</a>.</noscript></main>`;
}
