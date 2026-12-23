# Findings

Reports of the December 2026 study, carried over unchanged from `legacy/` (where the originals are preserved with
checksums):

- [2026-12-unified-signal-feasibility-findings.md](2026-12-unified-signal-feasibility-findings.md): the feasibility
  findings for the unified signal, after the second review.
- [2026-12-signal-demo-report.md](2026-12-signal-demo-report.md): the full report text of the signal demonstration
  page.

Their figures come from the legacy engine. The migrated engine reproduces the legacy engine exactly, and a one-time
re-run of the archived study through the new runner reproduced the archived rows it was compared with, apart from
output fields added since and the timing grid, which predates later model corrections (KI-18); see
[regression parity](../architecture/regression-parity.md). The published datasets in `study/results/published/` are
those studies run by the migrated engine. Each records the git commit it was produced from, whether the working tree
was clean, the simulation version, the legacy core hash and the data versions, and its row-by-row comparison with the
archived December 2026 results. Some of them also hold runs the archive does not have.

Every published dataset was produced from a clean commit of this repository (`provenance.gitCommit`, with
`gitDirty: false` and no override of the clean-tree check); the commit contains the runner and data that produced it.
`provenance.comparisons` shows its rows against the archive. New findings belong in new, dated files; do not edit
these reports.

The limits that apply to every figure are listed in [known issues](../engineering/known-issues.md).

[2026-12-repository-review.md](2026-12-repository-review.md) is a review of the whole repository at simulation 3.1.8:
what its study shows, what the comparison with the existing signal depends on, and what is not tested.

## Simulations 3.1.5, 3.1.7 and 3.1.8

The study of the proposed layout (stage 4 with its own lanes and timing) against the existing signal, both 2023 design
hours, on the reconstructed site. Each version's results are a set of their own in `study/results/corrected/`, and the
site shows those of 3.1.8. Read them with the review above: in some hours of the existing signal the model's traffic
gets stuck, and the morning result depends on it. Section 7 of the review repeats the study on 3.1.9, which corrects
that. 3.1.9 is in development and nothing run on it is published.

## Simulation 2.0.0

The studies re-run on simulation 2.0.0, which corrects KI-19 and KI-27 to KI-33, are a separate corrected result set
in `study/results/corrected/2.0.0/`; the published datasets and these reports are unchanged.
[2.0.0-discrepancy-report.md](2.0.0-discrepancy-report.md) says what changed and whether any published conclusion
does, and [2.0.0-discrepancies.md](2.0.0-discrepancies.md) (generated) lists every row and field. In short: of 178
rows, 172 are identical, 4 rail rows differ only in how recovery after a train is reported (KI-31), and 2 rail rows
changed, both detector failure under the unified signal (KI-28). No conclusion is reversed; the detector-failure
figures below change.

## Figures in these reports affected by issues found since

The reports are kept as written. These of their figures are affected by known issues recorded after they were
published; the published datasets carry the same values, because they reproduce the same model exactly. Both are
corrected in 2.0.0; the discrepancy report gives the corrected figures.

- **Recovery after a train, "two trains, 5 min apart"** (both reports' rail tables: "90 to 365 s" for the existing
  signal, "100 to 390 s" for the unified signal). When the second train is called before the queue has recovered
  from the first, the first train's recovery is reported as ending at that call. In one run of each column it was cut
  short that way: 165 s where the same train alone took 495 s, and 160 s where it took 730 s (KI-31).
- **Detector failure** ("181 timed clearances", and the unverified counts 181 and 178 in the rail tables). Besides
  those timed clearances the unified signal released Sweetwater straight from US 78, untimed and uncounted, 30 times in
  the three hours of "detector failure, whole hour" and 17 times in "detector failure with a train". None of these
  releases had a vehicle the failed detection could not see in its path, so "none happened to have a vehicle in the
  path" stands (KI-28).
