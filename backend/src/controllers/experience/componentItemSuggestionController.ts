/**
 * Jev's judgement of the candidate Wikidata items proposed for a serial site's
 * components (#1272, ADR-0087).
 * POST /api/experiences/:id/component-item-suggestions
 *
 * For each open candidate of the components the place answers for, the stored judgement where one was made
 * for the candidate as it stands — or, where none was, the *Where is it?*
 * card's of the candidate as a hint, since the two cards read one pair alike
 * (`candidateReadingSql`, #2188) — or a new one: the candidates not yet judged
 * go to Jev together, in as many calls as its context needs (`callsFor`), a
 * `choice` question per candidate — the item is this component, a part inside
 * it, a wider place holding it or another place, or the facts do not decide
 * it — and each answer is stored with its confidence
 * and the candidate it was about (`componentItemSuggestions.ts`). A deployment
 * without Jev answers that it has none. The judgement is shown beside the
 * candidate and never applied: a curator decides. A POST because a call may be
 * made, and paid for.
 *
 * What Jev is sent is the catalogue's: the site's name and countries, the
 * component's name, reference and coordinate, the candidate's item, label and
 * coordinate, the distance, the name similarity, the rule that found it and
 * what the item states of itself on Wikidata, as the finder kept it.
 * Nothing about the curator or any traveller.
 */

import type { z } from 'zod/v4';
import type { ComponentItemSuggestions } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { askJevChoices, jevConfigured, type JevChoiceAsked } from '../../services/jev/jevClient.js';
import type { idParamSchema } from '../../types/index.js';
import { componentItemsScope } from './componentItemController.js';
import { candidateReadingSql } from './candidateReading.js';
import { askedSql, recordComponentItemSuggestions, type ComponentItemSuggestion, type Judgement } from './componentItemSuggestions.js';
import { openProposalSql } from './reviewQueuePredicates.js';
import { recordsAnsweredUnderSql } from '../../db/membership.js';
import { placeCountryNamesSql } from '../../db/placeRegionNames.js';
import type { ItemEvidence, ReferenceCarrier } from '../../services/sync/componentItemEvidence.js';
import { listRef } from '../../services/sync/unescoWikidata.js';

interface CandidateRow {
  recordId: number;
  pointName: string | null;
  pointRef: string | null;
  lat: number | null;
  lon: number | null;
  item: string;
  label: string;
  distanceM: number;
  similarity: number;
  basis: 'part_of' | 'near' | 'numbered' | 'toponym';
  itemLat: number | null;
  itemLon: number | null;
  /** What the item states of itself, as the finder kept it; null on a proposal no pass has read it for. */
  evidence: ItemEvidence | null;
  /** The other items Wikidata gives the component's reference to (#1944); none where no other carries it. */
  carriers: ReferenceCarrier[];
  stored: { judgement: Judgement | null; confidence: number } | null;
  /** The question's key as the candidate stands when its question is built (`askedSql`). */
  asked: unknown;
}

/**
 * The five things Jev can say of a candidate, as the options it reads (#1944). A part and a
 * wider place are answers of their own, since each asks a curator something else than another
 * place does; and the facts not deciding it is one too, so that a thin or contradictory question
 * is never forced into a yes or a no.
 */
const CRITERIA: Record<Judgement, string> = {
  same: 'The item is this component: the same fort, fortress, tower, church, estate or stretch, whatever language or '
    + 'word order its name uses, the one place a traveller would stand at for this component',
  part_of: 'The item is a part inside this component: one of its gates, towers, buildings or rooms, a find spot '
    + 'inside it, or one section of the stretch the component is',
  contains: 'The item is a wider place that holds this component: the fort where the component is one of its gates, '
    + 'the town or Roman city it stands in, a protected area around it, or the World Heritage site as a whole',
  other: 'The item is another place: a neighbouring monument, the town, river or parish it is named after without '
    + 'holding it, a church or museum near it, or a record of finds rather than a place',
  unsure: 'The facts given do not decide it: they are too thin, or they contradict each other',
};

/**
 * What a component's name says, for Jev: the source lists a component as the
 * modern place, a dash and what the component is, often in the country's
 * language — the words a fort, a fortress, a tower, a settlement or a small
 * fort go by along the Roman frontier are the ones a candidate's label uses.
 */
const NAMING = 'A component is listed as the modern place, a dash, and what it is, in the country\'s language '
  + '(Kastell: fort; Legionslager: legionary fortress; Wachtturm: watchtower; Vicus: civilian settlement; Burgus: '
  + 'small fort; Kleinkastell: fortlet), so an item naming the same thing at the same place in another order or '
  + 'language is this component.';

const BASIS_WORDS: Record<CandidateRow['basis'], string> = {
  part_of: 'because the item says it is part of this World Heritage site, which is strong evidence; such an item\'s '
    + 'coordinate often stands a kilometre or two from the component\'s point, one placed on the modern village and '
    + 'the other on the monument, so the distance alone decides little',
  near: 'because the item lies near the point and is of the kind the site\'s other components are',
  numbered: 'because the item carries this component\'s World Heritage number under another inscription of the site; '
    + 'an extension can renumber the parts, so the number alone does not make it this component, and the name and place '
    + 'decide',
  toponym: 'because the item lies near the point, is of the kind the site\'s other components are, and its name holds a '
    + 'place name from the component\'s own; the rest of its name is often the generic word for what it is ("Castrul '
    + 'roman de la"), and the place name is what ties it to this component or to a neighbour of it',
};

const at = (lat: number | null, lon: number | null): string => (lat == null || lon == null ? 'no coordinate' : `${lat}, ${lon}`);

const quoted = (values: readonly string[]) => values.map(value => `"${value}"`).join(', ');
const namedIn = ([language, label]: readonly [string, string]) => `"${label}" (${language})`;

/**
 * What the item states of itself, for Jev (#1944): a description and its classes tell a
 * watchtower from the fort it watched, and what it says it is part of tells a gate from
 * its fort or a part from the whole site. Nothing where the item states nothing.
 */
export function evidenceWords(evidence: ItemEvidence | null): string {
  if (!evidence) return '';
  const said = [
    evidence.description ? `it is described as "${evidence.description}"` : null,
    evidence.names.length ? `it is also named ${evidence.names.map(namedIn).join(', ')}` : null,
    evidence.kinds.length ? `it is an instance of ${quoted(evidence.kinds)}` : null,
    evidence.partOf.length ? `it says it is part of ${quoted(evidence.partOf)}` : null,
    evidence.designations.length ? `its heritage designations are ${quoted(evidence.designations)}` : null,
    evidence.locatedIn.length ? `it is in ${quoted(evidence.locatedIn)}` : null,
    evidence.references.length ? `it carries the World Heritage references ${evidence.references.join(', ')}` : null,
  ].filter((words): words is string => words !== null);
  return said.length ? `What Wikidata states of the item: ${said.join('; ')}. ` : '';
}

/**
 * The other items Wikidata gives the component's reference to, for Jev (#1944): the card
 * warns the curator of them. Where the candidate carries the reference too, the number
 * alone does not tell them apart (Mérida's 664-005, offered a register entry while the
 * amphitheatre's own item carries the same number). Where it does not, the number sits on
 * another item and not on this one, which speaks against the candidate. Both come from the
 * finder's pass (`carriesReference`, `carriersFor`), read from every reference statement it
 * found the carriers from, and are said only while the reference they were read for is the
 * component's own, compared as the finder keys it (`listRef`, lower case): a component the
 * list renumbered since, or evidence kept before the pass recorded them, is told nothing of
 * them. A carrier with no label is named by its id, as on the card.
 */
export function carrierWords(
  reference: string | null, carriers: readonly ReferenceCarrier[], evidence: ItemEvidence | null,
): string {
  const key = reference ? listRef(reference).toLowerCase() : null;
  if (!carriers.length || key === null || evidence?.carriersFor !== key) return '';
  const named = carriers.map(c => (c.label === c.item ? c.item : `"${c.label}" (${c.item})`)).join(', ');
  return evidence.carriesReference
    ? `Wikidata also gives this component's reference ${reference} to ${named}, so the reference alone does not `
      + 'make the item this component. '
    : `Wikidata gives this component's reference ${reference} to ${named}, and not to this item. `;
}

/**
 * The question for one candidate: the component and the item as data, and what to decide.
 * Its inputs are what an answer is kept for (`askedSql`); a change of its words or of
 * what it is told moves `COMPONENT_ITEM_QUESTION_VERSION`.
 */
export function questionFor(candidate: CandidateRow): JevChoiceAsked {
  const distance = candidate.distanceM < 0 ? 'states no coordinate' : `stands ${candidate.distanceM} m from the point`;
  return {
    instructions: `The component "${candidate.pointName ?? 'unnamed'}" (reference ${candidate.pointRef ?? 'none'}) of this `
      + `World Heritage site is at ${at(candidate.lat, candidate.lon)}. The Wikidata item "${candidate.label}" `
      + `(${candidate.item}) was found ${BASIS_WORDS[candidate.basis]}; it ${distance} (its coordinate: `
      + `${at(candidate.itemLat, candidate.itemLon)}) and its name is ${Math.round(candidate.similarity * 100)} % like the `
      + `component's. ${evidenceWords(candidate.evidence)}${carrierWords(candidate.pointRef, candidate.carriers, candidate.evidence)}${NAMING} Is the item this component itself, a part inside it, a wider `
      + 'place that holds it, or another place; or do these facts not decide it?',
    criteria: CRITERIA,
  };
}

async function openCandidates(
  experienceId: number,
): Promise<{ name: string; countries: string[]; candidates: CandidateRow[] } | null> {
  const result = await pool.query<{ name: string; countries: string[] | null; candidates: CandidateRow[] | null }>(
    `SELECT e.name, ${placeCountryNamesSql('e.id')} AS countries,
            (SELECT jsonb_agg(jsonb_build_object(
                      'recordId', rec.id, 'pointName', pl.name, 'pointRef', rec.external_id,
                      'lat', round(ST_Y(pl.pin)::numeric, 5), 'lon', round(ST_X(pl.pin)::numeric, 5),
                      'item', p.wikidata_item, 'label', p.item_label, 'distanceM', p.distance_m,
                      'similarity', p.name_similarity, 'basis', p.basis,
                      'itemLat', round(ST_Y(p.item_location)::numeric, 5), 'itemLon', round(ST_X(p.item_location)::numeric, 5),
                      'evidence', p.evidence, 'carriers', COALESCE(p.reference_carriers, '[]'::jsonb),
                      'stored', ${candidateReadingSql('p')}, 'asked', ${askedSql('p')}) ORDER BY p.id)
               FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
               JOIN experiences pl ON pl.id = rec.experience_id
               JOIN experience_component_item_proposals p ON p.record_id = rec.id
              WHERE ${openProposalSql('p', 'rec', 'pl')}) AS candidates
       FROM experiences e WHERE e.id = $1`,
    [experienceId],
  );
  const row = result.rows[0];
  return row ? { name: row.name, countries: row.countries ?? [], candidates: row.candidates ?? [] } : null;
}

/** Record one ask's judgements under the place's lock. */
async function store(experienceId: number, model: string, suggestions: readonly ComponentItemSuggestion[]): Promise<void> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (locked) await recordComponentItemSuggestions(client, locked.lock, model, suggestions);
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

type Suggestion = ComponentItemSuggestions['suggestions'][number];

/** A stored judgement as the card shows it; none for an answer the client refused. */
function shown(candidate: CandidateRow, judgement: Judgement | null, confidence: number): Suggestion | null {
  return judgement === null
    ? null
    : { recordId: candidate.recordId, item: candidate.item, judgement, confidence: Number(confidence) };
}

/** A candidate's question's name in the ask: its record and its item. */
const questionKey = (candidate: CandidateRow) => `r${candidate.recordId}_${candidate.item}`;

/**
 * What the ask's calls cost in input tokens, shared out over its questions,
 * whole tokens each, the remainder on the first: the rows added up are what
 * the calls cost.
 */
function sharedOut(inputTokens: number, count: number): number[] {
  const each = Math.floor(inputTokens / count);
  return Array.from({ length: count }, (_, i) => each + (i === 0 ? inputTokens - each * count : 0));
}

/**
 * Ask Jev about the candidates not yet judged as they stand (`askJevChoices`), and
 * record every answer: a refused one with no judgement, so the same candidate
 * is not paid for again. Answers what the card may show. A call that fails
 * leaves those candidates without a judgement; the next opening asks again.
 */
async function judge(
  experienceId: number, place: { name: string; countries: string[] }, candidates: readonly CandidateRow[],
): Promise<Suggestion[]> {
  if (candidates.length === 0) return [];
  try {
    const questions = Object.fromEntries(candidates.map(c => [questionKey(c), questionFor(c)]));
    const { answers, model, inputTokens } = await askJevChoices(
      { site: place.name, countries: place.countries, kind: 'World Heritage Site' }, questions,
    );
    const shares = sharedOut(inputTokens, candidates.length);
    const judged = candidates.map((c, i): ComponentItemSuggestion => {
      const answer = answers[questionKey(c)];
      return !answer || 'refused' in answer
        ? { recordId: c.recordId, item: c.item, judgement: null, confidence: 0, probabilities: {}, inputTokens: shares[i], asked: c.asked }
        : {
          recordId: c.recordId, item: c.item, judgement: answer.choice as Judgement, confidence: answer.confidence,
          probabilities: answer.probabilities, inputTokens: shares[i], asked: c.asked,
        };
    });
    await store(experienceId, model, judged);
    return judged
      .map((s, i) => shown(candidates[i], s.judgement, s.confidence))
      .filter((s): s is Suggestion => s !== null);
  } catch (error) {
    // No judgement for these candidates: the card shows them without one,
    // exactly as on a deployment without Jev.
    console.error('[jev] no judgement for the candidates of experience %d:', experienceId, error);
    return [];
  }
}

export async function suggestComponentItems(
  { params: { id }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<ComponentItemSuggestions> {
  const { permitted, found } = await componentItemsScope(caller.id, caller.role, id);
  if (!found) throw notFound('Experience not found');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  if (!jevConfigured()) return { configured: false, suggestions: [] };
  const place = await openCandidates(id);
  if (!place) throw notFound('Experience not found');
  // Judged already for the candidate as it stands: Jev's word, or none where
  // its answer was refused — either way not asked, nor paid for, again.
  const kept = place.candidates
    .filter(c => c.stored)
    .map(c => shown(c, c.stored!.judgement, c.stored!.confidence))
    .filter((s): s is Suggestion => s !== null);
  const fresh = await judge(id, place, place.candidates.filter(c => !c.stored));
  return { configured: true, suggestions: [...kept, ...fresh] };
}
