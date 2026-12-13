// Study output and provenance helpers: the working-tree check, checkpoint repair, the continuation command, the
// shared run budget and the provenance issues that make publishing refuse a batch.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { budgetLeft, continueCommand, makeBudget } from '../../study/runner/batch.ts';
import { appendCheckpoint, gitInfo, readCheckpoint, repairCheckpoint, REPO_ROOT } from '../../study/runner/output.ts';
import { provenanceIssues } from '../../study/runner/publish.ts';

const tmp = mkdtempSync(join(tmpdir(), 'sweetwater-study-output-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('gitInfo', () => {
  const repo = join(tmp, 'repo');
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
      {
        cwd: repo,
        encoding: 'utf8',
      },
    );
  mkdirSync(repo);
  git('init', '-q');
  writeFileSync(join(repo, 'a.txt'), 'a\n');
  writeFileSync(join(repo, '.gitignore'), 'ignored/\n');
  git('add', '.');
  git('commit', '-q', '-m', 'initial');

  it('a clean checkout is not dirty', () => {
    const g = gitInfo([], repo);
    expect(g.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(g.dirty).toBe(false);
  });

  it('ignored files do not count', () => {
    mkdirSync(join(repo, 'ignored'));
    writeFileSync(join(repo, 'ignored', 'x.txt'), 'x');
    expect(gitInfo([], repo).dirty).toBe(false);
  });

  it('an untracked, non-ignored file makes the tree dirty', () => {
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src', 'new.ts'), 'export {};\n');
    expect(gitInfo([], repo).dirty).toBe(true);
    rmSync(join(repo, 'src'), { recursive: true });
    expect(gitInfo([], repo).dirty).toBe(false);
  });

  it("a batch's own result directory is left out of the check", () => {
    mkdirSync(join(repo, 'batch'));
    writeFileSync(join(repo, 'batch', 'manifest.json'), '{}');
    expect(gitInfo([], repo).dirty).toBe(true);
    expect(gitInfo([join(repo, 'batch')], repo).dirty).toBe(false);
    // A directory outside the repository is simply not excluded.
    expect(gitInfo([tmp, '/elsewhere'], repo).dirty).toBe(true);
    rmSync(join(repo, 'batch'), { recursive: true });
  });

  it('an edited tracked file makes the tree dirty', () => {
    writeFileSync(join(repo, 'a.txt'), 'b\n');
    expect(gitInfo([], repo).dirty).toBe(true);
  });

  it('outside a repository the state is unknown', () => {
    const none = join(tmp, 'not-a-repo');
    mkdirSync(none);
    const g = gitInfo([], none);
    expect(g.dirty).toBeNull();
  });
});

describe('checkpoint repair', () => {
  it('a line cut short by an interruption is removed, so the next result is kept', () => {
    const f = join(tmp, 'checkpoint.jsonl');
    appendCheckpoint(f, 'a', { x: 1 }, 1);
    appendFileSync(f, '{"id":"b","ms":2,"resu');
    expect(repairCheckpoint(f)).toBe(true);
    appendCheckpoint(f, 'c', { x: 3 }, 3);
    expect([...readCheckpoint(f).keys()]).toEqual(['a', 'c']);
    expect(readFileSync(f, 'utf8').endsWith('\n')).toBe(true);
    expect(repairCheckpoint(f)).toBe(false);
  });

  it('a checkpoint that is only a fragment becomes empty; a missing one is left alone', () => {
    const f = join(tmp, 'fragment.jsonl');
    writeFileSync(f, '{"id":"é","res');
    expect(repairCheckpoint(f)).toBe(true);
    expect(readFileSync(f, 'utf8')).toBe('');
    expect(repairCheckpoint(join(tmp, 'missing.jsonl'))).toBe(false);
  });
});

describe('continueCommand', () => {
  it('resumes a study command with itself and a configuration file batch with run --resume', () => {
    const dir = join(REPO_ROOT, 'study/results/runs/x/1');
    expect(continueCommand('validate', dir)).toBe('npm run study -- validate --resume study/results/runs/x/1');
    expect(continueCommand('validate --config my.json', dir)).toBe(
      'npm run study -- validate --resume study/results/runs/x/1',
    );
    expect(continueCommand('run --config study/configs/elbay.json', '/tmp/b')).toBe(
      'npm run study -- run --resume /tmp/b',
    );
  });

  it('resumes a batch that does not record how it was started with run --resume, which works for any batch', () => {
    // Not with its config name (an old `run --config` batch has e.g. 'elbay', which is no command).
    expect(continueCommand(undefined, '/tmp/b')).toBe('npm run study -- run --resume /tmp/b');
    expect(continueCommand('', '/tmp/b')).toBe('npm run study -- run --resume /tmp/b');
  });
});

describe('budget', () => {
  it('counts runs and keeps a deadline', () => {
    expect(budgetLeft(makeBudget())).toBe(true);
    const b = makeBudget(1);
    expect(budgetLeft(b)).toBe(true);
    b.runsLeft!--;
    expect(budgetLeft(b)).toBe(false);
    expect(budgetLeft({ deadline: performance.now() - 1 })).toBe(false);
    expect(budgetLeft(makeBudget(undefined, 60))).toBe(true);
  });
});

describe('provenanceIssues', () => {
  const inv = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
    gitCommit: 'c1',
    gitDirty: false,
    ...o,
  });
  const manifest = (o: Record<string, unknown>): Record<string, unknown> => ({
    gitCommit: 'c1',
    gitDirty: false,
    invocations: [inv()],
    ...o,
  });

  it('none for a batch run on one clean commit', () => {
    expect(provenanceIssues(manifest({ invocations: [inv(), inv()] }))).toEqual([]);
  });
  it('a dirty or unknown tree at the start', () => {
    expect(provenanceIssues(manifest({ gitDirty: true }))).toEqual([
      'the working tree had uncommitted or untracked changes when the batch started',
    ]);
    expect(provenanceIssues(manifest({ gitDirty: null }))[0]).toMatch(/unknown state/);
  });
  it('a resume on another commit, a dirty tree or with --allow-commit-change', () => {
    expect(provenanceIssues(manifest({ invocations: [inv(), inv({ gitCommit: 'c2' })] }))).toEqual([
      'invocation 2 ran at commit c2, not c1',
    ]);
    expect(provenanceIssues(manifest({ invocations: [inv(), inv({ gitDirty: true })] }))[0]).toMatch(
      /invocation 2 the working tree had uncommitted/,
    );
    expect(
      provenanceIssues(manifest({ invocations: [inv(), inv({ gitCommit: 'c2', allowCommitChange: true })] })),
    ).toContain('invocation 2 resumed with --allow-commit-change');
  });
  it('a batch made before invocations recorded their commit is not accepted as clean', () => {
    // The runner then ignored untracked files when it set gitDirty, so even its first invocation is unaccounted for.
    const why = (n: number): string =>
      `invocation ${n} did not record the commit it ran on (made before provenance was checked)`;
    expect(provenanceIssues(manifest({ invocations: [{}] }))).toEqual([why(1)]);
    expect(provenanceIssues(manifest({ invocations: [{}, {}] }))).toEqual([why(1), why(2)]);
  });
});
