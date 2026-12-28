/**
 * How a named item in a run's contents record is matched to a stored row.
 *
 * The record names a part, never identifies it: each entry of
 * `contents.<kind>.changed[]` carries `{name, ref}` as the source calls the
 * part, so the record stays legible after the row is renamed (ADR-0026
 * decision 4). Two readers now need the row behind the name — the held card,
 * to open the place on a map or show the work with its picture, and publishing,
 * to write the held field onto it (ADR-0037) — and they have to find the *same*
 * row, or a curator would look at one line and publish onto another. One
 * rule, here, for both.
 *
 * A work is its Wikidata id, or the id it got as a curator typed it in,
 * `NOT NULL UNIQUE` on `treasures.external_id`, so
 * the reference is the whole answer; the link to this experience is asked for
 * beside it so a request cannot reach a work this object does not hold. A
 * list line is its part's record in the site (ADR-0198), and a reference is
 * not the whole answer there either: a component crossing a border is listed
 * once per country under one number. So the reference narrows and the name
 * decides: among the records the reference admits, the one whose name the
 * list gave matches the record's is preferred.
 *
 * The record's name is the name as it stood when the run wrote it, and a held
 * line's view keeps the published name until the proposal is answered (the
 * gate, ADR-0037). Where no record answers to the name, a part whose name a
 * curator claimed is a renamed one, and the ordinary case, since the held
 * card's dialog offers the rename (#583, #731). A tie the name does not break
 * — more than one sibling carrying a curator's name, or none of them and none
 * matching — is a line nobody can identify, and the answer is nobody:
 * `identified` is false, the card opens nothing, and publishing reports it
 * and leaves it open rather than writing onto whichever sibling has the lower
 * id (#833, ADR-0050: uKhahlamba Drakensberg Park and Sehlabathebe National
 * Park, the two halves of Maloti-Drakensberg Park under `985ter-001`). A sole
 * record under the reference is always identified.
 *
 * Listed lines only: a line the list withdrew is shown to nobody, and its
 * question is the withdrawn card's. A work is the other case, and is found
 * through any link this object has, marked or not (ADR-0044): its fields are
 * the work's own, passed once and globally (ADR-0025 decision 2), so a held
 * attribution stays a live question wherever the work now hangs — and the
 * record carrying it lives on this object's row, which is the only card able
 * to reach it. Publishing the *link* is a different act, and
 * `publishContents` does skip a marked one.
 */

import { venueCountSql, venuesSql } from '../../db/readerPredicates.js';
import { sameTypographySql, tidyLabelSql } from '../../services/sync/labelFold.js';
import { MEMBERSHIPS, partRecordSql } from '../../db/membership.js';
import { claimedSql } from '../../db/claims.js';
import { madeJsonSql } from '../../db/workColumns.js';

/**
 * The list line a record entry names, as a query body: `SELECT … FROM (…) AS
 * pick JOIN source_records rec …`, without outer parentheses, so a caller
 * can wrap it as a LATERAL subquery or append `FOR UPDATE OF rec` to it —
 * `OF rec`, because `pick` reads window functions and a locking clause
 * reaching it is refused. The row is the part's record in the site
 * `experienceId` (`id`), with its part (`place_id`), the part's name and
 * claims, and the line as readers see it now: the record's view, which a held
 * proposal leaves as it was published.
 *
 * Zero rows where the reference admits none; one row otherwise, carrying
 * `identified` — whether that row is the one the record means (the module
 * note says when it is not).
 *
 * `experienceId`, `ref` and `name` are SQL expressions — a bound parameter, or
 * a path into the jsonb entry — and never values: nothing here is interpolated
 * from a request. The name is compared by the store rule on both sides
 * (`tidyLabelSql`, #835), and by its typography alone (`sameTypographySql`,
 * ADR-0139, ADR-0160): the record holds *mas de Torres* where the line now
 * reads *Mas de Torres*.
 */
export function recordedLineSql(
  { experienceId, ref, name }: { experienceId: string; ref: string; name: string },
): string {
  return `SELECT rec.id, part.id AS place_id, part.name, rec.listing_ordinal AS ordinal,
                 COALESCE(part.curated_fields, '{}') AS curated_fields,
                 ST_Y(rec.reported_location) AS latitude, ST_X(rec.reported_location) AS longitude,
                 pick.identified
            FROM (SELECT w.id,
                         (w.named OR w.candidates = 1 OR (w.renamed AND w.renamed_rows = 1)) AS identified
                    FROM (SELECT cand.id, cand.named, cand.renamed,
                                 count(*) OVER () AS candidates,
                                 count(*) FILTER (WHERE cand.renamed) OVER () AS renamed_rows
                            FROM (SELECT crec.id,
                                         (${tidyLabelSql('crec.reported_name')} IS NOT DISTINCT FROM ${tidyLabelSql(name)}
                                           OR ${sameTypographySql(name, 'crec.reported_name')}) AS named,
                                         ${claimedSql('cpart', 'name')} AS renamed
                                    FROM ${MEMBERSHIPS} crec
                                    JOIN experiences cpart ON cpart.id = crec.experience_id
                                   WHERE crec.whole_id = ${experienceId} AND ${partRecordSql('crec')}
                                     AND lower(crec.external_id) IS NOT DISTINCT FROM lower(${ref})
                                     AND crec.missing_since IS NULL) AS cand
                           ORDER BY cand.named DESC, cand.renamed DESC, cand.id
                           LIMIT 1) AS w) AS pick
            JOIN ${MEMBERSHIPS} rec ON rec.id = pick.id
            JOIN experiences part ON part.id = rec.experience_id`;
}

/**
 * The stored work a record entry names, linked to this experience — the same
 * shape as the line above, for the same two callers, minus the listed term:
 * the link only proves the record reached the right object, and a marked link
 * still does (the module note above says why).
 */
export function recordedTreasureSql(
  { experienceId, ref }: { experienceId: string; ref: string },
): string {
  return `SELECT t.id, t.name, t.artists, t.attributed_artists, ${claimedSql('t', 'artists')} AS artists_curated,
                 ${madeJsonSql('t')} AS made, t.image_url, t.treasure_type, t.wikipedia_url,
                 t.curated_fields, t.metadata->'imageCredit' AS image_credit,
                 ${venueCountSql('t')} AS venue_count,
                 ${venuesSql('t')} AS venues
            FROM treasures t
            JOIN experience_treasures et ON et.treasure_id = t.id
                                        AND et.experience_id = ${experienceId}
           WHERE t.external_id = ${ref}
           LIMIT 1`;
}
