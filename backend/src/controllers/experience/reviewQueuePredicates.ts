/**
 * The review queue's per-kind open predicates, spelled once (#805, ADR-0051).
 *
 * `reviewQueueKeys.ts`'s union and the per-kind hydration statements in
 * `reviewQueueController.ts` / `reviewQueueContents.ts` ask the identical
 * question about a row — is this still open? — for two different purposes:
 * one orders and pages a key, the other draws a card. Before this module the
 * two sides spelled that question twice, which is exactly the cost ADR-0051
 * names for keeping both. Each function below is one kind's answer, composed
 * from the fragments the two files already shared, and its docblock carries
 * the reasoning the original inline comment gave for that kind's terms —
 * moved here rather than left behind at one call site or repeated at both.
 *
 * Every function takes the aliases its two callers already use and returns
 * bare SQL text with no leading `AND`: some callers open a `WHERE`, some
 * append to one already open, and a fragment that suited one read wrong in
 * the other (`db/readerPredicates.ts` sets the same rule).
 */

import { hasChangeFieldSql } from '../../db/changeFields.js';
import { roughRecordOpenSql } from '../../services/sync/pointHints.js';
import {
  MEMBERSHIPS, admissionAnsweredSql, admissionPinnedSql, membershipAdmittedSql, membershipCrowdedSql, membershipOfferedSql,
  placeHoldsKindSql, placeOfferedSql, kindRecordSql, partRecordSql, partRecordWithdrawnSql, recordsAnsweredUnderSql,
} from '../../db/membership.js';
import { claimedSql } from '../../db/claims.js';
import { ASKS_THE_END, answeredStandsSql, keptAsAWholeSql } from '../../services/sync/visit/visitSuggestions.js';
import { openViewFieldsSql } from '../../db/sourceViews.js';
import { CHANGESET_LANDED_SQL } from '../../services/sync/syncLogMarkers.js';
import {
  componentRecordAskedSql,
  placeOrPartOfferedSql,
} from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql, standsSql } from '../../db/readDays.js';
import {
  heldFieldExistsSql, heldPartExistsSql,
} from './waitingCounts.js';
import { answeringPlaceOfSql, itemHeldSql } from '../../db/placeWholes.js';
import { COPIED_COORDINATE_M } from '../../services/sync/componentItemMatching.js';

/**
 * `missing`: a row the source stopped listing and nobody has judged
 * (ADR-0026). A refused row is excluded even though it also carries
 * `missing_since` — the same row under two headings would ask two
 * contradictory questions, "did this disappear?" beside "was refusing it
 * right?", and only the second has a true answer. An unread row is excluded
 * too (ADR-0025 § 3.6): nobody has ever seen it, so there is no verdict to
 * give about whether it disappeared from in front of anyone. A row readers
 * see is one a membership offers — one both admitted and passed
 * (`placeOfferedSql`, #1275), the rule every reader-facing read
 * asks — so a place with one membership admitted but unread and another
 * passed but refused raises no card here: no reader ever saw it. A place that
 * is gone (`experiences.gone`) asks nothing either: whether its source still
 * lists it changes nothing a reader sees, so a curator's *lost* answers the
 * card through the place's standing alone (`standingController.ts`).
 */
export function missingOpenSql(e = 'e'): string {
  return `${e}.missing_since IS NOT NULL
    AND ${e}.source_membership = 'present'
    AND NOT ${e}.gone
    AND ${placeOfferedSql(e)}`;
}

/**
 * `missing` of one kind (#1264): a clean run of this membership's source
 * stopped listing the place while another source still lists it, and nobody
 * has answered. The place itself is not missing — its flag reads missing only
 * once every membership is (`derive_place_listing()`), and that case is the
 * place's own card above — so this asks whether the place is still of this
 * kind. Only an offered membership: a pending one withdraws instead (ADR-0025
 * § 3.6), and a refused one is already out of its kind.
 */
export function membershipMissingOpenSql(m = 'm', e = 'e'): string {
  return `${m}.missing_since IS NOT NULL
    AND ${m}.source_membership = 'present'
    AND ${e}.missing_since IS NULL
    AND ${membershipOfferedSql(m)}`;
}

/**
 * `refused`: a rule turned this membership down (ADR-0024) and nobody has
 * answered it. A card's answer pins `admission` in the membership's
 * `curated_fields` (#822); a batch's confirmation pins nothing and is read
 * off the curation log instead (ADR-0067). `admissionAnsweredSql` is either,
 * and `keptOut` is the mirror that shows the answered rows instead of hiding
 * them.
 *
 * Asked only while no other membership of the place is offered to readers
 * (#1838): Archaeology refusing Reims Cathedral, which Places of worship
 * offers, changes nothing a traveller finds, so the card is work whose answer
 * is always yes. Nothing is written for it: the refusal stays the rule's and
 * unanswered, a later run may still admit the place, and the card comes back
 * once the other kind stops offering it, when the refusal decides whether the
 * place stays at all. A record in a kind only: a part's record turned down by
 * a curator (ADR-0213) is the curator's answer about the part, not a rule's.
 */
export function refusedOpenSql(m = 'm'): string {
  return `${m}.admission = 'refused' AND ${kindRecordSql(m)} AND NOT ${admissionAnsweredSql(m)}
    AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} offered_elsewhere WHERE ${offeredElsewhereSql(m, 'offered_elsewhere')})`;
}

/**
 * Whether `other` is another membership of the place of `m` that readers find
 * the place in: admitted and passed (`membershipOfferedSql`), as the place's
 * kinds are read (`placeKindsSql`). A membership whose source stopped listing
 * the place still counts until a curator says otherwise, as readers still find
 * the place there. One rule for the refusal that asks nothing
 * (`refusedOpenSql`) and for the line a card says where readers still see the
 * place (`seenInSql`, `reviewQueueController.ts`).
 */
export function offeredElsewhereSql(m: string, other: string): string {
  return `${other}.experience_id = ${m}.experience_id AND ${other}.id <> ${m}.id AND ${membershipOfferedSql(other)}`;
}

/**
 * `arrival`: a membership from a gated source nobody has passed yet
 * (ADR-0025) — the queue's own version of "created", for a source that does
 * not get to publish on its own say. Excludes a row the source has since
 * stopped offering, which withdraws instead (§ 3.6): there is nobody it could
 * be shown to either way, and `missing` excludes the same row so it raises no
 * card under that heading either. Excludes an arrival crowded out of a crowded
 * city too (ADR-0172): passed, it would be shown to nobody, so it asks nothing
 * until a refusal or a loss nearby lifts it into the city's ten.
 * `arrivalWaitingSql` is the same set for the counts. A record in a kind
 * only: a part's record in its whole is pending while nobody has read the
 * part (ADR-0213), which is its site's question, never an arrival.
 */
export function arrivalOpenSql(e = 'e', m = 'm'): string {
  return `${m}.curation_state = 'pending' AND ${membershipAdmittedSql(m)} AND ${kindRecordSql(m)} AND ${e}.missing_since IS NULL
    AND NOT ${membershipCrowdedSql(m)}`;
}

/**
 * `held`: an already-visible row whose newest content proposal — on a field
 * of its own, or of one of its parts (ADR-0037) — was kept out by the gate
 * rather than applied. `missing_since IS NULL` for the same reason `arrival`
 * carries it: a row the source has stopped offering is `missing`'s question,
 * not this one, and showing both would ask two things about one row. The
 * join from the changeset row to the membership's own
 * `pending_change_sync_log_id` stays with each caller — a join is not a
 * predicate.
 */
export function heldOpenSql(e = 'e', m = 'm', ch = 'ch'): string {
  return `${membershipAdmittedSql(m)}
    AND ${e}.missing_since IS NULL
    AND (${heldFieldExistsSql(ch)} OR ${heldPartExistsSql(ch)})`;
}

/**
 * `withdrawn` (ADR-0026, #541): a serial site's part whose record says the list
 * withdrew its line and nobody has judged it (`partRecordWithdrawnSql`), of a
 * part still in the world. A verdict leaves `missing_since` standing, so the
 * record's `source_membership` is what says it was answered, and an unread
 * part's withdrawal asks nothing (ADR-0025 § 3.6). The part stays shown until a curator answers
 * (ADR-0216), and the answer is the record's (`partRecordStateController.ts`).
 * `rec` is the record and `part` its place.
 */
export function withdrawnPartRecordOpenSql(rec = 'rec', part = 'part'): string {
  return `(${partRecordSql(rec)} AND ${partRecordWithdrawnSql(rec)} AND ${placeStandsSql(part, TODAY)})`;
}

/**
 * `withdrawn`, the container half: the object's own lifecycle guards — a
 * refused or unread object has a card of its own, and the object's own
 * disappearance is `missing`'s question, answered before this one.
 */
export function withdrawnContainerOpenSql(e = 'e'): string {
  return `${placeOfferedSql(e)} AND ${e}.missing_since IS NULL`;
}

/**
 * `conflict`: the newest changeset row for an object, from a run that
 * actually landed, still proposing a field a curator has claimed. `e`/`ch`/`l`
 * are the `experiences`, `experience_sync_changes` and `experience_sync_logs`
 * aliases.
 *
 * The staleness clause reads the `last_seen_sync_log_id` of the membership
 * whose source ran the proposing run — another source's run seeing the place
 * says nothing about whether this source still disagrees (ADR-0084) — against
 * `CHANGESET_LANDED_SQL` rather than trusting a closed log: a run that finds
 * the source agreeing again writes no new changeset row at all (see
 * `worthRecording`), so the absence of one is not by itself evidence the
 * disagreement stands — only a *later, landed* run's silence is. A run that
 * throws after its item loop records its changes and only then marks itself
 * `failed`, which is what `CHANGESET_LANDED_SQL` tells apart from a batch
 * that never reached the table; without that distinction the inference would
 * silence a standing disagreement for a whole sync cycle.
 *
 * The per-field claim/decision test that follows this in each statement is
 * built from the bound `$keyMap`/`$family` placeholders, which differ per
 * statement, so it stays where it is on each side; `claimKeySql` below shares
 * the one piece both can, the `COALESCE` itself.
 */
export function conflictChangeOpenSql(e = 'e', ch = 'ch', l = 'l'): string {
  return `${l}.mode = 'live'
    AND ${hasChangeFieldSql(ch, 'cf.curated_conflict')}
    AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} seen
                      JOIN experience_sync_logs prev ON prev.id = seen.last_seen_sync_log_id
                     WHERE seen.experience_id = ${e}.id
                       AND seen.source_id = ${l}.source_id
                       AND ${ch}.sync_log_id < seen.last_seen_sync_log_id
                       AND ${CHANGESET_LANDED_SQL})`;
}

/**
 * A field's claim key: the column name a `curated_fields` claim uses, unless
 * the per-field map or the per-family fallback (`changeSet.ts`) name a
 * different one. `keyMapParam` and `familyParam` are the two lookup objects,
 * already bound as SQL parameters — the keys union binds them through its own
 * `bind()`, the controller by an explicit index — so this takes the two
 * placeholder strings rather than the values themselves.
 */
export function claimKeySql(field: string, keyMapParam: string, familyParam: string): string {
  return `COALESCE(${keyMapParam}::jsonb->>(${field}),`
    + ` ${familyParam}::jsonb->>split_part(${field}, '.', 1), ${field})`;
}

/**
 * Two data sources describe the place differently and a curator has not
 * answered as their views stand (#1246): some field two standing views under
 * different ids contradict (`openViewFieldsSql`). The pair test first, which an
 * index on the membership's place and one on the part answer, so the field
 * comparison runs only for a place two sources hold, or a part of a serial
 * site that holds a kind of its own (#2063), the site's view of the component
 * being the second. A place a merge folded holds no membership and is never
 * asked.
 */
export function sourcesOpenSql(e = 'e'): string {
  return `(EXISTS (SELECT 1 FROM ${MEMBERSHIPS} a JOIN ${MEMBERSHIPS} b
                     ON b.experience_id = a.experience_id AND a.external_id <> b.external_id
                    WHERE a.experience_id = ${e}.id AND ${kindRecordSql('a')} AND ${kindRecordSql('b')})
           OR (${placeHoldsKindSql(`${e}.id`)}
               AND EXISTS (SELECT 1 FROM experience_parts p WHERE p.part_id = ${e}.id AND p.reason = 'component')))
          AND cardinality(${openViewFieldsSql(e + '.id')}) > 0`;
}

/**
 * One candidate Wikidata item for a component (#1272) still asked about: no
 * curator has answered it, the component's record `rec` has no item yet and no
 * claim on one, the component is one a curator is asked about
 * (`componentRecordAskedSql`, `place` its place: a withdrawn, unread, refused
 * or lost component raises no question about its identity), and the item is
 * not already some component's (`itemHeldSql`), since a component is one item
 * and an item one component. The item a component held by its own number
 * (`own_number`, ADR-0301) was proposed by no search: it is a question for a
 * curator only once one took the catalogue's refusal of it back. `p` is the
 * `experience_component_item_proposals` alias.
 */
export function openProposalSql(p: string, rec: string, place: string): string {
  return `${p}.answer IS NULL
    AND (${p}.basis <> 'own_number' OR ${p}.taken_back_at IS NOT NULL)
    AND ${rec}.wikidata_items[1] IS NULL
    AND NOT ${claimedSql(rec, 'wikidata_items')}
    AND ${componentRecordAskedSql(rec, place)}
    AND NOT ${itemHeldSql(p + '.wikidata_item')}`;
}


export { roughRecordOpenSql };

/**
 * Whether something says where the roughly placed component of the record
 * `rec` may really stand: a hint the *Find component items* pass kept for it
 * (`experience_point_hints`), or a candidate item nobody has answered that is
 * not its place's coordinate copied. The card asks about a component with one;
 * a component with none is listed apart, since all a curator can do there is
 * keep the list's coordinate or place it by hand (#1903).
 */
export function recordHasHintSql(rec: string, place: string): string {
  return `(EXISTS (SELECT 1 FROM experience_point_hints hint WHERE hint.record_id = ${rec}.id)
    OR EXISTS (SELECT 1 ${candidateHintsSql('hp', rec, place)}))`;
}

/**
 * The candidate items that are hints of the component record `rec` of the
 * place `place`: open, with a coordinate, and not the place's coordinate copied
 * (`COPIED_COORDINATE_M`), as the `FROM` and `WHERE` of a query over the
 * proposals aliased `p`. The card lists them (`reviewQueueApproximatePoints.ts`)
 * and `recordHasHintSql` asks whether there is one, so a component on the
 * asking card always has a hint to show.
 */
export function candidateHintsSql(p: string, rec: string, place: string): string {
  return `FROM experience_component_item_proposals ${p}
   WHERE ${p}.record_id = ${rec}.id AND ${p}.item_location IS NOT NULL AND ${openProposalSql(p, rec, place)}
     AND ST_Distance(${p}.item_location::geography, ${place}.location::geography) >= ${COPIED_COORDINATE_M}`;
}

/**
 * A roughly placed component (#1853) asked about on the *Where is it?* card
 * when `hinted`, listed apart when not (#1903), by its record `rec` and its
 * place `place`.
 */
export function approximatePointAskedSql(hinted: boolean, rec: string, place: string): string {
  return `${roughRecordOpenSql(rec, place)} AND ${hinted ? '' : 'NOT '}${recordHasHintSql(rec, place)}`;
}

/**
 * `approximate-points`: a place answering for a component the list placed
 * only roughly and nobody has placed since (#1853, `recordAnswererSql`), with
 * something saying where it may stand; `approximate-unhinted`: one with such a
 * component nothing says anything about (#1903). Under the object's own
 * lifecycle guards, as `component-items` is.
 */
export function approximatePointsOpenSql(e = 'e', hinted = true): string {
  return `${placeOfferedSql(e)} AND ${e}.missing_since IS NULL
    AND EXISTS (SELECT 1 FROM ${recordsAnsweredUnderSql(`${e}.id`, 'arec')}
                  JOIN experiences apl ON apl.id = arec.experience_id
                 WHERE ${approximatePointAskedSql(hinted, 'arec', 'apl')})`;
}

/**
 * `component-items`: a place answering for a component some candidate item of
 * which nobody has answered (#1272, `openProposalSql`), under the object's own
 * lifecycle guards — a refused, unread or missing site has a card of its own,
 * and the identity of its parts waits on that.
 */
export function componentItemsOpenSql(e = 'e'): string {
  return `${placeOfferedSql(e)} AND ${e}.missing_since IS NULL
    AND EXISTS (SELECT 1 FROM ${recordsAnsweredUnderSql(`${e}.id`, 'crec')}
                  JOIN experiences cpl ON cpl.id = crec.experience_id
                  JOIN experience_component_item_proposals cp ON cp.record_id = crec.id
                 WHERE ${openProposalSql('cp', 'crec', 'cpl')})`;
}

/**
 * `merge-proposals`: a pair of near places with similar names nobody has
 * answered (#1249, ADR-0046 decision 2), on a proposal `p` whose places are
 * `a` (the lower id, which stays) and `b`. Open while unanswered and while
 * both places are still offered — a serial site's part through its site
 * (#1250) — and unmerged: a pair one side of which a run took away, or an
 * equal-item merge already made one, asks nothing. The keys phase, the
 * hydration (`reviewQueueMergeProposals.ts`) and the answer
 * (`mergeProposalController.ts`) read it alike.
 */
export function mergeProposalOpenSql(p = 'p', a = 'a', b = 'b'): string {
  return `${p}.answer IS NULL
    AND ${a}.merged_into_id IS NULL AND ${b}.merged_into_id IS NULL
    AND ${placeOrPartOfferedSql(a)} AND ${placeOrPartOfferedSql(b)}`;
}

/**
 * An open pair `p` of near places (`mergeProposalOpenSql`) that joins a group
 * (#2829): found by names alike, by words or by one outline. A pair one item
 * proposes (`shared_item`, #2126) asks another question, what a kind's place
 * is to a place made of parts, and is asked on its own.
 */
export function nearPairOpenSql(p = 'p', a = 'a', b = 'b'): string {
  return `${p}.found_by <> 'shared_item' AND ${mergeProposalOpenSql(p, a, b)}`;
}

/**
 * The group of near places the place `place` (an id expression) is in
 * (#2829), as a subquery of `place_id`: the place itself, and every place an
 * open near pair reaches from it, through any number of pairs. Dzordzor's
 * chapel, 13954, has a pair with each of its site's two list lines, 37652 and
 * 37653, and none of the three is the one the others go into: one card asks
 * about the three together. Found through the indexes on `place_a` and
 * `place_b`, one step at a time.
 */
export function mergeGroupSql(place: string): string {
  return `(WITH RECURSIVE near_group(place_id) AS (
             SELECT (${place})::int
             UNION
             SELECT CASE WHEN gp.place_a = near_group.place_id THEN gp.place_b ELSE gp.place_a END
               FROM near_group
               JOIN experience_merge_proposals gp ON near_group.place_id IN (gp.place_a, gp.place_b)
               JOIN experiences ga ON ga.id = gp.place_a
               JOIN experiences gb ON gb.id = gp.place_b
              WHERE ${nearPairOpenSql('gp', 'ga', 'gb')})
           SELECT place_id FROM near_group)`;
}

/**
 * Every place of an open near pair with the place its group's card is on, the
 * group's lowest id (#2829), as a derived table of (`place_id`, `card_id`):
 * the keys phase's one read of every group at once, where `mergeGroupSql`
 * reads one place's.
 */
export function mergeGroupCardsSql(): string {
  return `(WITH RECURSIVE open_near AS (
             SELECT gp.place_a, gp.place_b FROM experience_merge_proposals gp
               JOIN experiences ga ON ga.id = gp.place_a
               JOIN experiences gb ON gb.id = gp.place_b
              WHERE ${nearPairOpenSql('gp', 'ga', 'gb')}
           ), near_edge(from_id, to_id) AS (
             SELECT place_a, place_b FROM open_near UNION ALL SELECT place_b, place_a FROM open_near
           ), near_reach(start_id, place_id) AS (
             SELECT from_id, from_id FROM near_edge
             UNION
             SELECT near_reach.start_id, near_edge.to_id
               FROM near_reach JOIN near_edge ON near_edge.from_id = near_reach.place_id
           )
           SELECT start_id AS place_id, min(place_id) AS card_id FROM near_reach GROUP BY start_id)`;
}

/**
 * The anchor of a pair `p` (#2126): the lower id, `place_a`; and for a pair
 * one item proposes (`shared_item`, ADR-0218 decision 14), the kind's place,
 * the one of the two that is no whole, since the question is what that place
 * is to the serial object: Places of worship's Khajuraho Group of Monuments,
 * 13685, beside the World Heritage site, 170. Such a pair is asked on its
 * anchor's card, and a near pair on its group's (`pairCardSql`, #2829). An
 * answer's history row is written on the anchor; the answer reads it alike,
 * and `pairOtherSql` the other place. The take-back reads either place of a
 * shared-item pair, since a pin of the serial object moves its anchor.
 */
export function pairAnchorSql(p = 'p'): string {
  return `CASE WHEN ${p}.found_by = 'shared_item' AND place_is_whole(${p}.place_a)
               THEN ${p}.place_b ELSE ${p}.place_a END`;
}

/**
 * The place whose card asks the pair `p` (#2829): a near pair's group's
 * lowest id, read off `cards` (a `mergeGroupCardsSql` row joined on the pair's
 * `place_a`), and a pair one item proposes on its anchor (`pairAnchorSql`).
 */
export function pairCardSql(p: string, cards: string): string {
  return `CASE WHEN ${p}.found_by = 'shared_item' THEN ${pairAnchorSql(p)} ELSE ${cards}.card_id END`;
}

/**
 * The pair is asked with the place `placeId` (#2829): a near pair of the group
 * the place is in (`mergeGroupSql`), whichever of the group's places it joins,
 * and a pair one item proposes where the place is its anchor. The answer, its
 * scope and a batch read it alike. `placeId` is a parameter or one row's id,
 * so the group is read once.
 */
export function pairOnCardSql(p: string, placeId: string): string {
  return `CASE WHEN ${p}.found_by = 'shared_item'
               THEN ${placeId} IN (${p}.place_a, ${p}.place_b) AND ${pairAnchorSql(p)} = ${placeId}
               ELSE ${p}.place_a IN ${mergeGroupSql(placeId)} END`;
}

/** The pair's other place, beside its anchor (`pairAnchorSql`). */
export function pairOtherSql(p = 'p'): string {
  return `(${p}.place_a + ${p}.place_b - ${pairAnchorSql(p)})`;
}

/**
 * The memberships whose sources a pair `p` is in scope by, over the membership
 * alias `m`: every kind of either place, and of the site a serial site's
 * part with no kind of its own is answered for under (`answeringPlaceOfSql`,
 * #1250), as a write on its point is. The keys phase, the card's scope and the
 * answer (`mergeProposalController.ts`) read it alike.
 */
export function pairMembershipSql(p = 'p', m = 'm'): string {
  const a = answeringPlaceOfSql(p + '.place_a');
  const b = answeringPlaceOfSql(p + '.place_b');
  return `${m}.experience_id IN (${a}, ${b}) AND ${kindRecordSql(m)}`;
}

/**
 * `pin-question`: a curator's admission pin a run no longer agrees with
 * (#1367, `questionPins`), on a membership `m`. The row's admission is the
 * curator's answer and stays so until someone answers the question; a pin
 * handed back takes its question with it, which the schema holds
 * (`source_records_question_check`).
 */
export function pinQuestionOpenSql(m = 'm'): string {
  return `${admissionPinnedSql(m)} AND ${m}.admission_questioned_at IS NOT NULL`;
}

/**
 * `visit-question`: a run's question about an offered place with nothing to
 * see (#1770, `askVisitQuestions`), on a question `q` about the membership
 * `m` of the place `e`. Open while nobody has answered it and while the kind
 * still offers the place as the run asked it: a place since refused, pinned by
 * a curator, delisted or gone from every source asks nothing, since its
 * admission was answered another way, and neither does one that no longer
 * stands in its kind (#3085): its end is the answer, by a curator's *gone* to
 * the question or another way. A gone question is closed too once a
 * curator said the place still stands on another kind's question of the same
 * reading (`answeredStandsSql`): a kind whose run asked before that answer
 * would otherwise ask it again. A place kept as a whole asks nothing either
 * (`keptAsAWholeSql`, #3308): once it holds a part or a curator confirmed it a
 * group, what a visitor finds is asked of its parts, and a question raised on
 * it before, Seven Sisters' "not one place" among them, is answered by that.
 * The keys phase, the hydration (`reviewQueueVisitQuestions.ts`) and the
 * answer (`visitQuestionController.ts`) read it alike.
 */
export function visitQuestionOpenSql(q = 'q', m = 'm', e = 'e'): string {
  return `${q}.answer IS NULL AND ${q}.membership_id = ${m}.id
    AND ${membershipOfferedSql(m)} AND NOT ${admissionPinnedSql(m)} AND ${standsSql(m, TODAY)}
    AND ${e}.missing_since IS NULL
    AND NOT (${q}.reading = '${ASKS_THE_END}' AND ${answeredStandsSql(e)})
    AND NOT ${keptAsAWholeSql(e)}`;
}
