/** The copy of the articles about famous people (ADR-0336) as a database spec of Famous people's houses needs it. */

import { pool } from '../db/index.js';
import { lettersOf } from '../services/dumps/personArticles/length.js';

/** An article: whose, in which edition, and its text. The longer text is the longer article. */
export interface BiographyFixture { person: string; wiki?: string; wikitext: string }

export async function clearBiographies(): Promise<void> {
  await pool.query('TRUNCATE person_articles, person_article_builds, life_biography_readings');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'person-articles'");
}

/** Puts the articles in place of those kept, as a build does; the answers kept stay. */
export async function biographiesAre(articles: readonly BiographyFixture[]): Promise<void> {
  await pool.query('TRUNCATE person_articles');
  const { rows: [build] } = await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('person-articles', 'local', 'success') RETURNING id");
  await pool.query("INSERT INTO person_article_builds (build_id, dump_date, people, articles) VALUES ($1, '2026-12-01', $2, $2)", [build.id, articles.length]);
  for (const { person, wiki = 'enwiki', wikitext } of articles) {
    await pool.query(
      `INSERT INTO person_articles (person, wiki, title, page_id, revision, revised_at, letters, wikitext) VALUES ($1, $2, $1, 1, 1, '2026-12-01', $3, $4)`,
      [person, wiki, lettersOf(wikitext), wikitext],
    );
  }
}
