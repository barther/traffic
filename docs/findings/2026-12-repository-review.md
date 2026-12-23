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
published). There the morning saving disappears, and the evening saving falls from 18 s to 5 s.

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
  it, so it can wait for many cycles. One tractor-trailer stood there for 21 minutes (seed 20261212, vehicle 762) and
  one for 28 (seed 5150, vehicle 112). The published 1,375 s is all the time the first of them was first in line.
  Whether a vehicle there is detected is an open question to GDOT already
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
- **The red-light check does not know the redesign's left arrows.** The compliance observer (`src/site/compliance.ts`)
  goes by the through light, but since 3.1.0 the lefts from Sweetwater Road have arrows of their own in the redesign.
  The command below reports four drivers entering on red, and all four had a green arrow. The site suite runs the
  observer on 3.0.0 and 3.0.1 only, so it says nothing about the redesign of 3.1.x. In four whole hours of the study
  (one on 3.1.8, three on 3.1.9) the observer reported 103 of 11,546 crossings. All 103 were on the driver's own green
  arrow, and no two vehicles on conflicting paths overlapped.

  ```bash
  node scripts/site/compliance-audit.ts --versions 3.1.8 --stages 4 --profiles 2023AM --seeds 20261212 --minutes 3
  ```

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
- The first driver turning left from Sweetwater Road pulls into the intersection, one at a time in each direction, and
  finishes the turn as the light changes. A tractor-trailer does not (KI-101).
- A truck or bus too long to stand between the track and US 78 crosses the track only when its way through US 78 is free
  and there is room beyond it (KI-102).
- A tractor-trailer that waits three minutes before the track for a chance to turn left goes straight ahead (KI-104).
- A vehicle that has rolled a little over its line waits there, like any other, while its way through the junction is
  taken. This one applies to the redesign too (KI-107).

This is the second form of 3.1.9. The first was studied at commit `3723c81`. Two reviews of this branch then found four
faults in it, two in how vehicles move and two in what is counted, and questioned its rule for tractor-trailers. Testing
the changes turned up one more fault, which 3.1.8 has as well (KI-107). The entries of KI-101 to KI-104 and KI-107 in
the [known issues](../engineering/known-issues.md) say what was wrong. The redesign study was run again with the ten
registered seeds, at commit `c33bb1e`:

```bash
node study/cli.ts run --config study/configs/path-a.json --simulation 3.1.9 --seeds 10 --out <directory>
```

Average delay per vehicle, beside the same ten seeds on 3.1.8:

| 2023 hour | Simulation | Existing signal | Redesign | Saving        | Redesign better in |
| --------- | ---------- | --------------- | -------- | ------------- | ------------------ |
| Morning   | 3.1.8      | 81.5 s          | 58.3 s   | 23.2 ± 24.7 s | 8 of 10            |
| Morning   | 3.1.9      | 48.1 s          | 57.6 s   | -9.5 ± 9.9 s  | 3 of 10            |
| Evening   | 3.1.8      | 62.0 s          | 43.6 s   | 18.4 ± 12.7 s | 10 of 10           |
| Evening   | 3.1.9      | 48.8 s          | 43.6 s   | 5.2 ± 4.1 s   | 8 of 10            |

**The redesign increased average morning delay in these runs. The evening benefit depends on traffic and the assumed
timing of the existing signal.** The 95% range of the morning saving is -19.4 to 0.4 s. The range of the evening saving
is 1.1 to 9.2 s, against the placeholder timing of the existing signal. Better timing and new seeds both make it smaller
(see "What it does not settle"). The first form gave -11.5 ± 11.6 s and 4.0 ± 4.5 s. No vehicle was stuck in any of the
40 hours: the longest stood 248 s.

| Delay on 3.1.9           | Eastbound US 78 | Westbound US 78 | Northbound Sweetwater | Southbound Sweetwater | Temple Street | Unserved vehicles |
| ------------------------ | --------------- | --------------- | --------------------- | --------------------- | ------------- | ----------------- |
| Morning, existing signal | 44.6 s          | 25.2 s          | 29.0 s                | 105.9 s               | 136.4 s       | 34.1              |
| Morning, redesign        | 70.8 s          | 32.8 s          | 59.9 s                | 52.5 s                | 54.6 s        | 45.4              |
| Evening, existing signal | 28.8 s          | 52.9 s          | 26.7 s                | 48.8 s                | 232.8 s       | 48.0              |
| Evening, redesign        | 36.6 s          | 44.4 s          | 49.1 s                | 47.8 s                | 52.5 s        | 35.3              |

Temple Street gains in both hours, southbound Sweetwater Road in the morning and westbound US 78 in the evening.
Northbound Sweetwater Road and eastbound US 78 lose in both, and westbound US 78 in the morning. Eastbound US 78 is the
busiest approach in the morning.

What still speaks for the redesign, in the same ten mornings and ten evenings:

- **Temple Street.** Its average delay falls from 136 s to 55 s in the morning and from 233 s to 53 s in the evening,
  and the delay does not show all of it. In the model of the existing signal a driver who finds no gap within a minute
  at the stop sign gives up the left and turns right. That rule is an assumption, as old as the model. In the ten
  mornings 296 drivers did so, of about 500 who want that left, and in the ten evenings 257 of about 650. With the
  redesign none did. No study reported this before 3.1.9 (`gaveUp`).
- **The track.** With the redesign no vehicle stopped on it. At the existing signal 26 did, for two seconds or more, in
  the ten morning hours, and 1 in the evening. All of the morning ones are alike: there is room for one car between the
  track and US 78, and a second driver followed the first over and stopped on the track. The model assumes that six
  drivers in ten do that, in both layouts.
- **The intersection.** With the redesign no vehicle stood in it for a second or more. At the existing signal 42 did in
  the mornings and 15 in the evenings, by the corrected count. In the mornings 29 of them were lefts still waiting
  inside when their light turned red, for 5 s at most: they come with the assumption that drivers wait there.
- **Waiting.** The longest time first in line was 90 s with the redesign and 268 s at the existing signal.

### Which correction matters

The morning result was taken apart, one correction after another. Each row adds to the one above it, so the size of a
step depends on the order. The redesign's side is the 3.1.8 study in the first row and the 3.1.9 study in the others:

| Model of the existing signal, 2023 morning                           | Existing signal | Saving        | Redesign better in | Hours with a stuck vehicle |
| -------------------------------------------------------------------- | --------------- | ------------- | ------------------ | -------------------------- |
| 3.1.8                                                                | 81.5 s          | 23.2 ± 24.7 s | 8 of 10            | 3                          |
| and the lock-ups corrected (KI-99, KI-100, KI-102, KI-107)           | 75.0 s          | 17.4 ± 23.0 s | 7 of 10            | 4                          |
| and the first left waits inside the intersection (KI-101)            | 55.4 s          | -2.2 ± 26.0 s | 2 of 10            | 2                          |
| and a tractor-trailer gives up the left after three minutes (KI-104) | 48.1 s          | -9.5 ± 9.9 s  | 3 of 10            | 0                          |

The first step corrects defects. The other two replace one assumption about drivers with another, and the larger of them
is KI-101: a driver who waits inside the intersection and turns as the light changes.

The rule for tractor-trailers matters in two hours only. Three such trucks want to turn left from southbound Sweetwater
Road in the twenty hours at the existing signal, in the mornings with seeds 20261212 and 5150, and all three gave up.
The other eighteen hours have none, so the rule cannot change them. In the eight mornings without such a truck the
existing signal averages 45.2 s and the redesign 57.6 s, a saving of -12.4 ± 11.8 s. With a give-up after one minute
instead of three, the ten mornings average 47.3 s, and with five minutes 49.7 s.

### What it does not settle

- **Whether drivers turning left from Sweetwater Road wait inside the intersection (KI-101).** This decides the morning
  result, and nobody has watched this intersection for it. If they wait behind the bar, the second row of the table
  above is the closer one. In its six hours without a stuck vehicle the redesign saves 7.7 ± 17.0 s, which settles
  nothing either way. An hour of watching the morning peak would show what drivers do, and also what a tractor-trailer
  does that is held before the track (KI-104).
- **How much the redesign saves in the evening.** Five seeds that were not used while 3.1.9 was made (1001 to 1005) were
  run afterwards. On them the redesign saves 1.4 ± 6.9 s in the evening and is better in 2 of 5 hours. In the morning it
  costs 5.8 ± 7.5 s and is better in none. Over all fifteen seeds it saves 3.9 ± 3.2 s in the evening and costs
  8.3 ± 6.5 s in the morning.
- **The existing signal still has placeholder timing.** With the timing calculated by Webster's method (section 2) it
  averages 45.5 s in the evening, on the ten seeds. The redesign then saves 1.8 ± 5.9 s, which may be nothing. In the
  morning it averages 44.2 s, and the redesign costs 13.5 ± 8.9 s. How the real signal is timed is not known.
- **The model's existing signal is still far slower than GDOT's table:** 106 s against 19 s for southbound Sweetwater
  Road in the morning, and 136 s against 11 s for Temple Street. The two are not the same measurement (section 1).
- **One lock-up is known and not corrected:** long vehicles in the mouth of Temple Street (KI-105). It did not happen in
  these hours.

### Every hour on 3.1.9

| Seed     | Morning, existing | Morning, redesign | Evening, existing | Evening, redesign |
| -------- | ----------------- | ----------------- | ----------------- | ----------------- |
| 20261212 | 55.1 s            | 52.5 s            | 52.6 s            | 44.2 s            |
| 71       | 40.5 s            | 53.1 s            | 49.8 s            | 42.4 s            |
| 815      | 50.3 s            | 70.1 s            | 44.5 s            | 38.3 s            |
| 2137     | 34.3 s            | 45.2 s            | 46.8 s            | 41.0 s            |
| 4099     | 56.5 s            | 42.0 s            | 36.5 s            | 37.3 s            |
| 90210    | 48.9 s            | 63.8 s            | 50.4 s            | 57.5 s            |
| 31337    | 47.6 s            | 51.2 s            | 53.9 s            | 44.1 s            |
| 5150     | 64.2 s            | 63.0 s            | 47.6 s            | 43.8 s            |
| 777      | 42.9 s            | 77.8 s            | 47.0 s            | 42.3 s            |
| 123457   | 40.7 s            | 57.5 s            | 58.7 s            | 45.4 s            |

The five seeds run afterwards:

| Seed | Morning, existing | Morning, redesign | Evening, existing | Evening, redesign |
| ---- | ----------------- | ----------------- | ----------------- | ----------------- |
| 1001 | 53.3 s            | 58.1 s            | 38.4 s            | 40.0 s            |
| 1002 | 39.0 s            | 41.8 s            | 48.0 s            | 40.1 s            |
| 1003 | 47.1 s            | 63.6 s            | 45.1 s            | 49.0 s            |
| 1004 | 35.1 s            | 37.0 s            | 45.8 s            | 39.0 s            |
| 1005 | 41.2 s            | 44.2 s            | 35.8 s            | 38.2 s            |

On everything else they agree with the ten. No vehicle was stuck: the longest stood 232 s. Temple Street gains in all
ten hours, from 102 s to 48 s in the morning and from 124 s to 54 s in the evening. At the existing signal 17 vehicles
stopped on the track and 20 in the intersection. With the redesign none stopped on the track. The two exceptions of
section 3 return on 3.1.9: a truck stops in the intersection in the morning of seed 1002, and a driver waits 93.5 s
first in line on Temple Street in the evening of seed 1003.

```bash
node study/cli.ts run --options '{"simulation":"3.1.9","stage":1,"profile":"2023AM","plan":"placeholder","seed":1001}'
node scripts/site/peak-audit.ts 3.1.9 2023AM 1001   # the redesign
```

### Other changes

- **The published 3.1.x results are guarded.** `tests/regression/frozen-versions.test.ts` repeats 15 minutes of the
  redesign study on 3.1.5, 3.1.7 and 3.1.8 and compares every figure with runs recorded at `f01f536`. The `leftDue`
  change of section 4 now fails it.
- **A stuck run is no longer published unnoticed.** From 3.1.9 every run reports the longest time a vehicle stood still,
  in the railroad studies too, and `publish` refuses a batch in which that was ten minutes or more, or in which a run
  does not say (KI-103). `tests/site/standstill-study.test.ts` runs the hours of section 1 on 3.1.9, and
  `node scripts/site/standstill.ts 3.1.8 1 2023AM 5150` measures an hour of any version.
- **The technical page lists the new issues as open.** Its results are from 3.1.8, so an issue that only a later version
  corrects stays in the "Open" list there.
- **The pages say that 3.1.8 overstates the time saved.** `/demo` and `/study/findings` still give its figures over ten
  seeds: a saving of 23.2 ± 24.7 s in the morning and 18.4 ± 12.7 s in the evening, with vehicles left unserved down
  from 114.8 to 43.5 and from 72.2 to 38.0. A note above them now says why that is too favorable, and in words which way
  3.1.9 goes. It gives no figure of 3.1.9, because nothing run on a version in development is published. `/`, `/study`
  and `/data` say so too, `/demo` warns that a truck gets stuck in its live run, and `/data` has the commands that find
  the stuck vehicles. The two exceptions of section 3 to "under 90 seconds" and "no stops in the intersection" are on
  the pages as well.
- **The manifest records the redesign's own data files.**
- **The outdated expected failure is replaced.** `tests/site/standstill.test.ts` shows the lock-up without KI-66 again,
  by leaving out the later corrections that hid it.
- `AGENTS.md`, the introduction of the known issues and the index of findings say which versions are published, and the
  branch of `src/ui/controls.ts` that nothing could reach is gone.

### Left for the owner

- **When 3.1.9 or a later version is published, and the text of the pages until then.** The pages show 3.1.8, and their
  note is a draft. On 3.1.9 the savings are -9.5 ± 9.9 s and 5.2 ± 4.1 s. The unserved vehicles rise from 34.1 to 45.4
  in the morning and fall from 48.0 to 35.3 in the evening. Three statements about the redesign hold on the same ten
  seeds of 3.1.9: Temple Street saves time in all 20 pairs of runs, no vehicle stops on the track or in the
  intersection, and nobody waits 90 s first in line (the longest is 89.8 s). The last two have exceptions on other seeds
  (section 3). The story on the home page describes one hour of 3.1.8. In it three Temple Street drivers give up the
  left in five minutes, southbound waits reach 1 min 37 s, and 43 vehicles are stopped 25 s after the train arrives. In
  the same hour of 3.1.9 it is one driver, 2 min 11 s and 16 vehicles. A merge to `main` goes live at once (section 4).
- **Whether a long vehicle may clear the track on yellow** (KI-80). Three site tests fail until that is decided.
- **The rest of sections 3 to 6:** the other qualifiers, the site suite in CI, the ten-seed figures without a data file,
  the release order, the study workflow, `/api/study` and the petition service.

## What was checked and what was not

Run for this review at `f01f536`: type check, lint, formatting, a production build, `npm audit` (no findings), the site
suite (147 passed, 4 failed), and exact reproduction of the 3.1.8 study on five and ten seeds. The unit, integration,
safety, validation, regression and browser tests were taken from CI, where they pass for that commit.

Checks at `c33bb1e`, the commit used for the ten-seed comparison, included type checking, lint, formatting,
a production build and every test suite, the site suite and the browser tests included. The only failures are the three
of `signal-compliance.test.ts` in section 4. Nine minutes of each of the thirteen earlier versions, at all four stages
and with trains, match `f01f536` step by step. CI runs on pull requests, and all 23 checks passed on this branch at
`3839aa6`. The text of the pages came after that.

After the KI-104 timer fix in `b22ebb5`, we repeated the two registered Stage 1 morning hours with left-turning
tractor-trailers. Average delays still matched the table above at 55.1 s for seed 20261212 and 64.2 s for seed 5150.
The model recorded one and two truck diversions respectively. Neither run reached the ten-minute standstill threshold.

Not checked: train and failure scenarios on 3.1.8, the Python scripts that build the site data, and most of
`src/view5`.
