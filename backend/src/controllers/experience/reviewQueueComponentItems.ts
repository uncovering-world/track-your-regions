/**
 * The review queue's card for a place some component of which has a candidate
 * Wikidata item (#1272): one card per place answering for such components
 * (`recordAnswererSql`: the serial site, or a part with a kind of its own), a
 * row per candidate, grouped by the component's record it is proposed for —
 * the item by its label and id, how far from the component's place it stands
 * and where, how alike the names are, whether they are the same name at the
 * same spot (`exact`), the rule that found it (`basis`), and its national
 * register code with whether the code's group disagrees with the site's
 * (#1340), a disagreeing candidate below the ones that agree, and the other
 * World Heritage sites Wikidata says the item is part of (#1944,
 * `candidateOtherSitesSql`).
 *
 * Which candidates are asked is `openProposalSql` (`reviewQueuePredicates.ts`),
 * the one rule the keys phase and the answer (`componentItemController.ts`)
 * read too. The card names the site's World Heritage membership, so an answer
 * from the batch is scoped by that membership's source as the keys phase
 * scoped the question.
 *
 * The card also carries every place the site is made of (#1342), each with its
 * own picture where it has one: whether a cave 11 m from a component is that
 * component or its neighbour is read from where the other components stand,
 * so the card draws them all on its map.
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, recordsAnsweredUnderSql, rowKindJoinSql, siteMembershipSql } from '../../db/membership.js';
import { pinNameSql, pinOfPartSql, pinReferenceSql, pinsShownSql } from '../../db/placePins.js';
import { candidateHoldsSql } from '../../db/placeWholes.js';
import { candidateOtherSitesSql, referenceCarriersSql } from '../../db/componentItemSites.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { componentItemsOpenSql, openProposalSql } from './reviewQueuePredicates.js';

/** Every open candidate of the components the place answers for, as a jsonb array, the components in the list's order. */
const CANDIDATES = `(SELECT jsonb_agg(jsonb_build_object(
           'recordId', rec.id,
           'placeId', pl.id,
           'pointName', pl.name,
           'pointRef', rec.external_id,
           'latitude', ST_Y(pl.pin),
           'longitude', ST_X(pl.pin),
           'item', p.wikidata_item,
           'label', p.item_label,
           'distanceM', p.distance_m,
           'similarity', p.name_similarity,
           'exact', p.exact,
           'takenBack', p.taken_back_at IS NOT NULL,
           'basis', p.basis,
           'itemLatitude', ST_Y(p.item_location),
           'itemLongitude', ST_X(p.item_location),
           'registerCode', p.register_code,
           'registerDisagrees', p.register_disagrees,
           'holds', ${candidateHoldsSql('p.wikidata_item', 'rec')},
           'otherSites', ${candidateOtherSitesSql('p.wikidata_item', 'rec')},
           'referenceCarriers', ${referenceCarriersSql('p', 'rec')},
           'proposedAt', p.proposed_at)
         ORDER BY rec.listing_ordinal NULLS LAST, rec.id, p.exact DESC, p.register_disagrees, p.distance_m, p.id)
       FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
       JOIN experiences pl ON pl.id = rec.experience_id
       JOIN experience_component_item_proposals p ON p.record_id = rec.id
      WHERE ${openProposalSql('p', 'rec', 'pl')})`;

/**
 * Every place the object is made of, the object's own pin and its leaves' a
 * curator in scope is shown (`pinsShownSql`), in the list's order: what its
 * map draws around the candidates, and around a component the list placed
 * only roughly (`reviewQueueApproximatePoints.ts`).
 */
export const SITE_POINTS = `(SELECT jsonb_agg(jsonb_build_object(
           'placeId', sp.id,
           'name', ${pinNameSql('sp', 'e')},
           'ref', ${pinReferenceSql('sp')},
           'latitude', ST_Y(sp.pin),
           'longitude', ST_X(sp.pin),
           -- A part's picture is its own row's (ADR-0156 decision 3); the
           -- object's own pin shows the object's picture on its card.
           'imageUrl', CASE WHEN ${pinOfPartSql('sp')} THEN NULLIF(sp.image_url, '') END,
           'imageCredit', CASE WHEN ${pinOfPartSql('sp')} THEN sp.metadata -> 'imageCredit' END)
         ORDER BY sp.id = e.id DESC,
                  (SELECT min(sp_rec.listing_ordinal) FROM ${MEMBERSHIPS} sp_rec
                    WHERE sp_rec.experience_id = sp.id AND sp_rec.whole_id = e.id) NULLS LAST, sp.id)
       FROM ${pinsShownSql('e.id', 'sp', 'pinned')})`;

/**
 * The World Heritage membership of the site a component with an open
 * candidate is in: whose source the answer is scoped by.
 */
const PLACING_MEMBERSHIP = `(SELECT m.id
       FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
       JOIN experiences pl ON pl.id = rec.experience_id
       JOIN experience_component_item_proposals p ON p.record_id = rec.id
       JOIN ${MEMBERSHIPS} m ON ${siteMembershipSql('m', 'rec')}
      WHERE ${openProposalSql('p', 'rec', 'pl')}
      ORDER BY m.id LIMIT 1)`;

export async function queryComponentItems(ids: number[]): Promise<QueryResult> {
  return pool.query(`
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'component-items' AS kind, NULL::jsonb AS proposed,
           ${PLACING_MEMBERSHIP} AS membership_id,
           ${CANDIDATES} AS component_items,
           ${SITE_POINTS} AS site_points
      FROM experiences e
      ${rowKindJoinSql('e', 'mk', 'kd')}
     WHERE e.id = ANY($1::int[])
       AND ${componentItemsOpenSql('e')}
     ORDER BY e.id
  `, [ids]);
}
