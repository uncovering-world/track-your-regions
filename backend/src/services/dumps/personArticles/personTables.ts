/**
 * The tables the articles about famous people are kept in
 * (`db/init/25-person-articles.sql`, ADR-0336), and how a build writes them.
 * Every article found is staged, edition by edition, and with the last edition
 * the whole copy is replaced in one transaction by the longest of them, so what
 * is kept is always of one run.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../../db/index.js';
import type { PersonArticlePartsRow, PersonArticleStagingRow } from '../../../db/schema.generated.js';
import { StagedFiles } from '../searchIndex/stagedFiles.js';
import type { CopyNeeds } from '../wikidata/buildRules.js';
import type { PersonEdition } from './editions.js';
import type { Measured } from './length.js';
import type { PeopleByTitle } from './lookedFor.js';

/** What is read by the build at work, or by one cut short: an edition is one file, that of its articles. */
export const staged = new StagedFiles({ parts: 'person_article_parts', rows: ['person_article_staging'] });

/** A person's article in one edition. */
export interface PersonArticle extends Measured {
  title: string;
  pageId: number;
  revision: number;
  revisedAt: string;
  wikitext: string;
}

export async function stageArticles(fileName: string, rows: readonly PersonArticle[]): Promise<void> {
  if (rows.length === 0) return;
  await pool.query(
    `INSERT INTO person_article_staging (file_name, person, wiki, title, page_id, revision, revised_at, letters, wikitext)
     SELECT $1, a.* FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::bigint[], $7::timestamptz[], $8::int[], $9::text[]) AS a`,
    [fileName, rows.map(r => r.person), rows.map(r => r.wiki), rows.map(r => r.title), rows.map(r => r.pageId), rows.map(r => r.revision),
      rows.map(r => r.revisedAt), rows.map(r => r.letters), rows.map(r => r.wikitext)],
  );
}

const asJson = (lookedFor: PeopleByTitle) => JSON.stringify(Object.fromEntries(lookedFor));

/** An edition is read, with everything found of `lookedFor` staged. */
export async function recordEdition(fileName: string, lookedFor: PeopleByTitle, redirects: number): Promise<void> {
  await pool.query('INSERT INTO person_article_parts (file_name, looked_for, redirects) VALUES ($1, $2::jsonb, $3)', [fileName, asJson(lookedFor), redirects]);
}

/** Whether a build cut short had read this edition, for the very articles looked for now. */
export async function editionIsRead(fileName: string, lookedFor: PeopleByTitle): Promise<boolean> {
  const { rowCount } = await pool.query('SELECT 1 FROM person_article_parts WHERE file_name = $1 AND looked_for = $2::jsonb', [fileName, asJson(lookedFor)]);
  return (rowCount ?? 0) > 0;
}

/** How long each staged article is, without its text. */
export async function stagedArticles(): Promise<Measured[]> {
  const { rows } = await pool.query<Pick<PersonArticleStagingRow, 'person' | 'letters'> & { wiki: PersonEdition }>(
    'SELECT person, wiki, letters FROM person_article_staging ORDER BY person, wiki',
  );
  return rows;
}

/** How many of the titles looked for were redirects, over the editions read. */
export async function redirectsMet(): Promise<number> {
  const { rows } = await pool.query<Pick<PersonArticlePartsRow, 'redirects'>>('SELECT redirects FROM person_article_parts');
  return rows.reduce((sum, { redirects }) => sum + redirects, 0);
}

/** Put the chosen of the staged articles in place of the copy kept, and empty the staging. */
export async function keepArticles(chosen: readonly Measured[], { dumpDate, buildId, people }: { dumpDate: string; buildId: number; people: number }): Promise<number> {
  return inTransaction(async (client: PoolClient) => {
    await client.query('TRUNCATE person_articles');
    const { rowCount } = await client.query(
      `INSERT INTO person_articles (person, wiki, title, page_id, revision, revised_at, letters, wikitext)
       SELECT person, wiki, title, page_id, revision, revised_at, letters, wikitext
         FROM person_article_staging JOIN unnest($1::text[], $2::text[]) AS chosen(person, wiki) USING (person, wiki)`,
      [chosen.map(({ person }) => person), chosen.map(({ wiki }) => wiki)],
    );
    await client.query('INSERT INTO person_article_builds (build_id, dump_date, people, articles) VALUES ($1, $2, $3, $4)', [buildId, dumpDate, people, rowCount ?? 0]);
    await staged.empty(client);
    return rowCount ?? 0;
  });
}

/** The copy in place, the run it was cut from, and whether its rows stand. Null where none was kept. */
export async function latestPersonArticles(): Promise<{ dumpDate: string; swappedAt: Date; needs: CopyNeeds; readable: boolean } | null> {
  const { rows: [kept] } = await pool.query<{ dump_date: string; kept_at: Date; readable: boolean }>(
    `SELECT to_char(dump_date, 'YYYY-MM-DD') AS dump_date, kept_at, EXISTS (SELECT 1 FROM person_articles) AS readable
       FROM person_article_builds ORDER BY kept_at DESC, build_id DESC LIMIT 1`,
  );
  return kept ? { dumpDate: kept.dump_date, swappedAt: kept.kept_at, needs: kept.readable ? 'nothing' : 'rebuild', readable: kept.readable } : null;
}
