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

Those records do not yet identify the code that produced the current files: five of the six record a working tree
with uncommitted changes, and the sixth (`rail`) cites a commit that does not contain the study runner (its clean
flag did not count untracked files). The datasets are being regenerated from a clean commit; until then, treat their
provenance as incomplete (see [migration status](../../MIGRATION_STATUS.md)). New findings belong in new, dated
files; do not edit these reports.

The limits that apply to every figure are listed in [known issues](../engineering/known-issues.md).
