# The signal equipment of the 3.0.1 scene

What the scene of simulation 3.0.1 draws of the traffic signals, their supports and the Temple Street stop control, and
what each part of it rests on. It records two corrections of the drawing, [KI-46](known-issues.md) (the existing signal
was drawn on mast arms) and [KI-47](known-issues.md) (the proposed Temple Street signal was misplaced and incomplete).

None of this is simulated and none of it changes a simulated result: the scene shows what the engine's displayed
indications say (`displayedIndications`, `src/signals/display.ts`) on equipment whose position the engine does not
read. Nothing here was measured in the field, and nothing here uses private or commercial imagery: the sources are the
USGS lidar, the USDA NAIP orthoimage, and one report by the requester.

The data is `data/site/equipment.json` (version 2.0.0). The rules are in `src/site/actors/placements.ts`, the drawing in
`src/site/actors/equipment.ts`, and what changes with the plan stage in `src/site/stage.ts`.

## What each part rests on

| Part                                                               | Basis        | From                                                                                        |
| ------------------------------------------------------------------ | ------------ | ------------------------------------------------------------------------------------------- |
| The two crossing gate masts, the railroad cabinet                  | measured     | Lidar returns standing above the ground, with their shadows in the orthoimage               |
| The tall pole on the south-east corner (14.8 m)                    | measured     | Lidar                                                                                       |
| The pole in the north-west quadrant (7.3 m, within 15 %)           | estimated    | Its shadow in the orthoimage; no lidar return                                               |
| The pole between the track and US 78 east of Sweetwater Road       | estimated    | Its shadow in the orthoimage (7.1 m, within 15 %)                                           |
| Two groups of objects hanging over the intersection                | estimated    | Lidar returns 7.0 m and 6.1 to 6.5 m above the pavement with nothing below: read as heads   |
| **That the existing signal hangs from span wire**                  | **reported** | The requester, from local observation (`requester-site-observation`)                        |
| Which poles the wires run between; which wire carries which heads  | estimated    | Fitted to the poles and the two groups above (below)                                        |
| A pole on the south-west corner                                    | estimated    | Not in any source; added so that one wire has an end                                        |
| Where each head hangs along its wire                               | estimated    | Rule: over the continuation of the lane it controls                                         |
| Sag, clearance, tether wire, pole top                              | assumed      | Design values, `spanWire` in the equipment file                                             |
| The Temple Street stop sign (stages 1 to 3)                        | estimated    | Not visible in the imagery or the lidar; the engine models Temple Street as stop-controlled |
| The proposed Temple Street signal: two poles, one span, five heads | assumed      | Conceptual design assumptions; no design exists in the sources                              |
| That the stop sign and three stop bars go at stage 4               | assumed      | The unified-intersection concept as the owner sets it out                                   |

## The existing signal at US 78 (stages 1 to 4)

### Before the correction

On the base commit of 3.0.1 (`4172b94`), measured by running its placement rules on its data:

| What                     | As drawn before                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| Support type in the data | `unresolved`                                                                                    |
| Supports drawn           | Four mast arms, 18.2, 11.9, 19.1 and 13.4 m long (westbound, eastbound, northbound, southbound) |
| Their poles              | The 14.8 m south-east pole and the 7.3 m north-west pole, two arms each                         |
| Height of a head         | One fixed height for each arm (5.9 to 6.5 m to the middle of the head), 0.7 m below the arm     |
| Northbound heads         | 30.3 and 32.8 m beyond their stop lines                                                         |

A cantilever of 12 to 19 m does not stand at this intersection, and the requester reports that the signal is wire-hung.

### What is drawn now

Span wire. The equipment file records the support type as reported, and the arrangement as estimated:

- **`span-northwest-southeast`**, 34.8 m, from the north-west pole to the south-east pole. The western group of lidar
  objects lies 0.33 m from this line, 7.4 m from the north-west pole, over the continuation of the westbound
  right-turn lane. It carries the three westbound faces.
- **`span-northeast-southwest`**, 37.9 m, from the pole between the track and US 78 through the eastern group of lidar
  objects (0.01 m from the line by construction: the south-west pole was put on it) to the added south-west pole,
  which stands 2 m outside the junction outline behind the south-west kerb return. It carries the three eastbound
  faces, the two northbound faces and the two southbound faces.

Why two diagonals: it is the simplest arrangement of wires between roadside poles that passes over both groups. One
diagonal alone leaves the eastern group 6.0 m from any wire. A box span on the located poles passes neither group: the
western group is 5.5 m from a north-side wire and 3.4 to 5.7 m from a west-side wire, the eastern group 7.0 m from an
east-side wire. **This is a fit, not an as-built record.** The wires are not visible in any public source, the two
shadow-located poles may not be the signal's poles, and a different arrangement cannot be excluded. A signal plan in
the public record would settle it.

Which wire carries which approach follows from how far each approach's lanes pass under each wire beyond their stop
lines: the northbound through lane passes under the north-west to south-east wire less than 10 m beyond its stop line
and under the other 14.6 m beyond it. That is an inference too.

Checks against the lidar, which the arrangement was not fitted to in height: with the assumed sag and clearance the top
of the modelled head nearest the western group is 7.04 m above the pavement (lidar returns: 6.9 to 7.0 m), and the top
of the one nearest the eastern group is 6.94 m (lidar returns: 6.1 to 6.5 m).

### Unresolved

- **The heights of two poles.** The spans need their messenger attached 8.60 m and 9.09 m above the ground at the
  poles. The north-west and north-east poles are recorded as 7.3 and 7.1 m tall from the lengths of their shadows
  (within 15 %, so at most 8.4 and 8.2 m). They are drawn 8.90 and 9.39 m tall, and their placements say so
  (`recordedHeight`). Either the shadow heights are low, or these are not the poles the wires hang from.
- **The westbound left-turn face** hangs 12.06 m beyond its stop line, 0.13 m short of 40 ft, in this arrangement.
- **Whether there is a tether wire.** One is drawn; no source shows either wire.
- **The cabinet 2.7 m from the north-west pole** is recorded as unresolved between a signal controller cabinet and
  railroad or utility equipment. A wire passes over it more than 8 m up.

## The proposed Temple Street signal (stage 4 only)

**Conceptual design assumptions.** No design of the unified signal's equipment exists in the sources. The positions
below are what the scene draws so that the proposal can be looked at from a driver's seat; they are recorded in the
equipment file with condition `proposed` and basis `assumed`, and the page says that the Temple Street signal is a
conceptual design assumption, not a design.

### Before the correction

On the base commit, at stage 4:

| What                              | As drawn before                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Supports                          | Two mast arms, 7.0 m (Temple Street faces) and 5.9 m (southbound face)                                                       |
| Southbound entry control          | One head, **2.0 m beyond its stop line**, its middle 5.75 m above the road: 66 degrees above the eye of a driver at the line |
| Temple Street faces               | Two, 13.1 m beyond the stop line                                                                                             |
| Northbound repeater at Temple     | **Not drawn**                                                                                                                |
| How the scene knew it was stage 4 | From the presence of Temple Street indications in the view                                                                   |
| Stop sign and interior stop bars  | The stop sign was hidden at stage 4; every stop bar stayed painted                                                           |

The cause of the 2.0 m: the rule put a head where its lane's centre line, continued, left the Temple Street junction
outline, and 2 m beyond. The southbound lane's stop line is on that outline's far side as the lane sees it.

### What is drawn now

One span of wire, 26.3 m, across Sweetwater Road south of Temple Street, about 16 m north of the track centreline,
between two proposed poles:

- **`pole-temple-east`**, in the ground between Temple Street and the track: 3 m outside the south-east corner of the
  mouth of Temple Street.
- **`pole-temple-west`**, about 5 m beyond the shoulder on the west side of Sweetwater Road: the span runs from the
  east pole over the point 17 m beyond the Temple Street stop line on that lane's line, so that the Temple Street
  faces hang straight ahead of that approach, and ends 4.5 m farther on.

It carries, from east to west, the northbound repeater, the two southbound faces and the two Temple Street faces, 2.5
to 4.2 m apart. The southbound repeater and the northbound entry control are the existing faces at US 78.

How the requirements of the proposal were applied:

- **Approach geometry.** Each head hangs where the line of its lane passes under the wire, and is aimed at the middle
  of that lane at its stop line. The northbound repeater has no stop line of its own: it hangs over the line from the
  end of the northbound lane at the track to the start of the northbound lane north of Temple Street.
- **The crest of the crossing.** In the lidar ground the road at the track (318.78 m) is 1.2 m higher than at the
  southbound stop line north of Temple Street, 1.0 m higher than at the Temple Street stop line and 0.1 to 0.6 m higher
  than at the stop lines of US 78. Clearances are computed over the lidar ground under each head, and the tether wire
  is checked along its whole length: its lowest point over the ground is 5.37 m up.
- **A driver's view.** Every controlling face is 14.3 to 18.7 m beyond its stop line (at least 12.2 m, 40 ft), within
  2.5 m of its lane's line and within 20 degrees of it as seen from the stop line, and 16 to 20 degrees above the
  horizontal for an eye 1.2 m above the stop line (the faces of the existing signal: 14 to 21 degrees; the tests allow
  25).
- **The railroad's equipment.** No wire and no head is within 10 m of a gate mast (the nearest wire is 12.9 m from the
  southbound mast and 14.5 m from the northbound one; the gate arms are under 10 m long) or within 5 m of the railroad
  cabinet. The poles are 14.5 and 17.1 m from the nearest gate mast.

## The design values of a span

Assumptions, recorded in the equipment file (`spanWire`) with basis `assumed`:

| Value                         | Used  | Why                                                                                                  |
| ----------------------------- | ----- | ---------------------------------------------------------------------------------------------------- |
| Sag at mid-span               | 5 %   | The figure signal span wire is commonly designed to hang with. The wire is drawn as a parabola       |
| Least clearance               | 5.2 m | 17 ft to the lowest part of any head (the lower edge of its backplate) and to the tether at mid-span |
| Tether below messenger        | 1.6 m | A four-section housing (1.42 m) on a 0.18 m hanger; a three-section head hangs on a 0.53 m hanger    |
| Pole top above the attachment | 0.3 m |                                                                                                      |

The messenger of each span is attached at one height above the ground at both poles: the lowest, to 5 cm, at which
every head on it has the clearance. Two wires that cross are clamped where they cross, so the lower is raised to meet
the other. That gives attachments 8.60 m (both north-west to south-east and the Temple Street span) and 9.09 m
(north-east to south-west) above the ground, and clearances from 5.24 to 6.45 m: a head near a pole hangs higher than
one at the middle of a span, as the lidar also shows. The top of the highest housing is 7.65 m above the pavement.

Heads are drawn at the size of real hardware: 300 mm lenses in sections 356 mm apart, with backplates. Wires are drawn
25 mm and 15 mm thick, about two and a half times real size, so that they show at all.

## Which head shows which face

One table in code for every stage: `SIGNAL_HEADS` in `src/site/actors/placements.ts` (`headTable()` lists it head by
head). The key is a key of `displayedIndications(S)`; the scene lights what that function returns for it and decides
nothing. `SB` is the unified signal's southbound head (`TS`) at stage 4 and the US 78 southbound head (`XS`) at stages 1
to 3: `display.ts` decides that, not the table.

A head over a lane that carries one turn reads the face of that turn: `EBL` over the eastbound left-turn lane, `WBL`
over the westbound left-turn lane, `WBR` over the westbound right-turn lane (KI-40). Each is the shared arrow or ball
except while the engine holds that turn, when it shows the hold, so the driver under it is never shown "go" for a
movement that is held. The eastbound right-turn lane turns away from the crossing, is never held, and reads `M`.

| Head                      | Hangs over lane    | Face               | Key at stages 1 to 3 | Key at stage 4 | Role at stage 4                    | Beyond its stop line | Lowest part above the pavement |
| ------------------------- | ------------------ | ------------------ | -------------------- | -------------- | ---------------------------------- | -------------------- | ------------------------------ |
| `head-us78w-eb-left-EBL`  | `us78w-eb-left`    | four-section arrow | EBL                  | EBL            | primary                            | 20.7 m               | 5.39 m                         |
| `head-us78w-eb-through-M` | `us78w-eb-through` | three-section ball | M                    | M              | primary                            | 17.7 m               | 5.41 m                         |
| `head-us78w-eb-right-M`   | `us78w-eb-right`   | three-section ball | M                    | M              | primary                            | 14.4 m               | 5.73 m                         |
| `head-us78e-wb-left-WBL`  | `us78e-wb-left`    | four-section arrow | WBL                  | WBL            | primary                            | 12.1 m               | 5.25 m                         |
| `head-us78e-wb-M`         | `us78e-wb`         | three-section ball | M                    | M              | primary                            | 15.5 m               | 5.41 m                         |
| `head-us78e-wb-right-WBR` | `us78e-wb-right`   | three-section ball | WBR                  | WBR            | primary                            | 19.2 m               | 5.84 m                         |
| `head-sww-s-nb-left-NLA`  | `sww-s-nb-left`    | four-section arrow | NLA                  | NLA            | primary (northbound entry)         | 13.9 m               | 5.49 m                         |
| `head-sww-s-nb-XN`        | `sww-s-nb`         | three-section ball | XN                   | XN             | primary (northbound entry)         | 14.6 m               | 5.36 m                         |
| `head-sww-x-sb-us78-SBL`  | `sww-x-sb-us78`    | four-section arrow | SBL                  | SBL            | repeater of `sweetwater-sb-temple` | 21.6 m               | 5.96 m                         |
| `head-sww-x-sb-us78-SB`   | `sww-x-sb-us78`    | three-section ball | SB                   | SB             | repeater of `sweetwater-sb-temple` | 23.9 m               | 6.45 m                         |
| `head-sww-n-sb-SB`        | `sww-n-sb`         | three-section ball | (not there)          | SB             | primary (southbound entry)         | 14.3 m               | 5.33 m                         |
| `head-sww-n-sb-2-SB`      | `sww-n-sb`         | three-section ball | (not there)          | SB             | primary (southbound entry)         | 15.6 m               | 5.24 m                         |
| `head-sww-x-nb-XN`        | `sww-x-nb`         | three-section ball | (not there)          | XN             | repeater of `sweetwater-nb-us78`   | 8.8 m past the track | 5.25 m                         |
| `head-temple-wb-TL`       | `temple-wb`        | three-section ball | (not there)          | TL             | primary                            | 15.3 m               | 5.55 m                         |
| `head-temple-wb-TR`       | `temple-wb`        | three-section ball | (not there)          | TR             | primary                            | 18.7 m               | 6.35 m                         |

The pairs of the unified intersection:

| Direction  | Entry control (vehicles stop here)                         | Repeater (nobody stops here)             | Key  |
| ---------- | ---------------------------------------------------------- | ---------------------------------------- | ---- |
| Southbound | `sweetwater-sb-temple`, north of Temple Street (two faces) | `sweetwater-sb-us78`, the ball at US 78  | `SB` |
| Northbound | `sweetwater-nb-us78`, the ball at US 78                    | `sweetwater-nb-temple`, at Temple Street | `XN` |

A repeater's ball has the same key as the ball of the control it repeats, so the two cannot show different
indications. The southbound left-turn arrow at US 78 (`SBL`) hangs with the southbound repeater at stage 4; `display.ts`
derives it from the same southbound head, so it flashes yellow only while the entry control is green and is red
whenever the entry control is red. The northbound left-turn arrow (`NLA`) is a head of its own at US 78, where that
turn is made, and is not part of a pair.

Known display defects are not touched by this: KI-01, KI-02 and KI-24 are about what `display.ts` returns, and the
scene shows what it returns.

## What the place looks like by stage

| What                                         | Stages 1 to 3     | Stage 4                                           |
| -------------------------------------------- | ----------------- | ------------------------------------------------- |
| Existing signal at US 78 on span wire        | drawn             | drawn                                             |
| Temple Street stop sign                      | drawn (estimated) | not drawn                                         |
| Proposed Temple Street span, poles and heads | not drawn         | drawn (conceptual)                                |
| Southbound stop bar north of Temple Street   | painted           | painted: the southbound stop line of the proposal |
| Southbound stop bar at the track             | painted           | not painted                                       |
| Southbound stop bar at US 78                 | painted           | not painted                                       |
| Northbound stop bar before the track         | painted           | not painted                                       |
| Northbound stop bars at US 78                | painted           | painted                                           |
| Temple Street stop bar                       | painted           | painted: that approach's signal stop line         |
| US 78 stop bars                              | painted           | painted                                           |

The Temple Street bar stays because the engine stops Temple Street traffic at the same line at every stage
(`lineOf`, `src/simulation/routing.ts`: `K.tStop`). `tests/unit/site-signals.test.ts` checks, against the engine, that
the bars left at stage 4 are the stop lines `lineOf` uses there and that the southbound line moves from the US 78 bar
to the bar north of Temple Street.

The scene takes the stage from the view it is given (`SiteView.stage`), not from the indications. Pressing a stage
button repaints the parts of the roadway where a bar comes or goes and shows or hides the equipment; nothing is loaded
again.

**For the owner to decide.** The engine still holds vehicles before the track when the gates are down at stage 4, at
the place where the bar at the track is no longer painted. Whether the proposal needs a stop line ahead of the gates is
a design question this drawing does not answer.

## How it is checked

- `tests/unit/site-signals.test.ts`: the data records span wire as reported and the proposal as assumed; every support
  is a wire between two poles with its tether; every head is on its wire, at least 1.5 m from its neighbours and from
  the poles; facing, clearance on the lidar ground and on flat ground, distance from the gate masts and the railroad
  cabinet; the head table and the pairing; the arrangement by stage, against the engine's stop lines.
- `tests/site/signal-infrastructure.test.ts` (`npm run test:site`): the acceptance criteria "existing signal support
  type: span wire", "proposed Temple signal support type: span wire", "paired signal inconsistencies: 0" over sustained
  stage-4 runs of the 3.0.1 engine (three seeds, both documented design hours, two trains each), and the geographic
  alignment of every controlling head with the stop line the engine uses.
- `tests/browser/site-signals.spec.ts`: on the running page, the equipment drawn at stage 1 and stage 4, that nothing
  floats (the widest gap between a hanger and its wire, a head and its tether, a wire and its pole is under a
  micrometre), the brightness of the pavement where each interior stop bar is before and after the stage changes, that
  every face shows `displayedIndications` for its key, and that it all follows the stage buttons without a reload.
