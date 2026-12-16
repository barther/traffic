import { describe, expect, it } from 'vitest';
import { lineChecks, parseArgs, setUp } from '../../scripts/site/compliance-audit.ts';

describe('the compliance audit command line', () => {
  it('keeps its defaults', () => {
    const a = parseArgs([]);
    expect(a.versions).toEqual(['3.0.0', '3.0.1']);
    expect(a.stages).toEqual([1, 2, 3, 4]);
    expect(a.profiles).toEqual(['2023AM', '2023PM']);
    expect(a.seeds).toEqual([20261212, 71, 72]);
    expect([a.minutes, a.trains]).toEqual([30, 600]);
    expect([a.set, a.flags, a.add, a.remove, a.json, a.records]).toEqual([{}, {}, [], [], undefined, undefined]);
  });

  it('reads the options it documents', () => {
    const a = parseArgs(
      '--versions 3.0.1 --stages 4 --profiles 2023AM,light --seeds 71 --minutes 60 --trains 0 --set abreast,preemptPermissive --flags blocked --add KI-41 --json out.json --nofootprints'.split(
        ' ',
      ),
    );
    expect(a).toMatchObject({
      versions: ['3.0.1'],
      stages: [4],
      profiles: ['2023AM', 'light'],
      seeds: [71],
      minutes: 60,
      trains: 0,
      set: { abreast: true, preemptPermissive: true },
      flags: { blocked: true },
      add: ['KI-41'],
      json: 'out.json',
      nofootprints: true,
    });
  });

  it('refuses what would quietly run another audit than the one asked for', () => {
    // A bare --json used to write a file named "true"; a typo in --set, --flags or --add ran the case unmodified;
    // --minutes abc ran no steps at all.
    for (const [argv, message] of [
      ['--json', /--json needs a value/],
      ['--records --lines', /--records needs a value/],
      ['--set abraest', /--set: unknown 'abraest'/],
      ['--set mainMin', /--set: unknown 'mainMin'/],
      ['--flags blockd', /--flags: unknown 'blockd'/],
      ['--add KI-4l', /--add: unknown 'KI-4l'/],
      ['--versions 3.1', /--versions: unknown '3.1'/],
      ['--stages 5', /--stages: '5' is not a stage/],
      ['--profiles 2023XX', /--profiles: unknown '2023XX'/],
      ['--seeds 7.5', /--seeds: '7.5' is not/],
      ['--minutes abc', /--minutes must be a number of minutes/],
      ['--minutes 0', /--minutes must be/],
      ['--trains -1', /--trains must be/],
      ['--minute 60', /unknown option --minute/],
      ['--seeds 71 --seeds 72', /--seeds is given twice/],
      ['out.json', /unexpected argument 'out.json'/],
    ] as const)
      expect(() => parseArgs(argv.split(' ')), argv).toThrow(message);
  });
});

describe('the compliance audit set-up', () => {
  it('sets the options of K before the stage is set, whose reset reads them', () => {
    const sim = setUp({ version: '3.0.1', stage: 1, profile: '2023AM', seed: 71, minutes: 1, set: { mainMin: 77 } });
    expect(sim.K.mainMin).toBe(77);
    expect(sim.S.mainNeed).toBe(77);
  });

  it('gives a line a bar width only when a stop station of its lane is at the line', () => {
    for (const l of lineChecks('3.0.1')) if (l.lane === null) expect(l.barWidth, `${l.path} ${l.line}`).toBeNull();
  });
});
