import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { DumpFile } from './catalog.js';
import {
  activeBuildOf, beat, BuildAlreadyRunning, claimNextBuild, closeBuild, closeOrphanedBuilds, enqueueBuild, failBuildsOf,
  recentBuilds, recordFile, recordUpdate, requestCancel,
} from './ledger.js';

/**
 * The dump build ledger against PostgreSQL (ADR-0101 decision 3, ADR-0106):
 * a build is queued, taken by one worker, followed through its heartbeat and
 * progress, stopped through its row, and closed with its outcome; at most one
 * build of a dump is queued or running; a build whose process stopped is
 * closed as failed. The cases use every dump but the entities one, whose rows
 * the subset build's spec holds, and clear them before and after each case.
 */

const clear = () => pool.query("DELETE FROM dump_builds WHERE dump <> 'wikidata-entities'");
beforeEach(clear);
afterAll(clear);

const file = (n: number, over: Partial<DumpFile> = {}): DumpFile => ({
  key: 'enwiki-page-props', fileName: `enwiki-2026100${n}-page_props.sql.gz`, url: `https://dumps.wikimedia.org/fixture-${n}.json.gz`,
  date: '2026-10-07', checksum: { kind: 'sha1', value: 'a'.repeat(40) }, expectedBytes: 1000, compression: 'gzip', ...over,
});

const row = async (id: number) => (await pool.query('SELECT * FROM dump_builds WHERE id = $1', [id])).rows[0];
const progress = { phase: 'reading' as const, message: 'Reading...', downloaded: 10, read: 5, lines: 2, etaSeconds: 600 };

/** A build queued and taken by `runner`, as the worker takes one. */
async function running(dump: string, runner = 'worker:fixture', kind: 'verify' | 'rederive' = 'verify'): Promise<number> {
  await enqueueBuild(dump, 'local', { kind }, null);
  const claimed = await claimNextBuild(runner);
  return claimed!.id;
}

describe('the dump build ledger (ADR-0106)', () => {
  it('queues a build with what was asked for, and refuses a second one of the same dump', async () => {
    const id = await enqueueBuild('enwiki-page-props', 'local', { kind: 'verify', only: 'enwiki-20261005-page_props.sql.gz' }, null);
    expect(await row(id)).toMatchObject({ status: 'queued', file_name: null, request: { kind: 'verify', only: 'enwiki-20261005-page_props.sql.gz' } });
    await expect(enqueueBuild('enwiki-page-props', 'local', { kind: 'verify' }, null)).rejects.toBeInstanceOf(BuildAlreadyRunning);
    expect((await activeBuildOf('enwiki-page-props'))?.id).toBe(id);
  });

  it('lets one worker take the oldest queued build, and no other take it again', async () => {
    const first = await enqueueBuild('enwiki-page', 'local', { kind: 'verify' }, null);
    const second = await enqueueBuild('enwiki-linktarget', 'local', { kind: 'verify' }, null);
    expect(await claimNextBuild('worker:a')).toMatchObject({ id: first, dump: 'enwiki-page', request: { kind: 'verify' } });
    expect(await claimNextBuild('worker:b')).toMatchObject({ id: second });
    expect(await claimNextBuild('worker:a')).toBeNull();
    expect(await row(first)).toMatchObject({ status: 'running', runner: 'worker:a' });
  });

  it('records the file, the progress and the heartbeat, and closes the build with what was read', async () => {
    const id = await running('enwiki-page-props');
    await recordFile(id, file(1));
    expect(await beat(id, progress)).toEqual({ cancelRequested: false });
    expect(await row(id)).toMatchObject({ file_name: 'enwiki-20261001-page_props.sql.gz', checksum_expected: 'a'.repeat(40), progress });
    await closeBuild(id, { status: 'success', bytes: 1000, lines: 42, checksumActual: 'a'.repeat(40), error: null });
    expect(await row(id)).toMatchObject({ status: 'success', bytes: '1000', lines: '42' });
    expect(await activeBuildOf('enwiki-page-props')).toBeNull();
  });

  it('closes a queued build at once on a cancel, and tells a running one at its next heartbeat', async () => {
    const queued = await enqueueBuild('enwiki-page', 'local', { kind: 'verify' }, null);
    expect(await requestCancel('enwiki-page')).toBe(true);
    expect(await row(queued)).toMatchObject({ status: 'cancelled' });
    const id = await running('enwiki-page');
    expect(await requestCancel('enwiki-page')).toBe(true);
    expect(await beat(id, progress)).toEqual({ cancelRequested: true });
    expect(await requestCancel('pageviews-user')).toBe(false);
  });

  it('closes a build that stopped beating, or that the starting runner left, and nothing else', async () => {
    const stale = await running('enwiki-page', 'worker:gone');
    await pool.query("UPDATE dump_builds SET heartbeat_at = NOW() - interval '6 minutes' WHERE id = $1", [stale]);
    const mine = await running('enwiki-linktarget', 'worker:me');
    const theirs = await running('enwiki-categorylinks', 'script:fixture');
    const queued = await enqueueBuild('enwiki-page-props', 'local', { kind: 'verify' }, null);
    expect(await closeOrphanedBuilds({ runner: 'worker:me' })).toBe(2);
    expect(await row(stale)).toMatchObject({ status: 'failed', error: 'The build stopped: its process ended or restarted.' });
    expect(await row(mine)).toMatchObject({ status: 'failed' });
    expect(await row(theirs)).toMatchObject({ status: 'running' });
    expect(await row(queued)).toMatchObject({ status: 'queued' });
  });

  it("records why a worker ended on the build it ran, and on no other runner's", async () => {
    const mine = await running('enwiki-page', 'worker:me');
    const theirs = await running('enwiki-linktarget', 'worker:other');
    expect(await failBuildsOf('worker:me', 'The dump worker ended on an uncaught exception: Error: Premature close')).toBe(1);
    expect(await row(mine)).toMatchObject({ status: 'failed', error: 'The dump worker ended on an uncaught exception: Error: Premature close' });
    expect(await row(theirs)).toMatchObject({ status: 'running' });
  });

  it('shows the panel the newest three builds of a dump, newest first', async () => {
    const ids: number[] = [];
    for (let n = 0; n < 4; n += 1) {
      const id = await running('enwiki-linktarget');
      await closeBuild(id, { status: 'failed', bytes: 0, lines: 0, checksumActual: null, error: 'fixture' });
      ids.push(id);
    }
    const shown = (await recentBuilds()).filter(build => build.dump === 'enwiki-linktarget').map(build => build.id);
    expect(shown).toEqual([ids[3], ids[2], ids[1]]);
  });

  it('keeps the file builds shown however many re-derives followed them (#1526)', async () => {
    const files: number[] = [];
    const derives: number[] = [];
    for (let n = 0; n < 2; n += 1) {
      const id = await running('enwiki-categorylinks');
      await closeBuild(id, { status: 'success', bytes: 1, lines: 1, checksumActual: null, error: null });
      files.push(id);
    }
    for (let n = 0; n < 4; n += 1) {
      const id = await running('enwiki-categorylinks', 'worker:fixture', 'rederive');
      await closeBuild(id, { status: 'success', bytes: 0, lines: 0, checksumActual: null, error: null });
      derives.push(id);
    }
    const shown = (await recentBuilds()).filter(build => build.dump === 'enwiki-categorylinks').map(build => build.id);
    expect(shown).toEqual([derives[3], derives[2], derives[1], files[1], files[0]]);
  });

  it('keeps the file builds shown however many updates that read no file followed them (#1437)', async () => {
    const files: number[] = [];
    const updates: number[] = [];
    for (let n = 0; n < 2; n += 1) {
      const id = await running('osm-planet');
      await recordFile(id, file(n, { key: 'osm-planet', fileName: `planet-26101${n}.osm.pbf` }));
      await closeBuild(id, { status: 'success', bytes: 1, lines: 0, checksumActual: null, error: null });
      files.push(id);
    }
    for (let n = 0; n < 4; n += 1) {
      await enqueueBuild('osm-planet', 'local', { kind: 'keep' }, null);
      const id = (await claimNextBuild('worker:fixture'))!.id;
      await recordUpdate(id);
      await closeBuild(id, { status: 'success', bytes: 4, lines: 0, checksumActual: null, error: null });
      updates.push(id);
    }
    // A keeping build that failed before it found its file names none either, and is no update.
    await enqueueBuild('osm-planet', 'local', { kind: 'keep' }, null);
    const failed = (await claimNextBuild('worker:fixture'))!.id;
    await closeBuild(failed, { status: 'failed', bytes: 0, lines: 0, checksumActual: null, error: 'The host lists no complete planet' });
    const shown = (await recentBuilds()).filter(build => build.dump === 'osm-planet').map(build => build.id);
    expect(shown).toEqual([failed, updates[3], updates[2], updates[1], files[1], files[0]]);
    expect((await row(updates[0])).request).toEqual({ kind: 'keep', update: true });
  });

  it('does not take a build before its notBefore, and takes it after (#1437)', async () => {
    const later = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const id = await enqueueBuild('osm-planet', 'local', { kind: 'keep', scheduled: true, notBefore: later }, null);
    expect(await claimNextBuild('worker:fixture')).toBeNull();
    expect(await row(id)).toMatchObject({ status: 'queued' });
    await pool.query("UPDATE dump_builds SET request = request || jsonb_build_object('notBefore', (NOW() - interval '1 minute')::text) WHERE id = $1", [id]);
    expect((await claimNextBuild('worker:fixture'))?.id).toBe(id);
  });

  it('leaves a scheduled build in the queue where asked, and takes one an admin queued after it (#3459)', async () => {
    const scheduled = await enqueueBuild('osm-planet', 'local', { kind: 'keep', scheduled: true }, null);
    const own = await enqueueBuild('enwiki-page', 'stream', { kind: 'verify' }, null);
    expect((await claimNextBuild('worker:fixture', true))?.id).toBe(own);
    expect(await claimNextBuild('worker:fixture', true)).toBeNull();
    expect(await row(scheduled)).toMatchObject({ status: 'queued' });
    expect((await claimNextBuild('worker:fixture'))?.id).toBe(scheduled);
  });

  it('refuses a status or a mode the ledger does not know', async () => {
    const id = await enqueueBuild('enwiki-page-props', 'stream', { kind: 'verify' }, null);
    await expect(pool.query("UPDATE dump_builds SET status = 'half' WHERE id = $1", [id])).rejects.toThrow(/check constraint/);
    await expect(pool.query("UPDATE dump_builds SET mode = 'copy' WHERE id = $1", [id])).rejects.toThrow(/check constraint/);
  });
});
