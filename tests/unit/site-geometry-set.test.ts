// The site geometry set (data/geometry/site-geometry.json) and the engine on it: the data file is what its generator
// derives from the lane model today, every value says what it rests on, the positions are in the order the place has
// them, simulations 1.0.0 and 2.0.0 are untouched by it, and simulation 3.0.0 runs on it at every stage. These are
// software checks. Whether an arrangement meets an engineering criterion on this geometry is for tests/safety and
// tests/validation.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import siteData from '../../data/geometry/site-geometry.json' with { type: 'json' };
import modelData from '../../data/geometry/model-geometry.json' with { type: 'json' };
import registry from '../../data/reference/sources.json' with { type: 'json' };
import { SITE_GEOMETRY, loadSite, siteGeometryText } from '../../scripts/geometry/site-geometry.ts';
import { createSim } from '../../src/simulation/engine.ts';
import { FIXED, buildConstants, buildGeometry, buildSwitches, buildTurns } from '../../src/simulation/parameters.ts';
import { runOne } from '../../src/simulation/matrix.ts';
import { TESTS, testApplies } from '../../src/simulation/scorecard.ts';
import { VERSION_GEOMETRY, behaviorOf } from '../../src/simulation/version.ts';
import { legacyCore } from '../support/legacy.ts';

interface Entry {
  value: number | number[];
  unit: string;
  path: string;
  condition: string;
  basis: string;
  confidence: string;
  sources: string[];
  description: string;
}

/** Every value of the data file, with its dotted path. */
function entries(): [string, Entry][] {
  const out: [string, Entry][] = [];
  const walk = (o: unknown, path: string): void => {
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return;
    if ('value' in o) out.push([path, o as Entry]);
    else for (const [k, v] of Object.entries(o)) walk(v, path ? `${path}.${k}` : k);
  };
  for (const section of [
    'parameters',
    'pathLengths',
    'perPath',
    'crossings',
    'turns',
    'switches',
    'fixedPoints',
  ] as const)
    walk(siteData[section], section);
  return out;
}

describe('site geometry set: the data file', () => {
  it('is current: what scripts/geometry/site-geometry.ts derives from the lane model, the movements and the track', () => {
    expect(readFileSync(SITE_GEOMETRY, 'utf8'), 'run node scripts/geometry/site-geometry.ts').toBe(siteGeometryText());
  });

  it('names the data it was derived from', () => {
    expect(siteData.derivedFrom).toEqual(loadSite().ids);
    expect(siteData.derivedFrom.model).toBe(`${modelData.id}@${modelData.version}`);
  });

  it('every value records unit, condition, basis, confidence, sources and what it is', () => {
    const all = entries();
    expect(all.length).toBeGreaterThan(95);
    for (const [path, e] of all) {
      expect(e.unit, path).toBe('m');
      expect(['existing', 'proposed', 'model'], path).toContain(e.condition);
      expect(['measured', 'derived', 'estimated', 'assumed', 'unresolved'], path).toContain(e.basis);
      expect(e.confidence, path).toMatch(/^(low|medium|high|n\/a)$/);
      expect(e.sources.length, path).toBeGreaterThan(0);
      for (const s of e.sources) expect(Object.keys(registry.sources), path).toContain(s);
      expect(e.description.length, path).toBeGreaterThan(30);
      for (const v of Array.isArray(e.value) ? e.value : [e.value]) expect(Number.isFinite(v), path).toBe(true);
    }
  });

  it('a mechanism of the model is marked assumed and cites the model; nothing measured or derived cites it alone', () => {
    // An assumption made for 3.0.0 itself (the side clearance of the side-by-side scenario) cites the record of those.
    const own = ['perPath.flareMargin'];
    for (const [path, e] of entries()) {
      if (own.includes(path)) {
        expect([e.basis, e.sources], path).toEqual(['assumed', ['site-model-assumption']]);
        continue;
      }
      if (e.basis === 'assumed' && e.condition !== 'existing') expect(e.sources, path).toContain('legacy-model');
      if (e.basis === 'measured') expect(e.sources, path).not.toContain('legacy-model');
      if (e.basis !== 'assumed') expect(e.sources.join(), path).not.toBe('legacy-model');
      if (e.condition === 'proposed') expect(e.basis, path).toBe('assumed');
    }
  });

  it('the positions of the proposed unified signal are exactly these, all marked proposed and assumed', () => {
    const proposed = entries()
      .filter(([, e]) => e.condition === 'proposed')
      .map(([p]) => p)
      .sort();
    expect(proposed).toEqual(
      [
        'parameters.tLine',
        'parameters.aN',
        'parameters.aS',
        'parameters.bN',
        'parameters.bS',
        'parameters.nbClear',
        'parameters.trMerge',
      ].sort(),
    );
  });

  it('no position is a number of the schematic model', () => {
    // A position on a path of several hundred metres cannot equal the model's position on a path of 160 to 200 m
    // except by copying. (Distances that are the model's own mechanisms are applied to site features, not copied.)
    const model = new Set<number>();
    for (const p of Object.values(modelData.parameters)) model.add(p.value);
    for (const p of Object.values(modelData.fixedPoints))
      if (typeof p === 'object') for (const v of [p.value].flat()) model.add(v);
    for (const [path, e] of entries())
      if (path !== 'perPath.trackClearance')
        for (const v of Array.isArray(e.value) ? e.value : [e.value]) expect(model.has(v), path).toBe(false);
  });
});

describe('site geometry set: the order of things along each path', () => {
  const K = buildConstants('site');
  const G = buildGeometry('site', K);
  const T = buildTurns('site');
  const S = buildSwitches('site');
  const increasing = (label: string, xs: number[]): void => {
    for (let i = 1; i < xs.length; i++) expect(xs[i], `${label}: item ${i}`).toBeGreaterThan(xs[i - 1]);
  };

  it('southbound: detector a, the bar north of Temple, the left into Temple, the Temple merge, the bar at the track, the track, the US 78 bar, the intersection', () => {
    increasing('SB', [
      0,
      K.aN,
      K.tLine,
      K.aS,
      G.twWaitPoint,
      G.twTurnPoint,
      G.twReach,
      G.templeQueueSB,
      G.templeConflictSB,
      K.tlMerge,
      K.bN,
      G.zoneStallPoint,
      K.rrLine,
      K.bS,
      K.trkN,
      K.trkS,
      K.xLine,
      S.SR!.at,
      K.boxN,
      K.boxS,
      K.blockAt,
      G.pathEnd.SB,
    ]);
    expect(K.cN).toBeGreaterThanOrEqual(K.trkS);
    expect(K.cN).toBeLessThan(K.xLine);
    expect(G.keepClearTemple).toBe(K.tlMerge);
    expect(S.SL!.at).toBe(S.SR!.at);
    expect(S.TW!.at).toBe(G.twTurnPoint);
  });

  it('northbound: the detector, the stop bar, the intersection, the bar before the track, the track, Temple Street', () => {
    increasing('NB', [
      0,
      K.nbLoop,
      K.nbLine,
      S.NR!.at,
      G.nbBoxStart,
      K.nbBoxEnd,
      K.nbRR,
      K.nbTrkA,
      K.nbTrkB,
      S.TE!.at,
      G.nbTempleConflict,
      G.nbTempleReach,
      G.pathEnd.NB,
    ]);
    increasing('NB at Temple', [K.nbTrkB, K.nbTLine, K.nbClear, K.trMerge]);
    expect(G.trMergeExisting).toBe(K.nbClear);
    expect(G.nbBoxNorth).toBe(K.nbBoxEnd);
    expect(T.EL!.at).toBeCloseTo(K.nbBoxEnd, 1);
    expect(T.WR!.at).toBeCloseTo(K.nbBoxEnd, 1);
  });

  it('US 78: each turn lane opens, reaches full width, and ends at its stop line, before the intersection', () => {
    increasing('EB0', [0, S.EL!.at, K.xEB, G.ebConflictForWL, G.ebBoxEnd, G.ebOpposingReach, G.pathEnd.EB0]);
    increasing('WB0', [0, S.WR!.at, K.xWB, G.wbConflictForEL, G.wbOpposingReach, G.pathEnd.WB0]);
    // The eastbound left bay is full width for less than the length of its detector: the model's 14 m loop starts in
    // the taper.
    increasing('EL', [
      S.EL!.at,
      G.elApproach,
      G.elLoop[0],
      S.EL!.full!,
      T.EL!.stop,
      G.elPastStop,
      G.elLoop[1],
      T.EL!.end,
    ]);
    increasing('WL', [
      S.WL!.at,
      S.WL!.full!,
      G.wlApproach,
      G.wlLoop[0],
      T.WL!.stop,
      G.wlPastStop,
      G.wlLoop[1],
      T.WL!.end,
    ]);
    increasing('WR', [S.WR!.at, S.WR!.full!, T.WR!.stop, T.WR!.end]);
    expect(G.wrStop).toBe(T.WR!.stop);
    expect(G.erStop).toBe(T.ER!.stop);
    // The two directions of US 78 have their own lengths of intersection and their own path lengths.
    expect(G.ebBoxEnd - K.xEB).toBeGreaterThan(20);
    expect(G.wbBoxEnd - K.xWB).toBeGreaterThan(20);
    expect(G.pathEnd.EB0).not.toBe(G.pathEnd.WB0);
    expect(G.pathEnd.SB).not.toBe(G.pathEnd.NB);
  });

  it('turns: the stop line, then the end of the turn; a turn with no lane shares its stop line with the through path', () => {
    for (const k of Object.keys(T)) expect(T[k]!.end, k).toBeGreaterThan(T[k]!.stop + 5);
    expect(T.NR!.stop).toBe(K.nbLine);
    expect(T.SR!.stop).toBe(K.xLine);
    expect(T.SL!.stop).toBe(K.xLine);
    // The northbound left-turn lane has its own stop bar, short of the through lane's, and its own detector.
    expect(T.NL!.stop).toBeLessThan(K.nbLine);
    expect(K.nbLine - T.NL!.stop).toBeGreaterThan(2);
    expect(K.nbLine - T.NL!.stop).toBeLessThan(3);
    expect(G.nlLoop[1]).toBeCloseTo(T.NL!.stop + 0.5, 6);
    // Temple Street: the stop line, then the two turns.
    expect(K.tlEnd).toBeGreaterThan(K.tStop + 5);
    expect(K.trEnd).toBeGreaterThan(K.tStop + 5);
  });

  it("the rules of each turn are the model's; only positions differ", () => {
    const M = buildTurns('model');
    for (const k of Object.keys(T)) {
      const { stop: _s, end: _e, at: _a, ...rules } = T[k]!;
      const { stop: _ms, end: _me, at: _ma, ...modelRules } = M[k]!;
      expect(rules, k).toEqual(modelRules);
    }
    const MS = buildSwitches('model');
    for (const k of Object.keys(S)) expect(S[k]!.from, k).toBe(MS[k]!.from);
    expect(Object.keys(buildConstants('site'))).toEqual(Object.keys(buildConstants('model')));
  });

  it('what the site shows that the model did not: storage past the track for one car only', () => {
    // Between the track clearance zone and the southbound stop bar at US 78, and between the US 78 junction and the
    // northbound bar before the track. Stated here so that a change of the data shows.
    expect(K.xLine - K.trkS).toBeGreaterThan(5.4);
    expect(K.xLine - K.trkS).toBeLessThan(6.4);
    expect(K.nbRR - K.nbBoxEnd).toBeGreaterThan(1);
    expect(K.nbRR - K.nbBoxEnd).toBeLessThan(2);
  });
});

describe('geometry is a property of the simulation', () => {
  it('1.0.0 and 2.0.0 run on the model set, 3.0.0 and 3.0.1 on the site set', () => {
    expect(VERSION_GEOMETRY).toEqual({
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
    });
    for (const v of [
      '1.0.0',
      '2.0.0',
      '3.0.0',
      '3.0.1',
      '3.1.0',
      '3.1.1',
      '3.1.2',
      '3.1.3',
      '3.1.4',
      '3.1.5',
      '3.1.6',
      '3.1.7',
      '3.1.8',
      '3.1.9',
    ] as const) {
      const sim = createSim({ version: v });
      expect(sim.G.set).toBe(VERSION_GEOMETRY[v]);
      expect(sim.behavior.geometry).toBe(VERSION_GEOMETRY[v]);
      expect(behaviorOf(v).geometry).toBe(VERSION_GEOMETRY[v]);
    }
    expect(createSim().G.data).toBe(`${modelData.id}@${modelData.version}`);
    expect(createSim({ version: '3.0.0' }).G.data).toBe(`${siteData.id}@${siteData.version}`);
  });

  it("the model set is the legacy engine's geometry, to the bit, for 1.0.0, 2.0.0 and the default builders", () => {
    const legacy = legacyCore.createSim();
    for (const v of ['1.0.0', '2.0.0'] as const) {
      const sim = createSim({ version: v });
      expect(JSON.stringify(sim.K), v).toBe(JSON.stringify(legacy.K));
      expect(JSON.stringify(sim.SWITCH), v).toBe(JSON.stringify(legacy.SWITCH));
      const {
        set: _set,
        data: _data,
        pathEnd,
        pathEndOther,
        nbBoxStart,
        nbBoxNorth,
        ebBoxEnd,
        wbBoxEnd,
        nlLoop,
        ...fixed
      } = sim.G;
      expect(fixed, v).toEqual({ ...FIXED });
      // The per-path positions are the legacy expressions on the legacy constants.
      const K = legacy.K;
      expect(pathEnd, v).toEqual({ SB: K.L, NB: K.L, EB0: K.W + 2, WB0: K.W + 2, TE: 100, TW: 100 });
      expect(pathEndOther).toBe(K.W + 2);
      expect(nbBoxStart).toBe(K.L - K.boxS);
      expect(nbBoxNorth).toBe(K.L - K.boxN);
      expect(ebBoxEnd).toBe(K.xEB + K.boxW);
      expect(wbBoxEnd).toBe(K.xWB + K.boxW);
      expect(nlLoop).toEqual([K.nbLoop, K.nbLine + 0.5]);
      expect(sim.TURN.NL!.stop).toBe(K.nbLine);
    }
    expect(JSON.stringify(buildConstants())).toBe(JSON.stringify(buildConstants('model')));
    expect(JSON.stringify(buildTurns())).toBe(JSON.stringify(buildTurns('model')));
    expect(JSON.stringify(buildSwitches())).toBe(JSON.stringify(buildSwitches('model')));
  });

  it('every simulation has its own geometry: two engines of different versions do not share it', () => {
    const a = createSim({ version: '2.0.0' });
    const b = createSim({ version: '3.0.0' });
    expect(a.K.xLine).toBe(101);
    expect(b.K.xLine).toBe(siteData.parameters.xLine.value);
    expect(a.G.zoneStallPoint).toBe(78);
    expect(b.G.zoneStallPoint).toBe(siteData.fixedPoints.zoneStallPoint.value);
    b.K.xLine = 1;
    b.SWITCH.WL!.at = 1;
    expect(createSim({ version: '3.0.0' }).K.xLine).toBe(siteData.parameters.xLine.value);
    expect(createSim({ version: '3.0.0' }).SWITCH.WL!.at).toBe(siteData.switches.WL.at.value);
    expect(a.K.xLine).toBe(101);
  });

  it('an unknown geometry set is refused', () => {
    expect(() => buildConstants('moon' as 'model')).toThrow(/Unknown geometry set/);
    expect(() => buildTurns('moon' as 'model')).toThrow(/Unknown geometry set/);
    expect(() => buildSwitches('moon' as 'model')).toThrow(/Unknown geometry set/);
    expect(() => buildGeometry('moon' as 'model', buildConstants())).toThrow(/Unknown geometry set/);
  });
});

describe('simulation 3.0.0 runs on the site geometry', () => {
  for (const stage of [1, 2, 3, 4]) {
    it(`stage ${stage}: documented demand and two trains for 15 minutes, every vehicle on a path and inside it`, () => {
      const sim = createSim({ version: '3.0.0' });
      sim.S.seed = 20261212;
      sim.S.profile = '2023PM';
      sim.setStage(stage);
      sim.S.flags.traffic = 3;
      const paths = new Set<string>();
      for (let i = 0; i < 20 * 900 && !sim.S.halt; i++) {
        if (i === 20 * 300) sim.addTrain(1);
        if (i === 20 * 600) sim.addTrain(-1);
        // The movements this hour has none or few of (see below), sent by hand ahead of the queues. The left into
        // Temple Street goes first: at stage 1 the southbound approach is served so seldom that, behind the other
        // two, it does not reach its turn before the trains, which are observed trains and hold the crossing for
        // minutes (KI-35).
        if (i === 20 * 20) sim.add('SB', 'car', { turn: 'TW' });
        if (i === 20 * 30) sim.add('SB', 'car', { turn: 'SL' });
        if (i === 20 * 40) sim.add('SB', 'car', { turn: 'SR' });
        if (i === 20 * 50) sim.add('NB', 'car', { turn: 'NR' });
        sim.step();
        for (const v of sim.S.veh) paths.add(v.path);
        if (i % 100 === 0)
          for (const v of sim.S.veh) {
            expect(Number.isFinite(v.x) && Number.isFinite(v.v), `vehicle ${v.id}`).toBe(true);
            expect(v.x, `vehicle ${v.id} on ${v.path}`).toBeGreaterThanOrEqual(0);
            const tc = sim.TURN[v.path];
            // On a turn a vehicle never runs past the end of the turn by more than one step's travel.
            if (tc) expect(v.x, `vehicle ${v.id} on ${v.path}`).toBeLessThan(tc.end + 1);
          }
      }
      expect(sim.S.t).toBeGreaterThan(100);
      // Every one of the sixteen paths carried a vehicle. The 2023 PM hour has no southbound left at US 78, five
      // southbound lefts into Temple Street an hour and few right turns off Sweetwater Road, and with two trains in a
      // quarter of an hour few southbound vehicles are served at all, so one of each was sent by hand. Stages 1 to 3
      // have no vehicle that starts on the Temple right-turn path, but a right turn moves onto it at the stop line.
      for (const p of [
        'SB',
        'NB',
        'EB0',
        'WB0',
        'EL',
        'ER',
        'WL',
        'WR',
        'NL',
        'NR',
        'SR',
        'SL',
        'TL',
        'TR',
        'TE',
        'TW',
      ])
        expect(paths.has(p), `stage ${stage}: no vehicle was seen on ${p}`).toBe(true);
      expect(sim.S.counters.served + sim.S.counters.nbServed).toBeGreaterThan(50);
    }, 120_000);

    it(`stage ${stage}: KI-65 exercises the four-car discharge on 3.0.1`, () => {
      const before = runOne(stage, 'arrow-queue', 10, '3.0.0');
      expect(before.status).toBe('fail');
      expect(before.note).toMatch(/^Only [0-3] of the four vehicles were still queued .* not exercised\.$/);
      const after = runOne(stage, 'arrow-queue', 10, '3.0.1');
      expect(after.status, after.note).toBe('pass');
      expect(after.note).toContain('Average spacing at the stop line');
      // On the model geometry it is exercised, and passes.
      expect(runOne(stage, 'arrow-queue', 10, '2.0.0').status).toBe('pass');
    });

    // The two sustained heavy-traffic tests (10 and 15 simulated minutes of heavy traffic on paths of 700 m) take over
    // a minute per stage and are left to the engineering suites; they run on the same code.
    it(`stage ${stage}: every scorecard test that applies runs to a verdict`, () => {
      for (const t of TESTS) {
        if (!testApplies(stage, t.id) || t.id.startsWith('heavy')) continue;
        const sim = createSim({ version: '3.0.0' });
        sim.setStage(stage);
        sim.startTest(t.id);
        for (let i = 0; i < 20 * 1000 && !sim.S.test!.done; i++) sim.step();
        // A verdict, pass or fail: which one is an engineering finding, not checked here.
        expect(sim.S.test!.done, `${t.id}`).toBe(true);
        expect(['pass', 'fail'], t.id).toContain(sim.S.test!.status);
      }
    }, 60_000);
  }

  it('is deterministic: the same seed gives the same state, to the bit', () => {
    const run = (): string => {
      const sim = createSim({ version: '3.0.0' });
      sim.S.seed = 7;
      sim.S.profile = '2023AM';
      sim.setStage(4);
      sim.S.flags.traffic = 3;
      for (let i = 0; i < 20 * 300; i++) sim.step();
      return JSON.stringify(sim.S);
    };
    expect(run()).toBe(run());
  }, 60_000);
});
