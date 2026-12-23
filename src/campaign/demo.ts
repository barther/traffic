import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
import { pathStudy } from './path-study.ts';
import { badge, versionBadge, demand, driver, layouts, map, pause, scene, status, times, train } from './shell.ts';
export const metrics = [
  'Vehicles stopped right now',
  'Longest current wait',
  'Southbound line on Sweetwater',
  'Stopped at Temple Street',
];
export const published = `<section class="published" id="findings"><h2>Design-hour study</h2>${pathStudy}<p><a href="/study/findings#s5-1">Findings and limitations →</a></p></section>`;
export const demo = `<main class="inner demo"><div class="intro"><div><div class="k">/demo · side by side</div><h1>Same <span id="period">morning</span>. Two layouts. One clock.</h1></div><p>Both layouts receive <strong>the same requested traffic demand</strong>. Drivers may change turns after waiting at the Temple Street stop sign. The proposed redesign adds protected left turns, a separate Temple right turn and longer US 78 turn bays. Both layouts use simulation ${PAGE_SIMULATION_VERSION}.</p></div>
<div class="toolbar">${demand}${train}<div class="group"><button data-mode="2d" aria-pressed="true">2D overhead · both</button><button data-mode="3d">3D · one at a time</button></div>${pause}<button data-action="restart">Restart</button>${times}<output class="mono">0:00</output></div>
<div class="chooser">${layouts}<div class="only3d" hidden>${driver} 3D runs one layout on one canvas. Switching restarts the run from the same seed.</div></div>
${status}
<div class="maps"><section data-stage="1"><h2>Today</h2><p>Existing signal · stop sign on Temple</p>${map('Today')}</section>
<section data-stage="4"><h2>Proposed redesign</h2><p>Unified signal · all turns allowed · <span id="plan-name"></span></p>${map('Proposed')}</section></div>
${scene}<div class="key"><span>Stopped vehicle</span><span>Moving vehicle</span><span>Detection (assumed positions)</span><span>R · G Signal state, always with its letter</span> Select a vehicle to see its wait.</div>
<section class="live"><h2>Live in this run</h2><div class="metrics">${metrics.map((name, i) => `<div>${name}<p>Today <b data-stat="1-${i}">—</b></p><p>Proposed <b data-stat="4-${i}">—</b></p></div>`).join('')}</div>
<p>${badge('Simulated')} ${versionBadge(PAGE_SIMULATION_VERSION)} This live run starts with one tracked car. The study below uses automatic arrivals and averages multiple runs. About 30 minutes into the morning run, a truck gets stuck at today’s signal and the line behind it keeps growing. That is a fault in the model, not a forecast.</p></section>
${published}
<aside class="limits"><h3>What this comparison leaves out</h3>${badge('Still open')}
<p><strong>More pavement.</strong> The proposed 3-lane cross-section adds a southbound left-turn pocket across the railroad. It also needs wider highway approaches for 150 m of eastbound left storage, 110 m on the westbound left and 95 m on the westbound right, including tapers.</p>
<p><strong>Why the space matters.</strong> A train blocks turns toward the tracks. When the eastbound left queue reaches the through lane, a green light can no longer move that line of cars.</p>
<p><strong>Still to verify.</strong> Land availability, utilities, truck clearances and the railroad warning sequence need field review. One successful run cannot establish safety.</p></aside>
<a class="action" id="proposal-workspace" href="/simulation?stage=4&amp;profile=2023AM&amp;plan=pathAM">Open the engineering workspace →</a></main>`;
