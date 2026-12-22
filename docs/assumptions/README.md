# Assumptions

The engineering inputs of the model (geometry, controller defaults, railroad timing, demand, vehicle and driver
parameters, timing plans and scenarios) live in `data/`, separate from the code, with their provenance. The generated
[assumption register](register.md) lists every value that records its own provenance, and the file-level provenance
of every data file.

Some numbers the legacy engine wrote as literals inside its rules are still in code, for example the 4 s minimum
green of the US 78 and northbound left-turn arrows and the 2 s gap of the northbound left arrow
(`src/signals/controller.ts`). The positions among them are named in `fixedPoints` of the geometry data (KI-16). The
literals of its arrival rules (the motorcycle, bus, turn and cautious-driver shares and the headway rule of the
documented demand) are in `data/traffic/demand-mix.json`.

Nothing in this repository has been measured in the field. "Measured" means read from a document or drawing at a
stated scale, or from an agency survey product (public orthoimagery, public lidar) at its stated resolution, which is
how the site reconstruction of simulation 3.0.0 uses it; "unresolved" marks a placeholder for something the sources
do not show; "reported" means stated by a person (the train consist and speeds); most geometry is "estimated"
(traced from imagery or a concept drawing, or placed by judgment) and most controller and driver values are
"assumed" (model values with no source value). The vocabularies are in `data/reference/sources.json`.

## What each file records

Not every file records the same provenance. This is what each records:

| File                                                                                                                                                 | Recorded for each value                                                                                                                                                                                                       | Recorded for the whole file                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `data/geometry/model-geometry.json`                                                                                                                  | Every parameter, arc, turn, switch point and fixed point: unit, condition, basis, confidence and sources                                                                                                                      | sources                                     |
| `data/geometry/site-geometry.json`                                                                                                                   | Every value (parameter, path length, per-path position, crossing of two paths, each of a turn's stop line, end and join, each switch point and full-width point, fixed point): unit, condition, basis, confidence and sources | sources                                     |
| `data/geometry/site-ground.json`                                                                                                                     | Every line (the sixteen paths, and the Temple Street right turn under the unified signal) and the flare file: unit, condition, basis, confidence and sources, on the object that holds its lists of numbers                   | sources                                     |
| `data/timing/controller-defaults.json`                                                                                                               | Every parameter and the time step: basis, confidence and sources; unit where the value has one; condition only for the time step (`model`) and for parameters of the detection pilot or the unified signal (`proposed`)       | sources                                     |
| `data/timing/railroad.json`                                                                                                                          | Every parameter and train figure: basis and sources; unit where the value has one                                                                                                                                             | sources                                     |
| `data/traffic/driver-behavior.json`                                                                                                                  | Every parameter: unit, basis and sources                                                                                                                                                                                      | sources                                     |
| `data/traffic/sweetwater-lefts.json`                                                                                                                 | Every value: unit, basis and sources                                                                                                                                                                                          |
| `data/traffic/synthetic-movements.json`                                                                                                              | Every turn share of the 3.0.1 synthetic streams: basis (`assumed`) and sources; no unit (each is a threshold for a uniform draw)                                                                                              | sources                                     |
| `data/traffic/vehicle-bodies.json`                                                                                                                   | Every value: basis and sources; unit (metres) on the positions of the tractor and semitrailer, none on the two axle positions of a rigid vehicle, which are fractions of its length                                           | sources                                     |
| `data/traffic/demand-mix.json`                                                                                                                       | Every value: basis and sources; unit where the value has one (the headway rule, in seconds; the shares are thresholds for a uniform draw and have none)                                                                       | sources                                     |
| `data/traffic/gdot-design-hour-volumes.json`                                                                                                         | Every profile, in `profileProvenance` beside the volumes: unit (`veh/h`), condition (`existing` for 2023, `forecast` for later years), basis (`measured`: read from the concept report), confidence and sources               | sources                                     |
| `data/reference/gdot-no-build-delay.json`                                                                                                            | The GDOT column (condition, basis `measured`, confidence, sources) and the model column (basis `model-output`, sources), each as a whole                                                                                      | sources                                     |
| `data/reference/synthetic-reference-geometry.json`                                                                                                   | Every layer, in its `provenance`: unit, condition (`model`), basis (`derived`), confidence, sources, method and reuse terms                                                                                                   | unit, condition, basis, confidence, sources |
| `data/geometry/path-a.json`, `data/geometry/path-a-storage.json`, `data/geometry/path-a-equipment.json`, `data/geometry/temple-stagger.json`         | Each dimension, coordinate pair, lane line and mounting ratio records its unit, condition, basis, confidence and sources                                                                                                      | Proposed concept                            |
| `data/timing/path-a.json`                                                                                                                            | Nothing                                                                                                                                                                                                                       | basis `assumed`, sources                    |
| `data/timing/best-plans.json`, `data/timing/page-plans.json`                                                                                         | Nothing                                                                                                                                                                                                                       | basis `model-output`, sources               |
| `data/scenarios/rail-scenarios.json`                                                                                                                 | Nothing                                                                                                                                                                                                                       | basis `assumed`, sources                    |
| `data/timing/study-plans.json`, `data/traffic/gdot-truck-percentages.json`, `data/traffic/synthetic-streams.json`, `data/traffic/vehicle-types.json` | Nothing                                                                                                                                                                                                                       | sources                                     |

`tests/unit/provenance.test.ts` requires file-level sources in every data file, and a basis and sources on every object
in `data/geometry`, `data/timing` and `data/traffic` that holds a `value` or a position (`stop`, `at`); it fails if a
file in those directories other than the ones marked "Nothing" above comes to rely on file-level provenance alone. It
requires all five fields on every geometry entry (the lines of `data/geometry/site-ground.json` included, which hold
lists of numbers and no `value`), a confidence on every controller default, in the demand mix no unit
on a draw threshold (a number between 0 and 1) and a unit of seconds on every other number, and the unit, condition,
confidence and sources of every design-hour profile, with `existing` for 2023 and `forecast` for every later year. It
also checks that every basis and condition is a term of the vocabulary, that every cited source is in the registry,
that "measured" is used only for values read from an agency document or drawing, that values only a person reported
are "reported", that values taken from model output are "model-output", and that the register is current.

## Where the inputs are

| File                                               | What it holds                                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data/geometry/model-geometry.json`                | Positions along each path (stop lines, track clearance zone, bays, detectors), arcs, turn paths and lane-change points                                                                                                                                                            |
| `data/geometry/site-geometry.json`                 | The same positions on the reconstructed site, the geometry simulation 3.0.0 runs on: generated by `scripts/geometry/site-geometry.ts` from the lane model, the movements and the track, never edited by hand ([site reconstruction](../engineering/site-reconstruction.md))       |
| `data/geometry/site-ground.json`                   | Where each path runs on the ground, as points with the distance along the path at each: generated with the site geometry from the same paths, read by simulation 3.0.1 to keep the bodies of vehicles on different paths apart (KI-37)                                            |
| `data/site/movements.json`                         | Which lanes of the site's lane model each of the engine's sixteen movement paths uses, with the evidence for each and what the data leaves open; two single-file edges where unmarked pavement flares                                                                             |
| `data/timing/controller-defaults.json`             | The placeholder controller timing: yellow, all-red, minimum and maximum greens, gaps, recalls                                                                                                                                                                                     |
| `data/timing/railroad.json`                        | Preemption warning and gate times, the assumed times of the crossing sequence (flashers before the arms move, the arms' descent and rise), train consist and speeds                                                                                                               |
| `data/timing/study-plans.json`                     | Timing plans, seeds and the grid of the headless study                                                                                                                                                                                                                            |
| `data/timing/best-plans.json`                      | The best plans found by the December 2026 timing search                                                                                                                                                                                                                           |
| `data/timing/page-plans.json`                      | Timing plans offered by the page's plan menu                                                                                                                                                                                                                                      |
| `data/traffic/gdot-design-hour-volumes.json`       | GDOT design-hour turning-movement volumes for 2023, 2031, 2033, 2051 and 2053, AM and PM                                                                                                                                                                                          |
| `data/traffic/gdot-truck-percentages.json`         | GDOT truck percentages by entry leg                                                                                                                                                                                                                                               |
| `data/traffic/synthetic-streams.json`              | The Light and Synthetic Heavy stress-test streams                                                                                                                                                                                                                                 |
| `data/traffic/vehicle-types.json`                  | Vehicle classes and their performance                                                                                                                                                                                                                                             |
| `data/traffic/driver-behavior.json`                | Gap acceptance, braking, creep and other driver parameters                                                                                                                                                                                                                        |
| `data/traffic/sweetwater-lefts.json`               | Assumed behavior of drivers turning left from Sweetwater Road at the existing signal without an arrow: where they wait inside the intersection (KI-101), and how a tractor-trailer driver judges a gap (KI-104). Read by simulation 3.1.9; earlier versions do not read this file |
| `data/traffic/synthetic-movements.json`            | Assumed turn shares that let every movement occur under the synthetic Light and Heavy streams of simulation 3.0.1 (KI-38); the legacy streams are untouched and earlier versions do not read this file                                                                            |
| `data/traffic/vehicle-bodies.json`                 | How a simulated vehicle is laid on the ground as one or two rigid bodies by the 3.0.x scene and the footprint detector: the axle points of a rigid vehicle, and the steering axle, kingpin and trailer axles of a tractor and semitrailer. Not read by the engine                 |
| `data/traffic/demand-mix.json`                     | Vehicle, turn and driver mix of arrivals, and the headway rule of the documented demand                                                                                                                                                                                           |
| `data/scenarios/rail-scenarios.json`               | Railroad and failure scenarios (trains, stalls, blockages, detector failure)                                                                                                                                                                                                      |
| `data/site/*.json`                                 | The reconstructed site of simulation 3.0.0: frame and registrations, terrain, track, buildings, vegetation, the lane-level roadway, and the record of every public download ([site reconstruction](../engineering/site-reconstruction.md))                                        |
| `data/site/equipment.json`                         | Roadside equipment located in the lidar and the orthoimage; the existing signal's support type as the requester reports it; the span wire drawn for it (estimated) and the proposed Temple Street signal (assumed) ([signal equipment](../engineering/site-3.0.1-signals.md))     |
| `data/scenarios/train-observations.json`           | Eight observed trains, each kept whole (direction, speed, cars, length)                                                                                                                                                                                                           |
| `data/traffic/rail-equipment.json`                 | Typical lengths of freight equipment, for making up a consist of an observed length                                                                                                                                                                                               |
| `data/reference/gdot-no-build-delay.json`          | GDOT no-build delays per approach and the findings report's model column, used only for comparison                                                                                                                                                                                |
| `data/reference/sources.json`                      | The source registry and the basis and condition vocabularies                                                                                                                                                                                                                      |
| `data/reference/synthetic-reference-geometry.json` | A synthetic reference dataset: the model's own geometry written in the reference-geometry format, to exercise and test the overlay and the review. Not an engine input and not geometry of the real intersection ([reference geometry](../engineering/reference-geometry.md))     |

The engine reads most of these through `src/simulation/parameters.ts`, and the volumes, truck percentages and synthetic
streams directly (`src/simulation/demand.ts`, `src/simulation/state.ts`). Geometry is a property of each simulation:
an engine is built on the geometry set of its version (the model geometry for 1.0.0 and 2.0.0, the site geometry for
3.0.0), and timing, driver, railroad, demand and vehicle parameters are the same on both. `tests/unit/parameters.test.ts` proves the
parameters equal the literals of the legacy engine exactly, the demand mix against the legacy engine's source text,
where those literals stood inside its arrival rules; the regression suite proves that the whole engine, demand
included, reproduces the legacy engine.

## The inputs that matter most and are least certain

These are discussed in [known issues](../engineering/known-issues.md):

- Every position in the model geometry (KI-06), above all the westbound left-turn storage (KI-07) and the distance
  between the tracks and the US 78 stop lines, which set how many vehicles fit between the tracks and the
  intersection.
- The railroad warning time, gate timing and train speeds (KI-08), which set how long preemption lasts and whether the
  track clearance phase empties the tracks in time.
- The controller timing. The placeholder plan is a model value, and the "existing" plans in the studies are Webster
  estimates; the GDOT report gives no field timing (KI-09).
- Driver behaviour, which has not been calibrated to this site (KI-13).

## Changing an assumption

1. Change the value in its data file, keep or update its basis, confidence and sources, and add any new source to
   `data/reference/sources.json`.
2. Increase the data file's `version`. Increase `SIMULATION_VERSION` in `src/simulation/version.ts` if results can
   change.
3. Run `node scripts/docs/assumptions-register.ts` to refresh the register.
4. Regression parity with the legacy engine will fail for any run the value affects. That is expected: record the
   change in `docs/engineering/known-issues.md` (or its change log) and capture new baselines deliberately, as
   described in [regression parity](../architecture/regression-parity.md).
5. Rerun and republish the studies the change affects. Never edit published results.
6. Say in the commit message which value changed, why, from what source, and that results change.
