/**
 * The queue lists that are about what an object *holds* rather than about the object.
 *
 * Split out of `reviewQueueController.ts` when the itemised `contents` card took
 * that file past the eight-hundred-line line `docs/tech/development-guide.md`
 * draws (#569). They belong together and away from the rest: they read
 * `experience_locations` rather than `experiences`, they are about a component
 * rather than an object, and between them they carry the only per-row lists the
 * queue returns — so the cap that bounds those lists lives here too.
 *
 * Two of them ask a question — `contents`, unread rows under a visible object, and
 * `withdrawn`, a point the source stopped offering. The third asks nothing:
 * `answeredWithdrawals` is the withdrawn card's own answered half, carried because
 * answering one takes the point off every screen there is (#544).
 *
 * Each takes what the handler already computed for every kind — the scope
 * fragments, their parameters, and the ids of this kind on the page the keys
 * phase chose — and returns the rows. `answeredWithdrawals` takes a page size and
 * an offset instead, being the one of the three that is not an open question and
 * so pages on its own. Nothing here decides who may see what: the scope fragments
 * are built once, in the handler, from `resolveExperienceScope`'s answer.
 */

import { POINT_VERDICT_ACTIONS } from '@tyr/shared/curationLog';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, partRecordSql, recordsAnsweredUnderSql, rowKindJoinSql } from '../../db/membership.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import type { QueryResult } from 'pg';
import {
  lifecycleSelectSql, linkedForReaderSql, offeredLocationSql, placedLinkSql, publishedContentSql, venueCountSql, venuesSql,
} from '../../db/readerPredicates.js';
import { contentsWaitingSql, linkMembershipSql, pointAskedUnreadSql, pointMembershipSql, unreadLinkSql } from './waitingCounts.js';
import { objectContextSelectSql, QUEUE_PAGE_SIZE } from './reviewQueueContext.js';
import { recordedLocationSql, recordedTreasureSql } from './partRecord.js';
import { CHANGE_FIELDS } from '../../db/changeFields.js';
import { heldFieldAnsweredSql, heldPartAnsweredSql } from './heldDecisions.js';
import { pointMovedToSql } from './movedPoint.js';
import { readerRegionsJsonSql } from './readerRegions.js';
import {
  withdrawnContainerOpenSql, withdrawnPartRecordOpenSql, withdrawnPointOpenSql, withdrawnSinceSql,
} from './reviewQueuePredicates.js';
import { answeringPlaceSql, pointOfComponentSql, pointsShownSql } from '../../db/placePoints.js';
import { someoneVisitedPointSql } from '../../db/visits.js';
import { claimedSql } from '../../db/claims.js';
import { madeJsonSql } from '../../db/workColumns.js';

/**
 * The held fields of an object's parts, as the held card carries them.
 *
 * A run records what moved *inside* an object as `contents.<kind>.changed[]`,
 * each entry naming the part and carrying the same `fields[]` shape the
 * object's own changes use; since ADR-0037 a field of a part readers can see is
 * held like the object's own, and the card shows it as a group under the
 * part's name. This is what feeds that group: one element per part with a held
 * field, carrying the record's name and reference, the held fields alone, and
 * the stored row behind the record — its name as it stands now, since the
 * record's is the name as the run saw it and a part corrected since would
 * otherwise be headed with a name it no longer has; a coordinate and an ordinal
 * for a place; the maker, the year, the picture with its credit, what a curator
 * has claimed and how many museums hang it for a work — so the card can open
 * the part and say "place 4 of 8" without a second read.
 *
 * Held entries only, twice over: a part is listed only where one of its fields
 * is held, and only those fields are carried. A change the run wrote is news
 * the run report shows, not a question; a field a claim refused is the
 * conflict card's, and answering it here would apply a curator's own value
 * back as though a source had sent it.
 *
 * Unanswered entries only, in the same two places and for the same reason
 * (#722): a field a curator has refused by value is settled, so it leaves the
 * group, and a part whose every held field is refused leaves the card. The
 * predicate is `heldDecisions.ts`'s, the one the count and publishing read.
 *
 * The row is found through `partRecord.ts`, the rule publishing resolves the
 * same entry by, so the row the card opens is the row publishing writes. Where
 * no stored row answers — a place the source has since withdrawn — or where
 * the rule found rows and could not tell the record's from a sibling (#833,
 * ADR-0050: `identified` false), the entry stays, with nothing to open: the
 * proposal is still what the run recorded, and a door onto the sibling would
 * be worse than none. Publishing tells the two apart in its reason; the card
 * need not, since neither has a row to show.
 * NULL where no part holds anything, so a card with nothing on this half reads
 * the object's half alone. `ch` is the `experience_sync_changes` alias, `e`
 * the object's.
 */
export function heldPartsSelectSql(changes = 'ch', experience = 'e'): string {
  const location = recordedLocationSql({
    experienceId: `${experience}.id`, ref: "c->'item'->>'ref'", name: "c->'item'->>'name'",
  });
  const treasure = recordedTreasureSql({ experienceId: `${experience}.id`, ref: "c->'item'->>'ref'" });
  // Ordered by the name the heading shows. A work carries no ordinal, so the
  // name is what actually orders the works on a card, and a list a curator
  // reads as alphabetical must not sit a retitled work where its old name
  // sorted: the same divergence the `storedName` key closes, one line down.
  return `(SELECT jsonb_agg(part ORDER BY part->>'kind', (part->>'ordinal')::int NULLS LAST,
                                          COALESCE(part->>'storedName', part->'item'->>'name'))
             FROM (
               SELECT jsonb_build_object(
                        'kind', k.kind,
                        'item', c -> 'item',
                        'fields', (SELECT jsonb_agg(f) FROM jsonb_array_elements(c -> 'fields') AS f
                                    WHERE (f->>'held')::boolean
                                      AND NOT ${heldPartAnsweredSql(`${experience}.id`, 'k.kind', `${changes}.sync_log_id`)}),
                        'locationId', loc.id, 'placeId', loc.place_id, 'latitude', loc.latitude, 'longitude', loc.longitude,
                        'ordinal', loc.ordinal, 'curatedFields', loc.curated_fields,
                        'treasureId', work.id, 'artists', work.artists,
                        'artistsCurated', work.artists_curated, 'made', work.made,
                        'imageUrl', work.image_url, 'imageCredit', work.image_credit,
                        -- The two the correction needs beside the values it is
                        -- correcting (#731): what a curator already claimed on
                        -- this work, and how many museums the correction reaches.
                        'workCuratedFields', work.curated_fields,
                        'venueCount', work.venue_count,
                        -- Named, since a count of museums is a claim the dialog
                        -- cannot be checked against (venuesSql).
                        'venues', work.venues,
                        'treasureType', work.treasure_type,
                        -- The work's article, for the way out to the source its
                        -- heading offers (#1777), in its own edition (#2717):
                        -- none is no link.
                        'wikipediaUrl', work.wikipedia_url,
                        -- The row's name *now*, beside the record's. The record
                        -- names the part as the run saw it (ADR-0026 decision 4)
                        -- and is never rewritten, so a title corrected since --
                        -- from this very card -- would head the group and seed
                        -- the dialog with the old name, under a chip saying it
                        -- was corrected. One key for both kinds: exactly one of
                        -- the two laterals is non-null.
                        'storedName', COALESCE(loc.name, work.name)) AS part
                 FROM (VALUES ('locations'), ('treasures')) AS k(kind)
                 CROSS JOIN LATERAL jsonb_array_elements(
                   COALESCE(${changes}.contents -> k.kind -> 'changed', '[]'::jsonb)) AS c
                 -- Identified rows only: a place the rule cannot tell from its
                 -- sibling (#833) gets no door, exactly like one the source
                 -- withdrew -- a pin the card opened would be the sibling's.
                 LEFT JOIN LATERAL (SELECT * FROM (${location}) AS found WHERE found.identified)
                   AS loc ON k.kind = 'locations'
                 LEFT JOIN LATERAL (${treasure}) AS work ON k.kind = 'treasures'
                WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(c -> 'fields') AS f
                               WHERE (f->>'held')::boolean
                                 AND NOT ${heldPartAnsweredSql(`${experience}.id`, 'k.kind', `${changes}.sync_log_id`)})
             ) AS parts) AS proposed_parts`;
}

/**
 * How many unread points or works one `contents` card lists.
 *
 * The count beside the list is always the whole number, so this caps what is
 * shown and never what is said. The page size by construction rather than by
 * coincidence: a card is a page's worth of rows at most, and beyond that the
 * answer a curator needs is the object's, not each row's — the catalogue's
 * largest serial nomination holds 758 points, and a list of 758 is a wall rather
 * than a question.
 */
export const CONTENTS_ROWS_SHOWN = QUEUE_PAGE_SIZE;

/**
 * What every queue query needs and none of them decides for itself.
 *
 * `ids` is this kind's share of the page the keys phase chose (ADR-0051
 * decision 2): the order and the paging are decided there, over every kind at
 * once, and what is left here is drawing the cards for the rows it named. An id
 * this query's own `WHERE` rejects is simply absent from the answer — the two
 * predicates are the same one restated, and the client skips a key with no row.
 */
export interface QueueQueryContext {
  scopeFilter: string;
  sourceFilter: string;
  params: unknown[];
  ids: number[];
}

/**
 * The one query here that names a person, and therefore the one that needs the log's
 * own scope predicate beside the object's.
 *
 * Built in the handler like every other fragment, because it is the same predicate
 * `getCurationLog` and the conflict card use, and three copies of it is how they would
 * come to disagree.
 *
 * It keeps `pageSize`/`offset` where the two above took ids: an answered
 * withdrawal is not an open question, carries no date the union is ordered by,
 * and so is not in the keys phase at all — this list still pages on its own.
 */
export interface AnsweredQueryContext extends Omit<QueueQueryContext, 'ids'> {
  logScopeFilter: string;
  /**
   * The search, as a predicate on the object's own name — `''` when there is
   * none. The two queries above take their rows from the keys phase, which has
   * already applied it; this list is outside that phase, so a curator searching
   * for one object would otherwise be shown every other object's answered
   * points beside it.
   */
  nameFilter: string;
  pageSize: number;
  offset: number;
}

export async function queryContents(
  { scopeFilter, sourceFilter, params, ids }: QueueQueryContext,
): Promise<QueryResult> {
  // contents: a visible experience holding unread points or works of its own
  // (ADR-0025 decision 2 — the gate is on the content row, not only on its
  // container). Counted *and* listed: the count is the whole number and the list
  // is its first `CONTENTS_ROWS_SHOWN` rows, because neither alone is a card a
  // curator can answer — a count asks them to approve twelve works they cannot
  // see (#524), and an unbounded list turns a 758-point site into 758 rows.
  //
  // `offeredLocationSql()` alongside `el.curation_state = 'pending'`, and both of
  // its terms carry: a point the source has withdrawn, or one a curator has declared
  // gone from the world, is not "unread" in any sense a reader would ever notice,
  // since every reader-facing location read carries the same fragment — publishing
  // either changes nothing on screen.
  //
  // Treasures need a second table, not a second column on one: a link's own
  // `curation_state` and its treasure's are independent axes (a work is
  // "checked once, globally", a link "as being HERE" — ADR-0025), so
  // `getExperienceTreasures` gates both separately (three predicates, not
  // one) and this count has to ask the same two questions or it would miss a
  // treasure whose link was already reviewed while the work itself was not
  // (a treasure shared across venues is exactly this shape). Both questions sit
  // in the works lateral's own `WHERE`, which is where they can be asked at all:
  // `t.curation_state` is not visible from inside `et`'s JOIN condition.
  //
  // `::int` on both counts: `COUNT(*)` is `bigint`, which `pg` hands to
  // JavaScript as a *string* to keep values above 2^53 exact. No count here can
  // reach that — 758 locations is the catalogue's largest — so the cast costs
  // nothing and stops
  // `"12"` reaching a client. It matters beyond arithmetic, where coercion would
  // cover for it: a plural rule compares against 1, and `'1' === 1` is false, so
  // an uncast count reads "1 points" on the queue page. Every other count in
  // this codebase casts for the same reason (`missingDetection.ts`,
  // `admission.ts`, `experienceRegionQuery.ts`).
  //
  // Two lateral subqueries rather than two joins, and it is the joins' own
  // problem that decides it: `el` and `et` are independent one-to-many on the
  // same experience, so their combined rows are a product — 3 pending points and
  // 12 pending works make 36. `COUNT(DISTINCT ...)` survived that; `jsonb_agg`
  // would not, listing each point twelve times. Aggregated apart, each side also
  // gets to carry its own `LIMIT`, which is what keeps a serial nomination's 93
  // unread components from arriving as 93 rows nobody asked for.
  //
  // The counts stay beside the lists deliberately: they are the *whole* number,
  // and the list is the first `CONTENTS_ROWS_SHOWN` of it. A card saying "12 new
  // works" over a list of 25 of 93 points is telling the truth twice rather than
  // once, and a list without its total is a silent cap.
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, COALESCE(m.external_id, e.external_id) AS external_id, e.name, m.kind_id,
           kd.name AS kind_name, m.type AS kind_type, ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'contents' AS kind,
           m.id AS membership_id,
           points.total AS pending_locations,
           points.moved AS pending_moved_locations,
           works.total AS pending_treasures,
           works.on_show AS pending_treasures_on_show,
           points.items AS pending_points,
           works.items AS pending_works,
           pair.id AS coordinates_move_point_id,
           NULL::jsonb AS proposed
    FROM experiences e
    -- One card per membership holding unread rows it placed (#1290), which
    -- the card names back and the section is drawn under. Its source is the
    -- one the scope and the source chip read, as for every other waiting
    -- question; the rows below are the ones asked through it.
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    LEFT JOIN ${KINDS} kd ON kd.id = m.kind_id
    -- The unread point the object's held coordinate would take along, by the
    -- rule the publish asks (pointMovedToSql): the card marks this row and no
    -- other, and it leads the capped list below so it is always among the rows
    -- the card is sent (#1233). Asked of the coordinate the run's held, still
    -- unanswered proposal offers; NULL where there is none.
    CROSS JOIN LATERAL (
      SELECT ${pointMovedToSql('e.id', 'proposed.at')} AS id
        -- The change row the publish reads -- the run's newest for the object
        -- -- and nothing where a curator has since claimed the coordinate: the
        -- publish then skips the field, and with it the point.
        FROM (SELECT (
          SELECT ST_SetSRID(ST_MakePoint((cf.new->>'lon')::float8, (cf.new->>'lat')::float8), 4326)
            FROM (SELECT id FROM experience_sync_changes
                   WHERE sync_log_id = m.pending_change_sync_log_id AND experience_id = e.id
                   ORDER BY id DESC LIMIT 1) AS held
            JOIN ${CHANGE_FIELDS} cf ON cf.change_id = held.id
           WHERE cf.field = 'location' AND cf.held
             AND NOT ${heldFieldAnsweredSql('e.id', 'm.pending_change_sync_log_id')}
             AND NOT ${claimedSql('e', 'location')}
           LIMIT 1) AS at) AS proposed
    ) pair
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             -- Counted whole, like the total and for its reason: the list under
             -- it is capped, and the card's sentence is about all of them.
             COUNT(*) FILTER (WHERE replaces IS NOT NULL)::int AS moved,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'placeId', place_id,
               'name', name,
               'externalRef', external_ref,
               'latitude', lat,
               'longitude', lon,
               'curatedFields', curated_fields,
               'replaces', replaces
             ) ORDER BY rn) FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        SELECT el.id, el.experience_id AS place_id, el.name, el.external_ref, el.ordinal, el.curated_fields,
               ST_Y(el.location) AS lat, ST_X(el.location) AS lon,
               -- The stored point this one replaces, where the source moved a
               -- point rather than added one: the run keeps the old pin until
               -- the arrival is published and records the pairing on the
               -- arrival (locationWriter.ts). Without it the card calls a pin
               -- that moved 158 m a new point -- Ephesus, run 146. Only a pin
               -- still offered is replaced: one a curator has since declared
               -- gone is on no map, so the arrival is the object's point and
               -- the count of places (objectContextSelectSql) reads it so too.
               (SELECT jsonb_build_object('latitude', ST_Y(old.location), 'longitude', ST_X(old.location))
                  FROM experience_locations old
                 WHERE old.id = el.withdrawal_deferred_for_location_id
                   AND ${offeredLocationSql('old')}) AS replaces,
               -- The point the held coordinate takes along leads the list,
               -- then every other point that replaces a pin still offered,
               -- then the source's own numbering: the list is capped, and the
               -- card marks the first and says the others moved.
               row_number() OVER (
                 ORDER BY el.id IS DISTINCT FROM pair.id,
                          NOT EXISTS (
                            SELECT 1 FROM experience_locations ranked
                             WHERE ranked.id = el.withdrawal_deferred_for_location_id
                               AND ${offeredLocationSql('ranked')}),
                          el.ordinal) AS rn
        -- The shared fragment rather than the predicate spelled out, because
        -- contentsWaitingSql composes it and the two are written to count the same
        -- rows: spelled out here, this join missed the existence term when the
        -- fragment gained it, so the badge and the card would have disagreed about
        -- an object holding one unread point a curator had declared gone.
        FROM ${pointsShownSql('e.id', 'el')}
        WHERE ${pointAskedUnreadSql('el')}
          AND ${pointMembershipSql('el')} = m.id
      ) el
    ) points
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE on_show_elsewhere)::int AS on_show,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'name', name,
               'artists', artists,
               'artistsCurated', artists_curated,
               'made', made,
               'imageUrl', image_url,
               'imageCredit', image_credit,
               'treasureType', treasure_type,
               -- What a curator has already claimed on the work, and how many
               -- museums a correction from this row would reach: the row is one
               -- of the places the correction is offered from (#731), and the
               -- dialog it opens shows both.
               'curatedFields', curated_fields,
               'venueCount', venue_count,
               'venues', venues,
               -- Where readers already see it, named and linkable (#2207).
               'shownAt', shown_at,
               -- How many Wikipedia editions write about it (ADR-0082): the
               -- number the pool's line held it to, said on its row.
               -- Who placed it here when not Wikidata: a curator weighs a
               -- shelf's word differently from a statement (ADR-0166), read
               -- off this museum's placement of the work.
               'placedBy', placed_by,
               'sitelinks', sitelinks_count,
               'iconic', is_iconic,
               -- The source's own id, so the row can open the work where it came
               -- from and at its article: a curator deciding about twelve unread
               -- paintings needs somewhere to look each one up (#806).
               'externalId', external_id,
               -- The article the run chose, in its own edition (#2717): the row
               -- links it, and a work with none shows no link.
               'wikipediaUrl', wikipedia_url
             ) ORDER BY sitelinks_count DESC NULLS LAST, id)
               FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        -- Both axes, the way every reader-facing treasure read asks them: the link
        -- says the work is here, the work says it is a work, and either being unread
        -- is a question. A work turned down globally leaves every venue at once,
        -- which is why the two are separate columns (ADR-0025).
        SELECT t.id, t.name, t.artists, ${claimedSql('t', 'artists')} AS artists_curated,
               ${madeJsonSql('t')} AS made, t.image_url, t.is_iconic, t.sitelinks_count, t.external_id,
               t.wikipedia_url, t.treasure_type, t.curated_fields,
               t.metadata->'imageCredit' AS image_credit,
               CASE WHEN EXISTS (SELECT 1 FROM experience_treasure_placements shelf
                                  WHERE shelf.link_id = et.id AND shelf.membership_id = m.id
                                    AND shelf.evidence = 'shelf')
                    THEN 'wikipedia' END AS placed_by,
               ${venueCountSql('t')} AS venue_count,
               ${venuesSql('t')} AS venues,
               -- Whether readers already see the work in another museum: then
               -- the unread row is a link, new to this list and not to the
               -- catalogue, and the card must not call it a new work. The
               -- same three questions venuesSql's onShow asks, as a count
               -- needs them -- over every row, not the capped list.
               ${publishedContentSql('t')} AND EXISTS (
                 SELECT 1 FROM experience_treasures shown
                   JOIN experiences shown_in ON shown_in.id = shown.experience_id
                  WHERE shown.treasure_id = t.id AND shown.experience_id <> e.id
                    AND ${linkedForReaderSql('shown_in', 'shown')}) AS on_show_elsewhere,
               -- And which museum that is (#2207): the first by name, with the
               -- kind it is listed under and the regions a link to its card is
               -- built from (ADR-0042), so the row says "already on show at the
               -- Pergamon Museum" rather than "elsewhere". Only where the work
               -- itself is published, as on_show_elsewhere asks.
               CASE WHEN ${publishedContentSql('t')} THEN (
                 SELECT jsonb_build_object(
                          'id', at_place.id, 'name', at_place.name, 'kind', at_kind.name, 'kind_id', at_kind.id,
                          'regions', ${readerRegionsJsonSql('at_place.id')})
                   FROM experience_treasures at_link
                   JOIN experiences at_place ON at_place.id = at_link.experience_id
                   ${rowKindJoinSql('at_place', 'at_membership', 'at_kind')}
                  WHERE at_link.treasure_id = t.id AND at_link.experience_id <> e.id
                    AND ${linkedForReaderSql('at_place', 'at_link')}
                  ORDER BY at_place.name, at_place.id
                  LIMIT 1) END AS shown_at,
               row_number() OVER (ORDER BY t.sitelinks_count DESC NULLS LAST, t.id) AS rn
        FROM experience_treasures et
        JOIN treasures t ON t.id = et.treasure_id
        WHERE et.experience_id = e.id
          -- And still placed here by the source: a withdrawn link can never be
          -- published, so a card counting it would ask a question its own
          -- button cannot answer (ADR-0044).
          AND ${placedLinkSql('et')}
          AND ${unreadLinkSql('et', 't')}
          AND ${linkMembershipSql('et')} = m.id
      ) t
    ) works
    -- contentsWaitingSql restates the two lateral joins above as EXISTS, which
    -- is what makes points.total > 0 OR works.total > 0 and the shared
    -- predicate answer the same question about the same row (#805). Withdrawn
    -- rows belong to the 'missing' card, like an arrival and like a held
    -- proposal: the same row under two headings would ask two questions whose
    -- answers contradict each other. "May readers see these twelve works?" is
    -- not answerable while "did this venue disappear?" is open, and publishing
    -- the works would not put them anywhere a reader looks anyway.
    WHERE ${contentsWaitingSql('e', 'm')}
      AND ${scopeFilter} ${sourceFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ORDER BY e.id
  `, [...params, ids]);
}

/**
 * The record of the part whose line point `el` is (ADR-0216), or NULL for any
 * other point: a verdict on it, and taking it back, is the record's
 * (`partRecordStateController.ts`), which keeps the point in step.
 */
function lineRecordOfSql(el: string): string {
  return `(SELECT lrec.id FROM ${MEMBERSHIPS} lrec
            WHERE lrec.experience_id = ${el}.experience_id AND ${partRecordSql('lrec')}
              AND is_part_line_point(${el}.id, lrec.whole_id)
            ORDER BY lrec.whole_id LIMIT 1)`;
}

/**
 * The withdrawn card's lines for the parts the place `e` answers for whose
 * line the list withdrew (`withdrawnPartRecordOpenSql`), as `(line, since,
 * ord)`: the part as a place (`id`, its pin, its claims) and its record in
 * the whole (`recordId`, the reference), which the answer is written on
 * (`partRecordStateController.ts`). What replaces it is another line of the
 * same whole the list still gives under the same name, under its reference
 * where the list renumbered it (#2182), measured between the two lines'
 * coordinates.
 */
function withdrawnPartLinesSql(e: string): string {
  const nearest = `FROM ${MEMBERSHIPS} wnow WHERE ${replacingLineSql('wnow', 'wrec')}
                   ORDER BY ST_Distance(wrec.reported_location::geography, wnow.reported_location::geography), wnow.id
                   LIMIT 1`;
  return `SELECT jsonb_build_object(
             'id', wpart.id,
             'placeId', wpart.id,
             'recordId', wrec.id,
             'name', wpart.name,
             'externalRef', wrec.external_id,
             'missingSince', wrec.missing_since,
             'latitude', ST_Y(wpart.pin),
             'longitude', ST_X(wpart.pin),
             'curatedFields', wpart.curated_fields,
             'visited', ${someoneVisitedPointSql('wrec')},
             'replacedMetres', (SELECT round(ST_Distance(wrec.reported_location::geography,
                                                         wnow.reported_location::geography)::numeric, 2) ${nearest}),
             'replacedRef', (SELECT NULLIF(wnow.external_id, wrec.external_id) ${nearest})) AS line,
           wrec.missing_since AS since, wrec.id AS ord
      FROM ${recordsAnsweredUnderSql(`${e}.id`, 'wrec')}
      JOIN experiences wpart ON wpart.id = wrec.experience_id
     WHERE ${withdrawnPartRecordOpenSql('wrec', 'wpart')}`;
}

/** `now` is a line of `rec`'s whole the list still gives under `rec`'s name: what replaces `rec`. */
function replacingLineSql(now: string, rec: string): string {
  return `${now}.whole_id = ${rec}.whole_id AND ${now}.id <> ${rec}.id AND ${now}.source_id = ${rec}.source_id
          AND ${now}.missing_since IS NULL AND ${now}.reported_location IS NOT NULL
          AND name_match_key(${now}.reported_name) = name_match_key(${rec}.reported_name)`;
}

// A point the source stopped offering, waiting on a verdict (ADR-0026, #541).
//
// One row per container listing the points inside it, not one row per point: the
// queue is a list of objects, and a serial site can lose two components in one
// run. The decision stays per point — `POST /locations/:locationId/state` — which
// is the shape the gated `contents` card already has; a part's line the list
// withdrew is a line of the same card, answered on its record
// (`POST /:id/part-records/:recordId/state`, ADR-0216).
//
// What makes a point's card answerable exactly once: the reasoning is on
// `withdrawnPointOpenSql` (`reviewQueuePredicates.ts`).
export async function queryWithdrawn(
  { scopeFilter, sourceFilter, params, ids }: QueueQueryContext,
): Promise<QueryResult> {
  // What replaces the withdrawn point `el` as the same component: a point of
  // its reference. A part's point is replaced on its own part, where a serial
  // site's component lands when it moves, under its old number or a new one,
  // or by a point of its reference and name: a renumbered list gives a dropped
  // component's number to another, so Western Tien-Shan's Karabastau area,
  // dropped as 1490-003, is not "35 km away now" as the Boraldaitau area that
  // number names now (#2182).
  // A part's line withdrawn on its record stands (ADR-0216), and is not its own replacement.
  const sameComponentSql = `(moved.id <> el.id AND CASE WHEN ${pointOfComponentSql('el')}
                         THEN moved.experience_id = el.experience_id
                              OR (moved.external_ref IS NOT DISTINCT FROM el.external_ref
                                  AND name_match_key(moved.name) = name_match_key(el.name))
                         ELSE moved.external_ref IS NOT DISTINCT FROM el.external_ref END)`;
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT * FROM (
    SELECT e.id, e.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'withdrawn' AS kind,
           (SELECT jsonb_agg(w.line ORDER BY w.since DESC, w.ord) FROM (
           SELECT jsonb_build_object(
             'id', el.id,
             'placeId', el.experience_id,
             'name', el.name,
             'externalRef', el.external_ref,
             'missingSince', ${withdrawnSinceSql('el')},
             'latitude', ST_Y(el.location),
             'longitude', ST_X(el.location),
             -- Which of its fields a curator has claimed (migration 027): the card's
             -- map offers the correction, and the row has to say when one stands.
             'curatedFields', el.curated_fields,
             -- Whether anyone had been there. It is what makes the verdict matter
             -- rather than tidy-up: the visit survives either answer (ADR-0022), and
             -- the point it is attached to stops being shown.
             'visited', ${someoneVisitedPointSql('el')},
             -- How far away the source now offers this same component, or NULL where
             -- it offers it nowhere. Identity is the point together with the
             -- reference, so a coordinate rewritten far enough is a withdrawal plus an
             -- arrival, and this is the difference between "the component is gone" and
             -- "the source moved it". Since ADR-0027 "far enough" is ten metres: a
             -- rewrite inside that is absorbed by the writer and raises no card at all.
             -- So a distance up to ten metres reaching here is not a contradiction, and it
             -- is worth knowing which of three ways it got in rather than assuming one.
             -- Migration 026 left the pair standing, on either of its carve-outs: a visit
             -- on the marked row, or a region assignment on it -- the second needing no
             -- visit anywhere near it, because placement only ever deletes auto rows, so a
             -- curator's manual assignment outlives the withdrawal. Or the database has
             -- not had 026 applied -- which the ledger now answers (ADR-0041), though
             -- answering it is not applying it. Or,
             -- **on an ungated source only**, this row lost the pairing: since ADR-0117 only
             -- where no one-to-one pairing could keep it, the greedy loss of ADR-0027
             -- decision 5a-i being found by the pairing's completion. The loser is marked
             -- while a row is inserted for the ordinal it lost, both within ten metres of one
             -- incoming point by construction and sharing the reference this subquery joins
             -- on. Ungated only because the deferral is what decides it -- see the note
             -- further down.
             --
             -- Or the deferral ran short: two points of one reference dropped against a
             -- single unread arrival, one held and the other marked at once. That one has
             -- nothing to do with the tolerance and predates it; what the tolerance
             -- changed is that its distance can land in the band the card reads as a
             -- rewrite. The subquery below stops measuring against the held row, so this
             -- route no longer reaches the card as a short distance -- and it is left
             -- named rather than deleted, because that is the route a reader will
             -- otherwise re-derive from the note further down. Up to ten, not under one: the card that
             -- reads this splits at the same number the writer uses.
             --
             -- A distance rather than a flag, because the flag was not enough to
             -- decide with: Bilbao's replacement is **1.2 cm** away — the stored
             -- latitude had been rounded to six decimals and a later run wrote the
             -- source's full value — and a card showing two coordinates rounded to
             -- four decimals showed the same numbers twice. The number is what tells
             -- a rewritten coordinate from a component that really moved.
             --
             -- Nearest, because nine (experience_id, external_ref) pairs cover two
             -- points: with two candidates the question is what replaced *this* one.
             'replacedMetres', (
               SELECT round(MIN(ST_Distance(el.location::geography, moved.location::geography))::numeric, 2)
               FROM ${pointsShownSql('e.id', 'moved')}
               WHERE ${offeredLocationSql('moved')}
                 -- The same fragment, and worth stating what it does *not* carry: it has
                 -- no term on curation_state, so a pending arrival counts as a replacement
                 -- here. That is right for the question the distance answers -- whether
                 -- the source still lists this part, and where -- and it is why the card's
                 -- sentences about what readers see are true of every pair reachable
                 -- today rather than of every pair in principle. A gated arrival is
                 -- invisible, and a row can be marked beside one whenever the deferral
                 -- runs short: two rows withdrawn under one reference against a single
                 -- arrival, where the pairing by position gives the slot to one and the
                 -- other is marked at once. That is the documented min(withdrawals,
                 -- arrivals) behaviour and older than the tolerance; what changed is that
                 -- the distance can now land in the band the card reads as a rewrite.
                 --
                 -- Not the pairing's loser, and here the gate is what decides it,
                 -- which is why route 3 above says "ungated only". Under a gate the insert
                 -- lands pending, so the deferral statement runs, the loser satisfies its
                 -- withdrawn set, the row inserted for the ordinal it lost shares its
                 -- reference and pairs with it, and the mark passes it over: held, never
                 -- marked, never on this card. Ungated, every insert is auto, the deferral
                 -- statement is skipped for want of an unread arrival, and the mark marks
                 -- the loser at once -- with a *visible* replacement metres away, which is
                 -- the case route 3 names (ADR-0027 decision 5a-i, narrowed by ADR-0117).
                 -- And not a row whose own withdrawal is merely waiting its turn. A
                 -- deferral holds one departure per unread arrival, so where a run drops
                 -- two points of one reference and offers a single arrival, the second
                 -- stays visible with an arrival pointing at it -- offered by this
                 -- predicate, metres away, and about to go. Measured as a replacement it
                 -- makes the card say "the source still lists this part, 5 m from here,
                 -- readers never lost it" about a part the source stopped listing and a
                 -- pin that is leaving. It is the same departure paused, not a
                 -- replacement.
                 AND NOT EXISTS (
                   SELECT 1 FROM ${pointsShownSql('e.id', 'pausing')}
                   WHERE pausing.withdrawal_deferred_for_location_id = moved.id
                 )
                 AND ${sameComponentSql}
             ),
             -- The number the source lists the part under now, where it renumbered
             -- it as well as moved it (#2182), so the card can say where it went:
             -- the nearest replacement's, as the distance is.
             'replacedRef', (
               SELECT NULLIF(moved.external_ref, el.external_ref)
               FROM ${pointsShownSql('e.id', 'moved')}
               WHERE ${offeredLocationSql('moved')}
                 AND NOT EXISTS (
                   SELECT 1 FROM ${pointsShownSql('e.id', 'pausing')}
                   WHERE pausing.withdrawal_deferred_for_location_id = moved.id
                 )
                 AND ${sameComponentSql}
               ORDER BY ST_Distance(el.location::geography, moved.location::geography), moved.id
               LIMIT 1
             )
           ) AS line, ${withdrawnSinceSql('el')} AS since, el.id AS ord
             FROM ${pointsShownSql('e.id', 'el')}
            WHERE ${withdrawnPointOpenSql('el')}
           UNION ALL
           ${withdrawnPartLinesSql('e')}) w) AS withdrawn_points,
           NULL::jsonb AS proposed
    FROM experiences e
    ${rowKindJoinSql('e', 'mk', 'kd')}
    -- The container half's reasoning is on withdrawnContainerOpenSql
    -- (reviewQueuePredicates.ts).
    WHERE ${withdrawnContainerOpenSql('e')}
      AND ${scopeFilter} ${sourceFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ) card
    WHERE card.withdrawn_points IS NOT NULL
    ORDER BY card.id
  `, [...params, ids]);
}

/**
 * The points a curator has answered, and which no reader can see — the only surface
 * they appear on at all (#544).
 *
 * The mirror of `keptOut` one level down, and it exists for the same reason that list
 * does. Answering a withdrawal is what removes the row from `queryWithdrawn`: that query
 * asks about a flagged point whose two axes are still clean, so a verdict on either axis
 * takes it out — by design, or a card would come back with its own answer written on it.
 * Nothing then showed it. A point is not reachable at its own address, and every
 * reader-facing read carries `offeredLocationSql`, so an answered-and-hidden point was
 * on no screen in the product and the verdict could not be taken back from it.
 *
 * **Two predicates, and both halves matter.** A verdict *stands* — `former` or `lost` —
 * and no reader can see the point.
 *
 * The first is what there is to take back, and it is also what makes this row not a
 * waiting one: `queryWithdrawn` asks about a flagged point whose two axes are still
 * clean, so the two sets are disjoint by construction rather than by a guard either one
 * carries. It is asked of the axes rather than of `state_decided_at`, though that column
 * has a single writer and would answer nearly the same question, because the axes are
 * *themselves* the record of a person: no arm of `locationWriter` ever writes `former` or
 * `lost` — the schema comments on both columns say "set by a curator only", and ADR-0026
 * decision 6 has the restore move toward `present` and never away. A row carrying a
 * verdict and no timestamp would be a bug, and hiding it from the only screen that can
 * undo it is the wrong way to answer one.
 *
 * The second is what makes this list the only way back rather than a second copy of the
 * map, and it earns its place on one state: `{former, extant, flag NULL}`, which is
 * visible, because membership is in no reader-facing read. A point in it is on the map at
 * its own address, where its standing claim can be read, so listing it here would put a
 * reachable point in a list whose whole premise is that nothing else reaches it.
 *
 * **No run produces that state**, and it is worth saying which does, since a wrong example
 * here is what the next reader would build the next criterion from. Every arm of
 * `locationWriter` that clears the flag restores membership in the same statement — the
 * `returned` arm writes `missing_since = NULL` and `source_membership = 'present'`
 * together, and its own note says why (a row returning visible while recorded as delisted
 * could never be asked about again). What reaches it is a *person*: `POST
 * /locations/:locationId/state` accepts `former` on a row whose flag is already clear, and
 * leaves it clear, because only an answer with both axes clean clears anything. No card in
 * the product sends that — the open card asks about flagged points and this one sends
 * take-backs — so it is the documented endpoint's other clients, the audience
 * `locationStateController.ts` names for its own unreachable-from-a-card branch.
 *
 * The pair also decides what one card can offer. Each standing verdict is taken back on
 * its own, and the point returns to readers only where both axes come clear — which is
 * `offeredLocationSql` read forward rather than a rule this list invents.
 *
 * **No object-level lifecycle guards, unlike every kind above.**
 * `placeOfferedSql` and `e.missing_since IS NULL` are on the queue's questions so that one
 * row never raises two cards whose answers contradict each other. This asks nothing, so
 * there is nothing to contradict — and each of those guards hides the *object* from
 * readers, which makes the point inside it more unreachable rather than less. Scope is
 * the one filter that stays, because it is about who may look rather than about what is
 * being asked.
 *
 * **`replacedMetres` is deliberately absent**, though `queryWithdrawn` carries it: that
 * field exists to tell a rewritten coordinate from a component that really moved, which
 * is the open question. This card is not re-asking it — it says what was answered and
 * offers the way back — so paying for a nearest-neighbour distance per point would buy
 * a sentence nobody is deciding from.
 *
 * **Capped like `contents` and unlike `withdrawn`**, and the difference between those two
 * is why. A withdrawal card drains: a run raises it, a curator answers it, the row leaves.
 * This one only ever *grows* — a point enters when it is answered and leaves only if the
 * verdict is taken back — so on the catalogue's largest serial nomination, 758 points, a
 * curator working through components over months would accumulate the answered ones into
 * a single card, each row carrying its own state and its own map. The cap is
 * `CONTENTS_ROWS_SHOWN` with the whole number beside it, which is the module's own rule:
 * a list without its total is a silent cap.
 */
export async function queryAnsweredWithdrawals(
  {
    scopeFilter, sourceFilter, nameFilter, logScopeFilter, params, pageSize, offset,
  }: AnsweredQueryContext,
): Promise<QueryResult> {
  // The log is asked for the actions a verdict on a point writes — all four of
  // `POINT_VERDICT_ACTIONS` (`@tyr/shared/curationLog`, the same four the
  // history's formatter reads on the drawing side), not only the two that hide
  // a point: the question is *who last decided*, and taking one axis back is as
  // much a decision as setting it — a curator who undid a `lost` while a
  // `former` still stands is the person the next reader of the card should be
  // shown. `locationStateController.ts` names them one branch at a time and has
  // no list to import.
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, e.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'withdrawn-answered' AS kind,
           answered.total AS answered_points_total,
           answered.items AS answered_points,
           NULL::jsonb AS proposed
    FROM experiences e
    ${rowKindJoinSql('e', 'mk', 'kd')}
    -- A lateral rather than a join and a GROUP BY, for the cap: the rows have to be
    -- numbered before they are aggregated, or the list cannot be cut without cutting
    -- the count with it. queryContents above has the same shape for the same reason.
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             -- Newest answer first, which is the opposite of the queue's own ordering
             -- and for the opposite reason: this list is not walked down. Someone comes
             -- to it having just noticed a mis-click, and the row they want is the last
             -- one they touched — which is also what makes the cap take the right rows.
             MAX(decided_at) AS newest,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'placeId', place_id,
               'recordId', record_id,
               'name', name,
               'externalRef', external_ref,
               'missingSince', missing_since,
               'latitude', lat,
               'longitude', lon,
               'curatedFields', curated_fields,
               -- Both axes, because the card offers a way back from each one separately
               -- and the point returns to readers only where both come clear. They are
               -- also what the endpoint's own expected block is built from, so a card
               -- drawn before someone else answered collides rather than overwrites.
               'sourceMembership', source_membership,
               'existence', existence,
               'decidedAt', decided_at,
               'note', note,
               'decidedBy', decided_by,
               'visited', visited
             ) ORDER BY decided_at DESC NULLS LAST, id)
               FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        SELECT el.id, el.experience_id AS place_id, ${lineRecordOfSql('el')} AS record_id,
               el.name, el.external_ref, el.missing_since, el.curated_fields,
               ST_Y(el.location) AS lat, ST_X(el.location) AS lon,
               el.source_membership, el.existence,
               el.state_decided_at AS decided_at, el.state_note AS note,
               -- Who answered, read from the log rather than from
               -- el.state_decided_by, and the difference is the scope. A curation act
               -- belongs to the region it was made in, and the log endpoint drops an act
               -- made by a curator of region B for a reader scoped only to A; the column
               -- carries no region and would name them anyway. The conflict card takes
               -- the same care with the same predicate, for the same reason.
               --
               -- NULL where the act is out of this reader's scope, or predates the log:
               -- the card says "a curator" then, because someone still decided.
               --
               -- **The scope test is in the select list, not in the WHERE**, and the
               -- difference is which act gets named. In the WHERE it picks the newest
               -- act this reader may see; here it picks the newest act, then decides
               -- whether it can be named. Those differ exactly when the newest act is
               -- out of scope and an older one is not — and the row's own columns are
               -- not scoped at all, so the WHERE form composed a sentence no single act
               -- performed: curator A of R1 marks a point former, curator B of R2 marks
               -- it lost with a note, and a reader scoped to R1 is shown B's timestamp
               -- and B's words under A's name. Worse than no name, because it is a
               -- claim rather than a gap. The conflict card takes its by and at off the
               -- same log row and so cannot have this; here two of the three fields
               -- come from experience_locations.
               (SELECT CASE WHEN ${logScopeFilter} THEN u.display_name END
                  FROM experience_curation_log log
                  JOIN users u ON u.id = log.curator_id
                 WHERE log.experience_id = e.id
                   AND log.action = ANY($${params.length + 1}::text[])
                   -- Compared as text rather than cast to int: the audit row is written
                   -- by hand as JSON, and a cast is a statement-level error on any row
                   -- whose value is not a number, where a comparison is simply false.
                   AND (log.details->>'locationId' = el.id::text
                        OR log.details->>'recordId' = (${lineRecordOfSql('el')})::text)
                 ORDER BY log.created_at DESC, log.id DESC
                 LIMIT 1) AS decided_by,
               -- Whether anyone had been there, as the open card carries it: the visit
               -- survives either answer (ADR-0022) and it is the weight of the decision
               -- being taken back.
               ${someoneVisitedPointSql('el')} AS visited,
               row_number() OVER (
                 ORDER BY el.state_decided_at DESC NULLS LAST, el.id) AS rn
        FROM ${pointsShownSql('e.id', 'el')}
        WHERE (el.source_membership = 'former' OR el.existence = 'lost')
          AND NOT (${offeredLocationSql('el')})
          -- A point that moved is no departure anybody answered: the publish that
          -- moved it is its record, and taking it back would set a second pin
          -- beside the one it moved to (#1448).
          AND el.moved_to_location_id IS NULL
          -- Under the place that answers for the point, a part's under its site
          -- (ADR-0100): the list walks every place, parts included, and a part
          -- would otherwise carry its point on a card of its own.
          AND ${answeringPlaceSql('el')} = e.id
      ) el
    ) answered
    WHERE answered.total > 0
      AND ${scopeFilter} ${sourceFilter} ${nameFilter}
    ORDER BY answered.newest DESC NULLS LAST, e.id
    LIMIT $${params.length + 2} OFFSET $${params.length + 3}
  `, [...params, POINT_VERDICT_ACTIONS, pageSize, offset]);
}
