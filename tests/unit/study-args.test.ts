// The study runner's command line: declared flags, values, unknown options and options a command does not use.
import { describe, expect, it } from 'vitest';
import { checkCommandLine, numberFlag, parseArgs, UsageError } from '../../study/runner/args.ts';

const STUDY = ['validate', 'baseline', 'webster'];
const check = (argv: string[]): void => checkCommandLine(parseArgs(argv), STUDY);

describe('parseArgs', () => {
  it('a boolean flag never takes the next argument as its value', () => {
    expect(parseArgs(['compare', '--expect-identical', 'a.json', 'b.jsonl'])).toEqual({
      cmd: 'compare',
      pos: ['a.json', 'b.jsonl'],
      flags: { 'expect-identical': true },
    });
    expect(parseArgs(['--dry-run', 'validate'])).toMatchObject({ cmd: 'validate', flags: { 'dry-run': true } });
    expect(parseArgs(['publish', '--replace', 'dir'])).toMatchObject({ pos: ['dir'], flags: { replace: true } });
  });

  it('a valued flag takes the next argument or =value', () => {
    expect(parseArgs(['validate', '--seeds', '3', '--profiles=2023PM,2023AM'])).toEqual({
      cmd: 'validate',
      pos: [],
      flags: { seeds: '3', profiles: '2023PM,2023AM' },
    });
    expect(parseArgs(['run', '--options', '{"stage":4}']).flags.options).toBe('{"stage":4}');
  });

  it('a valued flag without a value is an error', () => {
    expect(() => parseArgs(['validate', '--seeds'])).toThrow(/--seeds needs a value/);
    expect(() => parseArgs(['validate', '--seeds', '--dry-run'])).toThrow(/--seeds needs a value/);
    expect(() => parseArgs(['validate', '--out='])).toThrow(/--out needs a value/);
  });

  it('a boolean flag given a value is an error', () => {
    expect(() => parseArgs(['validate', '--dry-run=yes'])).toThrow(/--dry-run takes no value/);
  });

  it('unknown and repeated options are errors', () => {
    expect(() => parseArgs(['validate', '--profile', '2023PM'])).toThrow(UsageError);
    expect(() => parseArgs(['validate', '--profile', '2023PM'])).toThrow(/Unknown option --profile/);
    expect(() => parseArgs(['validate', '--seeds', '2', '--seeds', '3'])).toThrow(/given twice/);
  });

  it('positional arguments stay positional, also after a bare --', () => {
    expect(parseArgs(['rank', 'grid-dir', '--', '--odd-name'])).toMatchObject({
      cmd: 'rank',
      pos: ['grid-dir', '--odd-name'],
    });
    expect(parseArgs([]).cmd).toBe('help');
  });
});

describe('checkCommandLine', () => {
  it('refuses options the command does not use', () => {
    expect(() => check(['compare', '--seeds', '3'])).toThrow(/--seeds does not apply to compare/);
    expect(() => check(['validate', '--replace'])).toThrow(/--replace does not apply to validate/);
    expect(() => check(['publish', 'dir', '--dry-run'])).toThrow(/does not apply to publish/);
    expect(() => check(['all', '--resume', 'dir'])).toThrow(/does not apply to all/);
    expect(() => check(['validate', '--help'])).not.toThrow();
  });

  it('refuses surplus positional arguments', () => {
    expect(() => check(['validate', '2023PM'])).toThrow(/validate takes no arguments/);
    expect(() => check(['compare', 'a', 'b', 'c'])).toThrow(/compare takes at most 2 arguments/);
    expect(() => check(['compare', 'a', 'b', '--expect-identical', '--allow-added-fields'])).not.toThrow();
  });

  it('leaves unknown commands to the CLI', () => expect(() => check(['nonsense', 'x'])).not.toThrow());
});

describe('numberFlag', () => {
  it('reads finite numbers and refuses anything else', () => {
    expect(numberFlag({ dur: '1800' }, 'dur')).toBe(1800);
    expect(numberFlag({}, 'dur')).toBeUndefined();
    for (const v of ['abc', '', ' ', 'Infinity', '1e999'])
      expect(() => numberFlag({ dur: v }, 'dur')).toThrow(/--dur needs a number/);
  });
});
