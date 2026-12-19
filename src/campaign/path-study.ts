// Rendered into the static HTML for both /demo and /study/findings.
import dataset from '../../study/results/corrected/3.1.7/path-a.json' with { type: 'json' };
import earlier from '../../study/results/corrected/3.1.5/path-a.json' with { type: 'json' };

const rows = dataset.rows;
const peaks = ['2023AM', '2023PM'].map((profile) => {
  const layout = (stage: number) => rows.find((r) => r.profile === profile && r.stage === stage)!;
  return { profile, existing: layout(1), proposed: layout(4) };
});
const northbound = peaks.map(
  ({ existing, proposed }) =>
    `from ${existing.delay.NB.mean.toFixed(1)} to ${proposed.delay.NB.mean.toFixed(1)} seconds`,
);
export const tradeoff = `<p><strong>Northbound drivers wait longer.</strong> In the five no-train simulations for each peak, the proposed redesign raised average delay on northbound Sweetwater Road ${northbound[0]} in the morning and ${northbound[1]} in the evening.</p>`;

const { Temple, SB } = peaks[0].existing.delay;
const uncertainty = `<p><strong>How much time might drivers save?</strong> Morning delays under the existing layout varied widely across the five runs. Mean delay was ${Temple.mean} ± ${Temple.ci} seconds on Temple Street and ${SB.mean} ± ${SB.ci} seconds southbound on Sweetwater. The ± figures are 95% confidence half-widths for simulated means. They reflect variation across seeds and exclude uncertainty about real traffic and signal settings. The size of any savings remains uncertain.</p>`;
// The aggregate study stores whole seconds. Keep the peak audit's
// step resolution for the two proposed rows near the 90-second limit.
const auditedWait: Record<string, number> = { '2023AM': 89.55, '2023PM': 88.7 };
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
<div class="scrolltable" tabindex="0" role="region" aria-label="Design-hour comparison">
<table><thead><tr><th scope="col">Peak and layout</th><th scope="col">Delay (s)</th><th scope="col">Served</th><th scope="col">Unserved</th><th scope="col">Max lead wait (s)</th><th scope="col">Track stops</th><th scope="col">Zone stops</th><th scope="col">Arrow overlap (s)</th></tr></thead>
<tbody>${rows
  .map(
    (r) => `<tr><th scope="row">${r.profile.slice(4)} · ${r.stage === 1 ? 'Existing' : 'Proposed (3-lane)'}</th>
<td>${mark(r.delayAll.mean + ' ± ' + r.delayAll.ci, r.delayAll.mean > 55)}</td><td>${r.servedAll.mean}</td><td>${r.left.mean}</td><td>${mark(lead(r), lead(r) >= 90)}</td><td>${mark(r.trackStops, r.trackStops > 0)}</td><td>${r.stage === 4 ? mark(r.zoneStops, r.zoneStops > 0) : 'n/a'}</td><td>${mark(r.protBad, r.protBad > 0)}</td></tr>`,
  )
  .join('')}</tbody></table></div>
<p>Each row averages five one-hour runs after a five-minute warm-up. Both layouts use the same seeds and keep every turn. Existing uses placeholder timing. The proposed redesign combines new lanes with protected turns and peak-specific timing.</p>
<p>Delay covers served vehicles across all approaches (mean ± 95% confidence interval). Unserved includes arrivals waiting outside the model at the end of the hour. Lead wait is the longest time stopped first in line. The proposed rows use the <a href="/downloads/3.1.7/peak-audit.csv">individual runs</a> because the study file rounds waits to whole seconds. Stops are totals. Only the proposed redesign monitors the unified signal zone. Red flags delay over 55 s, lead wait of 90 s or more or any stops or overlap.</p>
${tradeoff}${uncertainty}
<p><strong>What changed since 3.1.5?</strong> With the same proposed layout, the revised signals served ${capacityChange[0]} vehicles in the morning and ${capacityChange[1]} in the evening. Across the five published seeds, the longest wait for a driver first in line fell from 140 seconds to under 90 in both peaks. Five runs per peak cannot establish equal capacity in the field.</p>
<div id="wait-sensitivity">
<p><strong>What changed with more runs?</strong> A separate check added five arrival sequences per peak to the five in the table. It kept the layouts, demand, timing and no-train conditions the same. Across all ten matched pairs per peak, Temple Street delay fell and northbound delay rose every time. Average delay for served vehicles fell in six morning pairs and nine evening pairs.</p>
<p>Across the ten runs per layout, mean delay went from 81.5 to 58.8 seconds in the morning and from 62.0 to 45.6 seconds in the evening. The proposed morning mean exceeded the study’s 55-second target. The 95% confidence interval for the morning saving included zero (22.7 ± 24.8 seconds across matched pairs).</p>
<p>The proposed layout recorded no stops on the tracks and no protected-arrow overlap in these runs. Three examples show where it still struggled.</p>
<ul>
<li><strong>Morning, seed 777.</strong> A driver waiting to turn left from US 78 spent 95.5 seconds first in line. Two northbound cars stopped while turning inside the US 78 intersection. The model counted both as stops in the monitored zone. Neither stopped on the tracks.</li>
<li><strong>Morning, seed 123457.</strong> The proposed layout left 304 vehicles unserved at the end of the hour, including 289 eastbound on US 78. The existing layout left 30 unserved across all approaches. Average delay for served vehicles alone misses this queue.</li>
<li><strong>Evening, seed 90210.</strong> A driver at the front of the Temple Street line waited 91 seconds. The 90-second target can be missed in either peak.</li>
</ul>
<p><a href="/data#sensitivity">Reproduce these checks</a></p></div>
<p><strong>Arrow overlap</strong> totals the seconds a protected green arrow was on while the model flagged a potentially conflicting vehicle in the intersection. This calls for a clearance review. The flag alone cannot establish a collision.</p>`;

export const peakSummary = peaks
  .map(({ profile, existing, proposed }) => {
    return `<p><strong>${profile.endsWith('AM') ? 'Morning' : 'Evening'}</strong> · Mean delay was ${existing.delayAll.mean} s under the existing signal and ${proposed.delayAll.mean} s with the proposed redesign. The average number left unserved was ${existing.left.mean} and ${proposed.left.mean}, respectively.</p>`;
  })
  .join('');
