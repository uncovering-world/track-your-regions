/**
 * One reading of a candidate item, on both cards that ask about it (#2188,
 * ADR-0087 decision 4).
 *
 * A candidate Wikidata item the component-item finder proposes for a component
 * is a question on the component-items card (is the item this component?) and,
 * while the list places the component only roughly, a `candidate` hint on its
 * *Where is it?* card (is the hint where it stands?). Both ask Jev of the same
 * pair, the component's record and the item, so the pair has one reading, read
 * the same way by both cards: the component-items card's reading, current while
 * the candidate stands as `askedSql` states it, which owns the pair; where there
 * is none, the *Where is it?* card's reading of the candidate as a hint,
 * current while the hint stands as `hintAskedSql` states it. A card that finds
 * neither asks its own question and stores the answer in its own table
 * (`componentItemSuggestions.ts`, `pointHintSuggestions.ts`), and the other
 * card reads that answer and does not ask again, save the component-items card
 * once its own earlier answer no longer stands (`candidateUnreadSql`). Each owner prefers the
 * component-items reading because its question holds more of the evidence: the
 * rule that found the item, the name similarity and how a component is named.
 *
 * A reading is `{ judgement, confidence }` as jsonb, a refused answer with a
 * null judgement: asked, so not asked again, and nothing shown.
 */

import { askedSql } from './componentItemSuggestions.js';
import { hintAskedSql } from './pointHintSuggestions.js';
import { CANDIDATE_HINTS } from './reviewQueueApproximatePoints.js';

/**
 * The confidence from which Jev's word is the catalogue's answer: its *same*, or
 * its *another place* standing apart, of a component candidate (ADR-0264,
 * ADR-0271), and its *two places* of a near pair (`sureNearPairs.ts`, ADR-0291).
 */
export const SURE_READING = 0.9;

/**
 * The models the refusal was measured on (ADR-0271): jev-1.16.0, whose every
 * reading of another place was read by hand on #3139. jev-1.14.0's were not.
 */
export const MEASURED_REFUSAL_MODELS: readonly string[] = ['jev-1.16.0'];

/**
 * The component-items card's reading of the proposal `p` as it stands; with
 * `withModel`, also the model that gave it, which the catalogue's rule on a
 * sure reading checks (`sureReadings.ts`).
 */
export function itemReadingSql(p: string, withModel = false): string {
  return `(SELECT jsonb_build_object('judgement', g.judgement, 'confidence', g.confidence${withModel ? ", 'model', g.model" : ''})
             FROM experience_component_item_suggestions g
            WHERE g.record_id = ${p}.record_id AND g.wikidata_item = ${p}.wikidata_item AND g.asked = ${askedSql(p)}
            ORDER BY g.asked_at DESC, g.id DESC LIMIT 1)`;
}

/** The *Where is it?* card's reading of the hint `h` of the record `rec` as it stands. */
function hintReadingSql(rec: string, h: string): string {
  return `(SELECT jsonb_build_object('judgement', g.judgement, 'confidence', g.confidence)
             FROM experience_point_hint_suggestions g
            WHERE g.record_id = ${rec}.id AND g.source = ${h}.source AND g.ref = ${h}.ref AND g.asked = ${hintAskedSql(rec, h)}
            ORDER BY g.asked_at DESC, g.id DESC LIMIT 1)`;
}

/**
 * The reading the component-items card shows for the open proposal `p` of the
 * component record `rec` of the place `pl` (the aliases `CANDIDATE_HINTS`
 * reads): its own, or the *Where is it?* card's of the candidate as a hint.
 */
export function candidateReadingSql(p: string): string {
  return `COALESCE(${itemReadingSql(p)},
    (SELECT ${hintReadingSql('rec', 'ch')} FROM (${CANDIDATE_HINTS}) ch WHERE ch.ref = ${p}.wikidata_item))`;
}

/**
 * Whether the open proposal `p` is a question to ask Jev, on the card and in
 * the search pass: it has no reading as it stands, or the reading that stands
 * is the *Where is it?* card's while the component-items card has answered the
 * pair before, under an older key of its question (#3213). The card's own
 * question holds more of the evidence and owns the pair, so a change of its key
 * asks it again; a candidate only the hint card has read keeps that answer.
 */
export function candidateUnreadSql(p: string): string {
  return `(${candidateReadingSql(p)} IS NULL
    OR (${itemReadingSql(p)} IS NULL
        AND EXISTS (SELECT 1 FROM experience_component_item_suggestions g
                     WHERE g.record_id = ${p}.record_id AND g.wikidata_item = ${p}.wikidata_item)))`;
}

/**
 * The reading the *Where is it?* card shows for the hint `h` of the component
 * record `rec`: for a `candidate`, the component-items card's of the pair where
 * it says the item is the component or another place, and the hint's own
 * otherwise. Its other answers (a part inside the component, a wider place
 * holding it, facts that do not decide it, #1944) answer what the item is, not
 * where the component stands, so the *Where is it?* card asks its own question.
 */
export function hintReadingShownSql(rec: string, h: string): string {
  return `COALESCE(
    (SELECT reading FROM (SELECT ${itemReadingSql('cp')} AS reading FROM experience_component_item_proposals cp
      WHERE ${h}.source = 'candidate' AND cp.record_id = ${rec}.id AND cp.wikidata_item = ${h}.ref) item
      WHERE reading->>'judgement' IS NULL OR reading->>'judgement' IN ('same', 'other')),
    ${hintReadingSql(rec, h)})`;
}
