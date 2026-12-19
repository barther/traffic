// Rendered into the static HTML for both /demo and /study/findings.
import dataset from '../../study/results/corrected/3.1.5/path-a.json' with { type: 'json' };

const rows = dataset.rows;
const mark = (value: string | number, failed: boolean) =>
  failed ? `<strong class="bad fail">${value}</strong>` : value;

export const pathStudy = `<p><strong>Simulation ${dataset.provenance.simulationVersion}</strong> · 2023 design hours · No train</p>
<div class="scrolltable" tabindex="0" role="region" aria-label="Design-hour comparison">
<table><thead><tr><th scope="col">Peak and layout</th><th scope="col">Delay (s)</th><th scope="col">Served</th><th scope="col">Unserved</th><th scope="col">Max lead wait (s)</th><th scope="col">Track stops</th><th scope="col">Zone stops</th><th scope="col">Arrow overlap (s)</th></tr></thead>
<tbody>${rows
  .map(
    (r) => `<tr><th scope="row">${r.profile.slice(4)} · ${r.stage === 1 ? 'Existing' : 'Path A'}</th>
<td>${mark(r.delayAll.mean + ' ± ' + r.delayAll.ci, r.delayAll.mean > 55)}</td><td>${r.servedAll.mean}</td><td>${r.left.mean}</td><td>${mark(r.lead, r.lead > 90)}</td><td>${mark(r.trackStops, r.trackStops > 0)}</td><td>${r.stage === 4 ? mark(r.zoneStops, r.zoneStops > 0) : 'n/a'}</td><td>${mark(r.protBad, r.protBad > 0)}</td></tr>`,
  )
  .join('')}</tbody></table></div>
<p>Each row averages five one-hour runs after a five-minute warm-up. Both layouts use the same seeds and keep every turn. Existing uses placeholder timing. Path A combines new lanes with protected turns and peak-specific timing.</p>
<p>Delay covers served vehicles across all approaches (mean ± 95% confidence interval). Unserved includes arrivals waiting outside the model at the end of the hour. Lead wait is the maximum across runs. Stops are totals. Only Path A monitors the unified signal zone. Red flags delay over 55 s, lead wait over 90 s or any stops or overlap.</p>
<p><strong>Arrow overlap</strong> totals the seconds a protected green arrow was on while the model flagged a potentially conflicting vehicle in the intersection. This calls for a clearance review. The flag alone cannot establish a collision.</p>`;

export const peakSummary = ['2023AM', '2023PM']
  .map((profile) => {
    const [existing, proposed] = [1, 4].map((stage) =>
      rows.find((row) => row.stage === stage && row.profile === profile)!,
    );
    return `<p><strong>${profile.endsWith('AM') ? 'Morning' : 'Evening'}</strong> · Mean delay was ${existing.delayAll.mean} s under the existing signal and ${proposed.delayAll.mean} s with Path A. The average number left unserved was ${existing.left.mean} and ${proposed.left.mean}, respectively.</p>`;
  })
  .join('');
