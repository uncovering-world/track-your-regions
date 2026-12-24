/**
 * The answers kept of when the parts of World Heritage sites joined
 * (`workbench.part_year_readings`, `db/init/10-world-heritage.sql`): one row a
 * call, found again by everything the call sent (`partYearAskKey`). A call with
 * an answer the client refused is kept for its cost and asked again.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { PartYearReadingsRow } from '../../../db/schema.generated.js';
import type { KeptAnswer } from '../../jev/partYearQuestion.js';

/** One call as it is kept. */
export interface AskedPartYears {
  site: string;
  /** `partYearAskKey` of the call. */
  key: string;
  question: number;
  model: string;
  /** The articles the passages are of, each at the revision read. */
  articles: ReadonlyArray<{ wiki: string; title: string; revid: number }>;
  /** In the order of the call's parts. */
  answers: readonly KeptAnswer[];
  inputTokens: number;
}

export interface PartYearStore {
  /** The newest whole answer of each call about `sites`, by its key, as this version of the question was answered by this model. */
  kept(sites: readonly string[], question: number, model: string): Promise<Map<string, readonly KeptAnswer[]>>;
  keep(asked: AskedPartYears): Promise<void>;
}

export const databasePartYears: PartYearStore = {
  async kept(sites, question, model) {
    const { rows } = await pool.query<Pick<PartYearReadingsRow, 'asked_sha256'> & { answers: KeptAnswer[] }>(
      `SELECT DISTINCT ON (asked_sha256) asked_sha256, answers
         FROM workbench.part_year_readings
        WHERE site = ANY($1::text[]) AND question = $2 AND model = $3
          AND NOT jsonb_path_exists(answers, '$[*] ? (@ == null)')
        ORDER BY asked_sha256, asked_at DESC, id DESC`,
      [sites, question, model],
    );
    return new Map(rows.map((row) => [row.asked_sha256, row.answers]));
  },
  async keep({ site, key, question, model, articles, answers, inputTokens }) {
    await pool.query(
      `INSERT INTO workbench.part_year_readings (site, asked_sha256, question, model, articles, answers, input_tokens)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)`,
      [site, key, question, model, JSON.stringify(articles), JSON.stringify(answers), inputTokens],
    );
  },
};
