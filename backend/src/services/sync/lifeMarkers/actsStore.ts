/**
 * The answers kept of what a famous person did where their marker stands
 * (`workbench.life_act_readings`, `db/init/15-life-markers.sql`): one row per
 * call to Jev, since the rows are what the calls cost, and the newest that
 * holds a reading is the pair's.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { CheckValue, LifeActReadingsRow } from '../../../db/schema.generated.js';
import type { ActsReading } from '../../jev/actsQuestion.js';
import type { JevChoiceOutcome } from '../../jev/jevClient.js';

/** A call's answers as they are kept; `reading` is null where the client refused one of them. */
export interface AskedActs {
  person: string;
  inscription: string;
  question: number;
  model: string;
  reading: ActsReading | null;
  answers: Record<string, JevChoiceOutcome>;
  inputTokens: number;
}

/** A kept reading of one person and one inscription. */
export interface KeptActs {
  person: string;
  inscription: string;
  reading: ActsReading;
}

export interface ActsStore {
  /** The newest reading of each inscription about `people`, as this version of the questions was answered by this model. */
  kept(people: readonly string[], question: number, model: string): Promise<KeptActs[]>;
  keep(asked: AskedActs): Promise<void>;
}

type KeptRow = Pick<LifeActReadingsRow, 'person' | 'inscription' | 'from_year' | 'until_year'> & { acts: CheckValue<'life_act_readings', 'acts'>[]; near: boolean };

export const databaseActs: ActsStore = {
  async kept(people, question, model) {
    const { rows } = await pool.query<KeptRow>(
      `SELECT DISTINCT ON (person, inscription) person, inscription, acts, near, from_year, until_year
         FROM life_act_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND acts IS NOT NULL
        ORDER BY person, inscription, asked_at DESC, id DESC`,
      [people, question, model],
    );
    return rows.map(({ person, inscription, acts, near, from_year, until_year }) =>
      ({ person, inscription, reading: { acts, near, fromYear: from_year, untilYear: until_year } }));
  },
  async keep(asked) {
    await pool.query(
      `INSERT INTO workbench.life_act_readings (person, inscription, question, model, acts, near, from_year, until_year, answers, input_tokens)
       VALUES ($1, $2, $3, $4, $5::text[], $6, $7, $8, $9::jsonb, $10)`,
      [asked.person, asked.inscription, asked.question, asked.model, asked.reading?.acts ?? null, asked.reading?.near ?? null,
        asked.reading?.fromYear ?? null, asked.reading?.untilYear ?? null, JSON.stringify(asked.answers), asked.inputTokens],
    );
  },
};
