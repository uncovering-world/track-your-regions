/**
 * The writes to `experience_visit_suggestions` — Jev's reading of what a
 * visitor finds at a place a curator is asked about (#1768, ADR-0087) — under
 * the place's lock (ADR-0077 decision 4).
 *
 * The table's writers are a closed list the backend lint names
 * (`VISIT_SUGGESTION_WRITE_RULES`): this module alone. A reading is recorded
 * for the place as the question was built from it (`askedSql`: its name,
 * countries and kinds, the map's tag and its article), so it is that place's
 * reading and no other: once the place is renamed, moves into another kind or
 * gains an article, the card asks again. One row per call.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../../db/experienceWriter.js';
import { KINDS, MEMBERSHIPS, membershipAdmittedSql } from '../../../db/membership.js';
import { VISIT_QUESTION_KEY, type VisitReading } from './visitReading.js';
import { placeCountryNamesSql } from '../../../db/placeRegionNames.js';
import { confirmedSeriesSql } from '../../../db/readerPredicates.js';

/**
 * The place as a question is built from it, off its row `e`, and the question
 * asked (`VISIT_QUESTION_KEY`): what a reading is recorded for, and what the
 * card and the run compare a stored reading with, so a reading of another
 * question is asked again. Built in SQL on every side, so they never differ in
 * how a name is spelled. The kinds are those the place is admitted to, in
 * their order of id.
 */
export function askedSql(e = 'e'): string {
  return `jsonb_build_object(
            'name', ${e}.name,
            'countries', to_jsonb(COALESCE(${placeCountryNamesSql(`${e}.id`)}, '{}'::text[])),
            'kinds', COALESCE((SELECT jsonb_agg(k.name ORDER BY k.id)
                                 FROM ${KINDS} k
                                WHERE EXISTS (SELECT 1 FROM ${MEMBERSHIPS} km
                                               WHERE km.experience_id = ${e}.id AND km.kind_id = k.id
                                                 AND ${membershipAdmittedSql('km')})), '[]'::jsonb),
            'map', ${e}.metadata->'osm'->>'tag',
            'article', ${e}.metadata->>'wikipediaUrl',
            'question', '${VISIT_QUESTION_KEY}'::text)`;
}

/** What Jev answered for one place. */
export interface VisitSuggestion {
  /** Jev's reading, or null for an answer the client refused. */
  reading: VisitReading | null;
  confidence: number;
  probabilities: Record<string, number>;
  model: string;
  inputTokens: number;
  /** The place as the question was built from it (`askedSql`), as it stood when asked. */
  asked: unknown;
  /** The article lead Jev read, or null. */
  lead: string | null;
}

/** The kind World Heritage Sites (`experience_kinds` id 1, the UNESCO source's). */
const WORLD_HERITAGE_KIND = 1;

/**
 * The place `e` is on the World Heritage list: it holds a World Heritage Sites
 * membership, whatever its state (#1926). The inscription already says the
 * place is real and visited, so Jev is not asked what a visitor finds there —
 * neither on an arrival's card nor by a kind's run: the six sites asked on dev
 * (the Pont du Gard, the Forth Bridge, the Ajanta Caves among them) all came
 * back as a place with something to see, each a paid call that told a curator
 * nothing.
 */
export function onWorldHeritageListSql(e = 'e'): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} whs WHERE whs.experience_id = ${e}.id AND whs.kind_id = ${WORLD_HERITAGE_KIND})`;
}

/**
 * The newest reading recorded for the place `e` as it stands, as
 * `{ reading, confidence }` (a null reading for an answer the client
 * refused), or null where none was: what the card and the run read before
 * they pay for a new one.
 */
export function newestReadingSql(e = 'e'): string {
  return `(SELECT jsonb_build_object('reading', g.reading, 'confidence', g.confidence)
             FROM experience_visit_suggestions g
            WHERE g.experience_id = ${e}.id AND g.asked = ${askedSql(e)}
            ORDER BY g.asked_at DESC, g.id DESC LIMIT 1)`;
}

/**
 * Record a call, a row per call, since the rows are what the calls cost. It
 * is recorded for the place Jev was asked about, so an answer about a place a
 * run renamed during the call is kept and never the card's: the card reads the
 * newest row for the place as it stands. Answers whether this one is about the
 * place as it stands now, under the lock; whether the place is still a
 * question anywhere is the caller's to ask under the same lock.
 */
export async function recordVisitSuggestion(
  client: PoolClient,
  lock: LockedExperience,
  suggestion: VisitSuggestion,
): Promise<boolean> {
  const inserted = await client.query<{ current: boolean }>(
    `INSERT INTO experience_visit_suggestions
       (experience_id, asked, article_lead, reading, confidence, probabilities, model, input_tokens)
     SELECT e.id, $2::jsonb, $3, $4, $5, $6::jsonb, $7, $8
       FROM experiences e WHERE e.id = $1
     RETURNING asked = (SELECT ${askedSql('e')} FROM experiences e WHERE e.id = $1) AS current`,
    [lock.id, JSON.stringify(suggestion.asked), suggestion.lead, suggestion.reading, suggestion.confidence,
      JSON.stringify(suggestion.probabilities), suggestion.model, suggestion.inputTokens],
  );
  return inserted.rows[0]?.current === true;
}

/**
 * The place `e` is kept as a whole above its parts (#1723, ADR-0218, #3308):
 * it holds a part, or a curator confirmed it a group of places
 * (`confirmedSeriesSql`). What a visitor finds there is asked of each part,
 * so no run reads the whole and no question on it stays open: Seven Sisters,
 * with its seven buildings, is never suggested for refusal as "not one place".
 */
export function keptAsAWholeSql(e = 'e'): string {
  return `(EXISTS (SELECT 1 FROM experience_parts wx WHERE wx.whole_id = ${e}.id) OR ${confirmedSeriesSql(e)})`;
}

/** The reading that says the place stood and is gone: what its end is asked for. */
export const ASKS_THE_END: VisitReading = 'gone';

/**
 * A curator said the place `e` still stands, answering a gone question one of
 * its kinds raised on a reading of this question (`VISIT_QUESTION_KEY`).
 * Whether a place stands is the place's, so no other kind asks it again from
 * that reading: a kind that joins later reads the same place, and Jev's gone
 * would raise the question the curator answered. A reading of another
 * question may ask again. A gone answer needs no such test: it ends the
 * place's standing, and a membership that no longer stands is not read
 * (`membershipStandsTodaySql`).
 */
export function answeredStandsSql(e = 'e'): string {
  return `EXISTS (SELECT 1 FROM experience_visit_questions sq
                    JOIN ${MEMBERSHIPS} sm ON sm.id = sq.membership_id
                   WHERE sm.experience_id = ${e}.id AND sq.answer = 'stands'
                     AND EXISTS (SELECT 1 FROM experience_visit_suggestions g
                                  WHERE g.experience_id = ${e}.id AND g.reading = '${ASKS_THE_END}'
                                    AND g.asked->>'question' = '${VISIT_QUESTION_KEY}'
                                    AND g.asked_at <= sq.asked_at))`;
}
