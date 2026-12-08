import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { GADM_FILE, type DumpFile } from './catalog.js';
import { BuildAlreadyRunning, closeBuild, enqueueBuild, openFetch, recordFile } from './ledger.js';
import { newestRecordedCopies, withRecordedChecksum } from './recordedChecksums.js';

/**
 * The sha256 a file carries where its host publishes none (#2075), against
 * PostgreSQL: the first verified fetch of a file records it on its ledger row,
 * and every later read is held to that first one, never to a failed fetch or
 * a later row; a reader outside the worker holds the one active build a dump
 * may have; and a run's row names the newest verified copy of each.
 */

const DUMPS = ['gadm', 'unesco-whc001'];
const clear = () => pool.query('DELETE FROM dump_builds WHERE dump = ANY($1)', [DUMPS]);
beforeEach(clear);
afterAll(clear);

const gadm: DumpFile = {
  key: 'gadm', fileName: GADM_FILE, url: 'https://geodata.ucdavis.edu/gadm/gadm4.1/gadm_410-gpkg.zip',
  date: '2022-07-16', checksum: null, expectedBytes: null, compression: 'none',
};
const whc001 = (date: string): DumpFile => ({
  key: 'unesco-whc001', fileName: `unesco-${date.replaceAll('-', '')}-whc001.json`, url: 'https://data.unesco.org/x',
  date, checksum: null, expectedBytes: null, compression: 'none',
});

/** A fetch of `file` by a reader outside the worker, closed with `status` and the sha256 it took. */
async function fetched(file: DumpFile, status: 'success' | 'failed', sha256: string | null): Promise<number> {
  const id = await openFetch(file.key, 'script:load-gadm');
  await recordFile(id, file);
  await closeBuild(id, { status, bytes: 10, lines: 0, checksumActual: sha256, error: status === 'failed' ? 'cut' : null });
  return id;
}

describe('a sha256 recorded on the first fetch (#2075)', () => {
  it('is none before any fetch, so the first one is taken unchecked and records it', async () => {
    expect(await withRecordedChecksum(gadm)).toEqual(gadm);
  });

  it('holds every later read to the first verified fetch, past a failed one and a later row', async () => {
    await fetched(gadm, 'failed', null);
    await fetched(gadm, 'success', 'a'.repeat(64));
    await fetched(gadm, 'success', 'b'.repeat(64));
    expect((await withRecordedChecksum(gadm)).checksum).toEqual({ kind: 'sha256', value: 'a'.repeat(64) });
  });

  it("keeps each file's own: a copy of the list taken on another day has none yet", async () => {
    await fetched(whc001('2026-12-01'), 'success', 'c'.repeat(64));
    expect((await withRecordedChecksum(whc001('2026-12-01'))).checksum?.value).toBe('c'.repeat(64));
    expect((await withRecordedChecksum(whc001('2026-12-08'))).checksum).toBeNull();
  });

  it('leaves a file whose host publishes its checksum as it is', async () => {
    const file: DumpFile = { ...gadm, key: 'osm-planet', fileName: 'planet-261012.osm.pbf' };
    expect(await withRecordedChecksum(file)).toBe(file);
  });

  it('lets a reader outside the worker hold the one active build of the dump', async () => {
    await enqueueBuild('gadm', 'local', { kind: 'verify' }, null);
    await expect(openFetch('gadm', 'script:load-gadm')).rejects.toBeInstanceOf(BuildAlreadyRunning);
  });

  it("names the newest verified copy of each on a run's row", async () => {
    await fetched(gadm, 'success', 'a'.repeat(64));
    await fetched(whc001('2026-12-01'), 'success', 'c'.repeat(64));
    await fetched(whc001('2026-12-08'), 'success', 'd'.repeat(64));
    await fetched(whc001('2026-12-09'), 'failed', null);
    expect(await newestRecordedCopies()).toEqual({ 'gadm': '2022-07-16', 'unesco-whc001': '2026-12-08' });
  });
});
