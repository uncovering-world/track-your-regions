/**
 * The Wikidata items refused for a component of a World Heritage site, or
 * taken back from it (#1944, #3428, ADR-0301): what no run gives it by its
 * number. Rusovce mansion was refused for the vicus of Gerulata, so a World
 * Heritage number written on the mansion's item does not make it the vicus.
 *
 * - A refusal is a curator's or the catalogue's answer to a candidate
 *   (`experience_component_item_proposals`).
 * - An item a curator took back off a component is in the history alone
 *   (`component_item_taken_back`), since the candidate is open again or was
 *   never one. The same action with `refusal` set takes back the catalogue's
 *   refusal instead, and then the item is the component's to have again.
 *
 * Both are found by the component's place and the item, never by the
 * candidate's row: a candidate dropped and found again has a new row, and a
 * place is the same place in each site that lists it.
 *
 * A curator who says after the refusal that the component is the item
 * (`curatorSaidItSql`) has the last word: the item is refused no longer.
 */

import { MEMBERSHIPS, componentRecordSql, kindRecordSql } from './membership.js';

/**
 * Whether a curator said that the component of the record `rec` (an alias) is
 * the item `item`, after the moment `since` where one is given:
 *
 * - they settled that the item is the place's (`place_identifier_verdicts`);
 * - they confirmed the item for the component on the review card, a second yes
 *   after a take-back among them, or named it on the part's own card, which
 *   the history alone dates;
 * - they joined the component and the item's place, an undone separation
 *   among the ways. Two records of one place were brought together by the last
 *   merge that moved one of them and not the other, whichever of the two
 *   places kept its id: Thiepval Memorial, brought by Monuments & memorials,
 *   would keep its own and take the component in. The catalogue's own joining
 *   by an item (`equal_wikidata_item`) is no such word.
 */
export function curatorSaidItSql(rec: string, item: string, since?: string): string {
  const later = (moment: string) => (since === undefined ? '' : `AND ${moment} > ${since}`);
  const moved = (record: string) => `joined.moved -> 'memberships' @> to_jsonb(${record}.id)`;
  return `(EXISTS (SELECT 1 FROM place_identifier_verdicts said
                    WHERE said.experience_id = ${rec}.experience_id AND said.scheme = 'wikidata' AND said.value = ${item}
                      AND said.verdict = 'identifies' ${later('said.decided_at')})
        OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own JOIN experience_component_item_proposals yes ON yes.record_id = own.id
                    WHERE own.experience_id = ${rec}.experience_id AND ${componentRecordSql('own')} AND yes.wikidata_item = ${item}
                      AND yes.answer = 'accepted' AND NOT yes.answered_by_catalogue ${later('yes.answered_at')})
        OR EXISTS (SELECT 1 FROM experience_curation_log named
                    WHERE named.experience_id = ${rec}.experience_id AND named.action = 'identifier_settled'
                      AND named.details @> jsonb_build_object('scheme', 'wikidata', 'verdict', 'identifies', 'value', ${item})
                      AND named.details ? 'part' ${later('named.created_at')})
        OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} brought
                    CROSS JOIN LATERAL (SELECT joined.reason, joined.created_at FROM experience_merges joined
                                         WHERE joined.undone_at IS NULL AND (${moved('brought')}) <> (${moved(rec)})
                                           AND joined.created_at >= GREATEST(brought.created_at, ${rec}.created_at)
                                         ORDER BY joined.id DESC LIMIT 1) united
                    WHERE brought.experience_id = ${rec}.experience_id AND brought.external_id = ${item} AND ${kindRecordSql('brought')}
                      AND united.reason <> 'equal_wikidata_item' ${later('united.created_at')}))`;
}

/** The items said not to be the component `place` (an SQL expression), as rows of `item`. */
const saidNotToBe = (place: string) => `
  SELECT p.wikidata_item AS item
    FROM ${MEMBERSHIPS} asked JOIN experience_component_item_proposals p ON p.record_id = asked.id AND p.answer = 'refused'
   WHERE asked.experience_id = ${place} AND ${componentRecordSql('asked')} AND NOT ${curatorSaidItSql('asked', 'p.wikidata_item', 'p.answered_at')}
   UNION ALL
  SELECT taken.details ->> 'item'
    FROM ${MEMBERSHIPS} asked
    JOIN experience_curation_log taken ON taken.experience_id IN (asked.whole_id, asked.experience_id)
     AND taken.action = 'component_item_taken_back' AND taken.details @> jsonb_build_object('recordId', asked.id)
     AND NOT taken.details @> '{"refusal": true}'
   WHERE asked.experience_id = ${place} AND ${componentRecordSql('asked')}
     AND NOT ${curatorSaidItSql('asked', "(taken.details ->> 'item')", 'taken.created_at')}`;

/** The items refused for the component `place` or taken back from it, as an array. */
export const refusedItemsSql = (place: string): string => `ARRAY(${saidNotToBe(place)})`;

/** Whether `item` was refused for the component `place` or taken back from it. */
export const itemRefusedSql = (place: string, item: string): string =>
  `EXISTS (SELECT 1 FROM (${saidNotToBe(place)}) refused WHERE refused.item = ${item})`;
