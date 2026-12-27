/**
 * The tables the copy of Wikimedia Commons is kept in
 * (`db/init/24-commons-files.sql`, ADR-0332), and how a build writes them. The
 * index is read file by file into the staging tables, and with its last file
 * the whole copy is replaced in one transaction, so what is kept is always of
 * one run.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../../db/index.js';
import type { CommonsFilesSoughtRow } from '../../../db/schema.generated.js';
import { lastRunServed, StagedFiles } from '../searchIndex/stagedFiles.js';
import type { CopyNeeds } from '../wikidata/buildRules.js';
import type { IndexedFile } from './fileLine.js';
import type { KeptFor, Sought } from './keeping.js';

/** How long a copy serves before a newer run is worth 150 GB again: a build every three months is proposed (ADR-0332 decision 6). */
export const COPY_SERVES_DAYS = 90;

/** What is read of the index by the build at work, or by one cut short. */
export const staged = new StagedFiles({ parts: 'commons_files_parts', rows: ['commons_files_staging'], begun: 'commons_sought_staging' });

/** A picture file and why it is kept. */
export interface KeptFile extends IndexedFile { keptFor: KeptFor[] }

export async function stageFiles(fileName: string, rows: readonly KeptFile[]): Promise<void> {
  if (rows.length === 0) return;
  await pool.query(
    `INSERT INTO commons_files_staging (file_name, title, categories, point, depicts, mime, width, height, bytes, licences, copyright_status, kept_for)
     SELECT $1, f.title, f.categories, ST_SetSRID(ST_MakePoint((f.point->>'lon')::float8, (f.point->>'lat')::float8), 4326),
            f.depicts, f.mime, f.width, f.height, f.bytes, f.licences, f."copyrightStatus", f."keptFor"
       FROM jsonb_to_recordset($2::jsonb) AS f(title text, categories text[], point jsonb, depicts text[], mime text,
            width integer, height integer, bytes bigint, licences text[], "copyrightStatus" text, "keptFor" text[])`,
    [fileName, JSON.stringify(rows)],
  );
}

/** The file of the index is read and verified, with everything kept of it staged. */
export async function recordFile(fileName: string): Promise<void> {
  await pool.query('INSERT INTO commons_files_parts (file_name) VALUES ($1)', [fileName]);
}

/** The files a build cut short had read, all of one run. */
export async function filesRead(): Promise<string[]> {
  const { rows } = await pool.query<{ file_name: string }>('SELECT file_name FROM commons_files_parts ORDER BY file_name');
  return rows.map(({ file_name }) => file_name);
}

/** Write down what a build that begins looks for, before its first file. */
export async function beginWith({ categories, items, points }: Sought): Promise<void> {
  await staged.empty();
  await pool.query(
    `INSERT INTO commons_sought_staging (what, name, lon, lat)
     SELECT 'category', name, NULL::float8, NULL::float8 FROM unnest($1::text[]) AS name
     UNION ALL SELECT 'item', name, NULL, NULL FROM unnest($2::text[]) AS name
     UNION ALL SELECT 'point', * FROM unnest($3::text[], $4::float8[], $5::float8[])`,
    [categories, items, points.map(({ ref }) => ref), points.map(({ lon }) => lon), points.map(({ lat }) => lat)],
  );
}

/** What the build cut short looks for, as it was written down when it began. */
export async function soughtSinceBegun(): Promise<Sought> {
  const { rows } = await pool.query<CommonsFilesSoughtRow>('SELECT what, name, lon, lat FROM commons_sought_staging');
  const named = (what: string) => rows.filter(row => row.what === what);
  return {
    categories: named('category').map(({ name }) => name),
    items: named('item').map(({ name }) => name),
    points: named('point').map(({ name, lon, lat }) => ({ ref: name, lon: lon!, lat: lat! })),
  };
}

/** How many of the staged files are kept, and how many for each reason; a file may be kept for several. */
export async function stagedCounts(): Promise<{ files: number } & Record<KeptFor, number>> {
  const { rows: [counts] } = await pool.query<{ files: number } & Record<KeptFor, number>>(
    `SELECT count(*)::int AS files, count(*) FILTER (WHERE 'category' = ANY(kept_for))::int AS category,
            count(*) FILTER (WHERE 'depicts' = ANY(kept_for))::int AS depicts, count(*) FILTER (WHERE 'near' = ANY(kept_for))::int AS near,
            count(*) FILTER (WHERE 'plaque' = ANY(kept_for))::int AS plaque
       FROM commons_files_staging`,
  );
  return counts;
}

/** Put what is staged in place of the copy kept, and empty the staging. */
export async function keepFiles({ dumpDate, buildId }: { dumpDate: string; buildId: number }): Promise<number> {
  return inTransaction(async (client: PoolClient) => {
    await client.query('TRUNCATE commons_files, commons_files_sought');
    // A page moved while the run was written may stand in two of its files.
    const { rowCount } = await client.query(
      `INSERT INTO commons_files (title, categories, point, depicts, mime, width, height, bytes, licences, copyright_status, kept_for)
       SELECT title, categories, point, depicts, mime, width, height, bytes, licences, copyright_status, kept_for
         FROM commons_files_staging
       ON CONFLICT (title) DO NOTHING`,
    );
    await client.query('INSERT INTO commons_files_sought SELECT * FROM commons_sought_staging');
    await client.query('INSERT INTO commons_files_builds (build_id, dump_date, files) VALUES ($1, $2, $3)', [buildId, dumpDate, rowCount ?? 0]);
    await staged.empty(client);
    return rowCount ?? 0;
  });
}

/**
 * The copy in place, the run it was cut from, the last run it serves for, and whether its
 * rows stand: the record of a build may outlive what it kept. Null where none was kept.
 */
export async function latestFiles(): Promise<{ dumpDate: string; servesUntil: string; swappedAt: Date; needs: CopyNeeds; readable: boolean } | null> {
  const { rows: [kept] } = await pool.query<{ dump_date: string; kept_at: Date; readable: boolean }>(
    `SELECT to_char(dump_date, 'YYYY-MM-DD') AS dump_date, kept_at,
            EXISTS (SELECT 1 FROM commons_files_sought) AND (files = 0 OR EXISTS (SELECT 1 FROM commons_files)) AS readable
       FROM commons_files_builds ORDER BY kept_at DESC, build_id DESC LIMIT 1`,
  );
  if (!kept) return null;
  return {
    dumpDate: kept.dump_date, servesUntil: lastRunServed(kept.dump_date, COPY_SERVES_DAYS), swappedAt: kept.kept_at,
    needs: kept.readable ? 'nothing' : 'rebuild', readable: kept.readable,
  };
}
