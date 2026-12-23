# Repository review, December 2026

A review of this repository at commit `f01f536` (simulation 3.1.8, frozen and published), made on 22 December 2026.
It covers the simulation, the 3.1.8 study and how it was published, the tests and CI, the petition service, and the
documents. All delays, queues and waits below are simulated. None is a field measurement.

The published numbers are genuine. A run from a clean checkout reproduces the 3.1.8 study, and the ten-seed figures on
the campaign and technical pages, exactly. The problem is what the numbers are compared with: in the model, traffic
at the existing signal gets stuck in ways that real traffic would not, and that makes the existing signal look worse
than it should, most of all in the morning.

Sections 1 to 6 describe the repository as it was at that commit. [Section 7](#7-what-this-branch-changes) was added
afterwards. It repeats the study on a corrected model of the existing signal, simulation 3.1.9 (in development, not
published), and there the morning saving disappears.

Where a finding can be checked with a command or a test, it is given. Known-issue numbers (KI) refer to
[known issues](../engineering/known-issues.md).

## 1. The morning saving depends on vehicles that get stuck in the existing layout

The 3.1.8 study compares the existing signal (Stage 1) with the redesign (Stage 4). Average delay per vehicle, 2023
morning, one simulated hour per seed, on the ten registered seeds:

| Seed     | Existing: delay | Existing: unserved | Existing: longest first-in-line stop | Redesign: delay | Redesign: unserved |
| -------- | --------------- | ------------------ | ------------------------------------ | --------------- | ------------------ |
| 20261212 | 110.5 s         | 139                | 1,375 s                              | 49.6 s          | 42                 |
| 71       | 71.4 s          | 41                 | 208 s                                | 53.1 s          | 36                 |
| 815      | 90.3 s          | 64                 | 333 s                                | 70.2 s          | 29                 |
| 2137     | 62.8 s          | 83                 | 367 s                                | 45.2 s          | 49                 |
| 4099     | 34.8 s          | 431                | 1,156 s                              | 42.8 s          | 57                 |
| 90210    | 68.6 s          | 65                 | 478 s                                | 60.5 s          | 41                 |
| 31337    | 66.0 s          | 35                 | 157 s                                | 50.9 s          | 31                 |
| 5150     | 166.7 s         | 98                 | 1,665 s                              | 63.2 s          | 27                 |
| 777      | 93.8 s          | 162                | 204 s                                | 83.2 s          | 64                 |
| 123457   | 50.1 s          | 30                 | 205 s                                | 64.0 s          | 59                 |
| **Mean** | **81.5 s**      | **114.8**          |                                      | **58.3 s**      | **43.5**           |

The mean saving is 23.2 s, with a 95% range of ± 24.7 s, and the redesign is better in 8 of 10 hours. The published
study uses the first five seeds: 74.0 s to 52.2 s, a saving of 21.8 ± 30.7 s.

Almost all of it comes from southbound Sweetwater Road, where the model's existing signal averages 418 s of delay per
vehicle. GDOT's concept report gives 19 s for that approach in 2023 (`data/reference/gdot-no-build-delay.json`). The
two are not the same measurement, and GDOT's table may not include the railroad or the short space between the track
and US 78, but a twentyfold gap needs an explanation before the model is shown to an agency.

Three things in the model produce it:

- **A driver turning left never finishes as the light changes.** A southbound or northbound left waits behind the stop
  bar for a gap in oncoming traffic. If none comes, it waits for the next green, and the next. In seed 815 a car waited
  333 s at the bar. Southbound Sweetwater Road has one lane there, so everything behind that car waits too. Real
  drivers pull into the intersection and turn when the oncoming traffic stops. Two such turns per cycle is described
  as accepted practice in a study for the Mountain-Plains Consortium
  (<https://www.ugpti.org/resources/reports/downloads/mpc98-91.pdf>).
- **Trucks waiting before the track are not detected.** A truck or bus too long for the space between the track and US
  78 waits behind the track, where the existing signal is assumed to have no detector. If it is turning left it moves
  off only once its whole way is clear. That mostly happens in the last second of the green, which nothing extends for
  it, so it can wait through the whole hour. The published 1,375 s is one tractor-trailer (seed 20261212, vehicle
  762). Whether a vehicle there is detected is an open question to GDOT already
  ([feasibility findings](2026-12-unified-signal-feasibility-findings.md)).
- **A known lock-up was corrected for the redesign only.** KI-95 (a vehicle standing in the taper of a turn bay beside
  a stopped truck, neither able to move) was corrected in 3.1.7 for the eastbound right turn at Stage 4. The same thing
  happens in the other bays at Stage 1. In seed 4099 it blocked westbound US 78 for most of the hour: 324 of the 431
  unserved vehicles are westbound.

A vehicle that stands for ten minutes or more while the signals keep cycling is stuck, and
`tests/site/standstill.test.ts` treats it as a failure of the model. That test runs on 3.0.1 only. Applied to 3.1.8,
the existing layout fails it in 4 of 20 hours, and the redesign in none:

| Hour         | Vehicle                                    | Stood from |
| ------------ | ------------------------------------------ | ---------- |
| AM, 5150     | tractor-trailer 112, southbound left       | 276 s      |
| AM, 4099     | single-unit truck 203, westbound through   | 443 s      |
| AM, 20261212 | tractor-trailer 762, southbound left       | 1,866 s    |
| PM, 777      | bus 1586, southbound right, on the track\* | 3,125 s    |

Times count from the start of the run, including the five-minute warm-up. \*The bus had crossed the track and was
stopped at the US 78 bar with its rear still on it, facing a tractor-trailer waiting to turn left from US 78.

Two of these hours are in the published five-seed morning result. The technical page puts the wide range down to
variation between seeds; much of it is these two hours.

How much the comparison depends on these rules was tested with rough changes to a scratch copy, ten seeds each. These
show how fragile the result is. They are not replacement figures:

| Existing-layout model, 2023 morning                                   | Existing | Redesign | Saving        | Better in |
| --------------------------------------------------------------------- | -------- | -------- | ------------- | --------- |
| As published                                                          | 81.5 s   | 58.3 s   | 23.2 ± 24.7 s | 8 of 10   |
| KI-95 rule applied to every bay                                       | 75.8 s   | 58.3 s   | 17.5 ± 22.9 s | 9 of 10   |
| and long southbound left-turners sent straight on, in both layouts    | 73.7 s   | 58.1 s   | 15.6 ± 11.4 s | 8 of 10   |
| and one waiting left allowed to finish as its green ends (Stage 1)    | 58.4 s   | 58.1 s   | 0.3 ± 8.7 s   | 5 of 10   |

## 2. The evening result is steadier

In the 2023 evening the redesign is better in all ten registered hours, and in five more on seeds 1001 to 1005 that
were not used to design it. Over the 15 hours the mean delay is 60.0 s with the existing signal and 42.9 s with the
redesign, a saving of 17.2 ± 9.0 s. Leaving out the hour with the stuck bus (seed 777) it is 13.8 ± 6.0 s.

Some of that saving is signal timing rather than layout. The study gives the existing signal placeholder timing. With
the timing this project calculated for it by Webster's method (`existing` in `study/results/published/webster.json`),
its mean delay on the first five seeds is 48.0 s against 40.7 s for the redesign: 7.3 ± 6.4 s.

The evening saving comes from westbound US 78, where the model's existing signal gives 82 s and GDOT 20 s, and from
Temple Street, 233 s against GDOT's 10.7 s. The technical page compares GDOT's figures with simulation 1.0.0 only.
They should be compared with the version whose results are on the page.

## 3. Claims that need a qualifier

- **"Under 90 seconds" and "no stops in the clear zone or the intersection"** hold for the ten seeds the redesign was
  tuned on. On new seeds, `node scripts/site/peak-audit.ts 3.1.8 2023PM 1003` gives a first-in-line stop of 93.5 s on
  Temple Street, and the same command with `2023AM 1002` gives a car that stops in the intersection and the clear
  zone (8.6 s). Average delay on seeds 1001 to 1005 was close to the published figures.
- **The redesign's controller knows more than a real one would.** It uses each vehicle's type and its exact waiting
  time. Detectors in the field would have to supply both.
- **The redesign was studied at 2023 volumes only.** The forecast for 2053 is 43% higher.
- **Average delay leaves out vehicles that were never served.** Unserved vehicles are reported beside it, as the
  project's rules require, but a layout that serves fewer vehicles can show a lower average, as seed 4099 does.

## 4. Tests and releases

- **Nothing guards the 3.1.8 results.** Changing `leftDue` in `data/timing/path-a.json` from 61 to 66 moved the longest
  first-in-line stop in the seed 20261212 morning from 88.5 s to 92.05 s, past the 90 s limit, and none of the 343
  tests run against the change failed. Only 1.0.0 and 2.0.0 have regression baselines.
- **The site acceptance tests run nowhere automatically.** `tests/site/` is in neither `npm test` nor CI.
- **Four of the 151 fail at `f01f536`,** all on simulation 3.0.1.
  - In `tests/site/signal-compliance.test.ts`, "every crossing of a controlled line is authorized" fails at Stage 2 for
    the 2023 morning, the 2023 evening and light synthetic traffic. In the morning hour (seed 20261212, 116.4 s) a
    single-unit truck crosses the US 78 bar on yellow although it could have stopped. That is KI-80, which lets a long
    vehicle clear the track on yellow and was added after the test was written. The other two hours were not traced.
    Whether clearing the track on yellow counts as authorized is an engineering decision, so the criterion has not been
    changed.
  - In `tests/site/standstill.test.ts`, the lock-up without KI-66 is recorded as an expected failure. Later corrections
    mean it no longer happens, so the test now fails because the model passes.
- **A published dataset does not record all of its inputs.** `dataVersions` in the manifest leaves out the redesign's
  own files: `data/timing/path-a.json` and the three Stage 4 geometry files.
- **The ten-seed figures on the pages have no data file.** They are typed into `src/campaign/path-study.ts`,
  `src/campaign/home.ts` and `scripts/site/technical.ts`. They are correct, but nothing checks them.
- **A release can go live before CI finishes.** On 20 December the site was serving the new build at 22:29:48 UTC and CI
  finished at 22:36:44.

## 5. Petition service, before it goes live

Signing is closed in the configuration in this repository. Three points should be settled before it opens: how it
handles a second signature from the same address, how it answers for an address that has already signed, and how it
limits repeated attempts. This repository is public, so the details are not given here. The owner has them.

## 6. Smaller things

- `AGENTS.md` still says simulation 3.0.0 is in development and that nothing run on it is published.
- `docs/findings/README.md` does not mention the 3.1.x results.
- `/api/study` serves the 1.0.0 datasets only.
- `.github/workflows/study.yml` does not offer the `path-a` study.
- `src/ui/controls.ts` has a branch that can no longer be reached (line 50).

## 7. What this branch changes

### A corrected model of the existing signal: simulation 3.1.9, in development

3.1.9 is 3.1.8 with the problems of section 1 corrected. Nothing run on it is published. The pages still show 3.1.8, and
its results do not change.

- A truck beside a trailer in the taper of a turn bay no longer locks with it, whichever bay it is (KI-99).
- Heavy vehicles give way before the outer bend of Temple Street at the existing signal, as they already did in the
  redesign (KI-100).
- The first driver turning left from Sweetwater Road pulls into the intersection and finishes the turn as the light
  changes (KI-101).
- A truck or bus too long to stand between the track and US 78 crosses the track only when it can go on through US 78
  (KI-102).
- A tractor-trailer turning left leaves the railroad stop line behind the last northbound car (KI-104).

The redesign study was run on it with the ten registered seeds, at commit `3723c81`:

```bash
node study/cli.ts run --config study/configs/path-a.json --simulation 3.1.9 --seeds 10 --out <directory>
```

Average delay per vehicle, beside the same ten seeds on 3.1.8:

| 2023 hour | Simulation | Existing signal | Redesign | Saving         | Redesign better in |
| --------- | ---------- | --------------- | -------- | -------------- | ------------------ |
| Morning   | 3.1.8      | 81.5 s          | 58.3 s   | 23.2 ± 24.7 s  | 8 of 10            |
| Morning   | 3.1.9      | 46.8 s          | 58.3 s   | -11.5 ± 11.6 s | 2 of 10            |
| Evening   | 3.1.8      | 62.0 s          | 43.6 s   | 18.4 ± 12.7 s  | 10 of 10           |
| Evening   | 3.1.9      | 47.9 s          | 43.9 s   | 4.0 ± 4.5 s    | 7 of 10            |

**On this model the redesign saves no time in the morning, and the evening saving is small and uncertain.** The 95%
range of the morning saving is -23.1 to 0.1 s, so the redesign more likely costs time there. The range of the evening
saving is -0.5 to 8.4 s. No vehicle was stuck in any of the 40 hours: the longest stood 383 s.

| Delay on 3.1.9           | Eastbound US 78 | Westbound US 78 | Northbound Sweetwater | Southbound Sweetwater | Temple Street | Unserved vehicles |
| ------------------------ | --------------- | --------------- | --------------------- | --------------------- | ------------- | ----------------- |
| Morning, existing signal | 39.6 s          | 24.7 s          | 26.8 s                | 115.4 s               | 140.6 s       | 32.5              |
| Morning, redesign        | 71.0 s          | 32.6 s          | 61.9 s                | 53.9 s                | 54.9 s        | 43.3              |
| Evening, existing signal | 27.1 s          | 52.9 s          | 26.5 s                | 45.2 s                | 231.8 s       | 46.1              |
| Evening, redesign        | 36.9 s          | 45.1 s          | 48.7 s                | 48.2 s                | 52.1 s        | 38.9              |

Temple Street gains in both hours, and southbound Sweetwater Road in the morning. Northbound Sweetwater Road and
eastbound US 78 lose in both, and eastbound US 78 is the busiest approach in the morning.

Two things still speak for the redesign. Temple Street's delay falls from 141 s to 55 s in the morning and from 232 s to
52 s in the evening. And with the redesign no vehicle stopped on the track. At the existing signal 26 did, for two
seconds or more, in the ten morning hours, and none in the evening. The longest time first in line in these hours was
90 s with the redesign and 434 s at the existing signal.

### Which correction matters

The morning result was taken apart, one correction after another. Each row adds to the one above it, so the size of a
step depends on the order. The redesign's side is the 3.1.8 study in every row:

| Model of the existing signal, 2023 morning                           | Existing signal | Saving         | Redesign better in | Hours with a stuck vehicle |
| -------------------------------------------------------------------- | --------------- | -------------- | ------------------ | -------------------------- |
| 3.1.8                                                                | 81.5 s          | 23.2 ± 24.7 s  | 8 of 10            | 3                          |
| and the lock-ups corrected (KI-99, KI-100, KI-102)                   | 69.5 s          | 11.3 ± 21.2 s  | 6 of 10            | 4                          |
| and the first left waits inside the intersection (KI-101)            | 55.8 s          | -2.4 ± 27.3 s  | 2 of 10            | 2                          |
| and a tractor-trailer starts behind the last northbound car (KI-104) | 46.8 s          | -11.5 ± 12.0 s | 2 of 10            | 0                          |

The first step corrects defects. The other two replace one assumption about drivers with another.

### What it does not settle

- **KI-101 and KI-104 are assumptions.** Nobody has watched this intersection for them. A peak hour there would show
  whether drivers turning left from Sweetwater Road wait inside the intersection, and whether a truck held before the
  track gets a green light. If drivers wait behind the bar, the second row of the table above is the closer one.
- **The existing signal still has placeholder timing.** With the timing calculated by Webster's method (section 2) it
  averages 50.3 ± 11.2 s in the evening, on the ten seeds. In two of those hours a bus could not turn right past the
  first car in the westbound left bay. That is probably a fault of the model too, and it is not corrected (KI-106). In
  the other eight hours the two layouts are equal, 43.7 s and 43.6 s.
- **The model's existing signal is still far slower than GDOT's table:** 115 s against 19 s for southbound Sweetwater
  Road in the morning, and 141 s against 11 s for Temple Street. The two are not the same measurement (section 1).
- **One lock-up is known and not corrected:** long vehicles in the mouth of Temple Street (KI-105). It did not happen in
  these hours.

### Every hour on 3.1.9

| Seed     | Morning, existing | Morning, redesign | Evening, existing | Evening, redesign |
| -------- | ----------------- | ----------------- | ----------------- | ----------------- |
| 20261212 | 61.7 s            | 53.3 s            | 52.0 s            | 44.2 s            |
| 71       | 41.5 s            | 53.1 s            | 50.4 s            | 42.0 s            |
| 815      | 53.1 s            | 70.2 s            | 43.5 s            | 38.8 s            |
| 2137     | 41.4 s            | 45.2 s            | 51.4 s            | 42.5 s            |
| 4099     | 52.5 s            | 42.8 s            | 32.8 s            | 37.9 s            |
| 90210    | 36.5 s            | 63.8 s            | 50.0 s            | 57.5 s            |
| 31337    | 47.5 s            | 50.9 s            | 49.8 s            | 43.8 s            |
| 5150     | 52.4 s            | 63.0 s            | 44.2 s            | 45.0 s            |
| 777      | 38.5 s            | 83.2 s            | 52.5 s            | 42.3 s            |
| 123457   | 42.5 s            | 57.5 s            | 52.6 s            | 45.4 s            |

### Other changes

- **The published 3.1.x results are guarded.** `tests/regression/frozen-versions.test.ts` repeats 15 minutes of the
  redesign study on 3.1.5, 3.1.7 and 3.1.8 and compares every figure with runs recorded at `f01f536`. The `leftDue`
  change of section 4 now fails it.
- **A stuck run is no longer published unnoticed.** From 3.1.9 every run reports the longest time a vehicle stood still,
  and `publish` refuses a batch in which that was ten minutes or more (KI-103). `tests/site/standstill-study.test.ts`
  runs the hours of section 1 on 3.1.9, and `node scripts/site/standstill.ts 3.1.8 1 2023AM 5150` measures an hour of
  any version.
- **The technical page lists the new issues as open.** Its results are from 3.1.8, so an issue that only a later version
  corrects stays in the "Open" list there.
- **The manifest records the redesign's own data files.**
- **The outdated expected failure is replaced.** `tests/site/standstill.test.ts` shows the lock-up without KI-66 again,
  by leaving out the later corrections that hid it.
- `AGENTS.md`, the introduction of the known issues and the index of findings say which versions are published, and the
  branch of `src/ui/controls.ts` that nothing could reach is gone.

### Left for the owner

- **What the pages say about the existing signal.** The campaign and technical pages show 3.1.8. Until 3.1.9 or a later
  version is checked, frozen and published, their figures for it include hours with stuck vehicles. The technical page
  also says that the 95% interval of the evening saving is "entirely above zero". On 3.1.9 it is not.
- **Whether a long vehicle may clear the track on yellow** (KI-80). Three site tests fail until that is decided.
- **The rest of sections 3 to 6:** the qualifiers, the site suite in CI, the ten-seed figures without a data file, the
  release order, the study workflow, `/api/study` and the petition service.

## What was checked and what was not

Run for this review at `f01f536`: type check, lint, formatting, a production build, `npm audit` (no findings), the site
suite (147 passed, 4 failed), and exact reproduction of the 3.1.8 study on five and ten seeds. The unit, integration,
safety, validation, regression and browser tests were taken from CI, where they pass for that commit.

Not checked: train and failure scenarios on 3.1.8, the Python scripts that build the site data, and most of
`src/view5`.
