/**
 * The answers kept of what a house's article says of a person, and of what they
 * did there (`workbench.life_home_readings`, `workbench.life_home_act_readings`,
 * `db/init/15-life-markers.sql`), and of what a person's biography says of a place
 * (`workbench.life_biography_readings`, `db/init/25-person-articles.sql`), and of whether they were held there
 * (`workbench.life_captivity_readings`, the same file): one row per person asked about, with its share
 * of what the call cost, since the rows are what the calls cost, and the newest that holds a reading is the pair's. An
 * article is known by `articleKey`, so an edit of its opening asks again.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { LifeBiographyReadingsRow, LifeCaptivityReadingsRow, LifeHomeActReadingsRow, LifeHomeReadingsRow } from '../../../db/schema.generated.js';
import { biographyReadingOf, type BiographyReading } from '../../jev/biographyQuestion.js';
import { captivityReadingOf, type CaptivityReading } from '../../jev/captivityQuestion.js';
import type { HomeReading } from '../../jev/homeQuestion.js';
import { homeActsOf, type HomeActsReading } from '../../jev/homeActsQuestion.js';
import type { JevChoiceOutcome } from '../../jev/jevClient.js';

/** One person asked about in a call, and one text. */
interface Asked {
  person: string;
  /** The title of the article, or the description of the place a biography names, as sent. */
  place: string;
  /** `articleKey` of the title and the text. */
  key: string;
  question: number;
  model: string;
  inputTokens: number;
}

/** A person's answer as it is kept; `reading` is null for one the client refused. */
export interface AskedHome extends Asked {
  reading: HomeReading | null;
  confidence: number;
  probabilities: Record<string, number>;
}

/** A call's answers as they are kept; `reading` is null where the client refused one of them. */
export interface AskedHomeActs extends Asked {
  reading: HomeActsReading | null;
  answers: Record<string, JevChoiceOutcome>;
}

/** A call's answers about a place a biography names, with the place's item. */
export interface AskedBiography extends Asked {
  item: string;
  reading: BiographyReading | null;
  answers: Record<string, JevChoiceOutcome>;
}

/** A call's answers about whether somebody was held at a place. */
export interface AskedCaptivity extends Asked {
  reading: CaptivityReading | null;
  answers: Record<string, JevChoiceOutcome>;
}

export interface KeptHome { person: string; key: string; reading: HomeReading; confidence: number }
export interface KeptHomeActs { person: string; key: string; reading: HomeActsReading }

export interface KeptBiography { person: string; key: string; reading: BiographyReading }

export interface KeptCaptivity { person: string; key: string; reading: CaptivityReading }

export interface HomeReadingStore {
  /** The newest reading of each text about `people`, as this version of the question was answered by this model. */
  kept(people: readonly string[], question: number, model: string): Promise<KeptHome[]>;
  keep(asked: AskedHome): Promise<void>;
  keptActs(people: readonly string[], question: number, model: string): Promise<KeptHomeActs[]>;
  keepActs(asked: AskedHomeActs): Promise<void>;
  keptBiographies(people: readonly string[], question: number, model: string): Promise<KeptBiography[]>;
  keepBiography(asked: AskedBiography): Promise<void>;
  keptCaptivity(people: readonly string[], question: number, model: string): Promise<KeptCaptivity[]>;
  keepCaptivity(asked: AskedCaptivity): Promise<void>;
}

type HomeRow = Pick<LifeHomeReadingsRow, 'person' | 'text_sha256' | 'confidence'> & { reading: HomeReading };
type BiographyRow = Pick<LifeBiographyReadingsRow, 'person' | 'text_sha256'> & { answers: Record<string, JevChoiceOutcome> };
type CaptivityRow = Pick<LifeCaptivityReadingsRow, 'person' | 'text_sha256'> & { answers: Record<string, JevChoiceOutcome> };
type ActsRow = Pick<LifeHomeActReadingsRow, 'person' | 'text_sha256'> & { answers: Record<string, JevChoiceOutcome> };

export const databaseHomeReadings: HomeReadingStore = {
  async kept(people, question, model) {
    const { rows } = await pool.query<HomeRow>(
      `SELECT DISTINCT ON (person, text_sha256) person, text_sha256, reading, confidence
         FROM life_home_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND reading IS NOT NULL
        ORDER BY person, text_sha256, asked_at DESC, id DESC`,
      [people, question, model],
    );
    return rows.map(row => ({ person: row.person, key: row.text_sha256, reading: row.reading, confidence: Number(row.confidence) }));
  },
  async keep(asked) {
    await pool.query(
      `INSERT INTO workbench.life_home_readings (person, place, text_sha256, question, model, reading, confidence, probabilities, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [asked.person, asked.place, asked.key, asked.question, asked.model, asked.reading, asked.confidence,
        JSON.stringify(asked.probabilities), asked.inputTokens],
    );
  },
  async keptActs(people, question, model) {
    const { rows } = await pool.query<ActsRow>(
      `SELECT DISTINCT ON (person, text_sha256) person, text_sha256, answers
         FROM life_home_act_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND acts IS NOT NULL
        ORDER BY person, text_sha256, asked_at DESC, id DESC`,
      [people, question, model],
    );
    // The answers and not the acts beside them, so what is laid over the answers holds for the rows kept before it.
    return rows.flatMap(({ person, text_sha256: key, answers }) => {
      const reading = homeActsOf(answers, answers);
      return reading ? [{ person, key, reading }] : [];
    });
  },
  async keepActs(asked) {
    await pool.query(
      `INSERT INTO workbench.life_home_act_readings
         (person, place, text_sha256, question, model, acts, from_year, until_year, answers, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9::jsonb, $10)`,
      [asked.person, asked.place, asked.key, asked.question, asked.model, asked.reading?.acts ?? null,
        asked.reading?.fromYear ?? null, asked.reading?.untilYear ?? null, JSON.stringify(asked.answers), asked.inputTokens],
    );
  },
  async keptBiographies(people, question, model) {
    const { rows } = await pool.query<BiographyRow>(
      `SELECT DISTINCT ON (person, text_sha256) person, text_sha256, answers
         FROM life_biography_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND acts IS NOT NULL
        ORDER BY person, text_sha256, asked_at DESC, id DESC`,
      [people, question, model],
    );
    return rows.flatMap(({ person, text_sha256: key, answers }) => {
      const reading = biographyReadingOf(answers);
      return reading ? [{ person, key, reading }] : [];
    });
  },
  async keepBiography(asked) {
    await pool.query(
      `INSERT INTO workbench.life_biography_readings (person, item, place, text_sha256, question, model, life, acts, answers, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9::jsonb, $10)`,
      [asked.person, asked.item, asked.place, asked.key, asked.question, asked.model, asked.reading?.life ?? null, asked.reading?.acts ?? null,
        JSON.stringify(asked.answers), asked.inputTokens],
    );
  },
  async keptCaptivity(people, question, model) {
    const { rows } = await pool.query<CaptivityRow>(
      `SELECT DISTINCT ON (person, text_sha256) person, text_sha256, answers
         FROM life_captivity_readings
        WHERE person = ANY($1::text[]) AND question = $2 AND model = $3 AND captive IS NOT NULL
        ORDER BY person, text_sha256, asked_at DESC, id DESC`,
      [people, question, model],
    );
    return rows.flatMap(({ person, text_sha256: key, answers }) => {
      const reading = captivityReadingOf(answers);
      return reading ? [{ person, key, reading }] : [];
    });
  },
  async keepCaptivity(asked) {
    await pool.query(
      `INSERT INTO workbench.life_captivity_readings (person, place, text_sha256, question, model, captive, free, answers, input_tokens)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [asked.person, asked.place, asked.key, asked.question, asked.model, asked.reading?.captive ?? null, asked.reading?.free ?? null,
        JSON.stringify(asked.answers), asked.inputTokens],
    );
  },
};
