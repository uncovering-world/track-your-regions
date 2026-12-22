/**
 * What a curator has said of a place's *Commemorates* line (#3365, ADR-0295
 * decisions 6 and 8): the line they wrote, which their claim holds
 * (`subjects.commemorates`), and the line they confirmed, which nothing on the
 * line itself tells. A curator confirms a line by answering a proposal of it on
 * a review card (`experience_held_decisions`): publishing it writes the line,
 * and refusing one leaves the line that stands. So an answer given since the
 * line was last written is an answer about the line as it stands. A curator who
 * hands a claimed line back to its source (`accept-source`) records no such
 * answer, and the line is the source's again.
 */

// ADR-0064: raw parameterized SQL on the pool.
import type { PoolClient } from 'pg';
import { sameSubjects, SUBJECT_LINE_FIELDS, type Commemorates } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { MEMBERSHIPS } from '../../db/membership.js';

const FIELD = SUBJECT_LINE_FIELDS.commemorates;

/** The curator's standing answer `d` about the line of the place `place` (SQL expressions), whichever run proposed it. */
const lineAnswerSql = (place: string): string =>
  `d.experience_id = ${place} AND d.record_id IS NULL AND d.treasure_id IS NULL AND d.field = '${FIELD}'`;

/** A curator's standing answer about a place's line, as a run's gate reads it. */
export interface LineAnswer {
  answer: 'published' | 'refused';
  /** The value answered about. */
  value: unknown;
  /** Whether the place's line has stood as it is since the answer; false where the place holds none. */
  sinceWritten: boolean;
}

/** The curator's standing answer about the place's line, or null where they gave none. Read under the place's lock. */
export async function lineAnswerOf(query: Pick<PoolClient, 'query'>, placeId: number): Promise<LineAnswer | null> {
  const { rows } = await query.query<LineAnswer>(
    `SELECT d.answer, d.value, COALESCE(d.decided_at >= l.read_at, FALSE) AS "sinceWritten"
       FROM experience_held_decisions d
       LEFT JOIN experience_subject_lines l ON l.experience_id = d.experience_id AND l.line = 'commemorates'
      WHERE ${lineAnswerSql('$1')}`,
    [placeId],
  );
  return rows[0] ?? null;
}

/**
 * Whether the answer keeps `next` from replacing the line without a curator:
 * they confirmed the line that stands, an absent one by publishing its
 * removal, or refused this very value.
 */
export function answerHolds(answer: LineAnswer | null, old: Commemorates | null, next: Commemorates | null): boolean {
  if (!answer) return false;
  if (answer.answer === 'refused' && sameSubjects(answer.value, next)) return true;
  return old === null ? answer.answer === 'published' && sameSubjects(answer.value, null) : answer.sinceWritten;
}

/** Of these items, those whose place in the source holds a line a curator wrote or confirmed: the check asks nothing about them. */
export async function settledLines(sourceId: number, items: readonly string[], query: Pick<PoolClient, 'query'> = pool): Promise<Set<string>> {
  const { rows } = await query.query<{ external_id: string }>(
    `SELECT m.external_id
       FROM ${MEMBERSHIPS} m
       JOIN experiences e ON e.id = m.experience_id
       JOIN experience_subject_lines l ON l.experience_id = e.id AND l.line = 'commemorates'
      WHERE m.source_id = $1 AND m.external_id = ANY($2::text[])
        AND (${claimedSql('e', FIELD)}
             OR EXISTS (SELECT 1 FROM experience_held_decisions d WHERE ${lineAnswerSql('e.id')} AND d.decided_at >= l.read_at))`,
    [sourceId, [...items]],
  );
  return new Set(rows.map((row) => row.external_id));
}
