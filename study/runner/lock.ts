// A lock on a batch directory, so that two invocations never run one batch at once. Two resumes of one directory
// would both append to its checkpoint and rewrite its manifest: one's record of what it ran, and on which commit, could
// be lost, and some runs would run twice. The lock is a file in the directory naming the process that holds it.
import { readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { resolve } from 'node:path';

export const LOCK_FILE = 'batch.lock';

/** Who holds a lock: a process on a machine, since a time. */
export interface LockHolder {
  pid: number;
  hostname: string;
  startedAt: string;
}

export interface BatchLock {
  /**
   * The stale lock this one replaced, if any: its process had ended, or it was written on another machine, or the file
   * named no holder (unreadable).
   */
  tookOver?: LockHolder | { unreadable: true };
  /** Removes the lock if it is still this one. Also done when the process exits normally. */
  release(): void;
}

/** The batch directory is locked by another invocation that is still running. */
export class BatchLockedError extends Error {
  override name = 'BatchLockedError';
}

/** The holder written in a lock file; undefined when there is no lock file, null when it names no holder. */
function readHolder(file: string): LockHolder | null | undefined {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
  try {
    const h = JSON.parse(text) as Partial<LockHolder>;
    return typeof h.pid === 'number' && typeof h.hostname === 'string' ? (h as LockHolder) : null;
  } catch {
    return null;
  }
}

/** Modification time of a file, ms (0 when it is gone). */
function mtime(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

const same = (a: LockHolder | null, b: LockHolder | null): boolean =>
  !!a && !!b && a.pid === b.pid && a.hostname === b.hostname && a.startedAt === b.startedAt;

/**
 * Whether a lock's process may still be running. Only a process on this machine can be checked: a lock written on
 * another machine (a batch directory copied from elsewhere, such as a workflow artifact saved after its job was
 * stopped) is treated as stale, because waiting for it could never end.
 */
function running(h: LockHolder | null): boolean {
  if (!h || h.hostname !== hostname() || !Number.isInteger(h.pid) || h.pid <= 0) return false;
  try {
    process.kill(h.pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but belongs to another user.
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const holderText = (h: LockHolder): string => `process ${h.pid} on ${h.hostname}, since ${h.startedAt}`;

/** An unreadable lock this recent may be one another invocation is still writing: it is not taken over. */
const UNREADABLE_GRACE_MS = 10_000;

/**
 * Locks a batch directory for this process, or throws BatchLockedError while another running invocation holds it. A
 * stale lock (its process has ended, or it comes from another machine, or it has named no process for a while) is
 * taken over and returned as `tookOver`.
 */
export function acquireLock(dir: string): BatchLock {
  const file = resolve(dir, LOCK_FILE);
  const me: LockHolder = { pid: process.pid, hostname: hostname(), startedAt: new Date().toISOString() };
  const content = JSON.stringify(me) + '\n';
  const locked = (h: LockHolder | null): BatchLockedError =>
    new BatchLockedError(
      `${dir} is in use by another invocation (${h ? holderText(h) : 'its lock is being written'}): two invocations must not run one batch at once. Wait for it to finish; if that process is not a study run, delete ${file}.`,
    );
  let tookOver: BatchLock['tookOver'];
  for (let attempt = 0; ; attempt++) {
    try {
      // Created only if no lock exists (O_EXCL), on any file system.
      writeFileSync(file, content, { flag: 'wx' });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    const held = readHolder(file);
    if (held === undefined) continue; // released meanwhile
    if (held ? running(held) : Date.now() - mtime(file) < UNREADABLE_GRACE_MS) throw locked(held);
    if (attempt >= 3) throw new BatchLockedError(`Could not lock ${dir}: ${file} keeps reappearing`);
    // Stale: move it aside first. Of two invocations taking it over at once only one can move it; if what was moved is
    // no longer the stale lock but a new one that is running, put it back (unless yet another has appeared) and give way.
    const aside = `${file}.${process.pid}.stale`;
    try {
      renameSync(file, aside);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw e;
    }
    const moved = readHolder(aside) ?? null;
    if (!same(moved, held) && running(moved)) {
      try {
        writeFileSync(file, readFileSync(aside), { flag: 'wx' });
      } catch {
        // Another invocation holds the lock now: giving way is right either way.
      } finally {
        unlinkSync(aside);
      }
      throw locked(moved);
    }
    unlinkSync(aside);
    tookOver = held ?? { unreadable: true };
  }
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    process.off('exit', release);
    try {
      if (same(readHolder(file) ?? null, me)) unlinkSync(file);
    } catch {
      // Nothing to release: the directory or the lock is gone.
    }
  };
  process.on('exit', release);
  return { tookOver, release };
}
