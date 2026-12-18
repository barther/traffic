import { pause, badge, driver, demand, layouts, map, scene, sign, status, times, train } from './shell.ts';

const points = [
  '<strong>Give Temple Street a signal.</strong> Its own turn in the sequence, in place of the stop sign.',
  '<strong>Add a right-turn lane on Temple Street.</strong> Drivers heading north stop waiting behind drivers heading for US 78.',
  '<strong>Detect drivers where they actually wait.</strong> One southbound stop line north of Temple Street, with detection at it.',
  '<strong>Run Sweetwater and US 78 from one controller.</strong> Temple, the crossing and the highway as a single sequence.',
  '<strong>Pair the signal faces.</strong> A green at one end never leads into a red a hundred feet on.',
  '<strong>Keep a no-storage zone.</strong> Nobody is let into the stretch that holds the tracks unless there is room to drive out the far side.',
  '<strong>Build the railroad in.</strong> Warning early enough to empty the zone before the gates drop, and a recovery sequence after.',
];
const plan = `<section class="inner proposal" id="proposal">
<div class="k">Chapter 5 · the proposal</div>
<h2>One coordinated solution.</h2>
<p>Not a new sensor here and a retimed light there. One signal system from the north side of Temple Street to the far side of US 78, with the railroad built into it. It is a concept under test, not a finished design.</p>
<div class="compare">${['Before · today', 'After · proposed'].map((caption, i) => `<figure><img loading="lazy" width="1440" height="810" src="/media/${i ? 'after' : 'before'}.webp" alt="${caption} at five minutes into the simulated morning rush"><figcaption>${caption}</figcaption></figure>`).join('')}</div>
<div class="split"><div><div id="plan"><canvas aria-label="Proposed layout"></canvas>${points.map((_, i) => `<button data-point="${i}" aria-label="Proposal point ${i + 1}">${i + 1}</button>`).join('')}</div><p class="mono">Drawn from the digitized lanes and the model’s vehicles. Yellow vehicles are stopped. Yellow hatch: no-storage zone. Blue outline: detection.</p></div>
<ol>${points.map((text, i) => `<li><button data-point="${i}"><span>${i + 1}</span><span>${text}</span></button></li>`).join('')}</ol></div>
<aside id="still-open" class="limits"><h3>What our own testing has not solved</h3>${badge('Still open')}
<p><strong>Keeping every turn legal adds delay on two lanes.</strong> Banning southbound left turns could divert drivers onto Temple Street and adjacent residential and school-zone cut-throughs, so the live proposal keeps all turns allowed using time-of-day phasing on the existing two-lane pavement P.I. 0013563 leaves behind. The live evening plan uses concurrent phasing. In the published 2023 PM study, average delay was <b>69 s</b> under the lefts-prohibited plan (and <b>202 s</b> under evening split phasing) against 40 s today.</p>
<p><strong>A semi-trailer clips the corner pole.</strong> On the proposed Temple right-turn lane a 73.5 ft truck’s trailer sweeps <b>0.92 m inside the utility pole (−0.92 m clearance)</b> on the northeast corner. The pole location needs a field survey.</p>
<p><strong>A stalled vehicle.</strong> A stall south of the tracks left vehicles <b>stopped on the tracks twice (KI-43)</b> across the morning and evening test cases.</p>
<p><strong>An unmeasured turn bay.</strong> Evening results hinge on the <b>unmeasured length of the westbound left-turn bay</b> on US 78.</p>
<p><strong>The state’s widening stops short.</strong> GDOT’s approved South Sweetwater project, <b>P.I. 0013563</b>, ends on the south side of US 78, <b>about 100 ft before the railroad</b>. Extending P.I. 0013563’s 3-lane cross-section north across US 78—or adding a southbound left-turn pocket north of Temple Street—is an alternative for GDOT, Douglas County and Norfolk Southern to evaluate.</p>
<a href="/study/findings">Read the findings and limitations →</a> · <a href="/study/findings#s5-2">Swept path and acceptance tests →</a> · <a href="/study/findings#ki-21">KI-21</a></aside></section>`;

export function petition(standalone = false) {
  return `<section class="petition" id="petition"><div class="inner split"><div><div class="k">Chapter 6 · the petition</div>
<h2>Let’s fix Sweetwater.</h2><p>We ask GDOT, Douglas County and Norfolk Southern to carry out a comprehensive engineering evaluation of Temple Street, Sweetwater Road, US 78 and the crossing between them, and to develop one coordinated plan for all of it.</p>
<p>We are not asking anyone to build a resident’s drawing. We are asking that the two intersections and the crossing be studied and designed together, with the results made public.</p>
<p class="count"><strong>[pending]</strong> verified signatures. The count goes live at launch and only includes confirmed email addresses.</p></div>
<div class="steps"><ol><li><strong>Sign.</strong> Your name, email and ZIP code. Your name and ZIP go to the agencies with the petition.</li><li><strong>Confirm.</strong> We email one link. Open it to confirm it is you.</li><li><strong>Counted.</strong> Only confirmed signatures are added to the count.</li></ol>${standalone ? '<p>Signature collection has not opened yet.</p><a href="/#proposal">Read the proposal →</a>' : sign}</div></div></section>`;
}

const chapters = [
  `<h2>One road left waiting</h2><p>US 78 gets a green light. Sweetwater Road gets a green light. Temple Street gets a stop sign.</p><p>Three times in the first five minutes of the simulated morning rush, a driver waiting to turn left out of Temple gave up after a minute and turned right instead.</p>${badge('Simulated')}<p class="mono">Existing signal · 2023 AM · simulation 3.0.1 (in development) · seed 20261212 · t = 5:00</p>`,
  `<h2>The 33-foot pinch</h2><p>The sign reads <strong>33 FEET BETWEEN TRACKS &amp; HIGHWAY</strong>. From the nearest rail to the southbound stop bar it measures 27 feet. Room for one car.</p>
<div class="bars"><span>Space 27 ft</span><i></i><span>Car 15 ft</span><i></i><span>Bus 39 ft</span><i></i><span>Semi 73.5 ft</span><i></i></div>
<p>When that one car cannot clear, everyone behind it waits north of the tracks and the line grows back past Temple Street. In the first five minutes of the example run, southbound waits reached 1 min 37 s.</p>
${badge('Reported')} ${badge('Documented')} ${badge('Simulated')}<p class="mono">Sign as reported · 27 ft from 2020 lidar and 2025 aerial photo · WB-67 is GDOT’s design vehicle here</p>`,
  `<h2>Then a train comes through</h2><p>A resident logged eight trains here, from 3,809 to 8,304 feet long. This is the third: eastbound at 28 mph, 93 cars, 7,103 feet. The model holds the crossing for about 174 seconds.</p><p>US 78 keeps running. Sweetwater and Temple wait. In the example run, 25 seconds after arrival, 43 vehicles were stopped across the intersection and the longest total wait was nearly 2 minutes.</p>
<div class="row">${times} So you don’t wait three minutes for it.</div>
${badge('Reported')} ${badge('Simulated')}<p class="mono">Train T3 of eight observed trains · warning and gate times are assumptions · seed 20261212</p>`,
  `<h2>Now try it yourself.</h2><p>Switch between the intersection as it is and as proposed, send a train, or ride through as a driver.</p><button class="action" data-action="take">Take the controls</button> <a class="action outline" href="/demo">Compare side by side</a>`,
];
export const home = `<main>
<div class="story">
<div class="stage"><div class="poster"></div>${scene}${map('Crossing')}<span class="stamp tag" data-evidence="Simulated">Simulated · 3.0.1</span>${pause}
<nav class="rail" aria-label="Chapters" hidden>${chapters.map((_, i) => `<a href="#chapter-${i + 1}">0${i + 1}</a>`).join('')}</nav>
<div class="pin" hidden></div><div class="pin" hidden></div>
<div class="console" hidden><div class="toolbar"><button data-action="back">← Back to the story</button>${layouts}<div class="group"><button data-mode="3d">3D</button><button data-mode="2d">2D overhead</button></div>${demand}${train}${driver}${pause}${times}<a href="/demo">Compare side by side →</a></div>
<p class="mono" id="console-caption">Simulated · 3.0.1 dev · Today (existing)</p></div>
${status}</div>
<section class="hero"><div class="inner"><h1>When is it<br><span>our turn?</span></h1><p class="lead">Two intersections. One railroad crossing. One road left waiting.</p>
<p class="k">Temple Street · Sweetwater Road · US 78 (Veterans Memorial Hwy) · Lithia Springs, GA</p>
<div class="row"><a class="action" href="#chapters">See what happens ↓</a>${sign}</div>
<a href="/study" class="study-link">Engineers and agencies: read the technical study →</a></div>
<div class="credit"><span class="tag" data-evidence="Simulated">Simulated · 3.0.1 · 2023 AM design hour</span><span>Independent resident project. Not affiliated with GDOT, Douglas County, or Norfolk Southern.</span></div></section>
<div class="launch" hidden><div class="k">See it live</div><button class="action" data-mode="2d">Launch 2D overhead</button> <button data-mode="3d">Launch 3D</button><p>3D starts only when you ask.</p></div>
<section id="chapters"><div class="inner intro"><div><div class="k">Scroll · the scene stays put, the camera moves</div><h2>What you are looking at is running.</h2><p>Every vehicle, signal and gate on this page comes from one traffic model of this intersection, built on the public lidar survey and the 2025 aerial photograph. Nothing below is a recording of real traffic.</p></div>
<div class="legend">${badge('Documented')} In an agency report, drawing or public survey ${badge('Reported')} Seen by residents, not yet verified ${badge('Simulated')} Output of the traffic model ${badge('Still open')} A failed test or an unanswered question</div></div></section>
${chapters.map((body, i) => `<section class="chapter inner" id="chapter-${i + 1}"><article><div class="k">Chapter ${i + 1}</div>${body}</article></section>`).join('')}
</div>${plan}${petition()}<section class="inner research"><div class="k">Open research</div><h2>Want to check our work?</h2><a href="/study" class="action">Explore the technical study →</a></section></main>`;
