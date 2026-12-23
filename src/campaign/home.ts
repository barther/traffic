import { corrected, tradeoff } from './path-study.ts';
import { PAGE_SIMULATION_VERSION } from '../simulation/version.ts';
import { pause, badge, driver, demand, layouts, map, scene, sign, status, times, train } from './shell.ts';

const points = [
  '<strong>Give Temple Street a signal.</strong> Its own turn in the sequence, in place of the stop sign.',
  '<strong>Add a right-turn lane on Temple Street.</strong> The right-turn stop line sits 5 metres ahead of the left-turn line to give trucks room.',
  '<strong>Detect drivers where they actually wait.</strong> One southbound stop line north of Temple Street, with detection at it.',
  '<strong>Run Sweetwater and US 78 from one controller.</strong> Temple, the crossing and the highway as a single sequence.',
  '<strong>Pair the signal faces.</strong> A green at one end never leads into a red a hundred feet on.',
  '<strong>Keep a no-storage zone.</strong> The controller checks for room beyond the tracks before releasing traffic.',
  '<strong>Build the railroad in.</strong> Warning early enough to empty the zone before the gates drop, and a recovery sequence after.',
];
const plan = `<section class="inner proposal" id="proposal">
<div class="k">Chapter 5 · the proposal</div>
<h2>One coordinated solution.</h2>
<p>The proposed redesign connects Temple Street and US 78 to one signal controller. It keeps every turn legal, separates southbound left turns and widens US 78 to store turning traffic.</p>
<div class="compare">${['Before · today', 'After · proposed'].map((caption, i) => `<figure><img loading="lazy" width="1440" height="810" src="/media/${i ? 'after' : 'before'}.webp" alt="${caption} at five minutes into the simulated morning rush"><figcaption>${caption}</figcaption></figure>`).join('')}</div>
<div class="split"><div><div id="plan"><canvas aria-label="Proposed layout"></canvas>${points.map((_, i) => `<button data-point="${i}" aria-label="Proposal point ${i + 1}">${i + 1}</button>`).join('')}</div><p class="mono">Drawn from the digitized lanes and the model’s vehicles. Yellow vehicles are stopped. Yellow hatch: no-storage zone. Blue outline: detection.</p></div>
<ol>${points.map((text, i) => `<li><button data-point="${i}"><span>${i + 1}</span><span>${text}</span></button></li>`).join('')}</ol></div>
<aside id="still-open" class="limits"><h3>What our own testing has not solved</h3>${badge('Still open')}
${tradeoff}
<p><strong>How much time would drivers save?</strong> We cannot say yet. Our <a href="/study/findings#time-saved">results so far</a> overstate it, partly because a truck sometimes got stuck at the simulated existing signal in a way real traffic would not. ${corrected} Temple Street drivers still save time. We need field counts and actual signal timings to estimate how much.</p>
<p><strong>Long waits and queues.</strong> In <a href="/study/findings#wait-sensitivity">ten simulated hours per peak</a> without trains, the proposed signal kept waits at the front of the line under 90 seconds. In ten further hours one driver waited 93.5 seconds. These tests cover only the time first in line. A driver can spend much longer in the queue. In one morning run, eastbound drivers on US 78 averaged 134.8 seconds of delay. Across all approaches, the morning average was 58.27 seconds, above the study’s 55-second target. These simulations cannot guarantee a wait time on the road.</p>
<p><strong>Room for the turns.</strong> A train blocks left turns from eastbound US 78. When the turn lane fills, the next driver can block through traffic even on green. The proposed redesign gives that turn 150 metres, the westbound left 110 metres and the westbound right 95 metres, including tapers.</p>
<p><strong>Would it fit?</strong> The model shifts opposing lanes by up to 3.6 metres. A survey would need to confirm property boundaries, utility relocations, drainage, truck clearance and space for signal foundations.</p>
<p><strong>Railroad coordination.</strong> The model assumes an early warning and space for trucks to clear. A stalled vehicle can still <a href="/study/findings#ki-43">block the crossing</a>. The railroad and traffic engineers would need to verify the sequence and test failures.</p>
<p>The proposed redesign extends a <b>3-lane cross-section</b> across the tracks with a southbound left-turn pocket. It goes beyond the work described in GDOT P.I. 0013563. <a href="/study/findings">See the simulated results and limitations →</a></p>
</aside></section>`;

function petition() {
  return `<section class="petition" id="petition"><div class="inner split"><div><div class="k">Chapter 6 · the petition</div>
<h2>Let’s fix Sweetwater.</h2><p>We ask GDOT, Douglas County and Norfolk Southern to carry out a comprehensive engineering evaluation of Temple Street, Sweetwater Road, US 78 and the crossing between them, and to develop one coordinated plan for all of it.</p>
<p>We are not asking anyone to build a resident’s drawing. We are asking that the two intersections and the crossing be studied and designed together, with the results made public.</p>
<p class="count"><span data-count>Only signatures confirmed by email count.</span></p></div>
<div class="steps"><ol><li><strong>Sign.</strong> Your name, email and ZIP code. Your name and ZIP go to the agencies with the petition.</li><li><strong>Confirm.</strong> We email one link. Open it and confirm your signature.</li><li><strong>Counted.</strong> Only confirmed signatures are added to the count.</li></ol>${sign}</div></div></section>`;
}

const chapters = [
  `<h2>One road left waiting</h2><p>US 78 gets a green light. Sweetwater Road gets a green light. Temple Street gets a stop sign.</p><p>Three times in the first five minutes of the simulated morning rush, a driver waiting to turn left out of Temple gave up after a minute and turned right instead.</p>${badge('Simulated')}<p class="mono">Existing signal · 2023 AM · simulation ${PAGE_SIMULATION_VERSION} · seed 20261212 · t = 5:00</p>`,
  `<h2>The 33-foot pinch</h2><p>The sign reads <strong>33 FEET BETWEEN TRACKS &amp; HIGHWAY</strong>. From the nearest rail to the southbound stop bar it measures 27 feet. Room for one car.</p>
<div class="bars"><span>Space 27 ft</span><i></i><span>Car 15 ft</span><i></i><span>Bus 39 ft</span><i></i><span>Semi 73.5 ft</span><i></i></div>
<p>When that one car cannot clear, everyone behind it waits north of the tracks and the line grows back past Temple Street. In the first five minutes of the example run, southbound waits reached 1 min 37 s.</p>
${badge('Reported')} ${badge('Documented')} ${badge('Simulated')}<p class="mono">Sign as reported · 27 ft from 2020 lidar and 2025 aerial photo · WB-67 is GDOT’s design vehicle here</p>`,
  `<h2>Then a train comes through</h2><p>In this simulation an eastbound freight train blocks the crossing for about 174 seconds. That’s nearly three minutes.</p><p>US 78 keeps running. Sweetwater and Temple wait. In the example run, 25 seconds after arrival, 43 vehicles were stopped across the intersection and the longest total wait was nearly 2 minutes.</p>
<div class="row">${times} So you don’t wait three minutes for it.</div>
${badge('Simulated')}<p class="mono">Train scenario T3 · warning and gate times are assumptions · seed 20261212</p>`,
  `<h2>Now try it yourself.</h2><p>Switch between the intersection as it is and as proposed, send a train, or ride through as a driver.</p><button class="action" data-action="take">Take the controls</button> <a class="action outline" href="/demo">Compare side by side</a>`,
];
export const home = `<main>
<div class="story">
<div class="stage"><div class="poster"></div>${scene}${map('Crossing')}<span class="stamp tag" data-evidence="Simulated">Simulated · ${PAGE_SIMULATION_VERSION}</span>${pause}
<nav class="rail" aria-label="Chapters" hidden>${chapters.map((_, i) => `<a href="#chapter-${i + 1}">0${i + 1}</a>`).join('')}</nav>
<div class="pin" hidden></div><div class="pin" hidden></div>
<div class="console" hidden><div class="toolbar"><button data-action="back">← Back to the story</button>${layouts}<div class="group"><button data-mode="3d">3D</button><button data-mode="2d">2D overhead</button></div>${demand}${train}${driver}${pause}${times}<a href="/demo">Compare side by side →</a></div>
<p class="mono" id="console-caption">Simulated · ${PAGE_SIMULATION_VERSION} · Today (existing)</p></div>
${status}</div>
<section class="hero"><div class="inner"><h1>When is it<br><span>our turn?</span></h1><p class="lead">Two intersections. One railroad crossing. One road left waiting.</p>
<p class="k">Temple Street · Sweetwater Road · US 78 (Veterans Memorial Hwy) · Lithia Springs, GA</p>
<div class="row"><a class="action" href="#chapters">See what happens ↓</a>${sign}</div>
<a href="/study" class="study-link">Engineers and agencies: read the technical study →</a></div>
<div class="credit"><span class="tag" data-evidence="Simulated">Simulated · ${PAGE_SIMULATION_VERSION} · 2023 AM design hour</span><span>Independent resident project. Not affiliated with GDOT, Douglas County, or Norfolk Southern.</span></div></section>
<div class="launch" hidden><div class="k">See it live</div><button class="action" data-mode="2d">Launch 2D overhead</button> <button data-mode="3d">Launch 3D</button><p>3D starts only when you ask.</p></div>
<section id="chapters"><div class="inner intro"><div><div class="k">Scroll · the scene stays put, the camera moves</div><h2>What you are looking at is running.</h2><p>Every vehicle, signal and gate on this page comes from one traffic model of this intersection, built on the public lidar survey and the 2025 aerial photograph. Nothing below is a recording of real traffic.</p></div>
<div class="legend">${badge('Documented')} In an agency report, drawing or public survey ${badge('Reported')} Seen by residents, not yet verified ${badge('Simulated')} Output of the traffic model ${badge('Still open')} A failed test or an unanswered question</div></div></section>
${chapters.map((body, i) => `<section class="chapter inner" id="chapter-${i + 1}"><article><div class="k">Chapter ${i + 1}</div>${body}</article></section>`).join('')}
</div>${plan}${petition()}<section class="inner research"><div class="k">Open research</div><h2>Want to check our work?</h2><a href="/study" class="action">Explore the technical study →</a></section></main>`;
