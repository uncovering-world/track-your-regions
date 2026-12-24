/**
 * The queue lists that are about what an object *holds* rather than about the object.
 *
 * Split out of `reviewQueueController.ts` when the itemised `contents` card took
 * that file past the eight-hundred-line line `docs/tech/development-guide.md`
 * draws (#569). They belong together and away from the rest: they read a
 * serial site's parts by their records and a museum's works rather than the
 * object, and between them they carry the only per-row lists the queue returns
 * — so the cap that bounds those lists lives here too.
 *
 * Two of them ask a question — `contents`, unread rows under a visible object, and
 * `withdrawn`, a part whose line the list stopped giving. The third asks nothing:
 * `answeredWithdrawals` is the withdrawn card's own answered half, carried because
 * answering one takes the part off every screen there is (#544).
 *
 * Each takes what the handler already computed for every kind — the scope
 * fragments, their parameters, and the ids of this kind on the page the keys
 * phase chose — and returns the rows. `answeredWithdrawals` takes a page size and
 * an offset instead, being the one of the three that is not an open question and
 * so pages on its own. Nothing here decides who may see what: the scope fragments
 * are built once, in the handler, from `resolveExperienceScope`'s answer.
 */

import { POINT_VERDICT_ACTIONS } from '@tyr/shared/curationLog';
import { actorNameSql } from '../../db/actorName.js';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, partRecordSql, recordsAnsweredUnderSql, rowKindJoinSql } from '../../db/membership.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import type { QueryResult } from 'pg';
import {
  lifecycleSelectSql, linkedForReaderSql, partRecordShownSql, placedLinkSql, publishedContentSql, venueCountSql, venuesSql,
} from '../../db/readerPredicates.js';
import { TODAY } from '../../db/readDays.js';
import { contentsWaitingSql, linkMembershipSql, partRecordsReachedSql, unreadLinkSql } from './waitingCounts.js';
import { objectContextSelectSql, QUEUE_PAGE_SIZE } from './reviewQueueContext.js';
import { recordedLineSql, recordedTreasureSql } from './partRecord.js';
import { heldPartAnsweredSql } from './heldDecisions.js';
import { readerRegionsJsonSql } from './readerRegions.js';
import { withdrawnContainerOpenSql, withdrawnPartRecordOpenSql } from './reviewQueuePredicates.js';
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
  const location = recordedLineSql({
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
                        'recordId', loc.id, 'placeId', loc.place_id, 'latitude', loc.latitude, 'longitude', loc.longitude,
                        'ordinal', loc.ordinal, 'curatedFields', loc.curated_fields,
                        'treasureId', work.id, 'artists', work.artists,
                        'attributedArtists', work.attributed_artists,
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
 * How many unread parts or works one `contents` card lists.
 *
 * The count beside the list is always the whole number, so this caps what is
 * shown and never what is said. The page size by construction rather than by
 * coincidence: a card is a page's worth of rows at most, and beyond that the
 * answer a curator needs is the object's, not each row's — the catalogue's
 * largest serial nomination holds 758 parts, and a list of 758 is a wall rather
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
  // contents: a visible experience holding unread parts or works of its own
  // (ADR-0025 decision 2 — the gate is on the content row, not only on its
  // container). Counted *and* listed: the count is the whole number and the list
  // is its first `CONTENTS_ROWS_SHOWN` rows, because neither alone is a card a
  // curator can answer — a count asks them to approve twelve works they cannot
  // see (#524), and an unbounded list turns a 758-part site into 758 rows.
  //
  // A part is asked by its record in the whole (ADR-0213), the rows
  // `partRecordsReachedSql` reads, which the count by source, the publish and
  // the refusal read too.
  //
  // Treasures need a second table, not a second column on one: a link's own
  // `curation_state` and its treasure's are independent axes (a work is
  // "checked once, globally", a link "as being HERE" — ADR-0025), so
  // `getExperienceTreasures` gates both separately and this count has to ask
  // the same two questions or it would miss a treasure whose link was already
  // reviewed while the work itself was not.
  //
  // `::int` on both counts: `COUNT(*)` is `bigint`, which `pg` hands to
  // JavaScript as a *string*, and a plural rule compares against 1, so
  // `"1" === 1` would read "1 points" on the queue page.
  //
  // Two lateral subqueries rather than two joins: the parts and the works are
  // independent one-to-many on the same experience, so their combined rows
  // are a product, and aggregated apart each side carries its own `LIMIT`.
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.kind_id,
           kd.name AS kind_name, m.type AS kind_type, ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'contents' AS kind,
           m.id AS membership_id,
           points.total AS pending_locations,
           works.total AS pending_treasures,
           works.on_show AS pending_treasures_on_show,
           points.items AS pending_points,
           works.items AS pending_works,
           NULL::jsonb AS proposed
    FROM experiences e
    -- One card per membership holding unread rows it is asked through
    -- (#1290), which the card names back and the section is drawn under. Its
    -- source is the one the scope and the source chip read, as for every other
    -- waiting question.
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    LEFT JOIN ${KINDS} kd ON kd.id = m.kind_id
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'placeId', place_id,
               'name', name,
               'externalRef', external_ref,
               'latitude', lat,
               'longitude', lon,
               'curatedFields', curated_fields
             ) ORDER BY rn) FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        -- The part by its list line: the record, which the answer names, and
        -- the part it stands for, which a correction is written on.
        SELECT rec.id, part.id AS place_id, part.name, rec.external_id AS external_ref, part.curated_fields,
               ST_Y(rec.reported_location) AS lat, ST_X(rec.reported_location) AS lon,
               row_number() OVER (ORDER BY rec.listing_ordinal NULLS LAST, rec.id) AS rn
          FROM ${MEMBERSHIPS} rec
          JOIN experiences part ON part.id = rec.experience_id
         WHERE rec.id IN (${partRecordsReachedSql('e.id', 'm.id', 'unread')})
      ) el
    ) points
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE on_show_elsewhere)::int AS on_show,
             COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'name', name,
               'artists', artists,
               'attributedArtists', attributed_artists,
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
        SELECT t.id, t.name, t.artists, t.attributed_artists, ${claimedSql('t', 'artists')} AS artists_curated,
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
                   ${rowKindJoinSql('at_place', 'at_membership', 'at_kind', TODAY)}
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
 * The withdrawn card's lines for the parts the place `e` answers for whose
 * line the list withdrew (`withdrawnPartRecordOpenSql`), as `(line, since,
 * ord)`: the part as a place (`id`, its pin, its claims) and its record in
 * the whole (`recordId`, the reference), which the answer is written on
 * (`partRecordStateController.ts`). What replaces it is another line of the
 * same whole the list still gives under the same name and whose part a
 * reader is shown, under its reference where the list renumbered it (#2182),
 * measured from the withdrawn part's pin. A withdrawn line's record holds no
 * view any more (`componentLineWriter.ts`), so its part's name and pin, which
 * stay as they stood, are what the list's lines are compared with.
 */
function withdrawnPartLinesSql(e: string): string {
  const nearest = `FROM ${MEMBERSHIPS} wnow WHERE ${replacingLineSql('wnow', 'wrec', 'wpart')}
                   ORDER BY ST_Distance(wpart.pin::geography, wnow.reported_location::geography), wnow.id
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
             'replacedMetres', (SELECT round(ST_Distance(wpart.pin::geography,
                                                         wnow.reported_location::geography)::numeric, 2) ${nearest}),
             'replacedRef', (SELECT NULLIF(wnow.external_id, wrec.external_id) ${nearest})) AS line,
           wrec.missing_since AS since, wrec.id AS ord
      FROM ${recordsAnsweredUnderSql(`${e}.id`, 'wrec')}
      JOIN experiences wpart ON wpart.id = wrec.experience_id
     WHERE ${withdrawnPartRecordOpenSql('wrec', 'wpart')}`;
}

/**
 * `now` is a line of `rec`'s whole the list still gives under the name of
 * `rec`'s part `part`, whose own part a reader is shown
 * (`partRecordShownSql`): what replaces `rec`, the new spot the card says
 * readers already see.
 */
function replacingLineSql(now: string, rec: string, part: string): string {
  const nowPart = `${now}_part`;
  return `${now}.whole_id = ${rec}.whole_id AND ${now}.id <> ${rec}.id AND ${now}.source_id = ${rec}.source_id
          AND ${now}.missing_since IS NULL AND ${now}.reported_location IS NOT NULL
          AND name_match_key(${now}.reported_name) = name_match_key(${part}.name)
          AND EXISTS (SELECT 1 FROM experiences ${nowPart}
                       WHERE ${nowPart}.id = ${now}.experience_id AND ${partRecordShownSql(now, nowPart)})`;
}

// A part whose line the list stopped giving, waiting on a verdict (ADR-0026,
// ADR-0216, #541).
//
// One row per container listing the parts inside it, not one row per part: the
// queue is a list of objects, and a serial site can lose two components in one
// run. The decision stays per line, answered on its record
// (`POST /:id/part-records/:recordId/state`).
//
// What makes a line's card answerable exactly once: the reasoning is on
// `withdrawnPartRecordOpenSql` (`reviewQueuePredicates.ts`).
export async function queryWithdrawn(
  { scopeFilter, sourceFilter, params, ids }: QueueQueryContext,
): Promise<QueryResult> {
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT * FROM (
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'withdrawn' AS kind,
           (SELECT jsonb_agg(w.line ORDER BY w.since DESC, w.ord) FROM (${withdrawnPartLinesSql('e')}) w)
             AS withdrawn_points,
           NULL::jsonb AS proposed
    FROM experiences e
    ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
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
 * The parts' lines a curator has answered, and which no reader can see — the
 * only surface they appear on at all (#544).
 *
 * The mirror of `keptOut` one level down, and it exists for the same reason that
 * list does. Answering a withdrawal is what removes the line from
 * `queryWithdrawn`, by design, or a card would come back with its own answer
 * written on it. Nothing then showed it, and the verdict could not be taken
 * back from it.
 *
 * A verdict *stands* — *former* on the record's listing, or the part *gone* —
 * and either keeps the part from every reader, so the two sets are disjoint by
 * construction: `queryWithdrawn` asks about a line whose listing is still
 * present and whose part still stands.
 *
 * Who decided, when and why are read from the curation log's latest verdict
 * on the record, one act, under the log's own scope: a curation act belongs
 * to the region it was made in, and a reader scoped elsewhere is shown that a
 * curator decided, not who, when or with what note. One row, so the card
 * never composes a sentence no single act performed.
 *
 * **No object-level lifecycle guards, unlike every kind above.** This asks
 * nothing, so there is nothing to contradict, and each of those guards hides
 * the *object* from readers, which makes the part inside it more unreachable
 * rather than less. Scope is the one filter that stays.
 *
 * **Capped like `contents` and unlike `withdrawn`**: a withdrawal card drains,
 * and this one only ever *grows*, so the cap is `CONTENTS_ROWS_SHOWN` with the
 * whole number beside it.
 */
export async function queryAnsweredWithdrawals(
  {
    scopeFilter, sourceFilter, nameFilter, logScopeFilter, params, pageSize, offset,
  }: AnsweredQueryContext,
): Promise<QueryResult> {
  // The log is asked for the actions a verdict on a line writes — all four of
  // `POINT_VERDICT_ACTIONS` (`@tyr/shared/curationLog`): the question is *who
  // last decided*, and taking one axis back is as much a decision as setting it.
  return pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'withdrawn-answered' AS kind,
           answered.total AS answered_points_total,
           answered.items AS answered_points,
           NULL::jsonb AS proposed
    -- Only the places a withdrawn part is answered under: its whole, or the
    -- part itself where it holds a kind of its own (recordsAnsweredUnderSql).
    -- Without it the lateral below ran once for every place in the catalogue
    -- and found none on almost all of them (#2728).
    FROM (SELECT DISTINCT unnest(ARRAY[w.whole_id, w.experience_id]) AS id
            FROM ${MEMBERSHIPS} w
            JOIN experiences wp ON wp.id = w.experience_id
           WHERE ${partRecordSql('w')} AND (w.source_membership = 'former' OR wp.gone)) withdrawn
    JOIN experiences e ON e.id = withdrawn.id
    ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
    -- A lateral rather than a join and a GROUP BY, for the cap: the rows have to be
    -- numbered before they are aggregated, or the list cannot be cut without cutting
    -- the count with it.
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total,
             -- Newest answer first: someone comes to this list having just noticed
             -- a mis-click, and the row they want is the last one they touched.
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
               -- Both axes, because the card offers a way back from each one
               -- separately, and the endpoint's expected block is built from them.
               'sourceMembership', source_membership,
               'gone', gone,
               'decidedAt', decided_at,
               'note', note,
               'decidedBy', decided_by,
               'visited', visited
             ) ORDER BY decided_at DESC NULLS LAST, id)
               FILTER (WHERE rn <= ${CONTENTS_ROWS_SHOWN}), '[]'::jsonb) AS items
      FROM (
        SELECT part.id, part.id AS place_id, rec.id AS record_id,
               part.name, rec.external_id AS external_ref, rec.missing_since, part.curated_fields,
               ST_Y(part.pin) AS lat, ST_X(part.pin) AS lon,
               rec.source_membership, part.gone,
               act.decided_at, act.note, act.decided_by,
               ${someoneVisitedPointSql('rec')} AS visited,
               row_number() OVER (ORDER BY act.decided_at DESC NULLS LAST, rec.id) AS rn
          FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
          JOIN experiences part ON part.id = rec.experience_id
          -- The latest verdict on the record, named only where the reader's
          -- scope reaches the act; NULL where it predates the log.
          LEFT JOIN LATERAL (
            SELECT CASE WHEN ${logScopeFilter} THEN log.created_at END AS decided_at,
                   CASE WHEN ${logScopeFilter} THEN log.details->>'note' END AS note,
                   CASE WHEN ${logScopeFilter} THEN ${actorNameSql("log.actor = 'curator'")} END AS decided_by
              FROM experience_curation_log log
              LEFT JOIN users u ON u.id = log.curator_id
             WHERE log.experience_id = e.id
               AND log.action = ANY($${params.length + 1}::text[])
               -- Compared as text: a cast is a statement-level error on any row
               -- whose value is not a number, where a comparison is simply false.
               AND log.details->>'recordId' = rec.id::text
             ORDER BY log.created_at DESC, log.id DESC
             LIMIT 1) act ON TRUE
         WHERE ${partRecordSql('rec')}
           AND (rec.source_membership = 'former' OR part.gone)
      ) el
    ) answered
    WHERE answered.total > 0
      AND ${scopeFilter} ${sourceFilter} ${nameFilter}
    ORDER BY answered.newest DESC NULLS LAST, e.id
    LIMIT $${params.length + 2} OFFSET $${params.length + 3}
  `, [...params, POINT_VERDICT_ACTIONS, pageSize, offset]);
}
