/**
 * The answers kept of what an inscription says of a person
 * (`workbench.life_marker_readings`, `db/init/15-life-markers.sql`): one row
 * per call to Jev, since the rows are what the calls cost, and the newest that
 * holds a reading is the pair's.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { LifeMarkerReadingsRow } from '../../../db/schema.generated.js';
import type { LifeReading } from '../../jev/lifeQuestion.js';

/** A call's answer as it is kept; `reading` is null for one the client refused. */
export interface AskedReading {
  person: string;
  inscription: string;
  question: number;
  model: string;
  reading: LifeReading | null;
  confidence: number;
  probabilities: Record<string, number>;
  inputTokens: number;
}

/** A kept reading of one person and one inscription. */
export interface KeptReading {
  person: string;
  inscription: string;
  reading: LifeReading;
  confidence: number;
}

export interface ReadingStore {
  /** The newest reading of each inscription about `people`, as this version of the question was answered by this model. */
  kept(people: readonly string[], question: number, model: string): Promise<KeptReading[]>;
  keep(asked: AskedReading): Promise<void>;
}

type KeptRow = Pick<LifeMarkerReadingsRow, 'person' | 'inscription' | 'confidence'> & { reading: LifeReading };

export const databaseReadings: ReadingStore = {
  async kept(people, question, model) {
    const { rows } = await pool.query<KeptRow>(
      `SELECT DISTINCT ON (person, inscription) person, inscription, reading, confidence
         FROM life_marker_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND reading IS NOT NULL
        ORDER BY person, inscription, asked_at DESC, id DESC`,
      [people, question, model],
    );
    return rows.map(row => ({ ...row, confidence: Number(row.confidence) }));
  },
  async keep(asked) {
    await pool.query(
      `INSERT INTO workbench.life_marker_readings (person, inscription, question, model, reading, confidence, probabilities, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [asked.person, asked.inscription, asked.question, asked.model, asked.reading, asked.confidence,
        JSON.stringify(asked.probabilities), asked.inputTokens],
    );
  },
};
