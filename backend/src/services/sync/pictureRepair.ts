/**
 * Putting a picture on a row that has none, or has one the product may not show.
 *
 * The write both repair actions share — the museums' "fix missing images" and
 * the World Heritage one that answers #557 — so a rule about who owns a
 * photograph is spelled once. What differs between the two is where the picture
 * comes from; what a picture and its credit do to a row does not.
 */

import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import type { ImageCredit } from './imageCredit.js';
import { claimedSql } from '../../db/claims.js';
import { MEMBERSHIPS, kindRecordSql, partRecordSql } from '../../db/membership.js';

/**
 * What became of one picture a repair tried to put on a row.
 *
 * Four answers rather than a boolean, because the "not written" cases mean
 * different things to the report: `kept` is a row whose picture a curator owns,
 * `declined` is a photo a curator turned down for this row, where another may
 * still be written, and `refused` is a file the product may not show — which a repair has to
 * treat exactly as it treats a site Wikidata states no picture for, or the row
 * is re-selected on every run, re-written and counted fixed again, for good.
 */
export type PictureWrite = 'written' | 'kept' | 'declined' | 'refused';

/**
 * Write one row's picture and its credit, unless a curator owns the picture.
 *
 * Held to the same line as every other writer of the column first: the host is
 * safe by construction — Wikidata's P18 is a Commons file — but the file type
 * is not, since the "image file" rule on that property is a constraint report
 * rather than an enforcement, and an item can carry a PDF or a video under the
 * same `Special:FilePath` shape.
 *
 * Guarded the way the `is_iconic` write is, and for the same reason: a curator
 * can clear a wrong photograph (`imageUrl: ''` is an accepted edit), which
 * claims `image_url` and leaves a row a repair's own WHERE selects — so without
 * the clause, the next click puts the source's picture back over that decision.
 * `curated_fields` is `NOT NULL`, so the test answers false on an unclaimed
 * row rather than NULL.
 *
 * Nor is a photo a curator declined written (#3428): a run held it, and the answer
 * (`experience_held_decisions`) is about this very file, so the next click must
 * not publish what they turned down. Read once the place is locked, since a
 * decline is written under that lock.
 *
 * The credit goes in the same statement, so no moment exists in which the card
 * shows a photograph nobody is named for — and the credit that was there goes
 * first, whatever is written after it. A repair puts a *different* picture on
 * the row than the one the stored credit described, and merging the new credit
 * over the old would leave the old one standing wherever Commons could not
 * answer: one person's name under another person's photograph, which is the one
 * thing this feature promises never to do. Where there is no answer the key is
 * therefore absent rather than null. Not because the differ would notice —
 * `jsonEquals` reads null and absent as one absence — but because the presence
 * tests tell them apart: `'{"a":null}'::jsonb ? 'a'` is true, so a stored null
 * would make the key present to the claims (`claimedMetadataKeys`, which
 * holds a claimed key by its presence on the row), and the run would then
 * re-apply a curator's claim over a credit that is not there.
 *
 * The same statement writes it as the accepted picture of the item it was read
 * from (ADR-0287), `external_id` being the id the repaired source knows the
 * place by, on a part's component record of that item too: an admin's repair is an
 * acceptance. What the source reports stays
 * the next run's to write.
 */
export async function writeFoundPicture(
  place: { id: number; external_id: string },
  imageUrl: string,
  credit: ImageCredit | undefined,
): Promise<PictureWrite> {
  if (!isCommonsPictureUrl(imageUrl)) return 'refused';
  return inTransaction(async (client) => {
    if (!await lockExperience(client, place.id)) return 'kept';
    if (await declinedPicture(client, place.id, imageUrl)) return 'declined';
    return await putPicture(client, place, imageUrl, credit) ? 'written' : 'kept';
  });
}

/** Whether a curator declined this very picture for the place. */
async function declinedPicture(client: PoolClient, placeId: number, imageUrl: string): Promise<boolean> {
  const { rows } = await client.query(
    `SELECT 1 FROM experience_held_decisions
      WHERE experience_id = $1 AND record_id IS NULL AND treasure_id IS NULL
        AND field = 'imageUrl' AND answer = 'refused' AND value = to_jsonb($2::text)`,
    [placeId, imageUrl],
  );
  return rows.length > 0;
}

/** The picture and its credit on the place and on the records of its item, unless a curator owns the picture. */
async function putPicture(
  client: PoolClient, place: { id: number; external_id: string }, imageUrl: string, credit: ImageCredit | undefined,
): Promise<boolean> {
  const written = await client.query(
    `WITH placed AS (
       UPDATE experiences
          SET image_url = $1,
              metadata = (COALESCE(metadata, '{}'::jsonb) - 'imageCredit') || $2::jsonb,
              updated_at = NOW()
        WHERE id = $3
          AND NOT ${claimedSql('experiences', 'image_url')}
        RETURNING id
     ), reading AS (
       UPDATE ${MEMBERSHIPS} rec
          SET accepted_image_url = $1, accepted_image_credit = $2::jsonb -> 'imageCredit', updated_at = NOW()
         FROM placed
        WHERE rec.experience_id = placed.id
          AND ((${kindRecordSql('rec')} AND rec.external_id = $4) OR (${partRecordSql('rec')} AND $4 = ANY(rec.wikidata_items)))
     )
     SELECT id FROM placed`,
    [imageUrl, JSON.stringify(credit ? { imageCredit: credit } : {}), place.id, place.external_id],
  );
  return (written.rowCount ?? 0) > 0;
}

/**
 * Take away a picture the product may not show, and the credit under it.
 *
 * The other half of the same repair, and the one #557 needs: a row whose
 * `image_url` points at a host whose terms do not let this product draw it is
 * not fixed by leaving it there when no replacement is found. What the card
 * shows then is nothing, which is honest, and the link to the source's own page
 * stays where it was.
 *
 * The credit goes with it, always: a line naming a photographer beside a frame
 * with no picture is a claim about a real person made where the thing that would
 * justify it is not. `- 'imageCredit'` rather than a null, for the reason above.
 * The picture is no source's accepted one after that either.
 */
export async function clearUnshowablePicture(experienceId: number): Promise<boolean> {
  const cleared = await pool.query(
    `WITH shown AS (
       SELECT id, image_url FROM experiences WHERE id = $1 FOR NO KEY UPDATE
     ), cleared AS (
       UPDATE experiences
          SET image_url = NULL,
              metadata = COALESCE(metadata, '{}'::jsonb) - 'imageCredit',
              updated_at = NOW()
         FROM shown
        WHERE experiences.id = shown.id
          AND NOT ${claimedSql('experiences', 'image_url')}
        RETURNING experiences.id, shown.image_url
     ), reading AS (
       UPDATE ${MEMBERSHIPS} rec
          SET accepted_image_url = NULL, accepted_image_credit = NULL, updated_at = NOW()
         FROM cleared
        WHERE rec.experience_id = cleared.id AND rec.accepted_image_url = cleared.image_url
     )
     SELECT id FROM cleared`,
    [experienceId],
  );
  return (cleared.rowCount ?? 0) > 0;
}
