/**
 * The curator's writes to `experience_merge_proposals` — two near places with
 * similar names answered (#1249, ADR-0046 decisions 2 to 4) — under both
 * places' locks (ADR-0077 decision 4, ADR-0086 decision 6).
 *
 * The table's writers are a closed list the backend lint names
 * (`MERGE_PROPOSAL_WRITE_RULES`): the pass, which proposes, answers *part of*
 * from Wikidata and *two places* from the World Heritage list
 * (`services/sync/mergeProposalFinder.ts`), and this module. An answer is kept, never deleted: *two places* is what keeps a pair
 * from being proposed again, *one place* records the merge the curator ran,
 * and *part of* records which place is the part, whose record makes it one
 * (#2125). A curator's no to a place lying within another is the pair
 * answered *two places* on a question of lying within (`found_by` within,
 * ADR-0225 decision 22), which `refresh_lies_within()` reads. A *part of* or
 * *two places* is taken back from the history, which opens the pair again
 * (#1991). Every write names both places, so a token for one pair cannot be
 * spent on another.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';

/** The answers a pair takes, in the table's own words: the fourth, `one_with_part`, only a pair one item proposes (#2126). */
export type MergeProposalAnswer = CheckValue<'experience_merge_proposals', 'answer'>;

/** One pair answered: what the answer was about, for the log. */
export interface AnsweredPair {
  id: number;
  placeA: number;
  placeB: number;
}

/**
 * Record one answer on an open pair of the two locked places, and say which
 * pair it was: a pair already answered, or another pair's id, is left out
 * rather than rewritten. `partId` names the part for `part_of` and is null
 * otherwise; `withPartId` names the whole's part for `one_with_part` (#2126)
 * and is null otherwise; `mergeId` names the merge *one place* or
 * `one_with_part` ran and is null otherwise — the schema holds each to its
 * answer.
 */
export async function answerMergeProposal(
  client: PoolClient,
  locks: { a: LockedExperience; b: LockedExperience },
  userId: number,
  proposalId: number,
  answer: MergeProposalAnswer,
  { partId, withPartId, mergeId }: { partId: number | null; withPartId: number | null; mergeId: number | null },
): Promise<AnsweredPair | null> {
  const result = await client.query<{ id: number; place_a: number; place_b: number }>(
    `UPDATE experience_merge_proposals p
        SET answer = $4, part_id = $5, merge_id = $6, answered_by = $7, answered_at = NOW(), with_part_id = $8
      WHERE p.id = $1 AND p.place_a = $2 AND p.place_b = $3 AND p.answer IS NULL
      RETURNING p.id, p.place_a, p.place_b`,
    [proposalId, locks.a.id, locks.b.id, answer, partId, mergeId, userId, withPartId],
  );
  const row = result.rows[0];
  return row ? { id: row.id, placeA: row.place_a, placeB: row.place_b } : null;
}

/**
 * Open the pair a merge's undo takes apart again: the places stand apart, so
 * a record saying *one place* would be wrong and would keep the pass from
 * ever asking about them. Under both places' locks, as the undo holds them.
 * A pair answered *one place* names the merge it ran, between its own two
 * places or the places a group's answer had already folded them into
 * (#2829): a place of Tallinn's whose one pair was with the Historic Centre
 * is made one with the place the centre went into. A pair answered *the same
 * place as one of its parts* (#2126) ran its merge between the kind's place
 * and that part, so it is named by one of the two and its part. Answers
 * whether a pair named the merge.
 */
export async function reopenMergedPair(
  client: PoolClient,
  locks: { a: LockedExperience; b: LockedExperience },
  mergeId: number,
): Promise<boolean> {
  const result = await client.query(
    `UPDATE experience_merge_proposals p
        SET answer = NULL, part_id = NULL, merge_id = NULL, with_part_id = NULL, answered_by = NULL, answered_at = NULL
      WHERE p.merge_id = $1::int
        AND (p.answer = 'one'
          OR (p.answer = 'one_with_part' AND p.with_part_id IN ($2::int, $3::int)
              AND (p.place_a IN ($2::int, $3::int) OR p.place_b IN ($2::int, $3::int))))`,
    [mergeId, locks.a.id, locks.b.id],
  );
  return (result.rowCount ?? 0) > 0;
}

/** The answers a curator takes back from the history: *one place* is undone with its merge instead. */
export const TAKEABLE_ANSWERS = ['part_of', 'two'] as const satisfies readonly MergeProposalAnswer[];

/** An answer the history takes back. */
export type TakeableAnswer = typeof TAKEABLE_ANSWERS[number];

/** An answer taken back: what it was, for the log. */
export interface TakenBackPair extends AnsweredPair {
  answer: TakeableAnswer;
  partId: number | null;
  catalogue: boolean;
  /** The question the answer was given to; `within` for a curator's no to lying within (#2125). */
  foundBy: string;
  /** For a no to lying within, the place said not to lie within the other, and the other; null otherwise. */
  innerId: number | null;
  outerId: number | null;
}

/**
 * Take a pair's *part of* or *two places* back (#1991), the pass's answer from
 * Wikidata or the World Heritage list (ADR-0272) or a curator's, under both
 * places' locks: the pair is open again, on the review queue, and marked, so
 * the pass never answers it again. A curator's no to lying within (#2125) was never a question on the
 * queue: taking it back gives back the *two places* on the names it replaced,
 * as the history row of the no recorded it, or deletes the pair where there
 * was none; an answerer whose account is deleted since is given back as no one,
 * the answer still a curator's by its day (ADR-0225). `expected` is the answer and the question the caller's scope was
 * read for, so an answer another curator changed since is left. A pair of other places, an
 * open one, or one answered *one place* is left as it is. Answers what was
 * taken back, or null.
 */
export async function takeBackMergeProposal(
  client: PoolClient,
  locks: { a: LockedExperience; b: LockedExperience },
  proposalId: number,
  expected: { answer: string | null; foundBy: string },
): Promise<TakenBackPair | null> {
  // Which of the two lies within the other, and the answer the no replaced,
  // are the history row's to name: the controller that refused it logged them
  // (liesWithinController.ts).
  const within = expected.foundBy === 'within' ? await refusedPairSides(client, proposalId) : null;
  const before = within?.replaced ?? null;
  const result = await client.query<{
    id: number; answer: TakeableAnswer; part_id: number | null; catalogue: boolean; found_by: string;
  }>(
    `WITH was AS (
       SELECT p.id, p.answer, p.part_id, p.answered_by_catalogue AS catalogue, p.found_by
         FROM experience_merge_proposals p
        WHERE p.id = $1 AND p.place_a = $2 AND p.place_b = $3 AND p.answer = ANY($4::text[]) AND p.found_by = $5
          AND p.answer = $9
        FOR UPDATE
     ), gone AS (
       DELETE FROM experience_merge_proposals p USING was
        WHERE p.id = was.id AND was.found_by = 'within' AND $6::text IS NULL
     ), given_back AS (
       UPDATE experience_merge_proposals p
          SET found_by = $6, answered_by = (SELECT u.id FROM users u WHERE u.id = $7), answered_at = $8::timestamptz,
              answered_by_catalogue = $10
         FROM was
        WHERE p.id = was.id AND was.found_by = 'within' AND $6::text IS NOT NULL
     ), opened AS (
       UPDATE experience_merge_proposals p
          SET answer = NULL, part_id = NULL, answered_by = NULL, answered_at = NULL,
              answered_by_catalogue = false, answer_statement = NULL, taken_back_at = NOW()
         FROM was
        WHERE p.id = was.id AND was.found_by <> 'within'
     )
     SELECT id, answer, part_id, catalogue, found_by FROM was`,
    [proposalId, locks.a.id, locks.b.id, TAKEABLE_ANSWERS, expected.foundBy,
      before?.foundBy ?? null, before?.answeredBy ?? null, before?.answeredAt ?? null, expected.answer, before?.catalogue ?? false],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id, placeA: locks.a.id, placeB: locks.b.id, answer: row.answer, partId: row.part_id, catalogue: row.catalogue,
    foundBy: row.found_by, innerId: within?.innerId ?? null, outerId: within?.outerId ?? null,
  };
}

/** A *two places* on the pair's names, as a no to lying within replaced it. */
export interface ReplacedAnswer {
  foundBy: string;
  answeredBy: number | null;
  answeredAt: string;
  /** Whether it was the catalogue's: the World Heritage list's *two places* (ADR-0272); absent on a row logged before it. */
  catalogue?: boolean;
}

/**
 * The sides a no to lying within named, and the answer it replaced, from the
 * history row that recorded it (#2125).
 */
async function refusedPairSides(
  client: PoolClient, proposalId: number,
): Promise<{ innerId: number; outerId: number; replaced: ReplacedAnswer | null } | null> {
  const logged = await client.query<{ inner_id: number; outer_id: number; replaced: ReplacedAnswer | null }>(
    `SELECT (details->>'innerId')::int AS inner_id, (details->>'outerId')::int AS outer_id, details->'replaced' AS replaced
       FROM experience_curation_log
      WHERE action = 'merge_proposal_answered' AND (details->>'proposalId')::int = $1 AND details ? 'innerId'
      ORDER BY id DESC LIMIT 1`,
    [proposalId],
  );
  const row = logged.rows[0];
  return row ? { innerId: row.inner_id, outerId: row.outer_id, replaced: row.replaced } : null;
}

/**
 * Record a curator's no to one place lying within another (#2125): the pair
 * answered *two places*, found by the question of lying within, under both
 * places' locks. A pair a curator answered two places because their names
 * are alike becomes this answer, since the curator has now said no to the
 * other question too, and the answer it replaced is answered, for the history
 * row, so a take-back gives it back; the World Heritage list's *two places* on
 * two components (ADR-0272) becomes the curator's alike, and is given back as
 * the list's; a pair the pass holds open, merged or
 * answered part of is never within, and is left as it is. Measured as the
 * pass measures a pair: between the places' pins, with the similarity of
 * their names. Answers the pair's id, or null where it was left.
 */
export async function refuseLiesWithin(
  client: PoolClient,
  locks: { inner: LockedExperience; outer: LockedExperience },
  userId: number,
): Promise<{ id: number; replaced: ReplacedAnswer | null } | null> {
  const prior = await client.query<ReplacedAnswer>(
    `SELECT found_by AS "foundBy", answered_by AS "answeredBy", to_json(answered_at)#>>'{}' AS "answeredAt",
            answered_by_catalogue AS catalogue
       FROM experience_merge_proposals
      WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)
        AND answer = 'two' AND found_by <> 'within'`,
    [locks.inner.id, locks.outer.id],
  );
  const result = await client.query<{ id: number }>(
    `INSERT INTO experience_merge_proposals AS p
       (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, answer, answered_by, answered_at)
     SELECT LEAST(i.id, o.id), GREATEST(i.id, o.id),
            COALESCE(round(ST_Distance(i.pin::geography, o.pin::geography)), 0)::int,
            similarity(unaccent(lower(i.name)), unaccent(lower(o.name))), false, 0, 'within', 'two', $3, NOW()
       FROM experiences i, experiences o
      WHERE i.id = $1 AND o.id = $2
     ON CONFLICT (place_a, place_b) DO UPDATE
        SET found_by = 'within', answered_by = EXCLUDED.answered_by, answered_at = EXCLUDED.answered_at,
            answered_by_catalogue = false
      WHERE p.answer = 'two' AND p.found_by <> 'within'
     RETURNING p.id`,
    [locks.inner.id, locks.outer.id, userId],
  );
  const id = result.rows[0]?.id;
  return id === undefined ? null : { id, replaced: prior.rows[0] ?? null };
}
