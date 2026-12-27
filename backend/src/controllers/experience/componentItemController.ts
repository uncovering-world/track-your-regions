/**
 * A curator's answer to the candidate Wikidata items the finder proposed for a
 * serial World Heritage site's components (#1272).
 * POST /api/experiences/:id/component-items
 *
 * A candidate is a match by place and name, never a fact (ADR-0046): the
 * curator confirms or turns it down. A candidate is named by the component's
 * record (a part's in its site, or a site's of its own line) and the item.
 * Confirming records the item on the record as the curator's choice
 * (`claimRecordItem`) — a claim no run overrides and the finder reads as
 * answered — and gives a part what the item gives it, its picture with its
 * credit and its description, read from Wikidata and
 * Commons before the lock, since the run's index knows only the items that
 * carry a World Heritage reference. Turning a candidate down keeps it from
 * being proposed again. Both are kept on the proposal row; the answer is one
 * act of the curation log naming every candidate it decided.
 *
 * What is asked is re-asked under the lock: a candidate answered meanwhile,
 * a component that gained its item, an item recorded on another component
 * since, are each refused with nothing written.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ComponentItemsAnswered } from '../../api/responses/curation.js';
import { userAgent } from '../../config/userAgent.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { MEMBERSHIPS, recordAnswererSql, recordsAnsweredUnderSql, siteMembershipSql } from '../../db/membership.js';
import { claimedSql } from '../../db/claims.js';
import { candidateHoldsSql, itemHeldSql } from '../../db/placeWholes.js';
import { candidateOtherSitesSql, referenceCarriersSql } from '../../db/componentItemSites.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { contentsOf } from '../../services/sync/componentItemQueries.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { fetchCommonsCredits, type ImageCredit } from '../../services/sync/imageCredit.js';
import { WaitBudget } from '../../services/sync/wikidataUtils.js';
import type { answerComponentItemsBodySchema, idParamSchema } from '../../types/index.js';
import {
  answerProposals, claimRecordItem, clearMootProposals, type CandidateKey, type ClaimedItemContent, type ProposalAnswer,
} from './componentItemAnswers.js';
import { joinPlacesClaimingOneItem, placeAfterJoins } from './equalItemMerges.js';
import { resolveExperienceScope } from './experienceScope.js';
import { openProposalSql } from './reviewQueuePredicates.js';

const LOG_PREFIX = '[Component items]';
/** How long a curator's save waits on Wikidata or Commons for the item's content: a save must not hang on them. */
const CONTENT_TIMEOUT_MS = 5000;

interface AnswerRefusal {
  status: number;
  error: string;
}

/** One candidate, by the component's record and the item, and the answer it is given. */
export interface CandidateAnswer extends CandidateKey {
  answer: ProposalAnswer;
  /** How sure Jev was, where the catalogue answers on its reading and the history says so. */
  confidence?: number;
}

/** The one key of a candidate in a map. */
export const keyOf = (key: CandidateKey) => `${key.recordId} ${key.item}`;

/** The contents of the items confirmed, keyed by item, read before the lock. */
export type ItemContents = ReadonlyMap<string, ClaimedItemContent>;

const RELOAD = ' — reload to see where it stands';

/**
 * The rules a catalogue-made answer names on its log row: an exact candidate
 * nothing contradicts (ADR-0141), or one Jev is sure of with nothing on the
 * card against its reading: accepted where Jev read the same place (ADR-0264),
 * refused where it read another place standing apart (ADR-0271), or the item a
 * component holds by its own number as another place (ADR-0301).
 */
export const CATALOGUE_RULES = ['exact', 'reading'] as const;
export type CatalogueRule = typeof CATALOGUE_RULES[number];

/**
 * What each confirmed item gives its part, read before the lock: the picture
 * and the description from Wikidata, the picture's credit from Commons. For a
 * curator's save a read that fails gives nothing — the component still takes its
 * identity, which is what the curator decided, and the picture waits for a
 * curator's edit — and never fails the save. With `strict`, the catalogue's
 * own pass (ADR-0141), a read Wikidata did not answer throws, and an item
 * whose picture Commons gave no credit for is left out of the answer: nobody
 * decided that component, and one accepted without its content would stay so,
 * since the run's content writer leaves a claimed component alone. `budget` is how long it may wait on the
 * services, none by default, since the person who pressed Save is watching.
 */
export async function readItemContents(
  items: readonly string[],
  { budget = new WaitBudget(0), strict = false }: { budget?: WaitBudget; strict?: boolean } = {},
): Promise<ItemContents> {
  const contents = new Map<string, ClaimedItemContent>();
  if (items.length === 0) return contents;
  try {
    const read = await contentsOf(items, { budget });
    const credits = await fetchCommonsCredits(
      [...read.values()].map(content => content.image), { userAgent: userAgent(), budget, timeoutMs: CONTENT_TIMEOUT_MS },
    );
    for (const [item, content] of read) {
      const credit: ImageCredit | null = content.image ? credits.get(content.image) ?? null : null;
      // A picture nobody is credited for is not written (claimRecordItem), and
      // Commons' failures are swallowed upstream; under `strict` an item with a
      // missing credit is left out, or its part would keep no picture for good.
      if (strict && content.image && !credit) continue;
      contents.set(item, {
        imageUrl: content.image, credit, description: content.description, articleUrl: content.article,
        websiteUrl: content.website,
      });
    }
  } catch (error) {
    if (strict) throw error;
    // A literal format string: a template literal here trips the
    // unsafe-formatstring rule, and the count belongs in the arguments anyway.
    console.warn('%s The contents of %d confirmed items could not be read:', LOG_PREFIX, items.length, error);
  }
  return contents;
}

/** The candidates of the components the locked place answers for that the curator named, as they stand under the lock. */
interface NamedCandidate {
  record_id: number;
  part_id: number;
  wikidata_item: string;
  item_label: string;
  point_name: string | null;
  open: boolean;
  /** The item is the one the component holds by its own number, decided on by nobody (ADR-0301). */
  held_by_number: boolean;
  has_item: boolean;
  taken: boolean;
  taken_back: boolean;
}

async function namedCandidates(
  client: PoolClient, lock: LockedExperience, keys: readonly CandidateKey[],
): Promise<NamedCandidate[]> {
  const result = await client.query<NamedCandidate>(
    `SELECT p.record_id, rec.experience_id AS part_id, p.wikidata_item, p.item_label, pl.name AS point_name,
            (${openProposalSql('p', 'rec', 'pl')}) AS open,
            (p.basis = 'own_number' AND p.answer IS NULL AND rec.wikidata_items = ARRAY[p.wikidata_item]::text[]
             AND NOT ${claimedSql('rec', 'wikidata_items')}) AS held_by_number,
            (rec.wikidata_items[1] IS NOT NULL OR ${claimedSql('rec', 'wikidata_items')}) AS has_item,
            ${itemHeldSql('p.wikidata_item')} AS taken,
            p.taken_back_at IS NOT NULL AS taken_back
       FROM unnest($2::int[], $3::text[]) AS k(record_id, item)
       JOIN experience_component_item_proposals p ON p.record_id = k.record_id AND p.wikidata_item = k.item
       JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
       JOIN experiences pl ON pl.id = rec.experience_id
      WHERE ${recordAnswererSql('rec')} = $1`,
    [lock.id, keys.map(key => key.recordId), keys.map(key => key.item)],
  );
  return result.rows;
}

/**
 * The parts a curator's confirmation gave an item, whose outlines it asks for
 * after the answer; the catalogue's own answers are read by the search they
 * are a step of (`afterRun.ts`, `componentItemJob.ts`).
 */
function curatorsParts(userId: number | null, parts: readonly number[]): number[] {
  return userId === null ? [] : [...parts];
}

/** Why one named candidate is no longer open, in the words the card shows. */
function closedBecause(candidate: NamedCandidate | undefined): string {
  if (!candidate) return `A candidate is not one of this site's, or was answered already${RELOAD}`;
  if (candidate.has_item) return `${candidate.point_name ?? 'A component'} already has its item${RELOAD}`;
  if (candidate.taken) return `${candidate.item_label} is already another component's item${RELOAD}`;
  return `A candidate was answered already${RELOAD}`;
}

/** Why the answers cannot be written as sent, or null where every one can. */
function refusalFor(
  answers: readonly CandidateAnswer[], found: ReadonlyMap<string, NamedCandidate>, byCatalogue: boolean,
): string | null {
  const recordsTaken = new Set<number>();
  const itemsTaken = new Set<string>();
  for (const one of answers) {
    const candidate = found.get(keyOf(one));
    // The catalogue refuses the item a component holds by its number; a curator is never asked about one.
    const refusesHeld = byCatalogue && one.answer === 'refused' && candidate?.held_by_number === true;
    if (!candidate || !(candidate.open || refusesHeld)) return closedBecause(candidate);
    // A candidate a curator took back while the catalogue's pass read its
    // site is answered again by a curator only (ADR-0141 decision 4).
    if (byCatalogue && candidate.taken_back) return 'A candidate was taken back by a curator';
    if (one.answer !== 'accepted') continue;
    if (recordsTaken.has(candidate.record_id)) return 'A component is one item: confirm one candidate for it';
    if (itemsTaken.has(candidate.wikidata_item)) return 'An item is one component: confirm it for one component';
    recordsTaken.add(candidate.record_id);
    itemsTaken.add(candidate.wikidata_item);
  }
  return null;
}

/** A log line's record of one candidate: the component by its record and name, the item by label and id. */
function logged(candidate: NamedCandidate, more: { pictured?: boolean; confidence?: number } = {}) {
  return {
    recordId: candidate.record_id, point: candidate.point_name, item: candidate.wikidata_item,
    label: candidate.item_label, ...more,
  };
}

/** What an answer is written with: whose it is, and for the catalogue's own the rule, asked again under the lock. */
interface AnswersWritten {
  userId: number | null;
  logRegionId: number | null;
  answers: readonly CandidateAnswer[];
  contents: ItemContents;
  rule: CatalogueRule;
  ruleStillTakes?: (client: PoolClient) => Promise<ReadonlyMap<string, ProposalAnswer>>;
}

/**
 * The answers written in the caller's transaction, under the lock it holds on
 * the place that answers for the components (`recordAnswererSql`), or the
 * reason they cannot be: the caller then rolls back. For the catalogue's
 * refusal made in one transaction with the separation of a kind's record
 * (`heldItemStep.ts`), and for `answerComponentItemsUnderLock`.
 */
export async function writeAnswers(
  client: PoolClient, lock: LockedExperience, { userId, logRegionId, answers, contents, rule, ruleStillTakes }: AnswersWritten,
): Promise<{ result: ComponentItemsAnswered; parts: number[] } | { refusal: AnswerRefusal }> {
  const refuse = (status: number, error: string) => ({ refusal: { status, error } });
  const found = new Map((await namedCandidates(client, lock, answers)).map(c => [keyOf({ recordId: c.record_id, item: c.wikidata_item }), c]));
  const why = refusalFor(answers, found, userId === null);
  if (why !== null) return refuse(409, why);
  // The catalogue's rule asked again under the lock (`ruleStillTakes`): what
  // changed since the pass chose these candidates, a component renamed or a
  // reading gone stale during the minutes of the content read, refuses the
  // site for the next pass. A refusal is asked as an acceptance is: the rule
  // must still give the candidate the same answer.
  if (userId === null && ruleStillTakes) {
    const still = await ruleStillTakes(client);
    if (answers.some(one => still.get(keyOf(one)) !== one.answer)) {
      return refuse(409, 'A candidate no longer meets the catalogue\'s rule');
    }
  }

  const confirmed = answers.filter(one => one.answer === 'accepted').map(one => found.get(keyOf(one))!);
  const turnedDown = answers.filter(one => one.answer === 'refused').map(one => found.get(keyOf(one))!);
  const nothing: ClaimedItemContent = { imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl: null };
  const accepted: ReturnType<typeof logged>[] = [];
  let pictured = 0;
  for (const candidate of confirmed) {
    const written = await claimRecordItem(
      client, lock, candidate.record_id, candidate.wikidata_item, contents.get(candidate.wikidata_item) ?? nothing,
    );
    // The record was read open under the lock a moment ago; one not written
    // is the locked place's no longer, and nothing of the answer is kept.
    if (!written.recorded) return refuse(409, `${candidate.point_name ?? 'A component'} changed meanwhile${RELOAD}`);
    if (written.pictured) pictured += 1;
    accepted.push(logged(candidate, { pictured: written.pictured }));
  }
  const keysOf = (rows: NamedCandidate[]) => rows.map(c => ({ recordId: c.record_id, item: c.wikidata_item }));
  await answerProposals(client, lock, userId, keysOf(confirmed), 'accepted');
  const confidences = new Map(answers.map(one => [keyOf(one), one.confidence]));
  const refused = turnedDown.map(c => {
    const confidence = confidences.get(keyOf({ recordId: c.record_id, item: c.wikidata_item }));
    return logged(c, confidence === undefined ? {} : { confidence });
  });
  await answerProposals(client, lock, userId, keysOf(turnedDown), 'refused');
  await clearMootProposals(
    client, lock, confirmed.map(c => c.record_id), confirmed.map(c => c.wikidata_item), userId === null,
  );
  await logCurationAct(client, {
    experienceId: lock.id, curatorId: userId, action: 'component_items_answered', regionId: logRegionId,
    details: {
      accepted, refused,
      ...(userId === null ? { catalogue: rule } : {}),
    },
  });
  return {
    result: { experienceId: lock.id, accepted: confirmed.length, refused: turnedDown.length, pictured },
    parts: confirmed.map(candidate => candidate.part_id),
  };
}

/**
 * Write the answers under the site's lock: every confirmed candidate's item
 * on its component's record with what the item gives a part, every answer on its proposal, the
 * candidates the confirmations made moot cleared, and one log row. Refuses,
 * changing nothing, a batch any candidate of which cannot be answered as sent.
 *
 * `userId` null is the catalogue's own answer (ADR-0141): an exact candidate
 * accepted by its rule, or a candidate answered on Jev's sure reading
 * (ADR-0264, ADR-0271, ADR-0301), written by the same statements with no curator named,
 * and marked so on the log row (`catalogue`) for the history to say so.
 */
export async function answerComponentItemsUnderLock(
  experienceId: number,
  userId: number | null,
  logRegionId: number | null,
  answers: readonly CandidateAnswer[],
  contents: ItemContents,
  rule: CatalogueRule = 'exact',
  ruleStillTakes?: (client: PoolClient) => Promise<ReadonlyMap<string, ProposalAnswer>>,
): Promise<{ result?: ComponentItemsAnswered; refusal?: AnswerRefusal; parts?: number[] }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  // The items the answer confirmed, joined once the client is back in the
  // pool: the join takes clients of its own, and an answer holding one while
  // its join waits for another could, twenty answers at once, hold them all.
  let toJoin: readonly string[] = [];
  let answered: { result: ComponentItemsAnswered; parts: number[] } | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (status: number, error: string): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal: { status, error } };
    };
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse(404, 'Experience not found');
    const { lock } = locked;

    // The site's lock serialises this site's answers; two sites confirming
    // one item for a component each would both read it as free, since no
    // constraint says an item is one component. So the items confirmed are
    // locked for the transaction, after the site and before the candidates are
    // read for the answer, by the keys every writer of an identifier takes
    // (`lock_place_identifiers`, ADR-0143): the second site waits on the first
    // and then reads the item as taken.
    const confirmedItems = [...new Set(answers.filter(one => one.answer === 'accepted').map(one => one.item))].sort();
    if (confirmedItems.length > 0) {
      await client.query(
        `SELECT lock_place_identifiers('wikidata', $1::text[])`,
        [confirmedItems],
      );
    }
    const written = await writeAnswers(client, lock, { userId, logRegionId, answers, contents, rule, ruleStillTakes });
    if ('refusal' in written) return await refuse(written.refusal.status, written.refusal.error);
    await client.query('COMMIT');
    toJoin = confirmedItems;
    answered = written;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  // A confirmed item another kind's place already is makes the part and that
  // place one place (ADR-0046 decision 2): joined after the commit, under both
  // places' own locks, as a run's items are joined once the run is over. A
  // join that fails leaves the pair for the catalogue check.
  // A part that folded into that place is answered as the place that kept its id.
  const { merged } = toJoin.length > 0 ? await joinPlacesClaimingOneItem(toJoin) : { merged: [] };
  answered!.parts = answered!.parts.map(placeAfterJoins(merged));
  // The item a curator confirmed may be the tag of the area a part stands in
  // (ADR-0242): its outline is read from the layer in place, after the
  // response (#3293). The parts are answered too, for a run's step to read.
  readOutlinesAfterCommit(curatorsParts(userId, answered!.parts));
  return answered!;
}

/**
 * The open candidates of the components a place answers for, for the batch
 * answer (`reviewAnswerDispatch.ts`): the exact ones — the same name at the
 * same spot — which a batch accept confirms, or all of them, which a batch
 * reject turns down. The accept leaves to the card, as the card's own buttons
 * do (`ComponentItemsCard`), an exact candidate:
 * - a curator took back (`taken_back_at`, #1336), in this run or an earlier one;
 * - whose item holds another part of the site (`candidateHoldsSql`, #1944):
 *   it may name more than the component;
 * - whose item Wikidata places in another World Heritage site
 *   (`candidateOtherSitesSql`, #1944): the evidence contradicts itself;
 * - whose component's own reference Wikidata gives another item too
 *   (`referenceCarriersSql`, #1944): another item claims the component;
 * - that competes with another the accept would take, for its component or for
 *   its item (#1944): a component is one item and an item one component, so
 *   which of the two is the curator's call. Taking both would be refused
 *   whole by the writer (`refusalFor`), and taking one would be the order's.
 */
export async function openCandidates(experienceId: number, only: 'exact' | 'all'): Promise<CandidateKey[]> {
  const result = await pool.query<{ record_id: number; wikidata_item: string }>(
    `WITH open AS (
       SELECT p.id, p.record_id, p.wikidata_item,
              p.exact AND p.taken_back_at IS NULL
                AND ${candidateHoldsSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${candidateOtherSitesSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${referenceCarriersSql('p', 'rec')} = '[]'::jsonb AS batchable
         FROM ${recordsAnsweredUnderSql('$1::int', 'rec')}
         JOIN experiences pl ON pl.id = rec.experience_id
         JOIN experience_component_item_proposals p ON p.record_id = rec.id
        WHERE ${openProposalSql('p', 'rec', 'pl')})
     SELECT c.record_id, c.wikidata_item FROM open c
      WHERE $2::boolean
         OR (c.batchable
             AND NOT EXISTS (SELECT 1 FROM open other
                              WHERE other.batchable AND other.id <> c.id
                                AND (other.record_id = c.record_id OR other.wikidata_item = c.wikidata_item)))
      ORDER BY c.id`,
    [experienceId, only === 'all'],
  );
  return result.rows.map(row => ({ recordId: row.record_id, item: row.wikidata_item }));
}

/**
 * The sources whose curators answer a place's candidate items: the World
 * Heritage membership's of the site a component with an open candidate is in
 * — what the queue scopes the question by — or, where there is none, the
 * place as a whole (`'place'`). Null for no such place.
 */
export async function componentItemsSourceIds(experienceId: number): Promise<(number | 'place')[] | null> {
  const result = await pool.query<{ source_ids: number[] | null }>(
    `SELECT (SELECT array_agg(DISTINCT m.source_id)
               FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
               JOIN experiences pl ON pl.id = rec.experience_id
               JOIN experience_component_item_proposals p ON p.record_id = rec.id
               JOIN ${MEMBERSHIPS} m ON ${siteMembershipSql('m', 'rec')}
              WHERE ${openProposalSql('p', 'rec', 'pl')}) AS source_ids
       FROM experiences e WHERE e.id = $1`,
    [experienceId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return row.source_ids?.length ? row.source_ids : ['place'];
}

/**
 * Whether this caller may answer a site's candidate items, and the region
 * the audit row names: in scope for the source of the site such a component
 * is in, as the queue admits the site (`componentItemsKeysSql`). The card's
 * endpoint and the batch answer (`reviewAnswerController.ts`) both ask this,
 * never the membership a client names. `permitted: false` where there is no
 * such place.
 */
export async function componentItemsScope(
  userId: number, userRole: Express.User['role'], experienceId: number,
): Promise<{ permitted: boolean; logRegionId: number | null; found: boolean }> {
  const sourceIds = await componentItemsSourceIds(experienceId);
  if (sourceIds === null) return { permitted: false, logRegionId: null, found: false };
  for (const sourceId of sourceIds) {
    const scope = await resolveExperienceScope(userId, userRole, experienceId, sourceId);
    if (scope.permitted) return { ...scope, found: true };
  }
  return { permitted: false, logRegionId: null, found: true };
}

/** The card's answer: confirm and turn down candidates, in the scope of the site's source. */
export async function answerComponentItems(
  { params: { id }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof answerComponentItemsBodySchema>; caller: Express.User;
  },
): Promise<ComponentItemsAnswered> {
  const { permitted, logRegionId, found } = await componentItemsScope(caller.id, caller.role, id);
  if (!found) throw notFound('Experience not found');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  // Only an open candidate of this site is read from Wikidata and Commons: an
  // item no candidate here proposes is refused under the lock anyway, so
  // reading it would spend the shared, paced client for nothing.
  const open = new Set((await openCandidates(id, 'all')).map(key => `${key.recordId} ${key.item}`));
  const contents = await readItemContents([...new Set(body.answers
    .filter(one => one.answer === 'accepted' && open.has(`${one.recordId} ${one.item}`))
    .map(one => one.item))]);
  const outcome = await answerComponentItemsUnderLock(id, caller.id, logRegionId, body.answers, contents);
  if (outcome.refusal) {
    const { status, ...rest } = outcome.refusal;
    throw new Refusal(status, rest);
  }
  return outcome.result!;
}
