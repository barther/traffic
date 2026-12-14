# Plan: replacing the model geometry with independently sourced geographic geometry

This is a plan, not a record of work done. Nothing in it has been implemented, no geometry value has been changed and
no study has been run for it. It sets out how the model's geometry, which was fitted to a map capture and a concept
drawing, could be replaced by geometry whose every layer has a source that may be published, without losing the
simulation 2.0.0 baseline and without changing controller behaviour, signal timing, demand or train parameters.

## Where things stand

**How geometry enters the simulation.** The engine is one-dimensional along sixteen paths. Its geometry is a set of
positions in metres along those paths (`data/geometry/model-geometry.json`, read through
`src/simulation/parameters.ts`): stop lines, the track clearance zone, detector zones, the edges of the US 78
intersection, where each turn leaves a through path (`switches`) and where it joins the next (`turns`), plus the
positions the legacy engine wrote as literals inside its rules (`fixedPoints`, KI-16), which the study's geometry
options do not move. Angles and curvature do not enter the engine at all; they exist only in the drawing
(`src/geometry/paths.ts`, `coordinates.ts`), which repeats some of the same numbers as literals.

**What a turn bay is today.** One number: the position where a turning vehicle leaves the through path. Before it, a
vehicle heading for the bay lines up behind the last vehicle in the bay, and waits in the through lane if the bay is
full (`behavior.ts`). At it, the vehicle changes path (`routing.ts`), and it stops being a leader for through traffic
once its rear has passed that position (`routing.ts`, `leaderOf`). The engine therefore treats the whole distance from
the opening to the stop line as storage that is clear of the through lane. A real bay opens with a taper in which a
stopped vehicle still stands partly in the through lane, so **the model cannot currently tell an opening from usable
storage**, and the existing bay-length sensitivity study (KI-07) varied the one number that stands for both.

**What is known to be uncertain.** KI-06 (every position is unverified), KI-07 (westbound left storage), KI-16
(literal positions that do not move with the geometry). A private tracing has been compared with the model and
suggests where the larger differences may lie, but it is not a source the model can be changed from (see
[reference geometry](reference-geometry.md)).

**What exists to build on.** The reference-geometry format with provenance per layer, its reader, the alignment with
the model, the review that measures a dataset against the model (opening, full offset and taper are already taken
separately there), the overlay, and tests that run on synthetic data. Behaviour versions with separately switchable
corrections, regression baselines per version, and a publication step that keeps result sets of different versions
apart.

## Principles

1. **Every layer has a publishable source**, stated in the dataset, before it is used for anything. A layer whose
   terms are unknown stays private and changes nothing.
2. **Reference first, model second.** New geometry enters as a reference dataset, is reviewed against the model, and
   only then is any of it proposed as a model value. Each proposal is a reviewed change to an engineering assumption.
3. **One thing at a time.** A new geometry value, a new engine rule and a new drawing are three different kinds of
   change, and are never made in the same commit or the same simulation version step.
4. **2.0.0 stays.** Simulation 2.0.0 on `sweetwater-model-geometry@1.0.1` remains selectable and its baselines and
   result sets are never regenerated. Results on new geometry are a new result set, published beside the old ones with
   a discrepancy report, as was done for 2.0.0 against 1.0.0.
5. **Not in scope, at any step:** controller logic, signal timing, demand, train parameters, driver behaviour.

## Step 1: sources

Decide, layer by layer, what the geometry may be drawn from. Candidates, each to be confirmed for its terms and for
whether it resolves the feature:

| Source                                                     | Could give                                                                                               | To confirm                                                                    |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| USGS 3DEP lidar (already registered as a source)           | Ground surface, the track bed, road embankments, the crest                                               | Public domain as a federal product; which collection, and its stated accuracy |
| Federal public-domain orthoimagery (for example USDA NAIP) | Pavement edges, lane lines, the track                                                                    | Terms; ground resolution, which may be too coarse for stop bars and tapers    |
| State, regional or county orthoimagery                     | The same at finer resolution, if a suitable collection exists                                            | Whether it exists for this site, and its licence                              |
| GDOT concept report drawings (already a source)            | Right of way, pavement edges at concept level, the proposed condition                                    | It shows no lane lines, stop bars or signal equipment (docs/sources)          |
| As-built or signal plans, if the owner can obtain them     | Stop bars, bays, detector zones, signal heads: the best document source                                  | Availability and permission to publish values read from them                  |
| The requester's own field measurements                     | Stop bar positions, bay opening, end of taper, lane widths: what imagery resolves worst and matters most | A method (wheel or tape from fixed points), and a record of each measurement  |
| OpenStreetMap                                              | Centrelines and lane tags, for cross-checking                                                            | ODbL attribution and share-alike obligations on derived data                  |

Field measurements deserve weight: the quantities that most affect results (where a stop bar is, where a bay opens,
where its taper ends) are short distances along a lane, which a person can measure directly and which imagery at
public resolutions may not resolve.

Deliverable: a short sources decision recorded in `data/reference/sources.json` and `docs/sources/README.md`. No
geometry yet.

## Step 2: registration without the tracing

A dataset has to be placed on the model, and until now the only thing that did so was the private tracing. Establish a
registration from publishable data alone:

- From the lidar ground surface, locate the track bed (it is a sharp ridge away from the road) and the road's
  embankment where it crosses, to fix the crossing point in a local frame; record the rule and its uncertainty.
- State the frame (origin, rotation, vertical datum) in the dataset, and check the transform against an independent
  implementation, as the importer already does for the package.

Deliverable: a public terrain reference dataset (coverage and a height grid or profiles, with provenance) that the
overlay can draw on the model, and a stated uncertainty for the registration. This is the first reference dataset of
the real site that can be shipped with the page. Nothing in the model changes.

## Step 3: an independent reference dataset

Build the layers from the sources chosen in step 1, in the reference format, each with its own provenance: rails,
pavement edges, stop bars, lane lines, lane centre paths with their joins, and the roles the review needs. Where a
layer comes from field measurement, record each measurement (what was measured, from where to where, by what method,
when) so that a value can be traced to it.

Then run the existing review against the model and read the result as what it is: differences between two
descriptions, with the uncertainty of each stated.

Deliverable: `data/reference/<name>.json`, listed in the overlay's shipped datasets; its review, published this time
because every layer may be; an entry in known issues for each difference large enough to matter. Still nothing in
the model changes.

## Step 4: a geometry schema that separates what the engine now merges

Before any value moves, change the shape of the model geometry so that the distinctions the new data has can be
stated. For each turn lane, four separate parameters where there is one today:

| Parameter         | Meaning                                                                                              | Today                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `opening`         | Where a turning vehicle can begin to leave the through lane                                          | `switches.<turn>.at`                              |
| `fullWidth`       | Where the turn lane has reached full width: a vehicle stopped beyond it is clear of the through lane | not represented (equal to `opening`)              |
| `stopBar`         | The turn lane's own stop bar                                                                         | `turns.<turn>.stop`, shared with the through lane |
| storage (derived) | `stopBar − fullWidth`, the length that holds vehicles without blocking the through lane              | `stopBar − opening`                               |

and the taper is `fullWidth − opening`. Likewise:

- a stop bar per approach lane (the model has one northbound line for the left and the through lane, and one line per
  US 78 approach for three lanes), separate from the edge of the intersection it sits before;
- the track clearance zone, the stop bars either side of it and the intersection edges as independent positions, so
  that the storage between the track and US 78 is a stated quantity and not a by-product;
- the length of each turn from its stop bar to the path it joins, which sets clearance, as a parameter and not a
  consequence of a drawing radius;
- every literal of `fixedPoints` (KI-16) expressed relative to the feature it belongs to, so that it moves when the
  feature moves. Without this, moving a stop bar leaves conflict points and reach distances behind.

This step is a pure refactor of the data shape with the values unchanged: `fullWidth` equal to `opening` everywhere,
every derived position reproducing today's number. The proof is the regression suite: 2.0.0 must reproduce its
baselines bit for bit on the reshaped file. A new data `version`, no new simulation version, because no result can
change.

## Step 5: the engine rule for a taper, as its own correction

Introduce the one new behaviour the separated parameters call for, as a separately switchable correction in the
manner of KI-19 to KI-33:

- a turning vehicle that has left the through path keeps counting as a leader for through traffic until its rear has
  passed `fullWidth`, not `opening`;
- a vehicle heading for a bay whose full-width part is occupied queues from `fullWidth` back through the taper and
  then in the through lane, blocking it.

With `fullWidth` equal to `opening` the rule changes nothing, which is its regression test. It gets a known-issue
entry, engineering criteria in `tests/validation` written before it is switched on, and a development simulation
version (listed in `IN_DEVELOPMENT`, so nothing run on it can be published).

Then measure it on the existing geometry alone: a sensitivity study that varies `opening`, `fullWidth` and `stopBar`
separately for the westbound left, the eastbound left and the westbound right. This is the study that answers what
the earlier single-number bay study could not: how much of the delay it found depends on where the bay opens and how
much on how much of it is usable. It needs no new geometry and should precede any.

## Step 6: geographic values, as a selectable geometry set

Only now do values move. Add the independently sourced geometry as a second geometry set beside the existing one,
each value with its basis, confidence and source as the register requires, and make the set a recorded property of a
run alongside the behaviour version:

- the existing set stays the default until a release decision; every published and baseline result keeps naming the
  set it ran on;
- values move in reviewable groups (the track and its stop bars; the US 78 stop bars and intersection size; each
  bay; Temple Street), each group with its own before-and-after study, so that an effect can be attributed;
- structural differences the paths cannot express (for example an approach that is two lanes wide at its stop bar)
  are listed and decided one by one: model it, approximate it with a stated error, or leave it as a known issue.

Release is a new simulation version with its own baselines captured once, the studies re-run and published as a new
result set, and a discrepancy report against 2.0.0 stating which findings change. The findings page says which
geometry each figure rests on.

## Step 7: drawing from the same geometry

Last and independent of results: have both renderers draw paths, markings and stop bars from the geometry set instead
of the literals in `paths.ts` and the ground painter, so the picture and the simulation cannot disagree. The legacy
page's appearance is a regression baseline of its own (`tests/browser/legacy-parity.spec.ts`), so this is done as an
alternative drawing selected with the geometry set, leaving the legacy drawing in place for the legacy set. The
terrain of step 2 and the converted vehicle models ([model assets](model-assets.md)) belong to this step, and to no
earlier one.

## Order, and what each step can change

| Step | Changes results?                             | New simulation version? | Needs before it                  |
| ---- | -------------------------------------------- | ----------------------- | -------------------------------- |
| 1    | No                                           | No                      | The owner's decisions on sources |
| 2    | No                                           | No                      | 1                                |
| 3    | No                                           | No                      | 1, 2                             |
| 4    | No (proved by the regression suite)          | No                      | Nothing; can start now           |
| 5    | Only when the new parameter is given a value | A development version   | 4                                |
| 6    | Yes                                          | Yes, with new baselines | 3, 4, 5                          |
| 7    | No                                           | No                      | 4; 6 for the geographic drawing  |

Steps 4 and 5 do not depend on any new data and are where the work can start. Steps 1 to 3 depend on decisions and
measurements only the owner can supply.

## Decisions needed from the owner

1. Which sources are acceptable (step 1), and in particular whether field measurements can be taken and whether
   as-built or signal plans can be obtained.
2. Whether a two-lane southbound approach at the US 78 stop bar, if the independent data shows one, is to be modelled.
3. When the geographic set becomes the default: at release of the new version, or only after a period in which both
   are published side by side.
4. Whether the model's present geometry, which was itself fitted to a map capture (source `google-maps-capture`),
   needs the same review of its terms as the tracing.
