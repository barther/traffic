import { readFileSync } from 'node:fs';
import study from '../../study/results/corrected/3.1.8/path-a.json' with { type: 'json' };
import config from '../../study/configs/path-a.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { technical } from '../../scripts/site/technical.ts';
import { IN_DEVELOPMENT, PAGE_SIMULATION_VERSION } from '../../src/simulation/version.ts';
import { demo, published } from '../../src/campaign/demo.ts';
import { home } from '../../src/campaign/home.ts';
import { scenario } from '../../src/campaign/model.ts';
import { corrected } from '../../src/campaign/path-study.ts';

function restrictedMovements(run: ReturnType<typeof scenario>) {
  const ledger = run.sim.S.mv;
  if (!ledger) throw new Error('Campaign requires movement accounting');
  return Object.values(ledger.restricted).reduce((sum, count) => sum + count, 0);
}

describe('campaign Proposed view (all turns allowed) and copy', () => {
  it('uses the frozen Path A maxima and protection for each peak', () => {
    const am = scenario(4, '2023AM');
    expect(am.sim.version).toBe(PAGE_SIMULATION_VERSION);
    expect(am.plan).toBe('Proposed · 62/30/12/18/16');
    expect(am.sim.K.split).toBe(false);
    expect(am.sim.K.noSBL).toBe(false);
    expect(am.sim.K.noSL).toBe(false);
    expect(am.sim.K.noTW).toBe(false);
    expect([am.sim.K.mainMax, am.sim.K.entryMax, am.sim.K.nlMax, am.sim.K.templeMax, am.sim.K.leftMax]).toEqual([
      62, 30, 12, 18, 16,
    ]);

    const pm = scenario(4, '2023PM');
    expect(pm.plan).toBe('Proposed · 72/24/9/17/16');
    expect(pm.sim.K.split).toBe(false);
    expect(pm.sim.K.noSBL).toBe(false);
    expect(pm.sim.K.noSL).toBe(false);
    expect(pm.sim.K.noTW).toBe(false);
    expect(pm.sim.K.twHold).toBe(true);
    expect(pm.sim.K.nlProt).toBe(true);
    expect([pm.sim.K.mainMax, pm.sim.K.entryMax, pm.sim.K.nlMax, pm.sim.K.templeMax, pm.sim.K.leftMax]).toEqual([
      72, 24, 9, 17, 16,
    ]);
  });

  it('keeps the reproduction command, published dataset and interactive version together', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    const { simulationVersion, config } = study.provenance;
    expect(simulationVersion).toBe(PAGE_SIMULATION_VERSION);
    expect(scripts['study:path-a']).toBe(`node study/cli.ts run --config ${config} --simulation ${simulationVersion}`);
  });

  it('shows the northbound cost in both peaks and explains the uncertainty in the existing morning case', () => {
    const limits = home.split('id="still-open"')[1].split('</aside>')[0];
    for (const profile of ['2023AM', '2023PM']) {
      const [before, after] = [1, 4].map(
        (stage) => study.rows.find((r) => r.profile === profile && r.stage === stage)!.delay.NB.mean,
      );
      const change = `from ${before.toFixed(1)} to ${after.toFixed(1)} seconds`;
      expect(limits).toContain(change);
      expect(published).toContain(change);
    }
    const { Temple, SB } = study.rows.find((r) => r.profile === '2023AM' && r.stage === 1)!.delay;
    for (const { mean, ci } of [Temple, SB]) expect(published).toContain(`${mean} ± ${ci} seconds`);
  });

  it('says wherever the 3.1.8 comparison is shown that it overstates the time saved', () => {
    // The faults are those of 3.1.8 (KI-99, KI-101, KI-102 and KI-104). A page version without them needs other words.
    expect(PAGE_SIMULATION_VERSION).toBe('3.1.8');
    const limits = home.split('id="still-open"')[1].split('</aside>')[0];
    for (const page of [demo, technical('findings'), technical('study'), limits]) {
      expect(page).toMatch(/overstates? (the time saved|it)/);
      expect(page).toContain(corrected);
    }
    for (const page of [technical('study'), technical('data'), limits])
      expect(page).toContain('href="/study/findings#time-saved"');
    expect(technical('findings')).toContain('id="time-saved"');
    expect(corrected).toContain('depending on traffic and how today’s signal is timed');
    expect(corrected).toContain('no clear evening benefit');
    // Nothing run on a version in development is published, so the pages give no figure of the corrected one.
    expect(IN_DEVELOPMENT).toContain('3.1.9');
    expect(corrected).not.toMatch(/\d/);
  });

  it('publishes all four matched cells from a clean release build', () => {
    expect(study.provenance).toMatchObject({
      simulationVersion: '3.1.8',
      gitDirty: false,
      allowDirty: false,
      config: 'study/configs/path-a.json',
    });
    expect(study.rows.map((r) => [r.profile, r.stage]).sort()).toEqual([
      ['2023AM', 1],
      ['2023AM', 4],
      ['2023PM', 1],
      ['2023PM', 4],
    ]);
    for (const row of study.rows) {
      expect(row).toMatchObject({ load: 1, reps: 5, dur: 3600, delayAll: { n: 5 }, left: { n: 5 } });
      expect(published).toContain(row.delayAll.mean + ' ± ' + row.delayAll.ci);
    }
  });
  it('shows the measured lead waits and both throughput differences against 3.1.5', () => {
    const [header, ...lines] = readFileSync('study/results/corrected/3.1.8/peak-audit.csv', 'utf8')
      .trim()
      .split(/\r?\n/);
    const keys = header.split(',');
    const audit = lines.map((line) => Object.fromEntries(line.split(',').map((v, i) => [keys[i], v])));
    expect(audit).toHaveLength(10);
    for (const row of study.rows.filter((r) => r.stage === 4)) {
      const runs = audit.filter((r) => r.profile === row.profile);
      expect(new Set(runs.map((r) => Number(r.seed)))).toEqual(new Set([20261212, 71, 815, 2137, 4099]));
      const wait = Math.max(...runs.map((r) => Number(r.leadSeconds)));
      expect(wait).toBe(row.profile === '2023AM' ? 89.05 : 87.5);
      expect(wait).toBeLessThan(90);
      for (const run of runs) {
        expect(run).toMatchObject({
          simulation: PAGE_SIMULATION_VERSION,
          under90: 'True',
          arrowSeconds: '0',
          track: '0',
          zone: '0',
          halt: 'False',
          conflict: 'False',
        });
      }
      // The study rounds the raw clock directly. A floating-point value just below
      // a half-second can round down there and to exactly .50 in the CSV.
      expect(Math.abs(wait - row.lead)).toBeLessThanOrEqual(0.5);
      expect(published).toContain('>' + wait + '</td>');
      for (const [key, mean] of [
        ['served', row.servedAll.mean],
        ['unserved', row.left.mean],
        ['delay', row.delayAll.mean],
      ] as const) {
        expect(+(runs.reduce((sum, r) => sum + Number(r[key]), 0) / runs.length).toFixed(1)).toBe(mean);
      }
    }
    expect(published).toContain('0.41% fewer');
    expect(published).toContain('0.15% fewer');
    for (const page of [demo, home]) expect(page).not.toMatch(/Path A|KI-\d+/);
  });
  it('keeps all six T3 recoveries and their safety counters in the downloadable audit', () => {
    const runs = readFileSync('study/results/corrected/3.1.8/t3.jsonl', 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    expect(runs.map((r) => r.studyRecovery)).toEqual([214.4, 484.4, 299.4, 184.4, 944.4, 539.4]);
    runs.forEach((run, i) =>
      expect(run).toMatchObject({
        version: study.provenance.simulationVersion,
        seed: 20261212 + i,
        lost: 0,
        track: 0,
        zone: 0,
        arrowSeconds: 0,
        halt: null,
      }),
    );
  });
  it('matches the headless study plans to both live peaks', () => {
    for (const profile of ['2023AM', '2023PM'] as const) {
      const { K } = scenario(4, profile).sim;
      expect(config.groups.find((g) => g.profiles.includes(profile))?.alternatives).toEqual([
        { stage: 1, plan: 'placeholder' },
        {
          stage: 4,
          plan: {
            name: 'Path A ' + profile.slice(4),
            max: [K.mainMax, K.entryMax, K.nlMax, K.templeMax, K.leftMax],
            split: K.split,
            twHold: K.twHold,
            nlProt: K.nlProt,
          },
        },
      ]);
    }
  });

  it('restricts zero vehicles and records zero track or zone stops over the 5-minute warm-up in AM and PM', () => {
    for (const profile of ['2023AM', '2023PM'] as const) {
      const run = scenario(4, profile);
      run.sim.advance(300);
      // 3.1.8, seed 20261212, with the campaign's tracked starter car.
      const { veh, counters } = run.sim.S;
      expect({ active: veh.length, stopped: veh.filter((v) => v.v < 0.5).length, turns: counters.turns }).toEqual(
        profile === '2023AM' ? { active: 55, stopped: 27, turns: 50 } : { active: 69, stopped: 28, turns: 45 },
      );
      expect(run.sim.S.halt).toBeNull();
      expect(run.sim.S.counters.blockages).toBe(0);
      expect(run.sim.S.counters.stood).toBe(0);
      expect(restrictedMovements(run)).toBe(0);
    }
  }, 60000);

  it('detects refused demand when the southbound ban is enabled', () => {
    const run = scenario(4, '2023AM');
    run.sim.K.noSBL = true;
    run.sim.advance(5);
    expect(restrictedMovements(run)).toBeGreaterThan(0);
  });

  it('identifies the widened alternative and all-turn service on the frozen site', () => {
    expect(home).not.toContain('prohibits southbound lefts');
    expect(home).toContain('id="console-caption"');
    expect(home).toContain('Today (existing)');
    expect(home).toContain('3-lane cross-section');
    expect(home).toContain('southbound left-turn pocket');

    expect(demo).not.toContain('southbound lefts prohibited');
    expect(demo).not.toContain('southbound left turns prohibited');
    expect(demo).not.toContain('These are not the same cars');
    expect(demo).toContain('same requested traffic demand');
    expect(demo).toContain('all turns allowed');
    expect(demo).toContain('3-lane cross-section');
    expect(demo).toContain('southbound left-turn pocket');

    expect(published).toContain('3.1.8');
    expect(demo).toContain('150 m');
    expect(home).toContain('3.6 metres');
  });
});
