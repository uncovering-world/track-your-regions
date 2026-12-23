/**
 * The review queue's card for near places the pass proposed as one place
 * (#1249, ADR-0046 decisions 2 to 4), asked about as a group (#2829): every
 * place an open near pair reaches from another (`mergeGroupSql`), on the card
 * of the group's lowest id, with nothing on the card saying which. Each place
 * is read alike: its name as a row shows it (`shownNameSql`, a cast by its
 * work's name too), the kinds it is in or the whole it is a line of, its
 * picture, its point, its Wikidata item and whether it is the place's own,
 * how far it stands from the nearest other place of the group, and the
 * regions it counts in; the group's smallest region holding every place,
 * which the card's head names (#3263); and the other places of each whole a
 * place of the group is part of, which its map draws (#3264). Each open
 * pair is read too, since an answer names pairs: how far apart and how alike,
 * whether *exact* (one and the same folded name within fifty metres), and the
 * reach the pass found it under. A pair one Wikidata item proposes is asked
 * on its kind's place's card (`pairAnchorSql`, `sharedItemSql`, #2126).
 *
 * Which pairs are asked is `mergeProposalOpenSql` (`reviewQueuePredicates.ts`),
 * the one rule the keys phase and the answer (`mergeProposalController.ts`)
 * read too. The card names its place's first membership, so an answer from
 * the batch is scoped as the keys phase scoped the question: by a source of
 * either place of a pair. Each place's item carries its label and description
 * from the local Wikidata subset (`termsOf`), so a curator tells two items
 * apart on the card (#1970): Babylon's city, Q5684, from its World Heritage
 * listing, Q100329356.
 */

import type { QueryResult } from 'pg';
import type { MergeGroup } from '../../api/responses/mergeGroup.js';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, kindRecordSql, partRecordSql, rowKindJoinSql } from '../../db/membership.js';
import {
  answeringPlaceOfSql, partOfFactsSql, partOfNameSql, partOfReasonSql, shownNameSql, wholeOfSql,
} from '../../db/placeWholes.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { TODAY } from '../../db/readDays.js';
import { sitePointsSql } from '../../db/placePins.js';
import { objectContextSelectSql, visibleViewSql } from './reviewQueueContext.js';
import { termsOf } from '../../services/sync/subset/entities.js';
import type { MergeGroupRow } from './reviewQueueItem.js';
import { mergeGroupSql, mergeProposalOpenSql, pairAnchorSql, pairOtherSql } from './reviewQueuePredicates.js';
import { sharedItemSql } from './reviewQueueSharedItem.js';

/**
 * The kind a part with no kind of its own is shown under: its whole's. A
 * serial site's part is in no kind, only in its whole
 * (a record in a whole, ADR-0198), so the card of Regensburg's legionary
 * fortress, a part of the Danube Limes, asks under World Heritage Sites, as a
 * traveller finds it: the whole `wholeOfSql` names, which the card's site and
 * its answer's scope name too. Joined as `wk` and `wkd`, only where
 * `membership` found no kind; the row's kind, and the id that kind knows the
 * place by, are then the whole's, since the part has neither of its own.
 */
function wholeKindJoinSql(experience: string, membership: string): string {
  const whole = wholeOfSql(experience + '.id');
  return `LEFT JOIN experiences w ON ${membership}.kind_id IS NULL AND w.id = ${whole}
      ${rowKindJoinSql('w', 'wk', 'wkd', TODAY)}`;
}

/**
 * The names of the kinds a place's memberships put it in, in display order, as
 * a jsonb array. Read by the card's row and by Jev's question about the same
 * pair (`mergeProposalSuggestionController.ts`), so the two name one fact.
 */
export function kindNamesSql(place: string): string {
  return `(SELECT COALESCE(jsonb_agg(k.name ORDER BY k.display_priority, k.id), '[]'::jsonb)
             FROM ${MEMBERSHIPS} km JOIN ${KINDS} k ON k.id = km.kind_id
            WHERE km.experience_id = ${place}.id)`;
}

/**
 * The Wikidata item a membership makes its place, or NULL: a Wikidata source's
 * own id, or, for a source that knows the place by another id, the one item
 * that id resolves to (`wikidata_items`, a World Heritage site's through P757,
 * #1248, ADR-0088) — and only for a place that is no serial object
 * (`place_is_whole()`, ADR-0203, ADR-0218 decision 13), since a serial site's
 * items name its parts, its ensemble or the site. The registry's `site-items` claim states the same rule (`place_identifier_claims()`),
 * over a kind's memberships. A part's record in its whole
 * (ADR-0156) is the registry's `component-item`, read by `itemSql` for a part
 * no kind gives an item.
 */
function membershipItemSql(membership: string, place: string): string {
  return `CASE WHEN ${membership}.external_id ~ '^Q[0-9]+$' THEN ${membership}.external_id
               WHEN cardinality(${membership}.wikidata_items) = 1
                AND NOT place_is_whole(${place}.id)
               THEN ${membership}.wikidata_items[1] END`;
}

/**
 * The Wikidata item a place's memberships make it (`membershipItemSql`), or,
 * for a serial site's part none of them names, the component's item on its
 * record in World Heritage components (ADR-0156 decision 2, #1250): the
 * Svetitskhoveli Cathedral the Historical Monuments of Mtskheta list. Null
 * otherwise. Read by the card and by Jev's question alike.
 */
export function itemSql(place: string): string {
  return `COALESCE(
           (SELECT ${membershipItemSql('km', place)} FROM ${MEMBERSHIPS} km
             WHERE km.experience_id = ${place}.id AND ${kindRecordSql('km')} AND ${membershipItemSql('km', place)} IS NOT NULL
             ORDER BY km.id LIMIT 1),
           (SELECT rec.wikidata_items[1] FROM ${MEMBERSHIPS} rec
             WHERE rec.experience_id = ${place}.id AND ${partRecordSql('rec')}
               AND cardinality(rec.wikidata_items) = 1
             ORDER BY rec.whole_id LIMIT 1))`;
}

/**
 * Whether the place claims the item `itemSql` gives it as its own
 * (`place_identifiers.claims_identity`, ADR-0143 decision 2), or only refers
 * to it: a serial site's items, an item several components carry. Claimed by
 * one place of a pair and carried by the other, one item is not one place
 * (#2194): Q957628 is the Saint Stepanos Monastery's own and is carried by
 * each of the ensemble's three components, so the join folds nothing and the
 * card says whose item it is. Claimed by both, it is the strongest sign of one
 * place a pair carries, and the join leaves such a pair apart only where a
 * curator took a merge of the two back. `identifies` is not what is read: a
 * value two places claim identifies neither, which would read two claimants
 * as a shared reference. Read by the card and by Jev's question alike.
 */
export function itemClaimedSql(place: string): string {
  return `COALESCE((SELECT pi.claims_identity FROM place_identifiers pi
                     WHERE pi.experience_id = ${place}.id AND pi.scheme = 'wikidata' AND pi.value = ${itemSql(place)}), FALSE)`;
}

/** The serial site a place is a part of, by name, or null (`partOfNameSql`); read by the card and by Jev's question alike. */
export function partOfSql(place: string): string {
  return partOfNameSql(`${place}.id`);
}

/**
 * The whole the card names beside a place, as a jsonb object — its id, name,
 * the line its list gives the place ("1262-007") and the kinds it is in — or
 * null where the name the place is shown by (`shownNameSql`) names it
 * already: a cast of *Maman* reads "Maman (London)", with no "Part of Maman"
 * beside it (#2939).
 */
function wholeBesideNameSql(place: string): string {
  const reason = partOfReasonSql(place + '.id');
  return `CASE WHEN ${shownNameSql(place)} <> ${place}.name AND ${reason} = 'copy' THEN NULL
               ELSE (SELECT jsonb_build_object('id', w.id, 'name', w.name,
                                               'ref', ${partOfFactsSql(place + '.id')} ->> 'component_ref',
                                               'kinds', ${kindNamesSql('w')})
                       FROM experiences w WHERE w.id = ${wholeOfSql(place + '.id')}) END`;
}

/**
 * The places of the group whose card is `e`'s, by id, as the lateral `grp`'s
 * `ids`: the group `e` is in where `e` is its lowest id, and none otherwise,
 * since that group is asked on another place's card.
 */
const GROUP_IDS = `(SELECT CASE WHEN count(*) > 1 AND min(near_places.place_id) = e.id
                                THEN array_agg(near_places.place_id ORDER BY near_places.place_id)
                                ELSE ARRAY[]::int[] END AS ids
                      FROM ${mergeGroupSql('e.id')} near_places)`;

/** The world views a region list is read in: every view, or a view a reader may see (`visibleViewSql`). */
type Visible = (view: string) => string;
const EVERY_VIEW: Visible = () => 'TRUE';

/**
 * How many regions stand above region `region` in its world view. Depth is
 * compared only within one view: a view built in the editor may hold more
 * levels above its countries than another (World, Asia, Middle East, Iran).
 * A region's area is cleared while its geometry waits to be recomputed
 * (ADR-0035) and is null in a view never computed, so area is compared only
 * between regions depth cannot order, a null area last.
 */
function regionDepthSql(region: string): string {
  return `(WITH RECURSIVE up(id, depth) AS (
             SELECT ${region}.parent_region_id, 0
           UNION ALL
             SELECT p.parent_region_id, up.depth + 1 FROM regions p JOIN up ON p.id = up.id
           ) SELECT max(depth) FROM up WHERE id IS NULL)`;
}

/**
 * The regions the place `place` counts in, by name, narrowest first, in the
 * world views `visible` admits: the card's own `region_names` for each place of
 * the group (#3263). A place's rows hold every region above its leaves too
 * (ADR-0197), so Saalburg Roman Fort reads Hessen, Germany, Europe. Each region
 * is ranked by its height over the place's deepest region in the same view, so
 * the regions of two views are read from the ground up, then by area, then by name.
 */
function placeRegionsSql(place: string, visible: Visible): string {
  return `(SELECT COALESCE(jsonb_agg(x.name ORDER BY x.height, x.area NULLS LAST, x.name), '[]'::jsonb)
             FROM (SELECT r.name, r.geom_area_km2 AS area,
                          max(d.depth) OVER (PARTITION BY r.world_view_id) - d.depth AS height
                     FROM experience_regions er
                     JOIN regions r ON r.id = er.region_id
                     CROSS JOIN LATERAL (SELECT ${regionDepthSql('r')} AS depth) d
                    WHERE er.experience_id = ${place}.id AND ${visible('r.world_view_id')}) x)`;
}

/**
 * The narrowest region that holds every place of the group (`grp`), in the
 * world views `visible` admits, by name; null where none holds them all
 * (#3263): in each view the deepest region holding them all, then of those the
 * smallest by area, a null area last. The Lower German Limes and Saalburg Roman
 * Fort are both in Germany, the Limes in the Netherlands too.
 */
function commonRegionSql(visible: Visible): string {
  return `(SELECT x.name
             FROM (SELECT r.id, r.name, r.geom_area_km2 AS area,
                          rank() OVER (PARTITION BY r.world_view_id ORDER BY d.depth DESC) AS deepest
                     FROM experience_regions er
                     JOIN regions r ON r.id = er.region_id
                     CROSS JOIN LATERAL (SELECT ${regionDepthSql('r')} AS depth) d
                    WHERE er.experience_id = ANY(grp.ids) AND ${visible('r.world_view_id')}
                    GROUP BY r.id, r.name, r.geom_area_km2, r.world_view_id, d.depth
                   HAVING count(*) = cardinality(grp.ids)) x
            WHERE x.deepest = 1
            ORDER BY x.area NULLS LAST, x.name, x.id
            LIMIT 1)`;
}

/**
 * Every place of the group, alike, as a jsonb array by id. Its regions are
 * read twice, as the card's own are (#2830): in the views a reader may see,
 * and in every view, which `queueItemOf` gives an admin.
 */
const PLACES = `(SELECT jsonb_agg(jsonb_build_object(
           'id', g.id,
           'name', ${shownNameSql('g')},
           'kinds', ${kindNamesSql('g')},
           'partOf', ${wholeBesideNameSql('g')},
           'imageUrl', g.image_url,
           'imageCredit', g.metadata -> 'imageCredit',
           'latitude', ST_Y(g.pin),
           'longitude', ST_X(g.pin),
           'wikidataItem', ${itemSql('g')},
           'itemClaimed', ${itemClaimedSql('g')},
           'regionNames', ${placeRegionsSql('g', visibleViewSql)},
           'everyRegionNames', ${placeRegionsSql('g', EVERY_VIEW)},
           'nearestM', (SELECT round(min(ST_Distance(g.pin::geography, o.pin::geography)))::int
                          FROM experiences o WHERE o.id = ANY(grp.ids) AND o.id <> g.id))
         ORDER BY g.id)
       FROM experiences g WHERE g.id = ANY(grp.ids))`;

/**
 * Each whole a place of the group is a part of, with its places the group
 * does not hold, as a jsonb array by id (#3264): read as the component-items
 * card reads its site's (`sitePointsSql`), so the near-places card's map draws
 * the same grey pins around the group. Pinnacle Point Site Complex is line
 * 1723-002 of the Pleistocene Occupation Sites of South Africa, and the
 * site's other lines, Diepkloof Rock Shelter 394 km off and Sibudu Cave
 * 997 km off, say whether another component stands near the pair. Every
 * whole of every place, so a group holding components of several sites draws
 * each site's; a whole whose places are all the group's is left out.
 */
const WHOLES = `(SELECT jsonb_agg(jsonb_build_object('id', gw.id, 'otherPlaces', gw_points.points) ORDER BY gw.id)
       FROM experiences gw
       CROSS JOIN LATERAL (SELECT ${sitePointsSql('gw', 'grp.ids')} AS points) gw_points
      WHERE gw.id IN (SELECT gw_part.whole_id FROM experience_parts gw_part WHERE gw_part.part_id = ANY(grp.ids) AND gw_part.reason <> 'copy')
        AND gw_points.points IS NOT NULL)`;

/** The farthest two pins of the group apart, in metres. */
const SPREAD = `(SELECT round(max(ST_Distance(x.pin::geography, y.pin::geography)))::int
                   FROM experiences x JOIN experiences y ON y.id > x.id
                  WHERE x.id = ANY(grp.ids) AND y.id = ANY(grp.ids))`;

/**
 * The open pair `p`, of places `a` and `b`, is asked on `e`'s card: a near
 * pair of its group (`grp`), or a pair one item proposes whose kind's place
 * `e` is (`pairAnchorSql`).
 */
const ON_THIS_CARD = `${mergeProposalOpenSql('p', 'a', 'b')}
        AND (p.place_a = ANY(grp.ids) OR e.id IN (p.place_a, p.place_b))
        AND CASE WHEN p.found_by = 'shared_item' THEN ${pairAnchorSql('p')} = e.id ELSE p.place_a = ANY(grp.ids) END`;

/** The card's open pairs, as a jsonb array: the group's, the most alike first, then those one item proposes. */
const PAIRS = `(SELECT jsonb_agg(jsonb_build_object(
           'proposalId', p.id,
           'placeA', p.place_a,
           'placeB', p.place_b,
           'distanceM', p.distance_m,
           'nameSimilarity', p.name_similarity,
           'exact', p.exact,
           'reachM', p.reach_m,
           'foundBy', p.found_by,
           'matchedWords', p.matched_words,
           'sharedItem', ${sharedItemSql('p', 'e', 'o')},
           'statement', CASE WHEN p.found_by = 'statement' THEN p.found_statement END,
           'proposedAt', p.proposed_at)
         ORDER BY p.found_by = 'shared_item', p.name_similarity DESC, p.distance_m, p.id)
       FROM experience_merge_proposals p
       JOIN experiences a ON a.id = p.place_a
       JOIN experiences b ON b.id = p.place_b
       JOIN experiences o ON o.id = ${pairOtherSql('p')}
      WHERE ${ON_THIS_CARD})`;

/**
 * The card's place's first membership, or its site's for a part with no kind
 * of its own (`answeringPlaceOfSql`): whose source a batch answer names, as
 * the keys phase scoped the row.
 */
const CARD_MEMBERSHIP = `(SELECT m.id FROM ${MEMBERSHIPS} m
                           WHERE m.experience_id = ${answeringPlaceOfSql('e.id')} AND ${kindRecordSql('m')}
                           ORDER BY m.id LIMIT 1)`;

/** A place as the statement builds it, before its item's terms are read. */
type BarePlace = Omit<MergeGroupRow['places'][number], 'wikidataLabel' | 'wikidataDescription'>;
type SharedItemRead = NonNullable<MergeGroup['pairs'][number]['sharedItem']>;
/** The group as the statement builds it, before its items' terms are read. */
interface BareGroup {
  places: BarePlace[];
  pairs: Array<Omit<MergeGroup['pairs'][number], 'sharedItem'> & { sharedItem: Omit<SharedItemRead, 'label' | 'description'> | null }>;
  spreadM: number | null;
  commonRegion: string | null;
  everyCommonRegion: string | null;
  wholes: MergeGroup['wholes'];
}

/** Fill in each item's label and description from the local Wikidata subset, each item asked once. */
async function withTerms(groups: BareGroup[]): Promise<void> {
  const items = groups.flatMap(group => [
    ...group.places.map(place => place.wikidataItem),
    ...group.pairs.map(pair => pair.sharedItem?.item ?? null),
  ]);
  const terms = await termsOf([...new Set(items.filter((item): item is string => item !== null))]);
  const of = (item: string | null) => (item === null ? undefined : terms.get(item));
  for (const group of groups as unknown as MergeGroupRow[]) {
    for (const place of group.places) {
      place.wikidataLabel = of(place.wikidataItem)?.label ?? null;
      place.wikidataDescription = of(place.wikidataItem)?.description ?? null;
    }
    for (const pair of group.pairs) {
      if (!pair.sharedItem) continue;
      pair.sharedItem.label = of(pair.sharedItem.item)?.label ?? null;
      pair.sharedItem.description = of(pair.sharedItem.item)?.description ?? null;
    }
  }
}

export async function queryMergeProposals(ids: number[]): Promise<QueryResult> {
  const result = await pool.query<{ merge_group: BareGroup }>(`
    SELECT e.id, COALESCE(mk.external_id, wk.external_id) AS external_id, ${shownNameSql('e')} AS name,
           COALESCE(mk.kind_id, wk.kind_id) AS kind_id, COALESCE(kd.name, wkd.name) AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'merge-proposals' AS kind, NULL::jsonb AS proposed,
           ${CARD_MEMBERSHIP} AS membership_id,
           jsonb_build_object('places', COALESCE(${PLACES}, '[]'::jsonb), 'pairs', COALESCE(${PAIRS}, '[]'::jsonb),
                              'spreadM', ${SPREAD}, 'commonRegion', ${commonRegionSql(visibleViewSql)},
                              'everyCommonRegion', ${commonRegionSql(EVERY_VIEW)},
                              'wholes', COALESCE(${WHOLES}, '[]'::jsonb)) AS merge_group
      FROM experiences e
      CROSS JOIN LATERAL ${GROUP_IDS} grp
      ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
      ${wholeKindJoinSql('e', 'mk')}
     WHERE e.id = ANY($1::int[])
       AND EXISTS (SELECT 1 FROM experience_merge_proposals p
                     JOIN experiences a ON a.id = p.place_a
                     JOIN experiences b ON b.id = p.place_b
                    WHERE ${ON_THIS_CARD})
     ORDER BY e.id
  `, [ids]);
  await withTerms(result.rows.map(row => row.merge_group));
  return result;
}
