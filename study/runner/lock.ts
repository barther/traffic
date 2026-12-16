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

/** A file's inode and modification time, or null when it is gone. */
function stat(file: string): { ino: number; mtimeMs: number } | null {
  try {
    const st = statSync(file);
    return { ino: st.ino, mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
}

function removeIfPresent(file: string): void {
  try {
    unlinkSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}

const same = (a: LockHolder | null | undefined, b: LockHolder | null): boolean =>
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
  const takeover = `${file}.takeover`;
  const me: LockHolder = { pid: process.pid, hostname: hostname(), startedAt: new Date().toISOString() };
  const content = JSON.stringify(me) + '\n';
  const locked = (h: LockHolder | null): BatchLockedError =>
    new BatchLockedError(
      `${dir} is in use by another invocation (${h ? holderText(h) : 'its lock is being written or taken over'}): two invocations must not run one batch at once. Wait for it to finish; if that process is not a study run, delete ${file}.`,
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
    const examined = stat(file);
    const held = readHolder(file);
    if (held === undefined || !examined) continue; // released meanwhile
    if (held ? running(held) : Date.now() - examined.mtimeMs < UNREADABLE_GRACE_MS) throw locked(held);
    if (attempt >= 3) throw new BatchLockedError(`Could not lock ${dir}: ${file} keeps reappearing`);
    // Stale. Two invocations may find it stale at once, and one may already have replaced it by its own lock by the time
    // the other acts; so a stale lock is replaced only by the holder of a second exclusive file, the takeover file, and
    // only if it is still the very file examined (same inode, time and content: a new file can reuse a deleted one's
    // inode). The takeover file already names this process, so it is renamed over the stale lock: the lock is replaced
    // in one step, with no moment in which there is none, and the takeover file is gone with it.
    try {
      writeFileSync(takeover, content, { flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const other = readHolder(takeover);
      const at = stat(takeover);
      if (other === undefined || !at) continue; // that takeover has just finished
      if (other ? running(other) : Date.now() - at.mtimeMs < UNREADABLE_GRACE_MS) throw locked(null);
      throw new BatchLockedError(
        `${takeover} was left by an invocation that stopped while it was taking over a stale lock of ${dir}. Make sure no study is running on that directory, then delete ${takeover} and ${file}.`,
      );
    }
    let replaced = false;
    try {
      const now = stat(file);
      const holder = readHolder(file);
      const unchanged =
        now?.ino === examined.ino &&
        now.mtimeMs === examined.mtimeMs &&
        (held === null ? holder === null : same(holder, held));
      if (unchanged) {
        renameSync(takeover, file);
        replaced = true;
        tookOver = held ?? { unreadable: true };
      }
    } finally {
      if (!replaced) removeIfPresent(takeover);
    }
    if (replaced) break;
  }
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    process.off('exit', release);
    try {
      if (same(readHolder(file), me)) unlinkSync(file);
    } catch {
      // Nothing to release: the directory or the lock is gone.
    }
  };
  process.on('exit', release);
  return { tookOver, release };
}
