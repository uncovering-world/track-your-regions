/**
 * What Jev's calls cost (#2955), for the AI spending limit and Jev's own card.
 *
 * Jev is priced per input token, output free: `JEV_USD_PER_MILLION_INPUT_TOKENS`,
 * the price TypeSafe gives `jev-1.16.0`, the model the client asks (`JEV_MODEL` in
 * `jevClient.ts`), the same as 1.13's and 1.14's (docs.typesafe.ai/models,
 * read 2026-12-17). 1.16's half price until 2026-12-31 is not counted.
 *
 * Each answer keeps what it cost on its own row, in one table per question
 * (`JEV_ASKED_TABLES`), with the time it was asked: a call of several
 * questions gives each row its share, so the rows add up to what the calls
 * cost. No other log holds Jev's spend, so the limit sums these, as Jev's
 * card sums each table it shows.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../db/index.js';

/** What one million input tokens cost, in US dollars (docs.typesafe.ai/models). */
export const JEV_USD_PER_MILLION_INPUT_TOKENS = 0.042;

/** What so many input tokens cost, in US dollars. */
export const usdOfTokens = (tokens: number): number => tokens * JEV_USD_PER_MILLION_INPUT_TOKENS / 1_000_000;

/**
 * What one run has asked Jev and may spend on it, in US dollars, every question
 * of the run together. It is the run's own limit, beside the AI spending limit,
 * which is every model's and may be unset. `askPairs` counts in it and asks
 * nothing more once it is spent; the dozen calls then under way are still paid for.
 */
export interface RunSpend {
  readonly mostUsd: number;
  /** Calls made, one that failed included. */
  calls: number;
  /** What the answered calls cost. */
  inputTokens: number;
}

/** A run that has asked nothing yet. */
export const runSpend = (mostUsd: number): RunSpend => ({ mostUsd, calls: 0, inputTokens: 0 });

export const isSpent = ({ mostUsd, inputTokens }: RunSpend): boolean => usdOfTokens(inputTokens) >= mostUsd;

/**
 * The tables Jev's answers are kept in, each row with its `input_tokens` and
 * `asked_at`. `aiUsage.db.test.ts` holds every such table of the schema to
 * this list, so a new question's table is counted by the limit too.
 */
export const JEV_ASKED_TABLES = [
  'experience_component_item_suggestions',
  'experience_kind_suggestions',
  'experience_merge_suggestions',
  'experience_point_hint_suggestions',
  'experience_view_suggestions',
  'experience_visit_suggestions',
  'life_act_readings',
  'life_biography_readings',
  'life_captivity_readings',
  'life_home_act_readings',
  'life_home_readings',
  'life_marker_readings',
  'part_year_readings',
] as const;

/** What Jev's calls asked today and this month have cost, in US dollars. */
export async function getJevSpendSoFar(): Promise<{ today: number; thisMonth: number }> {
  const asked = JEV_ASKED_TABLES
    .map((table) => `SELECT input_tokens, asked_at FROM ${table} WHERE asked_at >= date_trunc('month', CURRENT_DATE)`)
    .join('\n      UNION ALL\n      ');
  const { rows } = await pool.query<{ today: number; this_month: number }>(`
    SELECT COALESCE(sum(input_tokens) FILTER (WHERE asked_at >= CURRENT_DATE), 0)::float8 AS today,
           COALESCE(sum(input_tokens), 0)::float8 AS this_month
      FROM (
      ${asked}
      ) AS asked
  `);
  return { today: usdOfTokens(rows[0].today), thisMonth: usdOfTokens(rows[0].this_month) };
}
