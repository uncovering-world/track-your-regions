/**
 * One build of a project at a time (ADR-0257): a lock file naming the
 * process that holds it.
 *
 * A lock appears whole: it is written to a file of its own and linked into
 * place, and a link fails where the name exists, so no build ever reads a
 * lock half written. A lock whose process is gone is removed under a guard,
 * itself a lock taken the same way, and only while it is still the file
 * judged stale (the same inode): while it exists no build can link another in
 * its place, and only a guard's holder removes a lock that is not its own, so
 * the file removed is the one judged. A guard is never removed but by its
 * holder: one whose recoverer died inside the few statements it holds it is
 * named to the operator to remove, since two builds removing it at once could
 * each take it.
 */
import { linkSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

/** A lock with no process in it older than this was left so by a build that died writing it. */
const UNREAD_LOCK_LEFT_AFTER_MS = 10 * 1000;

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

/** The process a lock file names, or null where it names none or there is none. */
export function lockHolder(path) {
  try {
    const pid = Number(readFileSync(path, 'utf8'));
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function statOf(path) {
  try {
    return statSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Link a file naming `pid` in at `path`; answers false where `path` exists. */
function create(path, pid) {
  const whole = `${path}.${pid}.new`;
  writeFileSync(whole, String(pid));
  try {
    linkSync(whole, path);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally {
    rmSync(whole, { force: true });
  }
}

function releaseOwn(path, pid) {
  if (lockHolder(path) === pid) rmSync(path, { force: true });
}

/** Whether the file at `path`, as `stat` found it, is a lock no living build holds. */
function isStale(path, stat, { alive, now }) {
  const holder = lockHolder(path);
  if (holder !== null) return !alive(holder);
  return now() - stat.mtimeMs > UNREAD_LOCK_LEFT_AFTER_MS;
}

/** Take the guard over recovering `path`; answers whether it was taken, and throws for a guard no living build holds. */
function takeGuard(guard, pid, options) {
  if (create(guard, pid)) return true;
  const holder = lockHolder(guard);
  if (holder !== null && !options.alive(holder)) {
    throw new Error(`Process ${holder} died taking over this project's lock and left ${guard}. `
      + 'If no build of the project is running, remove that file and run the command again.');
  }
  return false;
}

/** Remove the lock at `path` if it is still the file `judged`; answers whether a guard let this build look. */
function removeStale(path, judged, pid, options) {
  const guard = `${path}.guard`;
  if (!takeGuard(guard, pid, options)) return false;
  try {
    const stat = statOf(path);
    if (stat && stat.ino === judged.ino && isStale(path, stat, options)) {
      options.beforeRemove();
      rmSync(path);
    }
    return true;
  } finally {
    releaseOwn(guard, pid);
  }
}

/**
 * Take the lock at `path` for `pid`, from a build that is gone if need be;
 * answers the release, which removes the lock only while `pid` holds it.
 * `alive`, `now`, `afterJudged` and `beforeRemove` are for the specs, which
 * play a second build between the steps.
 */
export function takeLock(path, {
  pid = process.pid, alive = isAlive, now = Date.now, afterJudged = () => {}, beforeRemove = () => {},
} = {}) {
  const options = { alive, now, beforeRemove };
  for (let attempt = 0; attempt < 5; attempt++) {
    if (create(path, pid)) return () => releaseOwn(path, pid);
    const stat = statOf(path);
    if (!stat) continue;
    if (!isStale(path, stat, options)) {
      const holder = lockHolder(path);
      throw new Error(holder === null
        ? `Another build is taking this project's lock (${path}); run it again in a moment.`
        : `Process ${holder} is building this project already (${path}).`);
    }
    afterJudged();
    if (!removeStale(path, stat, pid, options)) {
      throw new Error(`Another build is taking over this project's lock (${path}); run it again in a moment.`);
    }
  }
  throw new Error(`The lock ${path} changed hands while this build tried to take it; run it again.`);
}
