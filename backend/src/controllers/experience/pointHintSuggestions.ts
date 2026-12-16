/**
 * The writes to `experience_point_hint_suggestions` — Jev's judgement of a
 * hint of where a component the World Heritage list placed only roughly stands
 * (#1913, ADR-0087) — under the lock of the place the component's record
 * answers under (ADR-0077 decision 4, `recordAnswererSql`).
 *
 * The table's writers are a closed list the backend lint names
 * (`POINT_HINT_SUGGESTION_WRITE_RULES`): this module alone. A judgement is
 * recorded for the question's whole input (`hintAskedSql`: the question's
 * version, the component's name, reference, listed coordinate and why it is
 * rough, and the hint's label, coordinate, distance and, for an OpenStreetMap
 * object, its tags), so once any of them changes, or the question is worded
 * anew, the question is asked again and the old answer stays as the call it was. Each
 * row keeps the hint's coordinate, which the agreement with the curator's
 * placement is measured against after the hint itself has gone with the
 * question. The input tokens of a call are shared out over its questions, so
 * the rows added up are what the calls cost.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { MEMBERSHIPS, recordAnswererSql } from '../../db/membership.js';
import { recordRoughSql } from '../../db/placePins.js';

/**
 * How near a hint a curator's placement of the component must fall to have taken
 * it: *Move here* writes the hint's own coordinate, and a hand placement this
 * close is the same answer. What the usage count compares a judgement with
 * once the question is closed (`jevUsageController.ts`).
 */
export const HINT_TAKEN_M = 25;

/** What Jev can say of a hint: it is where the component stands, or another place. */
export type HintJudgement = CheckValue<'experience_point_hint_suggestions', 'judgement'>;

/** Where a hint comes from, as the card and the table name it. */
export type HintSource = CheckValue<'experience_point_hint_suggestions', 'source'>;

/**
 * The version of the question `questionFor` builds (pointHintSuggestionController.ts).
 * A change of its words, its options or what it is told is a new question, so
 * it moves with them, and no answer to the old wording stands for the new one.
 */
export const POINT_HINT_QUESTION_VERSION = 3;

/**
 * Everything the question about the hint row `h` (`HINTS`) of the component
 * record `rec` is built from: what a judgement is recorded for and what the
 * card compares a stored one with. That is the question's version, the
 * component's name, reference and listed coordinate and why the list's point
 * is rough, and the hint's label, coordinate, distance and tags. Built in SQL
 * on every side, so no two differ in how a number is spelled.
 */
export function hintAskedSql(rec: string, h = 'h'): string {
  return `(SELECT jsonb_build_object(
                    'question', ${POINT_HINT_QUESTION_VERSION},
                    'component', hpl.name, 'reference', ${rec}.external_id, 'reason', ${recordRoughSql(rec, 'hpl')},
                    'lat', round(ST_Y(hpl.location)::numeric, 5), 'lon', round(ST_X(hpl.location)::numeric, 5),
                    'label', ${h}.label, 'metres', ${h}.metres, 'tags', ${h}.tags,
                    'hintLat', round(ST_Y(${h}.at)::numeric, 5), 'hintLon', round(ST_X(${h}.at)::numeric, 5))
             FROM experiences hpl WHERE hpl.id = ${rec}.experience_id)`;
}

/** What Jev answered for one hint. */
export interface PointHintSuggestion {
  recordId: number;
  source: HintSource;
  ref: string;
  /** Jev's judgement, or null for an answer the client refused. */
  judgement: HintJudgement | null;
  confidence: number;
  probabilities: Record<string, number>;
  /** This question's share of the ask's input tokens, over every call it took. */
  inputTokens: number;
  /**
   * The key of the question as it was built (`hintAskedSql`, read with the hint
   * before the call): recorded as it is, so a component renamed or moved while
   * Jev answered keeps no answer to its old question under its new key.
   */
  asked: unknown;
}

/**
 * Record the judgements of one ask, a row per question, each for its hint as
 * the card reads it now (`hints`, the `HINTS` query over a component's record
 * `rec` and its place `pl`), under the lock. A hint no longer there, or a
 * record the locked place does not answer for, writes nothing. Answers how
 * many rows were written.
 */
export async function recordPointHintSuggestions(
  client: PoolClient,
  lock: LockedExperience,
  model: string,
  hints: string,
  suggestions: readonly PointHintSuggestion[],
): Promise<number> {
  if (suggestions.length === 0) return 0;
  const result = await client.query(
    `INSERT INTO experience_point_hint_suggestions
            (record_id, source, ref, asked, hint_location, judgement, confidence, probabilities, model, input_tokens)
     SELECT rec.id, h.source, h.ref, s.asked::jsonb, h.at, s.judgement, s.confidence, s.probabilities::jsonb, $2, s.input_tokens
       FROM unnest($3::int[], $4::text[], $5::text[], $6::text[], $7::numeric[], $8::text[], $9::int[], $10::text[])
            AS s(record_id, source, ref, judgement, confidence, probabilities, input_tokens, asked)
       JOIN ${MEMBERSHIPS} rec ON rec.id = s.record_id
       JOIN experiences pl ON pl.id = rec.experience_id
      CROSS JOIN LATERAL (${hints}) h
      WHERE ${recordAnswererSql('rec')} = $1 AND h.source = s.source AND h.ref = s.ref`,
    [
      lock.id, model,
      suggestions.map(s => s.recordId), suggestions.map(s => s.source), suggestions.map(s => s.ref),
      suggestions.map(s => s.judgement), suggestions.map(s => s.confidence),
      suggestions.map(s => JSON.stringify(s.probabilities)), suggestions.map(s => s.inputTokens),
      suggestions.map(s => JSON.stringify(s.asked)),
    ],
  );
  return result.rowCount ?? 0;
}
