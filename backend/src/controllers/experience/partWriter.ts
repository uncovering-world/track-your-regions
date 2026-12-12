/**
 * What a merge asks of `experience_parts`, the part-of relation (ADR-0100
 * decision 4, #1250). The relation is derived from the records that claim it
 * (ADR-0198 decision 5, `parts_follow_records()`), so a merge moves records
 * (`moveMemberships`, `moveWholeRecords`) and the relation follows: the Temple
 * of Karnak, a part of *Ancient Thebes*, folds into the Karnak Temple Complex
 * of Places of worship, its record moves with it, and the complex becomes the
 * part. What is left here is the question the merge asks before it moves
 * anything.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { ownPartSql } from '../../db/placeWholes.js';

/**
 * Whether places `a` and `b` (SQL expressions) are parts of one whole, or each
 * holds a record of one source in one whole: the merge's `one-whole`, which
 * the same-place search says before a curator chooses (`partRecordRead.ts`).
 */
export function sharesAWholeSql(a: string, b: string): string {
  return `(EXISTS (SELECT 1 FROM experience_parts pa JOIN experience_parts pb ON pb.whole_id = pa.whole_id
                    WHERE pa.part_id = ${a} AND pb.part_id = ${b})
           OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} ra
                        JOIN ${MEMBERSHIPS} rb ON rb.whole_id = ra.whole_id AND rb.source_id = ra.source_id
                       WHERE ra.experience_id = ${a} AND rb.experience_id = ${b}))`;
}

/**
 * Why the parts of two places keep them from being one place (ADR-0203,
 * narrowed by ADR-0218 decision 13), or null where they do not:
 *
 * - `whole`: either is a serial object (`place_is_whole()`: parts and no shape
 *   of its own). A serial object is never merged with anything; what is one
 *   place with another kind's place is one of its parts, the Temple of Karnak
 *   rather than Ancient Thebes. The one exception is a *same group* merge
 *   (`sameGroup`, ADR-0218 decision 14), a curator's answer or a separation's
 *   undo: the kind's place folds into the serial object, which stays, and only
 *   the folded place is held to being none. An area or a line with parts, an
 *   extended object, may be one place with another kind's record of it: the
 *   Canal du Midi with its locks is still Q202494.
 * - `own-part`: one is a part of the other, at any level. A place and its own
 *   part are two places on the ground, whatever the whole's shape: the
 *   Fonserannes locks are not the Canal du Midi.
 * - `one-whole`: both are parts of one whole, or each holds a record of one
 *   source in one whole. Two lines of one list are two places on the ground,
 *   and a source holds one record of a place in a whole.
 *
 * Parts of two different wholes may be one place: each keeps its record in
 * its own whole. Read under both places' locks. A record in a whole is
 * written under the whole's lock (`partFieldsWriter.ts`,
 * `componentLineWriter.ts`), so a place that became a whole while the merge
 * waited is seen as one.
 */
export async function partsBarMerge(
  client: PoolClient,
  survivor: LockedExperience,
  folded: LockedExperience,
  sameGroup = false,
): Promise<'whole' | 'own-part' | 'one-whole' | null> {
  const found = await client.query<{ whole: boolean; own_part: boolean; one_whole: boolean }>(
    `SELECT place_is_whole($2) OR (place_is_whole($1) AND NOT $3::boolean) AS whole,
            ${ownPartSql('$1', '$2')} AS own_part,
            ${sharesAWholeSql('$1', '$2')} AS one_whole`,
    [survivor.id, folded.id, sameGroup],
  );
  const { whole, own_part: ownPart, one_whole: oneWhole } = found.rows[0];
  if (whole) return 'whole';
  if (ownPart) return 'own-part';
  return oneWhole ? 'one-whole' : null;
}
