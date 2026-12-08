/**
 * The sha256 a dump's file carries where its host publishes none (#2075):
 * GADM's GeoPackage and UNESCO's `whc001` export (`checksumRecorded` in
 * `catalog.ts`). The first verified fetch of a file records the sha256 of its
 * bytes on its ledger row (`checksum_actual` in `dump_builds`), and every
 * later read of the same file is held to the first one recorded: a copy that
 * changed on disk, or a second download that is not the first one's bytes, is
 * refused as a damaged file. The ledger is the record, so no table of its own
 * holds them.
 */

import { pool } from '../../db/index.js';
import type { DumpBuildsRow } from '../../db/schema.generated.js';
import { DUMPS, dumpNamed, type DumpFile } from './catalog.js';

/** The file with the sha256 its first verified fetch recorded, where its dump records one; else as it was. */
export async function withRecordedChecksum(file: DumpFile): Promise<DumpFile> {
  if (file.checksum || !dumpNamed(file.key)?.checksumRecorded) return file;
  const result = await pool.query<Pick<DumpBuildsRow, 'checksum_actual'>>(
    `SELECT checksum_actual FROM dump_builds
      WHERE dump = $1 AND file_name = $2 AND status = 'success' AND checksum_actual ~ '^[0-9a-f]{64}$'
      ORDER BY id LIMIT 1`,
    [file.key, file.fileName],
  );
  const value = result.rows[0]?.checksum_actual;
  return value ? { ...file, checksum: { kind: 'sha256', value } } : file;
}

/**
 * The dump date of the newest verified copy of each dump that records its
 * checksum, by key: what a run's row names beside the kept copies
 * (`copiesInPlace`), GADM's version day and the day `whc001` was taken.
 */
export async function newestRecordedCopies(): Promise<Record<string, string>> {
  const keys = DUMPS.filter(dump => dump.checksumRecorded).map(dump => dump.key);
  const result = await pool.query<{ dump: string; dump_date: string }>(
    `SELECT DISTINCT ON (dump) dump, to_char(dump_date, 'YYYY-MM-DD') AS dump_date FROM dump_builds
      WHERE dump = ANY($1) AND status = 'success' AND dump_date IS NOT NULL AND checksum_actual IS NOT NULL
      ORDER BY dump, dump_date DESC, id DESC`,
    [keys],
  );
  return Object.fromEntries(result.rows.map(row => [row.dump, row.dump_date]));
}
