/**
 * Jev's judgement of the candidate Wikidata items proposed for a serial site's
 * components (#1272, ADR-0087).
 * POST /api/experiences/:id/component-item-suggestions
 *
 * For each open candidate of the components the place answers for, the stored judgement where one was made
 * for the candidate as it stands — or, where none was, the *Where is it?*
 * card's of the candidate as a hint, since the two cards read one pair alike
 * (`candidateReadingSql`, #2188) — or a new one: the candidates
 * `candidateUnreadSql` names go to Jev together, in as many calls as its context needs (`callsFor`), a
 * `choice` question per candidate — the item is this component, a part inside
 * it, a wider place holding it or another place, or the facts do not decide
 * it — and each answer is stored with its confidence
 * and the candidate it was about (`componentItemSuggestions.ts`). A deployment
 * without Jev answers that it has none. The judgement is shown beside the
 * candidate, and a curator decides, save a *same* at `SURE_READING` or more
 * with nothing on the card against it, which the search pass accepts as the
 * catalogue's answer (`sureReadings.ts`, ADR-0264). A POST because a call may be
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
import { AISpendingLimitReached } from '../../services/ai/spendingLimit.js';
import type { idParamSchema } from '../../types/index.js';
import { componentItemsScope } from './componentItemController.js';
import { candidateReadingSql, candidateUnreadSql } from './candidateReading.js';
import { askedSql, recordComponentItemSuggestions, type ComponentItemSuggestion, type Judgement } from './componentItemSuggestions.js';
import { openProposalSql } from './reviewQueuePredicates.js';
import { MEMBERSHIPS, recordAnswererSql, recordsAnsweredUnderSql } from '../../db/membership.js';
import { referenceCarriersSql } from '../../db/componentItemSites.js';
import { placeCountryNamesSql } from '../../db/placeRegionNames.js';
import type { ItemEvidence, ReferenceCarrier } from '../../services/sync/componentItemEvidence.js';
import { componentKey } from '../../services/sync/componentItemNumbered.js';
import { listRef, parseWhcRef } from '../../services/sync/unescoWikidata.js';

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
  /** Whether Jev is asked about it (`candidateUnreadSql`): no reading stands, or only the hint card's after an older answer of this card. */
  unread: boolean;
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
  same: 'The item is this component: the same fort, fortress, tower, church, estate, reserve or stretch under any of '
    + 'its names (the list\'s, another name it goes by, or one in another language, spelling or word order), the one '
    + 'place a traveller would stand at for this component',
  part_of: 'The item is a part inside this component: one of its gates, towers, buildings or rooms, a find spot '
    + 'inside it, one section of the stretch the component is, or a later building standing inside the component\'s '
    + 'ground, as a cathedral inside a Roman fortress or a palace inside the historic centre the component is',
  contains: 'The item is a wider place that holds this component: the fort where the component is one of its gates, '
    + 'the town or Roman city it stands in, a protected area wider than it, or the World Heritage site as a whole; '
    + 'or a later building standing on or over the component\'s remains, as a church built on a Roman watchtower or '
    + 'an abbey over a fortress\'s remains',
  other: 'The item is another place, beside the component and not on or in its ground: a neighbouring monument, the '
    + 'town, river or parish it is named after without holding it, a church or museum near it, or a record of finds '
    + 'rather than a place',
  unsure: 'The facts given do not decide it: they are too thin, or they contradict each other',
};

/**
 * What a component's name says, for Jev: the source lists a component as the
 * modern place, a dash and what the component is, often in the country's
 * language — the words a fort, a fortress, a tower, a settlement or a small
 * fort go by along the Roman frontier are the ones a candidate's label uses.
 * What makes a name the component's own (#3179): the list adds another name in
 * brackets (Cro de Granville's "cro de Rouffignac", Rouffignac Cave) or the place
 * along a longer work after a bar (Berg en Dal-aqueduct | Kerstendal), and a
 * beech-forest component is the reserve of its name; without it, Jev read each as
 * another place.
 */
const NAMING = 'A component is listed as the modern place, a dash, and what it is, in the country\'s language '
  + '(Kastell: fort; Legionslager: legionary fortress; Wachtturm: watchtower; Vicus: civilian settlement; Burgus: '
  + 'small fort; Kleinkastell: fortlet), and its name may add in brackets or after a bar another name it goes by, '
  + 'its commune, or the place along a longer work it lies at. An item naming the same thing at the component\'s '
  + 'point, in another order, language or spelling or by one of those other names, is this component, and so is '
  + 'the protected area of its name where the component is a reserve or a forest.';

/**
 * What a later building at the component is, for Jev (#3179): a cathedral inside Regensburg's
 * legionary fortress, the church built on St. Johann im Mauerthale's watchtower, the
 * Niedermünster over the fortress's remains and the ducal palace inside the Dijon centre that
 * the climat is were each read as another place, sure of it, at 16 to 82 m.
 */
const GROUND = 'A later building can stand on the component\'s ground. A legionary fortress or a town\'s historic '
  + 'centre reaches some 250 m from its point, a fort some 100 m, a small fort or a watchtower some 20 m. A church, '
  + 'abbey or palace within that reach stands on or in the component and is no other place: a part of it where the '
  + 'component is the larger, as a cathedral inside a fortress, and a wider place holding it where the building is, as '
  + 'a church built on a watchtower. The reach tells a building on the component from one beside it, and nothing '
  + 'more: an item that is the component itself often stands farther, its coordinate put elsewhere on the monument '
  + 'or on the village.';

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
 * A World Heritage reference the item carries, as Jev reads it beside the component's own
 * `reference` (#3179): where it is the site's number under another of its inscriptions, it
 * says so. An extension renumbers a site's parts, so Cro de Granville (`85bis-012`) is
 * Rouffignac Cave carrying `85-012`, and the beech forest of Lumi i Gashit
 * (`1133quinquies-012`) the reserve carrying `1133ter-016`: read bare, either number looked
 * like another component's. A reference with no part number names the site as a whole, which
 * the criteria call a wider place, and stands as it is with any other.
 */
function referenceWords(value: string, reference: string | null): string {
  const own = reference ? parseWhcRef(listRef(reference)) : null;
  const carried = parseWhcRef(value);
  if (!own || !carried?.part || carried.site !== own.site || carried.variant === own.variant) return value;
  return componentKey(value, false) === componentKey(reference!, true)
    ? `${value} (this component's number under another inscription of the site)`
    : `${value} (a number of this site under another of its inscriptions, whose parts an extension renumbers)`;
}

/**
 * What the item states of itself, for Jev (#1944): a description and its classes tell a
 * watchtower from the fort it watched, and what it says it is part of tells a gate from
 * its fort or a part from the whole site. Its World Heritage references are read beside
 * the component's `reference` (`referenceWords`). Nothing where the item states nothing.
 */
export function evidenceWords(evidence: ItemEvidence | null, reference: string | null = null): string {
  if (!evidence) return '';
  const said = [
    evidence.description ? `it is described as "${evidence.description}"` : null,
    evidence.names.length ? `it is also named ${evidence.names.map(namedIn).join(', ')}` : null,
    evidence.kinds.length ? `it is an instance of ${quoted(evidence.kinds)}` : null,
    evidence.partOf.length ? `it says it is part of ${quoted(evidence.partOf)}` : null,
    evidence.designations.length ? `its heritage designations are ${quoted(evidence.designations)}` : null,
    evidence.locatedIn.length ? `it is in ${quoted(evidence.locatedIn)}` : null,
    evidence.references.length
      ? `it carries the World Heritage references ${evidence.references.map(ref => referenceWords(ref, reference)).join(', ')}`
      : null,
  ].filter((words): words is string => words !== null);
  return said.length ? `What Wikidata states of the item: ${said.join('; ')}. ` : '';
}

/**
 * The other items Wikidata gives the component's reference to, for Jev (#1944), as the card
 * warns the curator of them (`referenceCarriersSql`: only those read for the reference the
 * record states now). Where the candidate carries the reference too, the number alone does
 * not tell them apart (Mérida's 664-005, offered a register entry while the amphitheatre's own
 * item carries the same number). Where it does not, the number sits on another item and not on
 * this one, which speaks against the candidate. Whether it carries it is what the finder
 * recorded from every reference statement it found the carriers from (`carriesReference`). A
 * carrier with no label is named by its id, as on the card. Nothing where no other item
 * carries it.
 */
export function carrierWords(
  reference: string | null, carriers: readonly ReferenceCarrier[], evidence: ItemEvidence | null,
): string {
  if (!carriers.length) return '';
  const named = carriers.map(c => (c.label === c.item ? c.item : `"${c.label}" (${c.item})`)).join(', ');
  const which = reference ? ` ${reference}` : '';
  return evidence?.carriesReference
    ? `Wikidata also gives this component's reference${which} to ${named}, so the reference alone does not `
      + 'make the item this component. '
    : `Wikidata gives this component's reference${which} to ${named}, and not to this item. `;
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
      + `component's. ${evidenceWords(candidate.evidence, candidate.pointRef)}${carrierWords(candidate.pointRef, candidate.carriers, candidate.evidence)}${NAMING} ${GROUND} Is the item this component itself, a part inside it, a wider `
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
                      'evidence', p.evidence, 'carriers', ${referenceCarriersSql('p', 'rec')},
                      'stored', ${candidateReadingSql('p')}, 'unread', ${candidateUnreadSql('p')},
                      'asked', ${askedSql('p')}) ORDER BY p.id)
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

/** What one ask came to: what the card may show, the candidates it recorded an answer for, and whether the spending limit stopped it. */
interface Judged {
  shown: Suggestion[];
  read: number;
  atTheLimit: boolean;
}

/**
 * Ask Jev about the candidates not yet judged as they stand (`askJevChoices`), and
 * record every answer: a refused one with no judgement, so the same candidate
 * is not paid for again. A call that fails, or that the AI spending limit
 * refuses before it is sent, leaves those candidates without a judgement and
 * reads none: the next opening or pass asks again.
 */
async function judge(
  experienceId: number, place: { name: string; countries: string[] }, candidates: readonly CandidateRow[],
): Promise<Judged> {
  if (candidates.length === 0) return { shown: [], read: 0, atTheLimit: false };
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
    const shownNow = judged
      .map((s, i) => shown(candidates[i], s.judgement, s.confidence))
      .filter((s): s is Suggestion => s !== null);
    return { shown: shownNow, read: judged.length, atTheLimit: false };
  } catch (error) {
    // No judgement for these candidates: the card shows them without one,
    // exactly as on a deployment without Jev.
    console.error('[jev] no judgement for the candidates of experience %d:', experienceId, error);
    return { shown: [], read: 0, atTheLimit: error instanceof AISpendingLimitReached };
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
  // its answer was refused — either way not asked, nor paid for, again. A
  // candidate asked again keeps the hint card's reading on show where the ask
  // recorded nothing.
  const fresh = await judge(id, place, place.candidates.filter(c => c.unread));
  const kept = place.candidates
    .filter(c => c.stored && (!c.unread || fresh.read === 0))
    .map(c => shown(c, c.stored!.judgement, c.stored!.confidence))
    .filter((s): s is Suggestion => s !== null);
  return { configured: true, suggestions: [...kept, ...fresh.shown] };
}

/**
 * The most questions one *Find component items* pass asks Jev (#1408): about
 * a million input tokens at the 1,046 a question of version 6 measured on
 * 2026-12-20 (#3179), four cents at $0.042 a million. The pass asks about every candidate that no curator
 * has opened since it was found, so their readings are on hand to measure and
 * to answer by.
 */
export const PASS_QUESTIONS = 1000;

/**
 * What one pass read with Jev: the candidates answered, their sites, the open
 * candidates left unread for the next pass, and those whose kept answer still
 * stands, since their question has not changed (#3108), so Jev was not asked.
 */
export interface PassReadings {
  read: number;
  sites: number;
  left: number;
  kept: number;
}

/**
 * Ask Jev about every open candidate `candidateUnreadSql` names (#1408), site by
 * site as the card asks it (`openCandidates`, `judge`), up to `PASS_QUESTIONS`
 * questions: of the site `siteId`, or of every site, and of the component
 * records `recordIds` only where a run names them (#3138). Nothing where Jev is not
 * set up. A site whose call fails is left for the card or the next pass, as
 * on the card, and the AI spending limit stops the pass at its first refusal.
 * What it read counts only the answers recorded.
 */
export async function readOpenCandidates(
  siteId: number | undefined, run: { isCancelled: () => boolean }, recordIds?: readonly number[],
): Promise<PassReadings> {
  if (!jevConfigured()) return { read: 0, sites: 0, left: 0, kept: 0 };
  // A search of one site covers its components, a component holding its own
  // kind among them, which answers under itself (`recordAnswererSql`). Such a
  // component's card also holds its records in its other wholes, so the pass
  // asks only about the records the count selected.
  const bySite = await pool.query<{ site: number; unread: number; kept: number; records: number[] }>(
    `SELECT ${recordAnswererSql('rec')} AS site,
            count(*) FILTER (WHERE ${candidateUnreadSql('p')})::int AS unread,
            count(*) FILTER (WHERE NOT ${candidateUnreadSql('p')})::int AS kept,
            array_agg(DISTINCT rec.id) FILTER (WHERE ${candidateUnreadSql('p')}) AS records
       FROM ${MEMBERSHIPS} rec
       JOIN experiences pl ON pl.id = rec.experience_id
       JOIN experience_component_item_proposals p ON p.record_id = rec.id
      WHERE ${openProposalSql('p', 'rec', 'pl')}
        AND ($1::int IS NULL OR ${recordAnswererSql('rec')} = $1 OR rec.whole_id = $1)
        AND ($2::int[] IS NULL OR rec.id = ANY($2::int[]))
      GROUP BY 1 ORDER BY 1`,
    [siteId ?? null, recordIds ?? null],
  );
  const kept = bySite.rows.reduce((sum, row) => sum + row.kept, 0);
  const wanted = bySite.rows.filter(row => row.unread > 0);
  const unreadInAll = wanted.reduce((sum, row) => sum + row.unread, 0);
  let asked = 0;
  let read = 0;
  let sites = 0;
  for (const { site, records } of wanted) {
    if (run.isCancelled() || asked >= PASS_QUESTIONS) break;
    const place = await openCandidates(site);
    const inScope = new Set(records);
    const unread = place?.candidates.filter(c => c.unread && inScope.has(c.recordId)).slice(0, PASS_QUESTIONS - asked) ?? [];
    if (!place || unread.length === 0) continue;
    const judged = await judge(site, place, unread);
    asked += unread.length;
    read += judged.read;
    if (judged.read > 0) sites += 1;
    if (judged.atTheLimit) break;
  }
  return { read, sites, left: Math.max(unreadInAll - read, 0), kept };
}
