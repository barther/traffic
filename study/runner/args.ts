// Command-line parsing of the study runner. Every option is declared: a boolean flag never takes a value, a valued
// flag always needs one, and an unknown option, a missing value or an option the command does not use is an error,
// so a mistyped or reordered command line is refused instead of running or comparing the wrong thing.

/** A malformed command line. The CLI reports it with exit code 2. */
export class UsageError extends Error {
  override name = 'UsageError';
}

/** Flags that never take a value. */
export const BOOLEAN_FLAGS = [
  'help',
  'dry-run',
  'quiet',
  'expect-identical',
  'allow-added-fields',
  'replace',
  'corrected',
  'allow-commit-change',
  'allow-dirty',
  'allow-standstill',
] as const;

/** Flags that always take a value. */
export const VALUED_FLAGS = [
  'threads',
  'seeds',
  'dur',
  'warm',
  'profiles',
  'loads',
  'best',
  'out',
  'resume',
  'max-runs',
  'time-limit',
  'config',
  'options',
  'as',
  'title',
  'compare',
  'simulation',
] as const;

export type Flags = Record<string, string | true>;

export interface ParsedArgs {
  cmd: string;
  pos: string[];
  flags: Flags;
}

const BOOLEAN = new Set<string>(BOOLEAN_FLAGS);
const VALUED = new Set<string>(VALUED_FLAGS);

/**
 * Splits a command line into the command, positional arguments and flags (`--name value`, `--name=value`, or `--name`
 * for a boolean flag). Arguments that do not start with `--` are positional; after a bare `--` everything is.
 */
export function parseArgs(argv: string[]): ParsedArgs {
  const pos: string[] = [];
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (name in flags) throw new UsageError(`--${name} is given twice`);
    if (BOOLEAN.has(name)) {
      if (eq > 0) throw new UsageError(`--${name} takes no value`);
      flags[name] = true;
    } else if (VALUED.has(name)) {
      let v: string | undefined;
      if (eq > 0) v = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) v = argv[++i];
      if (v == null || v === '') throw new UsageError(`--${name} needs a value`);
      flags[name] = v;
    } else throw new UsageError(`Unknown option --${name}`);
  }
  return { cmd: pos.shift() || 'help', pos, flags };
}

/** Options of the batch commands (the study commands and `run --config`). */
const BATCH = [
  'config',
  'threads',
  'seeds',
  'dur',
  'warm',
  'profiles',
  'loads',
  'best',
  'out',
  'resume',
  'max-runs',
  'time-limit',
  'allow-commit-change',
  'dry-run',
  'quiet',
  'simulation',
];

/** Options of the batch commands that choose what runs; a resumed batch takes these from its directory instead. */
export const RESUME_CONFLICTS = ['config', 'seeds', 'dur', 'warm', 'profiles', 'loads', 'best', 'out', 'simulation'];

export interface CommandSpec {
  /** Options the command uses (besides --help). */
  flags: readonly string[];
  /** Most positional arguments it takes. */
  maxArgs: number;
}

/** Options and positional arguments of each command. */
export function commandSpec(cmd: string, studyCommands: readonly string[]): CommandSpec | null {
  if (studyCommands.includes(cmd)) return { flags: BATCH, maxArgs: 0 };
  switch (cmd) {
    case 'all':
      return {
        flags: BATCH.filter((f) => !['config', 'out', 'resume', 'allow-commit-change'].includes(f)),
        maxArgs: 0,
      };
    case 'run':
      return { flags: [...BATCH, 'options'], maxArgs: 1 };
    case 'rank':
      return { flags: ['out'], maxArgs: 1 };
    case 'compare':
      return { flags: ['expect-identical', 'allow-added-fields'], maxArgs: 2 };
    case 'publish':
      return {
        flags: ['as', 'title', 'compare', 'replace', 'allow-dirty', 'allow-standstill', 'corrected'],
        maxArgs: 1,
      };
    case 'list':
      return { flags: [], maxArgs: 0 };
    case 'help':
      return { flags: [], maxArgs: Infinity };
    default:
      return null;
  }
}

/** Refuses options a command does not use and surplus positional arguments (unknown commands are left to the CLI). */
export function checkCommandLine(a: ParsedArgs, studyCommands: readonly string[]): void {
  const spec = commandSpec(a.cmd, studyCommands);
  if (!spec) return;
  const unused = Object.keys(a.flags).filter((f) => f !== 'help' && !spec.flags.includes(f));
  if (unused.length) throw new UsageError(`${unused.map((f) => `--${f}`).join(', ')} does not apply to ${a.cmd}`);
  if (a.pos.length > spec.maxArgs)
    throw new UsageError(
      `${a.cmd} takes ${spec.maxArgs ? `at most ${spec.maxArgs}` : 'no'} argument${spec.maxArgs === 1 ? '' : 's'} besides options; got ${a.pos.map((p) => `'${p}'`).join(' ')}`,
    );
}

/** A numeric flag's value: a finite number, or undefined when the flag is absent. */
export function numberFlag(flags: Flags, name: string): number | undefined {
  const v = flags[name];
  if (v === undefined) return undefined;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new UsageError(`--${name} needs a number (got '${String(v)}')`);
  return n;
}

/** Runs a validation and reports its failure as a usage error. */
export function asUsage<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
}
