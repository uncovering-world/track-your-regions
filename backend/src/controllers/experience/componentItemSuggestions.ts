/**
 * The writes to `experience_component_item_suggestions` — Jev's judgement of a
 * candidate Wikidata item for a World Heritage component (#1272, ADR-0087) —
 * under the lock of the place the component's record answers under (ADR-0077
 * decision 4, `recordAnswererSql`).
 *
 * The table's writers are a closed list the backend lint names
 * (`COMPONENT_ITEM_SUGGESTION_WRITE_RULES`): this module alone. A judgement is
 * recorded for the question's whole input (`askedSql`, `heldItemAsked`, or
 * `confirmingAsked` for the second one, for
 * the question about an item held by number: the question's version,
 * the site, the component's name, reference and coordinate, and the item's
 * label, coordinate, distance, name similarity and the rule that found it), so
 * it is that question's answer and no other: once any of them changes, or the
 * question is worded anew, the question is asked again and the old answer stays
 * as the call it was. One
 * row per question; the input tokens of the call the questions went in are
 * shared out over them, so the rows added up are what the calls cost.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { MEMBERSHIPS, recordAnswererSql } from '../../db/membership.js';
import { referenceCarriersSql } from '../../db/componentItemSites.js';

/**
 * What Jev can say of a candidate: the item is the component, another place, a part inside it,
 * a wider place that holds it, or the facts it was sent do not decide it (#1944).
 */
export type Judgement = CheckValue<'experience_component_item_suggestions', 'judgement'>;

/**
 * The version of the question `questionFor` builds (componentItemSuggestionController.ts).
 * A change of its words, its options or what it is told is a new question, so
 * it moves with them, and no answer to the old wording stands for the new one.
 */
export const COMPONENT_ITEM_QUESTION_VERSION = 6;

/**
 * Everything the question about the proposal row `p` is built from: what a
 * judgement is recorded for, and what the card and the usage count compare a
 * judgement with. That is the question's version, the site the component is a
 * part of, the component's name, reference and coordinate as its record states
 * them, and the item's label, coordinate, distance, name similarity, the
 * rule that found it, what it states of itself (`evidence`, #1944) and the other
 * items Wikidata gives the component's reference to (`referenceCarriersSql`). The site's name and countries go with the question as its
 * context and are not part of it. Built in SQL on every side, so no two differ
 * in how a number is spelled. A proposal whose record is gone has none.
 */
export function askedSql(p = 'p'): string {
  return `(SELECT jsonb_build_object(
                    'question', ${COMPONENT_ITEM_QUESTION_VERSION}, 'whole', ar.whole_id,
                    'component', apl.name, 'reference', ar.external_id,
                    'lat', round(ST_Y(apl.pin)::numeric, 5), 'lon', round(ST_X(apl.pin)::numeric, 5),
                    'label', ${p}.item_label, 'distanceM', ${p}.distance_m,
                    'similarity', ${p}.name_similarity, 'basis', ${p}.basis,
                    'itemLat', round(ST_Y(${p}.item_location)::numeric, 5),
                    'itemLon', round(ST_X(${p}.item_location)::numeric, 5), 'evidence', ${p}.evidence,
                    'carriers', ${referenceCarriersSql(p, 'ar')})
             FROM ${MEMBERSHIPS} ar JOIN experiences apl ON apl.id = ar.experience_id
            WHERE ar.id = ${p}.record_id)`;
}

/** What Jev answered for one candidate, by the component's record and the item. */
export interface ComponentItemSuggestion {
  recordId: number;
  item: string;
  /** Jev's judgement, or null for an answer the client refused. */
  judgement: Judgement | null;
  confidence: number;
  probabilities: Record<string, number>;
  /** This question's share of the ask's input tokens, over every call it took. */
  inputTokens: number;
  /**
   * The key of the question as it was built (`askedSql`, read with the candidate
   * before the call): recorded as it is, so a component renamed or moved while
   * Jev answered keeps no answer to its old question under its new key.
   */
  asked: unknown;
}

/**
 * Record the judgements of one ask, a row per question, each under the key
 * its question was built from (`asked`), under the lock: of a candidate, or of
 * the item the component holds by its number (`heldItemQuestion.ts`). One of a
 * component the locked place does not answer for — gone, or another place's —
 * and one that is neither any more write nothing. Answers how many rows were
 * written.
 */
export async function recordComponentItemSuggestions(
  client: PoolClient,
  lock: LockedExperience,
  model: string,
  suggestions: readonly ComponentItemSuggestion[],
): Promise<number> {
  if (suggestions.length === 0) return 0;
  const result = await client.query(
    `INSERT INTO experience_component_item_suggestions
            (record_id, wikidata_item, asked, judgement, confidence, probabilities, model, input_tokens)
     SELECT rec.id, s.item, s.asked::jsonb, s.judgement, s.confidence, s.probabilities::jsonb, $2, s.input_tokens
       FROM unnest($3::int[], $4::text[], $5::text[], $6::numeric[], $7::text[], $8::int[], $9::text[])
            AS s(record_id, item, judgement, confidence, probabilities, input_tokens, asked)
       JOIN ${MEMBERSHIPS} rec ON rec.id = s.record_id
      WHERE ${recordAnswererSql('rec')} = $1
        AND (rec.wikidata_items = ARRAY[s.item]
             OR EXISTS (SELECT 1 FROM experience_component_item_proposals p WHERE p.record_id = rec.id AND p.wikidata_item = s.item))`,
    [
      lock.id, model,
      suggestions.map(s => s.recordId), suggestions.map(s => s.item),
      suggestions.map(s => s.judgement), suggestions.map(s => s.confidence),
      suggestions.map(s => JSON.stringify(s.probabilities)), suggestions.map(s => s.inputTokens),
      suggestions.map(s => JSON.stringify(s.asked)),
    ],
  );
  return result.rowCount ?? 0;
}
