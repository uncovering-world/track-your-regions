/**
 * The writes to `experience_series_proposals` (#2126, ADR-0218 decisions 3
 * and 9, ADR-0250): the series check's question whether a place is one place
 * or a group of places, and a curator's answer to it. The table's writers are
 * a closed list the backend lint names (`SERIES_QUESTION_WRITE_RULES`,
 * ADR-0069): this module alone.
 *
 * The check (`services/sync/seriesCandidates.ts`) asks a place once, reads it
 * again while nobody has answered, and takes back a question nobody answered
 * that it no longer asks. An answered place is
 * never asked again, so its row stays as the record of the answer; a take-back
 * opens it again. A place a curator made a confirmed series from its card
 * since it was asked keeps its row as last read too: the pin answers it, and
 * the catalogue places among its parts are what its card offers it as parts
 * (`listPlaceParts`). An answer and its take-back are written under the place's
 * lock, with the writes they decide (`controllers/experience/seriesAnswers.ts`),
 * the World Heritage list's own answer too (`seriesListAnswers.ts`, ADR-0260);
 * *the same place as …* inside the merge it runs, whose Undo opens it again.
 */

import type { PoolClient } from 'pg';
import type { CheckValue } from './schema.generated.js';
import type { LockedExperience } from './experienceWriter.js';
import { confirmedSeriesSql } from './readerPredicates.js';

/** One question the check asks: the first signal that asked it, and what it read of the item. */
export interface SeriesQuestion {
  experienceId: number;
  foundBy: CheckValue<'experience_series_proposals', 'found_by'>;
  parts: number;
  /** Evidence for every part. Only the card summary limits names to five. */
  namedParts: Array<{
    item: string; label: string | null; latitude: number | null; longitude: number | null;
    parent: string; redirected: boolean; aliases: string[];
  }> | null;
  partsSpreadM: number | null;
  nearestPartM: number | null;
  ownSpreadM: number | null;
  groupClass: string | null;
  groupClassLabel: string | null;
  /** The catalogue places among its parts. */
  offeredIds: number[];
}

/**
 * Write the questions the check asks, with what it read: a new one, or an open
 * one read again; an answered one keeps the read it was answered on. Take back
 * the open ones of the places it read (`readIds`, every place where null) that
 * it no longer asks, but for a confirmed series's, which its pin answered and
 * whose read its card offers. Answers how many places it asked anew and how
 * many open questions it took back.
 */
export async function writeSeriesQuestions(
  client: Pick<PoolClient, 'query'>, asked: readonly SeriesQuestion[], readIds: readonly number[] | null,
): Promise<{ asked: number; withdrawn: number }> {
  const written = await client.query<{ asked: boolean }>(
    `INSERT INTO experience_series_proposals AS q (
         experience_id, found_by, parts, named_parts, parts_spread_m, nearest_part_m, own_spread_m,
         group_class, group_class_label, offered_ids)
     SELECT r.experience_id, r.found_by, r.parts, r.named_parts, r.parts_spread_m, r.nearest_part_m, r.own_spread_m,
            r.group_class, r.group_class_label, r.offered_ids
       FROM jsonb_to_recordset($1::jsonb) AS r(
         experience_id int, found_by text, parts int, named_parts jsonb, parts_spread_m int, nearest_part_m int,
         own_spread_m int, group_class text, group_class_label text, offered_ids int[])
     ON CONFLICT (experience_id) DO UPDATE
        SET found_by = EXCLUDED.found_by, read_at = NOW(), parts = EXCLUDED.parts, named_parts = EXCLUDED.named_parts,
            parts_spread_m = EXCLUDED.parts_spread_m, nearest_part_m = EXCLUDED.nearest_part_m,
            own_spread_m = EXCLUDED.own_spread_m, group_class = EXCLUDED.group_class,
            group_class_label = EXCLUDED.group_class_label, offered_ids = EXCLUDED.offered_ids
      WHERE q.answer IS NULL
     RETURNING (xmax = 0) AS asked`,
    [JSON.stringify(asked.map(q => ({
      experience_id: q.experienceId, found_by: q.foundBy, parts: q.parts, named_parts: q.namedParts,
      parts_spread_m: q.partsSpreadM, nearest_part_m: q.nearestPartM, own_spread_m: q.ownSpreadM,
      group_class: q.groupClass, group_class_label: q.groupClassLabel, offered_ids: q.offeredIds,
    })))],
  );
  const withdrawn = await client.query(
    `DELETE FROM experience_series_proposals q
      WHERE q.answer IS NULL AND NOT q.experience_id = ANY($1::int[])
        AND ($2::int[] IS NULL OR q.experience_id = ANY($2::int[]))
        AND NOT EXISTS (SELECT 1 FROM experiences e
                         WHERE e.id = q.experience_id AND e.merged_into_id IS NULL AND ${confirmedSeriesSql('e')})`,
    [asked.map(q => q.experienceId), readIds],
  );
  return { asked: written.rows.filter(row => row.asked).length, withdrawn: withdrawn.rowCount ?? 0 };
}

/**
 * Record a curator's answer to the open question of the locked place, with
 * the places a series answer made its parts, or the merge *the same place as
 * …* ran. Answers when it was answered, or null where the question is not open.
 */
export async function answerSeriesQuestion(
  client: PoolClient, place: LockedExperience, answer: CheckValue<'experience_series_proposals', 'answer'>, curatorId: number,
  { memberIds = null, mergeId = null, created = [] }: { created?: number[]; memberIds?: readonly number[] | null; mergeId?: number | null } = {},
): Promise<Date | null> {
  const answered = await client.query<{ answered_at: Date }>(
    `UPDATE experience_series_proposals
        SET answer = $2, answered_at = NOW(), answered_by = $3, member_ids = $4::int[], merge_id = $5::int,
            offered_ids = offered_ids || $6::int[]
      WHERE experience_id = $1 AND answer IS NULL
      RETURNING answered_at`,
    [place.id, answer, curatorId, memberIds, mergeId, created],
  );
  return answered.rows[0]?.answered_at ?? null;
}

/** The word a history row of the World Heritage list's answer, and of its take-back, carries as `catalogue`. */
export const WORLD_HERITAGE_LIST = 'world-heritage-list';

/**
 * What the World Heritage list's answer rests on (ADR-0260): the site whose
 * listed components the place's offered places are, how many of them are,
 * and how many places were offered.
 */
export interface ListBasis {
  siteId: number;
  components: number;
  offered: number;
}

/**
 * A curator had the series question of the place `place` once: its history
 * holds a curator's answer or a take-back (ADR-0260 decision 4). Read from
 * the history, not from the question's row, which the check takes back while
 * it stops asking the place and asks anew, with no mark, once it asks again.
 */
export const curatorHadSeriesQuestionSql = (place: string): string => `EXISTS (
    SELECT 1 FROM experience_curation_log had
     WHERE had.experience_id = ${place}
       AND (had.action = 'series_question_taken_back'
            OR had.action = 'series_question_answered' AND had.curator_id IS NOT NULL))`;

/**
 * Record the catalogue's answer *A group of places* to the open question of
 * the locked place (ADR-0260), naming no curator, with the places it made the
 * place's parts and what it rests on. Answers when it was answered, or null
 * where the question is not open or a curator had it once: a curator's word
 * on it is never overruled.
 */
export async function answerSeriesQuestionFromTheList(
  client: PoolClient, place: LockedExperience, memberIds: readonly number[], basis: ListBasis,
): Promise<Date | null> {
  const answered = await client.query<{ answered_at: Date }>(
    `UPDATE experience_series_proposals
        SET answer = 'series', answered_at = NOW(), answered_by = NULL, member_ids = $2::int[],
            answered_by_catalogue = true, answer_basis = $3::jsonb
      WHERE experience_id = $1 AND answer IS NULL AND NOT ${curatorHadSeriesQuestionSql('$1')}
      RETURNING answered_at`,
    [place.id, memberIds, JSON.stringify(basis)],
  );
  return answered.rows[0]?.answered_at ?? null;
}

/**
 * Open the question *the same place as …* answered with the merge `mergeId`
 * again, as the merge's Undo takes the two places apart (`undoMerge`, under
 * both places' locks): the place stands on its own, so a record saying it is
 * another place would be wrong. Answers whether a question named the merge.
 */
export async function reopenSeriesQuestionOfMerge(client: PoolClient, mergeId: number): Promise<boolean> {
  const reopened = await client.query(
    `UPDATE experience_series_proposals
        SET answer = NULL, answered_at = NULL, answered_by = NULL, merge_id = NULL, taken_back_at = NOW()
      WHERE merge_id = $1`,
    [mergeId],
  );
  return (reopened.rowCount ?? 0) > 0;
}

/**
 * Open the answered question of the locked place again, as a take-back does:
 * it is asked again, of a curator only, whoever answered it.
 */
export async function reopenSeriesQuestion(client: PoolClient, place: LockedExperience): Promise<void> {
  await client.query(
    `UPDATE experience_series_proposals
        SET answer = NULL, answered_at = NULL, answered_by = NULL, member_ids = NULL,
            answered_by_catalogue = false, answer_basis = NULL, taken_back_at = NOW()
      WHERE experience_id = $1 AND answer IS NOT NULL`,
    [place.id],
  );
}
