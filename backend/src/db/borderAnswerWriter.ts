/**
 * The one writer of `experience_border_answers` (#2999, ADR-0069): a curator's
 * answer to the border ask, written under the place's lock. The row stores no
 * region the place is placed in (ADR-0252): it records which answer was given,
 * on which point, with the leaves near that point as placement found them
 * (`borderLeavesNowSql`), so the ask comes back when the point or the line
 * moves. A `line` row is the line report the builds of the political territory set and the travel canon read:
 * the leaf the place is in (`sideRegionId`) and the leaf whose line is off (`regionId`), where its
 * point lies.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import type { CheckValue } from './schema.generated.js';
import { hasPinSql } from './readerPredicates.js';

/**
 * The leaves near the place `place` (an id expression) as one value, the
 * `experience_border_leaves` rows in region order, each `[region, metres]`:
 * what an answer records and the ask compares (`borderAskPredicates.ts`), so a
 * leaf added, gone or moved nearer or further asks again.
 */
export function borderLeavesNowSql(place: string): string {
  return `(SELECT COALESCE(jsonb_agg(jsonb_build_array(now_leaf.region_id, now_leaf.metres) ORDER BY now_leaf.region_id), '[]'::jsonb)
             FROM experience_border_leaves now_leaf WHERE now_leaf.experience_id = ${place})`;
}

export type BorderAnswer = CheckValue<'experience_border_answers', 'answer'>;

/**
 * Record the answer on the locked place, in place of any earlier one: the
 * point it stands on now and the leaves near it now. Answers false where the
 * place stands on no point to answer on.
 */
export async function writeBorderAnswer(
  client: PoolClient,
  lock: LockedExperience,
  answer: { answer: BorderAnswer; regionId: number | null; sideRegionId: number | null; answeredBy: number },
): Promise<boolean> {
  const written = await client.query(`
    INSERT INTO experience_border_answers (experience_id, answer, location, leaves, region_id, side_region_id, answered_by, answered_at)
    SELECT e.id, $2, e.pin, ${borderLeavesNowSql('e.id')}, $3, $4, $5, now()
      FROM experiences e WHERE e.id = $1 AND ${hasPinSql('e')}
    ON CONFLICT ON CONSTRAINT experience_border_answers_pkey DO UPDATE
       SET answer = EXCLUDED.answer, location = EXCLUDED.location, leaves = EXCLUDED.leaves,
           region_id = EXCLUDED.region_id, side_region_id = EXCLUDED.side_region_id,
           answered_by = EXCLUDED.answered_by, answered_at = EXCLUDED.answered_at
  `, [lock.id, answer.answer, answer.regionId, answer.sideRegionId, answer.answeredBy]);
  return (written.rowCount ?? 0) > 0;
}
