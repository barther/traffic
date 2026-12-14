# Sources

The registry of sources is `data/reference/sources.json`; every data file and every value with a recorded provenance
refers to its ids, and `tests/unit/provenance.test.ts` checks that every cited id exists. The table in the
[assumption register](../assumptions/register.md#sources) is generated from it.

| Id                           | What it is                                                                         | Used for                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gdot-concept-report`        | GDOT PI 0013563 Approved Concept Report (March 2025)                               | Design-hour turning-movement volumes (Attachment 5), truck percentages, the no-build capacity table, project limits                                               |
| `gdot-drawing-13-0007`       | Concept Report Attachment 1, drawing 13-0007 (PDF page 21)                         | Rail-to-highway distances and pavement widths, extracted from the drawing's vector linework                                                                       |
| `google-maps-capture`        | Imagery supplied by the requester                                                  | Leg angles, distances and widths traced for the model                                                                                                             |
| `requester-report`           | Figures reported by the requester                                                  | Train consist and speeds, the "33 FEET BETWEEN TRACKS & HIGHWAY" sign                                                                                             |
| `hcm-default`                | Highway Capacity Manual default                                                    | The 4.5 s critical gap for a permissive left turn                                                                                                                 |
| `legacy-model`               | The legacy single-file simulation                                                  | Every value whose origin the legacy code does not document further                                                                                                |
| `legacy-timing-search`       | The December 2026 timing search on the legacy model                                | The best timing plans                                                                                                                                             |
| `traced-geometry-package`    | The requester's geometry package of 14 December 2026 (kept outside the repository) | Nothing in the repository: a private reference dataset can be built from it. Its tracing was made over Google Earth imagery and is not cleared for redistribution |
| `usgs-lidar-ga-central-2018` | USGS airborne lidar flown January 2020, as gridded in that package                 | Nothing in the repository yet: a public source retained for independently sourced geometry                                                                        |
| `legacy-findings-report`     | The feasibility findings report of the December 2026 legacy study                  | The model column of its existing-signal comparison table (simulated output), and its transcription of GDOT's no-build delays                                      |

## What has and has not been checked

- The GDOT volumes were digitized from the concept report by hand in the legacy study and copied into `data/`
  exactly. They were not re-checked against the PDF during the migration.
- Drawing 13-0007 is a concept-level sheet. It shows no lane lines, stop bars or signal equipment, so stop-line and
  detector positions are model placements.
- `legacy/sweetwater-geometry.json` keeps the measurements extracted from the drawing, with the extraction notes.
- The train consist and speeds are as reported (basis `reported`: stated by a person, not read from a document); the
  warning and gate times are model assumptions. None has been checked against railroad or crossing-equipment records.
- The GDOT no-build delays in `data/reference/gdot-no-build-delay.json` were transcribed from the findings report's
  table, which cites PDF page 57 of the concept report, and were not re-checked against the PDF. The model column of
  that table is simulated output of the legacy model and is labelled `model-output`.
- A tracing of the intersection over Google Earth imagery, supplied by the requester, is kept out of the repository
  until its reuse terms are settled; so is everything derived from it. The repository keeps the method (the dataset
  format, the importer, the review, the overlay) and tests it on synthetic data
  ([reference geometry](../engineering/reference-geometry.md)).
- No traffic counts, signal timing sheets, detector layouts or field observations of this intersection are in the
  repository. The model has not been validated against observed traffic (KI-13).

## Original documents

The original page, study script, geometry extraction and both reports are kept unchanged in `legacy/`, with checksums
(`legacy/CHECKSUMS.sha256`). The GDOT PDF itself is not in the repository, and neither is the geometry package of 14
December 2026 or anything derived from its tracing.
