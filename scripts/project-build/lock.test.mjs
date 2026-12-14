import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { takeLock } from './lock.mjs';

const LIVE = 4100;
const GONE = 4200;
const alive = (pid) => pid !== GONE;

describe('takeLock', () => {
  let dir;
  let path;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'build-lock-'));
    path = join(dir, 'tyr-build.lock');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('takes the lock whole, naming its process, and leaves no file of its own behind', () => {
    const release = takeLock(path, { pid: 4300, alive });
    expect(readFileSync(path, 'utf8')).toBe('4300');
    expect(readdirSync(dir)).toEqual(['tyr-build.lock']);
    release();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('refuses a lock a living build holds, and its release removes only its own', () => {
    writeFileSync(path, String(LIVE));
    expect(() => takeLock(path, { pid: 4300, alive })).toThrow(/Process 4100 is building this project already/);
    const release = takeLock(join(dir, 'other.lock'), { pid: 4300, alive });
    writeFileSync(join(dir, 'other.lock'), String(LIVE));
    release();
    expect(readFileSync(join(dir, 'other.lock'), 'utf8')).toBe(String(LIVE));
  });

  it('takes over a lock whose build is gone', () => {
    writeFileSync(path, String(GONE));
    takeLock(path, { pid: 4300, alive });
    expect(readFileSync(path, 'utf8')).toBe('4300');
    expect(readdirSync(dir)).toEqual(['tyr-build.lock']);
  });

  it('leaves alone a lock a second build took after this one judged the old one stale', () => {
    writeFileSync(path, String(GONE));
    // Between the judgement and the guard, a second build removes the stale lock and links in its own.
    // Its file is made before the old one goes, so the two never share an inode.
    const afterJudged = () => {
      writeFileSync(join(dir, 'second'), String(LIVE));
      rmSync(path);
      linkSync(join(dir, 'second'), path);
      rmSync(join(dir, 'second'));
    };
    expect(() => takeLock(path, { pid: 4300, alive, afterJudged })).toThrow(/Process 4100 is building this project already/);
    expect(readFileSync(path, 'utf8')).toBe(String(LIVE));
  });

  it('removes nothing while a living build holds the guard over a stale lock', () => {
    writeFileSync(path, String(GONE));
    writeFileSync(`${path}.guard`, String(LIVE));
    expect(() => takeLock(path, { pid: 4300, alive })).toThrow(/Another build is taking over this project's lock/);
    expect(readFileSync(path, 'utf8')).toBe(String(GONE));
  });

  it('never removes a guard a build died holding, which two builds removing at once could each take, and names it to the operator', () => {
    writeFileSync(path, String(GONE));
    writeFileSync(`${path}.guard`, String(GONE));
    expect(() => takeLock(path, { pid: 4300, alive })).toThrow(/Process 4200 died taking over this project's lock and left .*\.guard/);
    expect(readFileSync(`${path}.guard`, 'utf8')).toBe(String(GONE));
    expect(readFileSync(path, 'utf8')).toBe(String(GONE));
  });

  it('waits on a lock that names no process while it is new, and takes it once it is old', () => {
    writeFileSync(path, '');
    expect(() => takeLock(path, { pid: 4300, alive })).toThrow(/Another build is taking this project's lock/);
    const old = new Date(Date.now() - 60 * 1000);
    utimesSync(path, old, old);
    takeLock(path, { pid: 4300, alive });
    expect(readFileSync(path, 'utf8')).toBe('4300');
  });
});
