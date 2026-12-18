import { badge, versionBadge, demand, driver, layouts, map, pause, scene, status, times, train } from './shell.ts';
export const metrics = [
  'Vehicles stopped right now',
  'Longest current wait',
  'Southbound line on Sweetwater',
  'Stopped at Temple Street',
];
export const published = `<section class="published" id="findings"><h2>Published study</h2><p class="mono">Model 1.0.0 · five one-hour runs · identical on 2.0.0 for these measures</p>
<table><thead><tr><th>Measure</th><th>Today, detection working</th><th>Proposed (published 1.0.0)</th></tr></thead><tbody>
<tr><th>Average delay, 2023 morning peak (lefts prohibited)</th><td>42 s</td><td>35 s</td></tr>
<tr><th>Average delay, 2023 morning peak (split, all turns allowed)</th><td>42 s</td><td>58 s</td></tr>
<tr><th>Average delay, 2023 evening peak (lefts prohibited)</th><td>40 s</td><td class="fail">69 s</td></tr>
<tr><th>Average delay, 2023 evening peak (split, all turns allowed)</th><td>40 s</td><td class="fail">202 s</td></tr>
<tr><th>Stops on the tracks, five morning hours (lefts prohibited or split)</th><td>29</td><td>0</td></tr>
<tr><th>Stops on the tracks, five morning hours (concurrent, all turns allowed)</th><td>—</td><td class="fail">52</td></tr>
<tr><th>Longest wait at the front of a line, lefts prohibited (limit 90 s)</th><td class="fail">381 s</td><td class="fail">117 s</td></tr></tbody></table>
<p>Run on the earlier schematic model, not on the reconstructed site shown above. <a href="/study/findings#s5-1">Findings and limitations →</a></p></section>`;
export const demo = `<main class="inner demo"><div class="intro"><div><div class="k">/demo · side by side</div><h1>Same <span id="period">morning</span>. Two layouts. One clock.</h1></div><p>Both layouts receive <strong>the same requested traffic demand</strong>. Drivers may change turns after waiting at the Temple Street stop sign. The proposed side keeps all southbound lefts allowed using time-of-day phasing (split phasing in the morning, concurrent in the evening) on the existing two-lane pavement.</p></div>
<div class="toolbar">${demand}${train}<div class="group"><button data-mode="2d" aria-pressed="true">2D overhead · both</button><button data-mode="3d">3D · one at a time</button></div>${pause}<button data-action="restart">Restart</button>${times}<output class="mono">0:00</output></div>
<div class="chooser">${layouts}<div class="only3d" hidden>${driver} 3D runs one layout on one canvas. Switching restarts the run from the same seed.</div></div>
${status}
<div class="maps"><section data-stage="1"><h2>Today</h2><p>Existing signal · stop sign on Temple</p>${map('Today')}</section>
<section data-stage="4"><h2>Proposed redesign</h2><p>Unified signal · all turns allowed · <span id="plan-name"></span></p>${map('Proposed')}</section></div>
${scene}<div class="key"><span>Stopped vehicle</span><span>Moving vehicle</span><span>Detection (assumed positions)</span><span>R · G Signal state, always with its letter</span> Select a vehicle to see its wait.</div>
<section class="live"><h2>Live in this run</h2><div class="metrics">${metrics.map((name, i) => `<div>${name}<p>Today <b data-stat="1-${i}">—</b></p><p>Proposed <b data-stat="4-${i}">—</b></p></div>`).join('')}</div>
<p>${badge('Simulated')} ${versionBadge('3.0.1 dev')} One moment of one run on a version still in development. These are not study results and will differ on another seed.</p></section>
${published}
<aside class="limits"><h3>What this comparison leaves out</h3>${badge('Still open')}
<p><strong>Keeping all turns allowed on two lanes adds delay.</strong> Banning southbound left turns could divert drivers onto Temple Street and adjacent residential and school-zone cut-throughs, so the proposed side keeps every turn legal on the existing two-lane pavement P.I. 0013563 leaves behind. The live evening plan uses concurrent phasing. The published split and restricted plans above use different rules. A single run cannot establish crossing safety.</p>
<p><strong>Pavement alternatives are not modeled here.</strong> Extending GDOT’s P.I. 0013563 3-lane cross-section north across US 78—or adding a southbound left-turn pocket north of Temple Street—is an alternative for GDOT, Douglas County and Norfolk Southern to evaluate.</p>
<p><strong>The 3D site model is unfinished.</strong> The published study uses the earlier schematic model (1.0.0).</p></aside>
<a class="action" id="proposal-workspace" href="/simulation?stage=4&amp;profile=2023AM&amp;plan=S2023AM">Open the engineering workspace →</a></main>`;
