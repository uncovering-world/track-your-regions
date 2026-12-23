/**
 * The tables the houses' articles are kept in (`db/init/15-life-markers.sql`,
 * ADR-0300), and how a build writes them. An edition is read file by file into
 * the staging tables and kept in one transaction once every file of it is read, so what a run
 * reads of an edition is always of one dump. A file's rows count only once the
 * file is recorded as read (`house_article_parts`), which is after it is verified.
 */

import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../../db/index.js';
import type { CopyNeeds } from '../wikidata/buildRules.js';
import { HOUSE_EDITIONS, type HouseEdition } from './editions.js';

/**
 * An edition kept from a run this many days older than another, or fewer, is
 * not read again from that one: a build that lasts past a Sunday goes on with a
 * newer run than it began with, and an article seldom changes in a month.
 */
export const SAME_BUILD_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;

const lastRunServed = (kept: string): string => new Date(Date.parse(kept) + SAME_BUILD_DAYS * DAY_MS).toISOString().slice(0, 10);
/** Whether an edition kept from the run of `kept` serves for that of `dumpDate` too. */
export const servesRunOf = (kept: string, dumpDate: string): boolean => dumpDate <= lastRunServed(kept);

const STAGING = ['house_article_parts', 'house_article_staging', 'house_title_staging'] as const;

/** A house's article as a file of the index gave it. */
export interface StagedArticle {
  item: string;
  title: string;
  revision: number;
  opening: string;
  further: string;
  links: string[];
}

/** A title of an edition and the item of its article; `redirect` where the title only leads there. */
export interface StagedTitle {
  title: string;
  item: string;
  redirect: boolean;
}

export async function stageArticles(fileName: string, rows: readonly StagedArticle[]): Promise<void> {
  if (rows.length === 0) return;
  await pool.query(
    `INSERT INTO house_article_staging (file_name, item, title, revision, opening, further, links)
     SELECT $1, a.item, a.title, a.revision, a.opening, a.further, a.links
       FROM jsonb_to_recordset($2::jsonb) AS a(item text, title text, revision bigint, opening text, further text, links text[])`,
    [fileName, JSON.stringify(rows)],
  );
}

export async function stageTitles(fileName: string, rows: readonly StagedTitle[]): Promise<void> {
  if (rows.length === 0) return;
  await pool.query(
    `INSERT INTO house_title_staging (file_name, title, item, redirect)
     SELECT $1, t.title, t.item, t.redirect FROM unnest($2::text[], $3::text[], $4::boolean[]) AS t(title, item, redirect)`,
    [fileName, rows.map(({ title }) => title), rows.map(({ item }) => item), rows.map(({ redirect }) => redirect)],
  );
}

/** Drop what was staged of a file that was not read to its end, its record included: that may stand where only its answer was lost. */
export async function dropFile(fileName: string): Promise<void> {
  await inTransaction(async (client: PoolClient) => {
    for (const table of STAGING) await client.query(`DELETE FROM ${table} WHERE file_name = $1`, [fileName]);
  });
}

/** The file is read and verified, with everything it held of `lookedFor` staged. */
export async function recordFile(fileName: string, lookedFor: readonly string[]): Promise<void> {
  await pool.query('INSERT INTO house_article_parts (file_name, looked_for) VALUES ($1, $2::text[])', [fileName, lookedFor]);
}

/** A file recorded as read, and the places it was read for. */
export interface FileRead { fileName: string; lookedFor: string[] }

/** One of the files a build cut short had read of the edition it was at, or null; all of them were read for the same places. */
export async function fileLeft(): Promise<FileRead | null> {
  const { rows: [row] } = await pool.query<{ file_name: string; looked_for: string[] }>(
    'SELECT file_name, looked_for FROM house_article_parts ORDER BY file_name LIMIT 1',
  );
  return row ? { fileName: row.file_name, lookedFor: row.looked_for } : null;
}

/**
 * Which of an edition's files are read already, with every place now looked for.
 * Anything else staged is dropped: another edition's or another run's files, and
 * the rows of a file a stopped worker left half read.
 */
export async function filesRead(fileNames: readonly string[], lookedFor: readonly string[]): Promise<Set<string>> {
  const { rows } = await pool.query<{ file_name: string }>(
    'SELECT file_name FROM house_article_parts WHERE file_name = ANY($1::text[]) AND looked_for @> $2::text[]', [fileNames, lookedFor],
  );
  const read = rows.map(({ file_name }) => file_name);
  if (read.length === 0) await pool.query(`TRUNCATE ${STAGING.join(', ')}`);
  else for (const table of STAGING) await pool.query(`DELETE FROM ${table} WHERE file_name <> ALL($1::text[])`, [read]);
  return new Set(read);
}

/** What the staging tables take of the disk. */
export async function stagedBytes(): Promise<number> {
  const { rows: [{ bytes }] } = await pool.query<{ bytes: string }>(
    'SELECT sum(pg_total_relation_size(name::regclass)) AS bytes FROM unnest($1::text[]) AS name', [STAGING],
  );
  return Number(bytes);
}

/** An edition read whole. */
export interface ReadEdition {
  wiki: HouseEdition;
  dumpDate: string;
  buildId: number;
  lookedFor: readonly string[];
}

/** How many of the places looked for the edition's files held. */
export async function articlesFound(): Promise<number> {
  const { rows: [{ n }] } = await pool.query<{ n: number }>('SELECT count(DISTINCT item)::int AS n FROM house_article_staging');
  return n;
}

/**
 * Keep the staged edition in place of what was kept of it. A place whose article
 * was read in another edition until now leaves that one.
 */
export async function keepEdition({ wiki, dumpDate, buildId, lookedFor }: ReadEdition): Promise<{ articles: number; links: number }> {
  return inTransaction(async (client: PoolClient) => {
    await client.query('DELETE FROM house_articles WHERE wiki = $1 OR item = ANY($2::text[])', [wiki, lookedFor]);
    const articles = await client.query(
      `INSERT INTO house_articles (item, wiki, title, revision, opening, further, links)
       SELECT DISTINCT ON (item) item, $1, title, revision, opening, further, links
         FROM house_article_staging ORDER BY item, revision DESC`,
      [wiki],
    );
    await client.query('DELETE FROM house_article_links WHERE wiki = $1', [wiki]);
    // A title is an article's own before it is a redirect's.
    const links = await client.query(
      `INSERT INTO house_article_links (wiki, title, item)
       SELECT DISTINCT ON (t.title) $1, t.title, t.item
         FROM house_title_staging t
         JOIN (SELECT DISTINCT unnest(links) AS title FROM house_article_staging) named USING (title)
        ORDER BY t.title, t.redirect, t.item`,
      [wiki],
    );
    await client.query(
      `INSERT INTO house_article_editions (wiki, dump_date, build_id, looked_for, found) VALUES ($1, $2, $3, $4::text[], $5)
       ON CONFLICT (wiki) DO UPDATE SET dump_date = EXCLUDED.dump_date, build_id = EXCLUDED.build_id,
             looked_for = EXCLUDED.looked_for, found = EXCLUDED.found, kept_at = now()`,
      [wiki, dumpDate, buildId, lookedFor, articles.rowCount ?? 0],
    );
    await client.query(`TRUNCATE ${STAGING.join(', ')}`);
    return { articles: articles.rowCount ?? 0, links: links.rowCount ?? 0 };
  });
}

/** An edition as it was kept. */
export interface KeptEdition {
  dumpDate: string;
  keptAt: Date;
  lookedFor: string[];
}

export async function keptEditions(): Promise<Map<string, KeptEdition>> {
  const { rows } = await pool.query<{ wiki: string; dump_date: string; kept_at: Date; looked_for: string[] }>(
    "SELECT wiki, to_char(dump_date, 'YYYY-MM-DD') AS dump_date, kept_at, looked_for FROM house_article_editions",
  );
  return new Map(rows.map(({ wiki, dump_date, kept_at, looked_for }) => [wiki, { dumpDate: dump_date, keptAt: kept_at, lookedFor: looked_for }]));
}

/**
 * The articles in place: the date of the oldest edition among them, since a
 * reader may be reading that one, the last run it serves for, and whether every
 * edition is there. A build cut short leaves the editions it kept, which is no
 * whole copy.
 */
export async function latestArticles(): Promise<{ dumpDate: string; servesUntil: string; swappedAt: Date; needs: CopyNeeds; readable: boolean } | null> {
  const kept = [...(await keptEditions()).entries()].filter(([wiki]) => (HOUSE_EDITIONS as readonly string[]).includes(wiki)).map(([, edition]) => edition);
  if (kept.length === 0) return null;
  const whole = kept.length === HOUSE_EDITIONS.length;
  const oldest = kept.map(({ dumpDate }) => dumpDate).sort()[0];
  return {
    dumpDate: oldest, servesUntil: lastRunServed(oldest),
    swappedAt: new Date(Math.max(...kept.map(({ keptAt }) => keptAt.getTime()))),
    needs: whole ? 'nothing' : 'rebuild', readable: whole,
  };
}
