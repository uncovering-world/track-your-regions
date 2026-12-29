/**
 * Writes which copy of a print or a cast each museum holds onto the links
 * between works and museums (`experience_treasures.copy_*`, #1733). Which copy
 * that is comes from `workCopies.ts`. Only a link that changes is written, so a
 * run over unchanged data writes none, and one whose picture a curator chose
 * (`copy_curated`, #3823) is left whole.
 */

import type { PoolClient } from 'pg';
import { jsonEquals } from '@tyr/shared/equality';
import type { ExperienceTreasuresRow } from '../../../db/schema.generated.js';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import { creditToWrite, type ImageCredit } from '../imageCredit.js';
import type { HeldCopy } from '../types.js';

type Stored = Pick<ExperienceTreasuresRow, 'treasure_id' | 'holds_copy' | 'copy_item' | 'copy_image_url'> & { copy_image_credit: ImageCredit | null };

/** The copies the run read for one museum's works, by the work's row; null for a work that is one original. */
export type CopiesHere = ReadonlyMap<number, HeldCopy | null>;

/** A copy as its link holds it: a picture that is no Commons file is not stored (ADR-0043), and a stored one keeps its credit where Commons did not answer. */
function linkOf(treasureId: number, copy: HeldCopy | null, was: Stored | undefined, fetched: ReadonlyMap<string, ImageCredit>): Stored {
  const url = copy?.imageUrl && isCommonsPictureUrl(copy.imageUrl) ? copy.imageUrl : null;
  const stored = { credit: was?.copy_image_credit ?? null, hasCredit: !!was?.copy_image_credit, imageUrl: was?.copy_image_url ?? null, imageClaimed: false };
  return {
    treasure_id: treasureId, holds_copy: copy !== null, copy_item: copy?.item ?? null, copy_image_url: url,
    copy_image_credit: creditToWrite(url ? fetched.get(url) : undefined, stored, url).imageCredit ?? null,
  };
}

export async function writeCopies(
  db: Pick<PoolClient, 'query'>, experienceId: number, copies: CopiesHere, fetched: ReadonlyMap<string, ImageCredit>,
): Promise<void> {
  if (copies.size === 0) return;
  const { rows } = await db.query<Stored>(
    `SELECT treasure_id, holds_copy, copy_item, copy_image_url, copy_image_credit
       FROM experience_treasures WHERE experience_id = $1 AND treasure_id = ANY($2::int[]) AND NOT copy_curated`,
    [experienceId, [...copies.keys()]],
  );
  const changed = rows.flatMap((was) => {
    const now = linkOf(was.treasure_id, copies.get(was.treasure_id) ?? null, was, fetched);
    return jsonEquals(now, was) ? [] : [now];
  });
  if (changed.length === 0) return;
  await db.query(
    `UPDATE experience_treasures et
        SET holds_copy = c.holds_copy, copy_item = c.copy_item, copy_image_url = c.copy_image_url, copy_image_credit = c.copy_image_credit
       FROM jsonb_to_recordset($2::jsonb) AS c(treasure_id int, holds_copy boolean, copy_item text, copy_image_url text, copy_image_credit jsonb)
      WHERE et.experience_id = $1 AND et.treasure_id = c.treasure_id
        -- Asked again on the row itself: a curator may have chosen since the read above, under no lock of the run's.
        AND NOT et.copy_curated`,
    [experienceId, JSON.stringify(changed)],
  );
}
