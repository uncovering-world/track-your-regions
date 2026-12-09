/**
 * The review queue's card for two near places with similar names (#1249,
 * ADR-0046 decisions 2 to 4): one card per place that would stay if the pair
 * were made one — the lower id, `place_a`, or the kind's place of a pair one
 * Wikidata item proposes (`pairAnchorSql`, `sharedItemSql`, #2126) — with a row per open pair, the
 * other place beside it: its name as a row shows it (`shownNameSql`, a cast
 * by its work's name too), the kinds it is in, its picture, its point
 * and its Wikidata item, how far apart the two stand and how alike their names
 * are, whether they are *exact* (one and the same folded name within fifty
 * metres), and the reach the pass found them under.
 *
 * Which pairs are asked is `mergeProposalOpenSql` (`reviewQueuePredicates.ts`),
 * the one rule the keys phase and the answer (`mergeProposalController.ts`)
 * read too. The card names the anchor's first membership, so an answer from
 * the batch is scoped as the keys phase scoped the question: by a source of
 * either place. Each place's item carries its label and description from the
 * local Wikidata subset (`termsOf`), so a curator tells two items apart on the
 * card (#1970): Babylon's city, Q5684, from its World Heritage listing,
 * Q100329356.
 */

import type { QueryResult } from 'pg';
import type { MergePair } from '../../api/responses/reviewQueue.js';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, kindRecordSql, partRecordSql, rowKindJoinSql } from '../../db/membership.js';
import { answeringPlaceOfSql, partOfNameSql, partOfReasonSql, shownNameSql, wholeOfSql } from '../../db/placeWholes.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { termsOf } from '../../services/sync/subset/entities.js';
import { mergeProposalOpenSql, pairOnCardSql, pairOtherSql } from './reviewQueuePredicates.js';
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
      ${rowKindJoinSql('w', 'wk', 'wkd')}`;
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
 * #1248, ADR-0088) — and only for a place that is no whole (`place_is_whole()`,
 * ADR-0203), since a serial site's items name its parts, its ensemble or the
 * site. The registry's `site-items` claim states the same rule (`place_identifier_claims()`),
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
 * The whole the card names beside a place (`partOfSql`), or null where the
 * name the place is shown by (`shownNameSql`) names it already: a cast of
 * *Maman* reads "Maman (London)", with no "Part of Maman" beside it (#2939).
 */
function partOfBesideNameSql(place: string): string {
  const reason = partOfReasonSql(place + '.id');
  return `CASE WHEN ${shownNameSql(place)} <> ${place}.name AND ${reason} = 'copy' THEN NULL
               ELSE ${partOfSql(place)} END`;
}

/** Every open pair of the anchor, as a jsonb array, the most alike first. */
const PAIRS = `(SELECT jsonb_agg(jsonb_build_object(
           'proposalId', p.id,
           'otherId', b.id,
           'otherName', ${shownNameSql('b')},
           'otherKinds', ${kindNamesSql('b')},
           'otherImageUrl', b.image_url,
           'otherImageCredit', b.metadata -> 'imageCredit',
           'otherLatitude', ST_Y(b.pin),
           'otherLongitude', ST_X(b.pin),
           'otherWikidataItem', ${itemSql('b')},
           'anchorWikidataItem', ${itemSql('e')},
           'otherItemClaimed', ${itemClaimedSql('b')},
           'anchorItemClaimed', ${itemClaimedSql('e')},
           'anchorKinds', ${kindNamesSql('e')},
           'otherPartOf', ${partOfBesideNameSql('b')},
           'anchorPartOf', ${partOfBesideNameSql('e')},
           'distanceM', p.distance_m,
           'nameSimilarity', p.name_similarity,
           'exact', p.exact,
           'reachM', p.reach_m,
           'foundBy', p.found_by,
           'matchedWords', p.matched_words,
           'sharedItem', ${sharedItemSql('p', 'e', 'b')},
           'proposedAt', p.proposed_at)
         ORDER BY p.name_similarity DESC, p.distance_m, p.id)
       FROM experience_merge_proposals p
       JOIN experiences b ON b.id = ${pairOtherSql('p')}
      WHERE ${pairOnCardSql('p', 'e.id')} AND ${mergeProposalOpenSql('p', 'e', 'b')})`;

/**
 * The anchor's first membership, or its site's for a part with no kind of its
 * own (`answeringPlaceOfSql`): whose source a batch answer names, as the keys
 * phase scoped the row.
 */
const ANCHOR_MEMBERSHIP = `(SELECT m.id FROM ${MEMBERSHIPS} m
                             WHERE m.experience_id = ${answeringPlaceOfSql('e.id')} AND ${kindRecordSql('m')}
                             ORDER BY m.id LIMIT 1)`;

/** A pair as the statement builds it, before its items' terms are read. */
type BarePair = Omit<MergePair, 'otherWikidataLabel' | 'otherWikidataDescription' | 'anchorWikidataLabel' | 'anchorWikidataDescription'
  | 'sharedItem'> & { sharedItem: Omit<NonNullable<MergePair['sharedItem']>, 'label' | 'description'> | null };

export async function queryMergeProposals(ids: number[]): Promise<QueryResult> {
  const result = await pool.query<{ merge_pairs: BarePair[] | null }>(`
    SELECT e.id, COALESCE(mk.external_id, wk.external_id) AS external_id, ${shownNameSql('e')} AS name,
           COALESCE(mk.kind_id, wk.kind_id) AS kind_id, COALESCE(kd.name, wkd.name) AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'merge-proposals' AS kind, NULL::jsonb AS proposed,
           ${ANCHOR_MEMBERSHIP} AS membership_id,
           ${PAIRS} AS merge_pairs
      FROM experiences e
      ${rowKindJoinSql('e', 'mk', 'kd')}
      ${wholeKindJoinSql('e', 'mk')}
     WHERE e.id = ANY($1::int[])
       AND EXISTS (SELECT 1 FROM experience_merge_proposals p JOIN experiences b ON b.id = ${pairOtherSql('p')}
                    WHERE ${pairOnCardSql('p', 'e.id')} AND ${mergeProposalOpenSql('p', 'e', 'b')})
     ORDER BY e.id
  `, [ids]);
  const pairs = result.rows.flatMap(row => row.merge_pairs ?? []);
  const terms = await termsOf([...new Set(pairs
    .flatMap(pair => [pair.otherWikidataItem, pair.anchorWikidataItem, pair.sharedItem?.item ?? null])
    .filter((item): item is string => item !== null))]);
  const of = (item: string | null) => (item === null ? undefined : terms.get(item));
  for (const pair of pairs as MergePair[]) {
    pair.otherWikidataLabel = of(pair.otherWikidataItem)?.label ?? null;
    pair.otherWikidataDescription = of(pair.otherWikidataItem)?.description ?? null;
    pair.anchorWikidataLabel = of(pair.anchorWikidataItem)?.label ?? null;
    pair.anchorWikidataDescription = of(pair.anchorWikidataItem)?.description ?? null;
    if (pair.sharedItem) {
      pair.sharedItem.label = of(pair.sharedItem.item)?.label ?? null;
      pair.sharedItem.description = of(pair.sharedItem.item)?.description ?? null;
    }
  }
  return result;
}
