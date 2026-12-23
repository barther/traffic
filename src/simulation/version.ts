// Versions of the simulation engine's behaviour (not of the page or the package). A version changes only when a change
// can alter a simulated result; the regression baselines, the study manifests and the published datasets record it.
//
//   1.0.0  Behaviour-preserving TypeScript migration of the legacy engine (legacy core SHA-256 bf0256c6...), defects
//          included. Kept selectable for good: it reproduces the legacy engine and every result published under it.
//   2.0.0  The correctness release, the default: 1.0.0 plus the corrections below, each tied to its known issue
//          (docs/engineering/known-issues.md).
//   3.0.0  In development: the geographic reconstruction (docs/engineering/site-reconstruction.md). 2.0.0's rules on
//          the site geometry set (the positions along the paths derived from the reconstructed site), plus the
//          corrections that geometry calls for, each as its own switch (so far KI-34, the taper of a turn lane, and
//          KI-35, trains drawn from the observed ones). Its set of corrections can still change, it has no baselines,
//          and nothing run on it is published.
//
//   3.0.1  In development: 3.0.0 plus the corrections of the physical-correctness review (vehicles of different paths
//          sharing pavement, movements the synthetic demand never sent, one simulation-time crossing sequence, and
//          what that review finds about signal compliance), each as its own switch and tied to its known issue.
//          3.0.0 stays selectable beside it so that each correction can be measured against what it corrects.
//
// Every correction is a separate switch, so its effect can be measured on its own; a version is a fixed set of them.
// A version also names the geometry set it runs on (VERSION_GEOMETRY): the positions along the paths are an input of
// the engine like its rules, and a result is the result of both.
import type { GeometrySetName } from './types.ts';

/** The corrections of the correctness release, by known issue. */
export const CORRECTIONS = {
  'KI-19':
    'Every seed of a replicated study set gets its own copy of the scripted events; the legacy set applied them to the first seed only.',
  'KI-27':
    'The tracks are checked at every step from 0.4 s before a train arrives until it has cleared the crossing. A vehicle on them once the train has arrived stops the run; one there only in the 0.4 s before arrival is counted (trackMargin) and the run goes on.',
  'KI-28':
    'With the upstream detection failed, the unified signal releases Sweetwater after US 78 only through the timed clearance (K.faultClear), counted as unverified, never straight from US 78.',
  'KI-29':
    'The unified signal looks for a northbound vehicle standing in the clear zone at every step and raises the alarm for it, not only in the clearance state when Temple Street is next; southbound vehicles reach the alarm as before.',
  'KI-30':
    "The scorecard's stalled-vehicle test passes only once both vehicles that waited behind the stall, the southbound vehicle and the Temple Street left turn, have been served.",
  'KI-31':
    "The study reports each train's recovery separately: one cut short by the next train's call is a censored observation (it took at least the time until that call), and trains whose recoveries overlap are also reported as one congestion episode.",
  'KI-32':
    "Moving the page's recall slider re-runs only the stage 2 column of the scorecard; the other stages' queued tests and the test in progress are kept.",
  'KI-33':
    'A scorecard test judges the vehicle it sent, not the most recently tracked one, and the page disables the controls that change a test scenario while a test runs on the map.',
  'KI-34':
    'A vehicle that has moved into a turn lane keeps holding the through lane until its rear has passed the point where the turn lane is full width, not the point where it opens; a full bay therefore queues back through its taper, blocking the through lane, and then in the through lane. Where the geometry does not separate the two points (the model set), nothing changes.',
  'KI-35':
    'Every train is one of the observed trains (data/scenarios/train-observations.json), drawn whole from a seeded stream of its own: its direction, speed and length stay together. A train asked for in a direction is drawn from the observations of that direction. The legacy engine ran one made-up consist at one speed per direction.',
  'KI-36':
    'A path that is one lane on the ground with another is that lane in the engine. The eastbound right and the northbound left enter on their through path and leave it where their turn lane opens, like the other US 78 turns; under the unified signal a Temple Street right turn shares the one existing lane until the proposed right-turn lane opens. Arrivals of two streams that enter one lane enter it one behind the other.',
  'KI-37':
    'A vehicle knows where it and the others are on the ground (data/geometry/site-ground.json) and keeps its body out of theirs whatever path each is on: looking along its own line, it follows the body of a vehicle of another path that it would meet heading the same way, and does not enter the body of any other or the space a moving one needs to stop in. The vehicle ahead on its own path is the one whose rear is nearest, not the one whose front is.',
  'KI-38':
    'Under synthetic traffic every movement the geometry permits can occur: southbound vehicles also turn right and left at US 78 and left into Temple Street, northbound vehicles also turn right at US 78 and into Temple Street, turns from US 78 onto northbound Sweetwater can go on into Temple Street, and Temple Street lefts also turn at US 78, by assumed shares (data/traffic/synthetic-movements.json). Arrival times, headways and vehicle types are the legacy streams unchanged, and a plan that prohibits southbound lefts applies to synthetic traffic too.',
  'KI-39':
    'Demand is accounted for by movement: every arrival is counted as requested for each movement of its route, and then as restricted (refused by a configured prohibition, which the legacy engine dropped uncounted), waiting at the edge, admitted, diverted, completed or in progress. No vehicle moves differently.',
  'KI-40':
    'A face never shows "go" for a movement the engine holds: while the turn lock holds the eastbound left and the westbound right (railroad preemption, a zone hold) their faces show red, and under a plan that prohibits or protects a left at the unified signal its face does not flash. What vehicles do is unchanged; what is displayed, and the summary of permissions at the unified signal, change.',
  'KI-41':
    'A vehicle that must yield yields to traffic that is physically in the way: a conflicting vehicle that is standing or still gathering speed and could reach the conflict point within the gap, one still turning onto the lane being crossed or joined, and any part of a vehicle still on the conflict point; nobody drives into a vehicle across its path; and a vehicle that has passed every crossing of its path is in the way of nobody, though it stands inside the junction outline. The gap rules read a present speed and a single path, so lefts turned in front of a queue released by the same green and Temple Street drivers pulled out in front of vehicles turning onto Sweetwater Road.',
  'KI-42':
    'At the existing signal a southbound driver who leaves the mouth of Temple Street clear stops at the bar painted north of it. The rule stopped such a driver where a left into Temple Street begins, 2.6 m past that bar on the site, so vehicles stood over a painted stop bar.',
  'KI-44':
    'The crossing stays closed to road vehicles until the gate arms are up again after a train (gateRise seconds from the release of preemption, data/timing/railroad.json), and a train called while they are still going up closes it again at once. The legacy engine reopened the crossing the moment preemption was released, with the arms still down.',
  'KI-48':
    'A vehicle is on the tracks if any part of it is, on whatever path it now is: a tractor-trailer that has begun to turn at US 78 or into Temple Street with its trailer still across the tracks is seen by the train-arrival check and counted when it stands there. The legacy checks read the southbound and northbound paths only.',
  'KI-49':
    'Choosing a timing plan on the page restarts the stage under it, so that a plan which prohibits a movement applies to every vehicle, not only to the arrivals after the change: a left generated before a lefts-prohibited plan was chosen went on to turn on the red arrow.',
  'KI-50':
    'The study runner loses no train: a train called while another is being served (which the engine refuses) waits and is called as soon as the crossing is free, and how long it waited is reported (trainCalls). Each train is recorded when it is called and when its gates rise at the step it happens, not at the next five-second sample, so two trains close together are not taken for one.',
  'KI-51':
    'What a study reports starts with the measured period: the number of Sweetwater cycles and the time the zone is held no longer include the warm-up.',
  'KI-55':
    'The zone alarm ends a Sweetwater or Temple Street green that is running when it is raised: the controller goes at once to the clearance, and from it to US 78. The legacy controller read the alarm only in the clearance state and at US 78, so a green it came during ran its course, up to the longest green of the movement, into the zone the alarm had just locked out.',
  'KI-56':
    'At stages 1 to 3 a left out of Temple Street waiting at the red southbound signal at US 78 is held there like any southbound left, and no longer stops a northbound right turn on red into the eastbound lane. KI-41 as first made treated only a vehicle that had come down Sweetwater Road as held, so a Temple Street left at the red signal kept the northbound right waiting for as long as it stood there.',
  'KI-57':
    'At the existing signal a southbound driver who leaves the mouth of Temple Street clear and can no longer stop at the bar painted north of it stops where drivers stopped before KI-42, 2.6 m on, if it still can. KI-42 as first made gave that driver the bar or nothing, so a driver 0.5 to 3 m short of the bar at 5 to 7 m/s ran past both and stopped in the mouth of Temple Street.',
  'KI-58':
    'Under the unified signal with the northbound left on its green arrow only (K.nlProt), a driver who can no longer stop when the arrow ends goes on, as at the end of any green. The rule stopped every northbound left at its line the moment the arrow ended, whatever its speed, so drivers in the last metres were brought to rest in one step.',
  'KI-59':
    'The northbound left arrow clears through its yellow when its protected interval ends, even while the northbound through green is still up, and only then may flash yellow: green, yellow, then red or flashing yellow. The legacy arrow went from green to flashing yellow for as long as the through green outlasted the protected phase, a step at least, so a protected turn became permissive with no yellow.',
  'KI-60':
    'A vehicle that must hold because another is across its path ahead holds at the nearest such point it can still stop for, the hold points of every crossing ahead compared, and a vehicle too long to stand short of a crossing beyond the track looks ahead to the bar before the track. The legacy rule took the first occupied crossing of the list, which is ordered by where the paths meet and not by where a vehicle holds, and looked only as far ahead as the crossing itself.',
  'KI-61':
    'Under the unified signal, after a train, the controller holds the phases that send traffic over the track (Sweetwater both ways and the Temple Street left) in the all-red until the gate arms are up, as the turns from US 78 toward the crossing are held (KI-44). The legacy controller released them as soon as US 78 had cleared, 3 to 6 s before the arms were up, with the flashers still running. An assumption of this model about the proposed controller, not a documented feature of it.',
  'KI-62':
    'A study option that sets the length of a US 78 left-turn bay (wlBay, elBay) moves the point where the lane is full width with the point where it opens, so the taper keeps its length, on a geometry set that states that point (the site set); a bay shorter than its taper is refused. The legacy option moved the opening alone: a longer bay stretched the taper, and a shorter one could put the opening beyond the full-width point.',
  'KI-63':
    "A congestion episode that a later train joins is not cleared until that train's gates rise: a run that ends while the later train is at the crossing reports the episode with no clearing time. The legacy record kept the earlier train's clearing time.",
  'KI-64':
    'The face of a turn the engine holds (the eastbound left, the westbound right) clears through its yellow when the hold begins under a "go" face, then stays red for the whole hold, whatever US 78 does meanwhile; under a plan that holds the northbound left, its arrow shows yellow only after its green; the frame on which a run halts shows the same faces. With KI-40 alone a held face went from green or a flashing arrow straight to red, and showed yellow whenever US 78 cleared during a hold (red, yellow, red). Display only: no vehicle reads the faces.',
  'KI-65':
    'The site queue discharge scorecard starts with four waiting eastbound lefts and fourteen opposing cars at their lines. The old arrival times let lefts leave before the arrow.',
  'KI-66':
    "A vehicle that was committed to a junction when it passed onto its next path stays committed, and keeps its way through, until its rear has passed the join, even where it is still short of the next junction's line. A tractor-trailer turning left out of Temple Street at stages 1 to 3 lost its claim the moment its front joined the southbound lane, stood at the track with its trailer across the northbound lane, and a car turning in beside it stood in the ground the trailer would sweep: neither could move again, and the whole junction stopped with them.",
  'KI-67':
    'Cross-path distance checks use the current body. A cached position from far upstream could hide an eastbound right turn from through traffic.',
  'KI-68': 'A Temple right keeps origin TR while entering on TL, so its completion on NB counts toward the scorecard.',
  'KI-69':
    'Tracked cars declare their turn before admission so requested and completed movements refer to the same route.',
  'KI-70':
    'For study sensitivity only, the ground follows the through line to the selected opening. The site taper offsets are applied there and the full-width offsets are resampled to meet the original stop line. This is hypothetical geometry, not a surveyed design. Default lines are unchanged.',
  'KI-71':
    'The unified controller skips an eastbound left request while the railroad lock holds it, both leaving MAIN and leaving clearance. Westbound calls still receive service.',
  'KI-72':
    'Projected positions use the same join offset and easing distance as occupied positions, including the Temple right onto northbound Sweetwater.',
  'KI-73':
    'A northbound right on red yields to an articulated westbound left on its protected arrow, ready to turn permissively, or already turning. Their swept paths overlap before either has room to clear.',
  'KI-74': 'A moving leader does not hide a further ground obstruction from braking.',
  'KI-75': 'A northbound vehicle occupies the Temple conflict until its rear passes.',
  'KI-76': 'Check stopping distance at the actual Temple bar when choosing the fallback line.',
  'KI-77': 'Use at least the default Temple maximum for interactive plans under sustained demand.',
  'KI-78': 'Count assured moving-leader clearance at the southbound crossing on green.',
  'KI-79': 'Use Temple southbound green with US 78 red for KI-78 at Stage 4.',
  'KI-80': 'Allow committed southbound long vehicles to clear the tracks on yellow at the existing signal.',
  'KI-81': 'Adjust tractor paths on the four US 78 lefts and the opposing northbound right.',
  'KI-82':
    'Preserve committed claims inside side clearance, hold Temple stop departures for TE turns, and hold turning semis back for Temple departures.',
  'KI-83': 'Keep a northbound right trailer on its approach until it reaches the eastbound join.',
  'KI-84': 'Model the proposed Sweetwater centre turn lane and south-widened Temple approach in stage 4.',
  'KI-85': 'Serve the two protected left arrows independently of the Sweetwater through heads in stage 4.',
  'KI-86': 'Use queue-responsive US 78 timing and a bounded recovery plan after rail preemption in Path A.',
  'KI-87': 'Extend the Path A US 78 left-turn bays with widened departures and rebalance recovery service.',
  'KI-88': 'Stagger the Temple bars and refine the Temple-bound tractor sweep on the limited US 78 layout.',
  'KI-89': 'Test a queue-triggered westbound protected left during Stage 4 PM rail hold.',
  'KI-90': 'Combine the staggered Temple layout with US 78 storage and recovery service.',
  'KI-91': 'Bound ordinary Path A service cycles and check protected-arrow clearance.',
  'KI-92': 'Reserve green for queued approaches while retaining protected-arrow clearance.',
  'KI-93': 'Yield before opposing heavy vehicles meet on the outer Temple bend.',
  'KI-94': 'End one US 78 left independently before releasing the peak through lane.',
  'KI-95': 'Keep the eastbound US 78 approach moving at the turn bay.',
  'KI-96': 'Check the northbound turn path before entering US 78.',
  'KI-97': 'Reserve clearance time before a waiting movement is due.',
  'KI-98': 'Request northbound service when the evening queue reaches the left-turn bay entrance.',
  'KI-99':
    'KI-95 for every turn bay at every stage: a trailer still in the taper is not the vehicle ahead of a through vehicle whose front is past the full-width point and ahead of the trailer rear. KI-95 made this for the eastbound right of the proposed layout only, so the same two trucks stood beside each other for good at the existing signal.',
  'KI-100':
    'KI-93 at every stage: heavy vehicles meeting on the outer Temple Street bend yield before it at the existing signal as they do on the proposed layout. The bend is the same road in both.',
  'KI-101':
    'At the existing signal the first driver turning left from Sweetwater Road goes into the intersection on the green and waits there for a gap, or for the oncoming traffic to stop when its green ends. The next one stays behind the bar until the first has gone, and a tractor-trailer never goes in. A driver used to wait behind the bar, so in steady oncoming traffic no left was made at all, and the southbound one held the only southbound lane. The delay of one that goes in is counted until it leaves the place where it waits, and it counts as stopped in the intersection once its light is red or anything but the gap keeps it there.',
  'KI-102':
    'At the existing signal a southbound vehicle too long to stand between the track and the bar at US 78 leaves the railroad stop line only when its way through US 78 is free (for a left, as far as where it waits inside, KI-101) and there is room to leave US 78 or the vehicle ahead is moving on, and holds that way from there. It used to look only for room beyond the track, so a bus turning right met a tractor-trailer waiting to turn left, was kept at the bar with its rear on the tracks, and neither could move.',
  'KI-103':
    'Every study run reports the longest time a vehicle stood still, and publishing refuses a batch in which one stood for ten minutes or more unless told to record it. A run in which a vehicle is stuck measures the stuck vehicle, not the layout.',
  'KI-104':
    'At the existing signal a combination truck turning left from Sweetwater Road that finds no gap for three minutes, first in line before the track, gives up the left and goes straight ahead. Its trailer would stand on the track if it waited inside the intersection (KI-101), and nothing it stands on extends the green, so it could wait there for the rest of the hour with everything behind it. Every study run reports the drivers who gave up a turn, this one and the left out of Temple Street.',
  'KI-107':
    'KI-37 also for a vehicle that has rolled over its stop line by no more than the 0.2 m that still counts as standing at it: it does not enter a junction while something is in its way through it. It used to be let go from 5 cm past the line. A bus that had started a right turn on red onto US 78 and stopped again went on, up to a car standing at the front of the westbound left bay, in its way. Neither could move, and as the signal waits for the intersection to clear, nor could anything else.',
} as const satisfies Record<string, string>;

export type CorrectionId = keyof typeof CORRECTIONS;

/** The behaviour versions the engine can run, each with the corrections it applies. */
const previousVersions = {
  '1.0.0': [] as CorrectionId[],
  '2.0.0': ['KI-19', 'KI-27', 'KI-28', 'KI-29', 'KI-30', 'KI-31', 'KI-32', 'KI-33'] as CorrectionId[],
  '3.0.0': ['KI-19', 'KI-27', 'KI-28', 'KI-29', 'KI-30', 'KI-31', 'KI-32', 'KI-33', 'KI-34', 'KI-35'] as CorrectionId[],
  // 3.0.0's corrections, then its own (appended as each is made).
  '3.0.1': [
    'KI-19',
    'KI-27',
    'KI-28',
    'KI-29',
    'KI-30',
    'KI-31',
    'KI-32',
    'KI-33',
    'KI-34',
    'KI-35',
    // Physical occupancy and demand (docs/engineering/site-3.0.1-occupancy.md).
    'KI-36',
    'KI-37',
    'KI-38',
    'KI-39',
    'KI-40',
    'KI-41',
    'KI-42',
    'KI-44',
    // From the review of the combined 3.0.1: state transitions.
    'KI-48',
    'KI-49',
    'KI-50',
    'KI-51',
    // From the review of 3.0.1 against the code after it.
    'KI-55',
    'KI-56',
    'KI-57',
    'KI-58',
    'KI-59',
    'KI-60',
    'KI-61',
    'KI-62',
    'KI-63',
    'KI-64',
    // From the review of 3.0.1 after the corrections above.
    'KI-65',
    'KI-66',
    'KI-67',
    'KI-68',
    'KI-69',
    'KI-70',
    'KI-71',
    'KI-72',
    'KI-73',
    'KI-74',
    'KI-75',
    'KI-76',
    'KI-77',
    'KI-78',
    'KI-79',
    'KI-80',
    'KI-81',
    'KI-82',
    'KI-83',
  ] as CorrectionId[],
} as const;

const frozen317 = [
  ...previousVersions['3.0.1'],
  'KI-84',
  'KI-85',
  'KI-86',
  'KI-87',
  'KI-88',
  'KI-89',
  'KI-90',
  'KI-91',
  'KI-92',
  'KI-93',
  'KI-94',
] as CorrectionId[];

export const SIMULATION_VERSIONS = {
  ...previousVersions,
  '3.1.0': [...previousVersions['3.0.1'], 'KI-84', 'KI-85'] as CorrectionId[],
  '3.1.1': [...previousVersions['3.0.1'], 'KI-84', 'KI-85', 'KI-86'] as CorrectionId[],
  '3.1.2': [...previousVersions['3.0.1'], 'KI-84', 'KI-85', 'KI-86', 'KI-87'] as CorrectionId[],
  '3.1.3': [...previousVersions['3.0.1'], 'KI-84', 'KI-85', 'KI-86', 'KI-87', 'KI-88'] as CorrectionId[],
  '3.1.4': [...previousVersions['3.0.1'], 'KI-84', 'KI-85', 'KI-86', 'KI-87', 'KI-88', 'KI-89'] as CorrectionId[],
  '3.1.5': [
    ...previousVersions['3.0.1'],
    'KI-84',
    'KI-85',
    'KI-86',
    'KI-87',
    'KI-88',
    'KI-89',
    'KI-90',
  ] as CorrectionId[],
  '3.1.6': [
    ...previousVersions['3.0.1'],
    'KI-84',
    'KI-85',
    'KI-86',
    'KI-87',
    'KI-88',
    'KI-89',
    'KI-90',
    'KI-91',
  ] as CorrectionId[],
  '3.1.7': frozen317,
  '3.1.8': [...frozen317, 'KI-95', 'KI-96', 'KI-97', 'KI-98'] as CorrectionId[],
  '3.1.9': [
    ...frozen317,
    'KI-95',
    'KI-96',
    'KI-97',
    'KI-98',
    'KI-99',
    'KI-100',
    'KI-101',
    'KI-102',
    'KI-103',
    'KI-104',
    'KI-107',
  ] as CorrectionId[],
};
export type SimulationVersion = keyof typeof SIMULATION_VERSIONS;

/**
 * The geometry set each version runs on (src/simulation/parameters.ts builds it). 'model' is the schematic geometry of
 * the legacy engine (data/geometry/model-geometry.json), which 1.0.0 and 2.0.0 keep for good.
 */
export const VERSION_GEOMETRY: Readonly<Record<SimulationVersion, GeometrySetName>> = {
  '1.0.0': 'model',
  '2.0.0': 'model',
  '3.0.0': 'site',
  '3.0.1': 'site',
  '3.1.0': 'site',
  '3.1.1': 'site',
  '3.1.2': 'site',
  '3.1.3': 'site',
  '3.1.4': 'site',
  '3.1.5': 'site',
  '3.1.6': 'site',
  '3.1.7': 'site',
  '3.1.8': 'site',
  '3.1.9': 'site',
};

/**
 * The version an engine runs when none is named: the default of the study runner, the API and the scorecard, and
 * the version the published corrected results are of. The interactive page opens PAGE_SIMULATION_VERSION instead.
 */
export const SIMULATION_VERSION: SimulationVersion = '2.0.0';

// The campaign and interactive site use the frozen site model. Keep
// the schematic runner's compatibility default separate from this choice.
export const PAGE_SIMULATION_VERSION: SimulationVersion = '3.1.8';

/**
 * Versions still in development: their set of corrections can still change, so nothing run on them is published
 * (study/runner/publish.ts refuses it). A version leaves this list in the change that releases it.
 */
export const IN_DEVELOPMENT: readonly SimulationVersion[] = [
  '3.0.0',
  '3.0.1',
  '3.1.0',
  '3.1.1',
  '3.1.2',
  '3.1.3',
  '3.1.4',
  '3.1.6',
  '3.1.9',
];

/** The version that reproduces the legacy engine and the results published before the correctness release. */
export const LEGACY_SIMULATION_VERSION: SimulationVersion = '1.0.0';

/** SHA-256 of the legacy engine text that version 1.0.0 reproduces. */
export const LEGACY_CORE_SHA256 = 'bf0256c6f6c14cebd80fbbe71c5ae06596a5b2092a202eacbadc6c08fa82775d';

export function isSimulationVersion(v: unknown): v is SimulationVersion {
  return typeof v === 'string' && Object.hasOwn(SIMULATION_VERSIONS, v);
}

/** How an engine behaves: its version, the corrections that version applies and the geometry set it runs on. */
export interface Behavior {
  readonly version: SimulationVersion;
  readonly corrections: readonly CorrectionId[];
  readonly geometry: GeometrySetName;
  has(id: CorrectionId): boolean;
}

/** The behaviour of a version (the default when none is given). Throws on a version the engine does not know. */
export function behaviorOf(version: SimulationVersion = SIMULATION_VERSION): Behavior {
  if (!isSimulationVersion(version))
    throw new Error(
      `Unknown simulation version '${String(version)}'. Known: ${Object.keys(SIMULATION_VERSIONS).join(', ')}`,
    );
  const corrections = SIMULATION_VERSIONS[version];
  const set = new Set<CorrectionId>(corrections);
  return { version, corrections, geometry: VERSION_GEOMETRY[version], has: (id) => set.has(id) };
}
