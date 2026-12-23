// Rendered into the static HTML for both /demo and /study/findings.
import dataset from '../../study/results/corrected/3.1.8/path-a.json' with { type: 'json' };
import earlier from '../../study/results/corrected/3.1.5/path-a.json' with { type: 'json' };

const rows = dataset.rows;
const peaks = ['2023AM', '2023PM'].map((profile) => {
  const layout = (stage: number) => rows.find((r) => r.profile === profile && r.stage === stage)!;
  return { profile, existing: layout(1), proposed: layout(4) };
});
/**
 * What we found in the 3.1.8 study (docs/findings/2026-12-repository-review.md). Words only for the corrected version:
 * 3.1.9 is in development, and nothing run on it is published. All of this goes when the pages show a version without
 * these faults (KI-99, KI-101, KI-102 and KI-104).
 */
export const corrected = `In the model we’re testing, the redesign increased average morning delay. It may save a little time in the evening, depending on traffic and how today’s signal is timed. Additional runs showed no clear evening benefit.`;
const caution = `<div class="notice" id="time-saved"><p><strong>These results overstate the time saved.</strong> In December 2026 we found that simulation ${dataset.provenance.simulationVersion} makes today’s signal look worse than it should. In 4 of the 20 hours simulated at the existing signal, a truck or bus got stuck for more than ten minutes in a way real traffic would not. Two of those hours are among the five mornings in the table. The model also holds a driver turning left from Sweetwater behind the stop line until a gap opens. Drivers often pull into the intersection and finish the turn as the light changes. We have not checked what drivers do here.</p>
<p>${corrected} That version is not final, so its figures are not in this study. Three results are the same in both. Temple Street drivers save time. Northbound Sweetwater and eastbound US 78 drivers wait longer. No vehicle stops on the tracks with the redesign. <a href="https://github.com/barther/traffic/blob/main/docs/findings/2026-12-repository-review.md">Read what we found →</a></p></div>`;
const northbound = peaks.map(
  ({ existing, proposed }) =>
    `from ${existing.delay.NB.mean.toFixed(1)} to ${proposed.delay.NB.mean.toFixed(1)} seconds`,
);
export const tradeoff = `<p><strong>Northbound drivers wait longer.</strong> In the five no-train simulations for each peak, the proposed redesign raised average delay on northbound Sweetwater Road ${northbound[0]} in the morning and ${northbound[1]} in the evening.</p>`;

const morning = peaks[0].existing;
const { Temple, SB } = morning.delay;
const uncertainty = `<p><strong>How much time might drivers save?</strong> These runs cannot say. Morning delays under the existing layout varied widely, mostly because of the two hours with a stuck truck. Mean delay was ${Temple.mean} ± ${Temple.ci} seconds on Temple Street and ${SB.mean} ± ${SB.ci} seconds southbound on Sweetwater. The ± figures are 95% confidence half-widths for simulated means. They reflect variation across seeds and exclude uncertainty about real traffic, driver behavior and signal settings.</p>`;
// The aggregate study stores whole seconds. Keep the peak audit's
// step resolution for the two proposed rows near the 90-second limit.
const auditedWait: Record<string, number> = { '2023AM': 89.05, '2023PM': 87.5 };
const lead = (r: (typeof rows)[number]) => (r.stage === 4 ? auditedWait[r.profile] : r.lead);
const capacityChange = peaks.map(({ profile }) => {
  const proposed = (data: typeof rows) => data.find((r) => r.profile === profile && r.stage === 4)!.servedAll.mean;
  const prior = proposed(earlier.rows);
  const change = (100 * (proposed(rows) - prior)) / prior;
  return Math.abs(change).toFixed(2) + '% ' + (change < 0 ? 'fewer' : 'more');
});
const mark = (value: string | number, failed: boolean) =>
  failed ? `<strong class="bad fail">${value}</strong>` : value;

export const pathStudy = `<p><strong>Simulation ${dataset.provenance.simulationVersion}</strong> · 2023 design hours · No train</p>
${caution}
<div class="scrolltable" tabindex="0" role="region" aria-label="Design-hour comparison">
<table><thead><tr><th scope="col">Peak and layout</th><th scope="col">Delay (s)</th><th scope="col">Served</th><th scope="col">Unserved</th><th scope="col">Max lead wait (s)</th><th scope="col">Track stops</th><th scope="col">Zone stops</th><th scope="col">Arrow overlap (s)</th></tr></thead>
<tbody>${rows
  .map(
    (r) => `<tr><th scope="row">${r.profile.slice(4)} · ${r.stage === 1 ? 'Existing' : 'Proposed (3-lane)'}</th>
<td>${mark(r.delayAll.mean + ' ± ' + r.delayAll.ci, r.delayAll.mean > 55)}</td><td>${r.servedAll.mean}</td><td>${r.left.mean}</td><td>${mark(lead(r), lead(r) >= 90)}</td><td>${mark(r.trackStops, r.trackStops > 0)}</td><td>${r.stage === 4 ? mark(r.zoneStops, r.zoneStops > 0) : 'n/a'}</td><td>${mark(r.protBad, r.protBad > 0)}</td></tr>`,
  )
  .join('')}</tbody></table></div>
<p>Each row averages five one-hour runs after a five-minute warm-up. Both layouts use the same seeds and keep every turn. Existing uses placeholder timing. The proposed redesign combines new lanes with protected turns and peak-specific timing. A truck got stuck in two of the five existing mornings. The ${morning.lead.toLocaleString('en-US')}-second wait is one of them. The hour with the other left 431 vehicles unserved, out of ${Math.round(morning.left.mean * morning.left.n)} in the five runs.</p>
<p>Delay covers served vehicles across all approaches (mean ± 95% confidence interval). Unserved includes arrivals waiting outside the model at the end of the hour. Lead wait is the longest time stopped first in line. The proposed rows use the <a href="/downloads/3.1.8/peak-audit.csv">individual runs</a> because the study file rounds waits to whole seconds. Stops are totals. Only the proposed redesign monitors the unified signal zone. Red flags delay over 55 s, lead wait of 90 s or more or any stops or overlap.</p>
${tradeoff}${uncertainty}
<p><strong>Who pays more of the delay?</strong> On eastbound US 78 the five-run average rose from 44.6 to 58.6 seconds in the morning and from 30.7 to 34.0 in the evening. Westbound delay rose from 27.1 to 31.9 seconds in the morning but fell from 65.1 to 40.6 in the evening.</p>
<p>The proposed morning mean of 52.2 seconds is below the 55-second target, but its 95% confidence interval extends above it. Subtracting proposed delay from existing delay for each matched pair gives estimated savings of 21.78 ± 30.77 seconds in the morning and 9.92 ± 10.29 in the evening. Both five-pair intervals include zero, and the morning estimate includes the two hours with a stuck truck.</p>
<p><strong>What changed since 3.1.7 and 3.1.5?</strong> Compared with 3.1.7, evening northbound delay fell from 56.6 to 46.0 seconds. Morning delay across all approaches rose from 50.2 to 52.2 seconds. The proposed signal served ${capacityChange[0]} vehicles in the morning and ${capacityChange[1]} in the evening than the 3.1.5 timing. Five runs cannot establish field capacity.</p>
<div id="wait-sensitivity">
<p><strong>What changed with more runs?</strong> We repeated the comparison with ten matched arrival sequences per peak, including the original five. The proposed signal kept every first-in-line wait under 90 seconds. The longest was 89.80 seconds in the morning and 88.65 in the evening. Across all 20 proposed runs, the model recorded zero stops on the tracks, in the monitored zone or inside the intersection, and zero protected-arrow overlap. These sequences were also used to adjust the design. Ten further hours with new arrivals had two exceptions. A driver on Temple Street waited 93.5 seconds first in line, and a car stopped inside the intersection. Field performance remains unverified.</p>
<p><strong>Morning.</strong> Average delay fell from 81.50 to 58.27 seconds. The proposed mean exceeded 55 seconds. Its 95% confidence interval ran from 49.38 to 67.16 seconds. Eight of ten pairs improved, but the interval for the average saving still included zero (23.23 ± 24.68 seconds). Average unserved demand fell from 114.8 to 43.5 vehicles. In three of these mornings a truck got stuck at the existing signal (seeds 20261212, 4099 and 5150).</p>
<p><strong>Evening.</strong> Average delay fell from 62.02 to 43.61 seconds. All ten pairs improved. The estimated saving was 18.41 ± 12.68 seconds, with a 95% interval entirely above zero. Average unserved demand fell from 72.2 to 38.0 vehicles. In one of these evenings a bus got stuck at the existing signal (seed 777). In both peaks, the intervals for the change in unserved demand included zero.</p>
<p>Temple Street drivers saved time in every pair. Northbound drivers waited longer in every pair, averaging 25.18 seconds under the existing signal and 62.16 under the proposal in the morning, then 26.63 and 49.31 in the evening. Eastbound delay rose from 57.23 to 70.77 seconds in the morning and from 32.52 to 36.14 in the evening. Westbound delay rose from 27.15 to 32.73 seconds in the morning and fell from 82.20 to 44.64 in the evening.</p>
<p><strong>Four runs that exposed problems in earlier revisions</strong></p>
<ul>
<li><strong>Morning, seed 777.</strong> The longest wait first in line was 89.45 seconds. Eastbound delay averaged 134.8 seconds, including time spent farther back in the queue.</li>
<li><strong>Morning, seed 123457.</strong> The proposal left 59 vehicles unserved, including 21 eastbound. The existing layout left 30 unserved in total.</li>
<li><strong>Evening, seed 90210.</strong> The longest wait first in line was 86.55 seconds. Westbound delay still averaged 78.8 seconds.</li>
<li><strong>Evening, seed 123457.</strong> Northbound delay averaged 50.9 seconds with five northbound vehicles unserved, compared with 28.9 seconds and three unserved under the existing signal.</li>
</ul>
<p><a href="/data#sensitivity">Reproduce these checks</a></p></div>
<p><strong>Arrow overlap</strong> totals the seconds a protected green arrow was on while the model flagged a potentially conflicting vehicle in the intersection. This calls for a clearance review. The flag alone cannot establish a collision.</p>`;

export const peakSummary = peaks
  .map(({ profile, existing, proposed }) => {
    return `<p><strong>${profile.endsWith('AM') ? 'Morning' : 'Evening'}</strong> · Mean delay was ${existing.delayAll.mean} s under the existing signal and ${proposed.delayAll.mean} s with the proposed redesign. The average number left unserved was ${existing.left.mean} and ${proposed.left.mean}, respectively.</p>`;
  })
  .join('');
