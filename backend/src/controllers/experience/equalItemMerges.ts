/**
 * Two places that each claim one Wikidata item are one place, and are joined
 * without a question (ADR-0046 decision 2, ADR-0086, ADR-0143).
 *
 * A run finds the place an item names before it creates one
 * (`lockIdentifiedPlace`, ADR-0143 decision 3), so no run makes a second place
 * for an item. What still makes two places claim one item is an item that
 * arrives on a place that exists: a World Heritage run or the component-items
 * card recording, on a serial site's component point, the item another kind's
 * place already is (#1269, #1272) — the Tower of Belem as a part of the
 * Jerónimos site after Towers brought the tower. Which places claim an item is
 * the registry's word (decision 2, #1892): `place_identifiers.claims_identity`
 * on both, `identifies` on neither — through a Wikidata source's own id, a
 * World Heritage site's one item on a place of one standing point (#1248) or
 * a standing point's item (#1250), never an item two parts carry, which names
 * their ensemble, nor one a curator said only refers to the place (#1896); the
 * catalogue check `identifiers-on-several-places` lists the same rows.
 *
 * The join leaves out every serial object (`place_is_whole()`, ADR-0203
 * decision 3, ADR-0218 decision 13), and a pair of two parts of one whole,
 * which the merge refuses: the rule is stated where the join reads it, so
 * neither a curator's word that a whole is an item nor a cast group's claim
 * of its work's item (ADR-0253) makes it join. It leaves out two places a
 * curator said are not one (`db/keptApart.ts`), and the merge asks that again
 * under its locks. Nor does a component claim an item refused for it
 * (`itemRefusedSql`), which it may hold until the next step takes it off: the
 * Danish Trelleborg is not joined with the place of the Swedish fort. Nor one
 * Jev last read as another place, sure of it, and nobody has settled
 * (`itemDoubtedSql`): it may still be asked about a second time (ADR-0305).
 *
 * Each such item is joined into one place, one place at a time. The place
 * some kind offers, with the lowest id, keeps its id and its address: the
 * Temple of Karnak folds into the Karnak Temple Complex of Places of worship,
 * which becomes the part of Ancient Thebes and keeps its name, its list row
 * and its address. Where no kind offers any of them — a component part is
 * shown through its whole and holds no kind of its own — the part keeps its
 * row and the arrival nobody has passed folds into it, the state the resolver
 * reaches when a run finds the part by its item: the Tower of Belem holding
 * its pending Towers membership; otherwise the lowest id stays. A pair the
 * merge refuses — both places in one kind — is reported and left apart, for
 * the check to list.
 */

import { pool } from '../../db/index.js';
import { curatorSaidItSql, itemRefusedSql } from '../../db/componentItemRefusal.js';
import { curatorKeepsApartSql } from '../../db/keptApart.js';
import { MEMBERSHIPS, componentRecordSql, placeHoldsKindSql, placeJoinsByItemSql, placeOfferedSql } from '../../db/membership.js';
import { MEASURED_REFUSAL_MODELS, SURE_READING } from './candidateReading.js';
import { MEASURED_HELD_QUESTION } from './heldItemQuestion.js';
import { mergePlaces } from './placeMerge.js';

/** What a join did: the places merged, and the ones left apart with the reason. */
export interface EqualItemJoins {
  merged: Array<{ qid: string; survivorId: number; foldedId: number; mergeId: number; name: string }>;
  refused: Array<{ qid: string; placeIds: number[]; name: string; error: string }>;
  /** Set where a read or a merge threw: what it left undone is no refusal, and the log has the cause. */
  failed?: true;
}

/**
 * Whether Jev's newest answer about `item`, held by the component `place` by
 * its number, is a sure *another place* that no refusal followed: the second
 * question was not asked (`heldItemStep.ts`), or the pass was cancelled after
 * it. Only an answer the step would go by counts, of a model and a question the
 * line was measured on. A curator's word on the item, a refusal taken back among them, ends the doubt.
 */
const itemDoubtedSql = (place: string, item: string) => `EXISTS (
  SELECT 1 FROM ${MEMBERSHIPS} part
   CROSS JOIN LATERAL (SELECT g.judgement, g.confidence, g.model, g.asked FROM experience_component_item_suggestions g
                        WHERE g.record_id = part.id AND g.wikidata_item = ${item} AND g.asked ?| ARRAY['heldQuestion', 'confirms']
                        ORDER BY g.asked_at DESC, g.id DESC LIMIT 1) last_read
   WHERE part.experience_id = ${place} AND ${componentRecordSql('part')}
     AND last_read.judgement = 'other' AND last_read.confidence >= ${SURE_READING}
     AND last_read.model IN (${MEASURED_REFUSAL_MODELS.map(model => `'${model}'`).join(', ')})
     AND (last_read.asked ? 'confirms' OR last_read.asked ->> 'heldQuestion' = '${MEASURED_HELD_QUESTION}')
     AND NOT ${curatorSaidItSql('part', item)}
     AND NOT EXISTS (SELECT 1 FROM experience_component_item_proposals back
                      WHERE back.record_id = part.id AND back.wikidata_item = ${item} AND back.taken_back_at IS NOT NULL))`;

/**
 * The Wikidata items two or more live places each claim as their own, one
 * row each: `qid`, its places in id order (`place_ids`), their names in that
 * order (`names`) and the place that keeps its id (`survivor_id`). Narrowed
 * to the items named by `onlyParam` — a placeholder bound to a `text[]`, or
 * `NULL` for every item. The rows are the registry's, the ones
 * `identifiers-on-several-places` lists, so the check and the join ask one
 * question.
 */
function sharedItemsSql(onlyParam: string): string {
  return `SELECT g.qid, g.place_ids, g.names, g.survivor_id
       FROM (
         SELECT held.qid,
                array_agg(held.place_id ORDER BY held.place_id) AS place_ids,
                array_agg(held.name ORDER BY held.place_id) AS names,
                -- The place that keeps its id: one some kind offers, whose address is
                -- known, with the lowest id; where none is, a serial site's component
                -- part — shown through its whole, of no kind — which a run would have
                -- found by its item (ADR-0143 decision 3); else the lowest id.
                COALESCE(min(held.place_id) FILTER (WHERE held.offered),
                         min(held.place_id) FILTER (WHERE NOT held.kinded),
                         min(held.place_id)) AS survivor_id
           FROM (
             SELECT pi.value AS qid, e.id AS place_id, e.name,
                    ${placeHoldsKindSql('e.id')} AS kinded,
                    ${placeOfferedSql('e')} AS offered
               FROM place_identifiers pi
               JOIN experiences e ON e.id = pi.experience_id
              WHERE pi.scheme = 'wikidata' AND pi.claims_identity AND NOT pi.identifies
                AND (${onlyParam}::text[] IS NULL OR pi.value = ANY(${onlyParam}::text[]))
                -- ADR-0203, ADR-0218 decision 13: a serial object is never merged.
                AND ${placeJoinsByItemSql('e')}
                -- An item refused for a component is not a reason to join it with the item's place (ADR-0301).
                AND NOT ${itemRefusedSql('e.id', 'pi.value')} AND NOT ${itemDoubtedSql('e.id', 'pi.value')}
           ) held
          GROUP BY held.qid
         HAVING count(*) > 1
       ) g
      -- Two parts of one whole stay two places (ADR-0203).
      WHERE NOT EXISTS (SELECT 1 FROM experience_parts pa
                          JOIN experience_parts pb ON pb.whole_id = pa.whole_id AND pb.part_id <> pa.part_id
                         WHERE pa.part_id = ANY(g.place_ids) AND pb.part_id = ANY(g.place_ids))
        -- Two places a curator keeps apart are not joined: their word stands until
        -- they say otherwise, and the registry goes on listing the item for them.
        AND NOT ${curatorKeepsApartSql('g.place_ids')}`;
}

/** The items `sharedItemsSql` finds, in item order. */
type SharedItem = { qid: string; place_ids: number[]; names: string[]; survivor_id: number };

async function sharedItems(only?: readonly string[]): Promise<SharedItem[]> {
  const result = await pool.query<SharedItem>(
    `${sharedItemsSql('$1')} ORDER BY g.qid`,
    [only ?? null],
  );
  return result.rows;
}

/**
 * Join every place that claims a Wikidata item with another into the one
 * that keeps its id (`sharedItemsSql`) — every such item, or the ones named.
 * The catalogue's own merge: it names no curator. Run after a real run of a
 * source (`syncController.ts`), once the run is over, since the join is a
 * curation write the sync layer sits below, and after the component-items
 * card's answer (`componentItemController.ts`), for the items it confirmed.
 * Never throws: a failure is logged and leaves the places apart for the
 * check to list and the next join to find.
 */
export async function joinPlacesClaimingOneItem(only?: readonly string[]): Promise<EqualItemJoins> {
  const report: EqualItemJoins = { merged: [], refused: [] };
  let items: SharedItem[];
  try {
    items = await sharedItems(only);
  } catch (error) {
    console.error('[merge] reading the items two places claim failed:', error);
    report.failed = true;
    return report;
  }
  for (const item of items) {
    const survivorId = item.survivor_id;
    const name = item.names[item.place_ids.indexOf(survivorId)];
    for (const foldedId of item.place_ids.filter(id => id !== survivorId)) {
      await mergeOnePair(report, { qid: item.qid, survivorId, foldedId, name });
    }
  }
  for (const refused of report.refused) {
    console.log('[merge] places %s (%s) left apart: %s', refused.placeIds.join(' and '), refused.qid, refused.error);
  }
  return report;
}

/**
 * The place an id stands for once `merged` is done. A join of several items may
 * fold a place into one that a later item folds in its turn, so the folds are
 * followed to the place that kept its id; each place folds at most once.
 */
export function placeAfterJoins(merged: ReadonlyArray<{ survivorId: number; foldedId: number }>): (id: number) => number {
  const keptAs = new Map(merged.map(join => [join.foldedId, join.survivorId]));
  return (id) => {
    let place = id;
    for (let next = keptAs.get(place); next !== undefined; next = keptAs.get(place)) place = next;
    return place;
  };
}

/** Merge one place into the one its item keeps, and write the outcome into the report. */
async function mergeOnePair(
  report: EqualItemJoins,
  { qid, survivorId, foldedId, name }: { qid: string; survivorId: number; foldedId: number; name: string },
): Promise<void> {
  let outcome: Awaited<ReturnType<typeof mergePlaces>>;
  try {
    outcome = await mergePlaces({
      survivorId, foldedId, mergedBy: null, reason: 'equal_wikidata_item', detail: { qid },
    });
  } catch (error) {
    // Each merge is its own transaction, so one that threw changed nothing,
    // and the ones before it are committed: the join goes on and the report
    // says which pair failed, rather than losing what it already did.
    console.error('[merge] places %d and %d sharing %s could not be merged:', survivorId, foldedId, qid, error);
    report.failed = true;
    outcome = { refusal: { status: 500, error: 'The merge failed and changed nothing' } };
  }
  if (outcome.refusal) {
    report.refused.push({ qid, placeIds: [survivorId, foldedId], name, error: outcome.refusal.error });
  } else {
    report.merged.push({ qid, survivorId, foldedId, mergeId: outcome.result!.mergeId, name });
  }
}
