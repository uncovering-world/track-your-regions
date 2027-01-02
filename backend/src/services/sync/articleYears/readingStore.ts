/**
 * The answers kept of the year a place was finished by its article
 * (`workbench.article_year_readings`, `db/init/30-article-years.sql`): one row a
 * call, found again by everything the call sent (`articleYearAskKey`). An
 * answer the client refused is kept for its cost and asked again.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { ArticleYearReadingsRow } from '../../../db/schema.generated.js';
import type { YearAnswer } from '../../jev/articleYearQuestion.js';

/** An answer with the revision of the article it was given about. */
export interface KeptYear extends YearAnswer {
  revision: number;
}

/** One call as it is kept. */
export interface AskedYear {
  item: string;
  /** `articleYearAskKey` of the call. */
  key: string;
  question: number;
  model: string;
  title: string;
  revision: number;
  /** Null for an answer the client refused. */
  answer: YearAnswer | null;
  inputTokens: number;
}

export interface ArticleYearStore {
  /** The newest answer of each call about `items`, by its key, as this version of the question was answered by this model. */
  kept(items: readonly string[], question: number, model: string): Promise<Map<string, KeptYear>>;
  keep(asked: AskedYear): Promise<void>;
}

type KeptRow = Pick<ArticleYearReadingsRow, 'asked_sha256'> & { answer: string; sure: number; revid: number };

export const databaseArticleYears: ArticleYearStore = {
  async kept(items, question, model) {
    const { rows } = await pool.query<KeptRow>(
      `SELECT DISTINCT ON (asked_sha256) asked_sha256, answer, sure, revid::float8 AS revid
         FROM workbench.article_year_readings
        WHERE item = ANY($1::text[]) AND question = $2 AND model = $3 AND answer IS NOT NULL
        ORDER BY asked_sha256, asked_at DESC, id DESC`,
      [items, question, model],
    );
    return new Map(rows.map(({ asked_sha256, answer, sure, revid }) => [asked_sha256, { answer, sure, revision: revid }]));
  },
  async keep({ item, key, question, model, title, revision, answer, inputTokens }) {
    await pool.query(
      `INSERT INTO workbench.article_year_readings (item, asked_sha256, question, model, title, revid, answer, sure, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [item, key, question, model, title, revision, answer?.answer ?? null, answer?.sure ?? null, inputTokens],
    );
  },
};
