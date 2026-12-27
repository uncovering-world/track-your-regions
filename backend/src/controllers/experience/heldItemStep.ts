/**
 * The items the parts of World Heritage sites hold by their own number, read
 * with Jev, and the ones that are another place taken off (#1944, ADR-0301).
 *
 * A step of a World Heritage run, before the places claiming one item are
 * joined (`afterRun.ts`), and of *Find component items*, before its search
 * (`componentItemJob.ts`), so that in one go:
 *
 * 1. Jev is asked about each item standing apart from its part
 *    (`readHeldItems`, `heldItemQuestion`), under the candidates' cap, stops
 *    and switch; an answer already kept for the same question is not asked again.
 *    An item it is sure is another place is asked about a second time, with
 *    every name Wikidata has for it, read live since the subset keeps no
 *    aliases (`readAgain`, ADR-0305). Below, Jev is sure only where both are.
 * 2. The records in kinds that joined a part by an item that is another place
 *    leave it for one place of their own (`separateMembership`): the item Jev is
 *    now sure of, one refused before, or one the run did not believe the number
 *    of. An item read so now is refused in the same transaction, so no join of
 *    places claiming one item (`equalItemMerges.ts`) finds the two apart with
 *    nothing saying why. In it the records go first, since a part with a kind
 *    of its own answers for itself, and the refusal belongs in the history of
 *    its site, where it is taken back.
 * 3. Each other item Jev reads as another place at `SURE_READING` or more is
 *    refused for its part, through the curator's writer with no curator named,
 *    so no run gives it by the number again (`numbersNotBelieved`).
 * 4. The parts still holding an item refused for them give it back, with the
 *    picture and the text it gave (`releaseNumberItems`). A part whose item had
 *    gone before its kind's record did shows what the kind had put on it, and
 *    is offered nothing by the run's content writer (`emptySeparated`).
 *
 * What a curator said stands (`curatorSaidItSql`): it is asked before the
 * question, and again under the lock before each write, since a pass of a
 * thousand questions takes minutes.
 *
 * The parts left without an item are the caller's to search. The next pass
 * finishes what a refusal began, with Jev turned off too: steps 2 and 4 read
 * the refusals in the catalogue. An item read and not yet refused waits for a
 * pass that asks Jev, which finds its answer kept, and a record that joined by
 * a number not believed waits for the next World Heritage run, whose log names
 * the number. A second time over an unchanged catalogue changes nothing.
 */

import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { curatorSaidItSql, itemRefusedSql } from '../../db/componentItemRefusal.js';
import {
  MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID, componentRecordSql, kindRecordSql, membershipVisibleSql, partRecordSql, placeHoldsKindSql,
  recordAnswererSql, siteMembershipSql,
} from '../../db/membership.js';
import { separatedByCatalogueSql } from '../../db/separations.js';
import { AISpendingLimitReached } from '../../services/ai/spendingLimit.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { askJevChoices, jevConfigured } from '../../services/jev/jevClient.js';
import { askCardsInTurn, sharedOut, type PassReadings } from '../../services/jev/jevPass.js';
import { writeComponentContents } from '../../services/sync/componentContentWriter.js';
import { releaseNumberItems } from '../../services/sync/componentItemRelease.js';
import type { SettleHeldItems } from '../../services/sync/componentItemJob.js';
import { labelsOf } from '../../services/sync/componentItemQueries.js';
import { proposeHeldItems, readHeldItems, type HeldItem } from '../../services/sync/heldItems.js';
import { WaitBudget } from '../../services/sync/sourceRetry.js';
import { MEASURED_REFUSAL_MODELS, SURE_READING } from './candidateReading.js';
import type { CandidateKey } from './componentItemAnswers.js';
import { keyOf, writeAnswers, type CandidateAnswer } from './componentItemController.js';
import { judgementOf, questionKey, storeJudgements } from './componentItemSuggestionController.js';
import type { ComponentItemSuggestion } from './componentItemSuggestions.js';
import { answerBySite, type Queryable } from './exactCandidates.js';
import {
  HELD_ITEM_QUESTION_VERSION, MEASURED_HELD_QUESTION, confirmingAsked, firstAsked, heldItemAsked, heldItemQuestion, heldItemSite,
} from './heldItemQuestion.js';
import { separateMembership, type CatalogueSeparation } from './membershipSeparation.js';
import { SURE_OTHER_DISTANCE_M } from './sureReadings.js';

/** The most items one call asks about, as the question was measured. */
const ASKED_TOGETHER = 12;
/** How long the read of the items' names may wait on Wikidata. */
const NAMES_WAIT_MS = 60_000;

/** An item asked about, with the key its answer is kept under and, the second time, every name it has. */
interface Asked {
  held: HeldItem;
  asked: Record<string, unknown>;
  everyName?: readonly string[];
}

/** The questions as the parameters of `ASKED`. */
const askedParams = (asks: readonly Asked[]) => [
  asks.map(one => one.held.recordId), asks.map(one => one.held.item), asks.map(one => JSON.stringify(one.asked)), asks.map(one => firstAsked(one.held)),
];
const ASKED = 'unnest($1::int[], $2::text[], $3::text[], $4::text[]) AS q(record_id, item, asked, first)';
/** The newest answer kept about the item of `q` where `asked` holds; no row where there is none. */
const newestAnswer = (asked: string) => `(SELECT g.judgement, g.confidence, g.model
                        FROM experience_component_item_suggestions g
                       WHERE g.record_id = q.record_id AND g.wikidata_item = q.item AND ${asked}
                       ORDER BY g.asked_at DESC, g.id DESC LIMIT 1)`;
/** The answer to the question `q`, and the one to the second question about it. */
const KEPT_ANSWER = newestAnswer('g.asked = q.asked::jsonb');
const SECOND_ANSWER = newestAnswer("g.asked ->> 'confirms' = q.first");
/** Whether an answer is sure that the item is another place, by the bar `$5` and the models `$6`. */
const saysOther = (answer: string) => `${answer}.judgement = 'other' AND ${answer}.confidence >= $5 AND ${answer}.model = ANY($6::text[])`;

/** The questions nobody has asked as they stand, each with the place its part answers under. */
async function unread(asks: readonly Asked[]): Promise<Array<Asked & { answerer: number }>> {
  const { rows } = await pool.query<{ record_id: number; answerer: number }>(
    `SELECT q.record_id, ${recordAnswererSql('rec')} AS answerer
       FROM ${ASKED} JOIN ${MEMBERSHIPS} rec ON rec.id = q.record_id
      WHERE NOT EXISTS ${KEPT_ANSWER}`,
    askedParams(asks),
  );
  const answerers = new Map(rows.map(row => [row.record_id, row.answerer]));
  return asks.flatMap(one => {
    const answerer = answerers.get(one.held.recordId);
    return answerer === undefined ? [] : [{ ...one, answerer }];
  });
}

/** Ask Jev about some items of one site and keep the answers, each under the place its part answers under. */
async function ask(asks: ReadonlyArray<Asked & { answerer: number }>): Promise<{ read: number; atTheLimit: boolean }> {
  try {
    const named = asks.map(one => ({ ...one, key: { recordId: one.held.recordId, item: one.held.item, asked: one.asked } }));
    const { answers, model, inputTokens } = await askJevChoices(
      heldItemSite(asks[0].held), Object.fromEntries(named.map(({ held, everyName, key }) => [questionKey(key), heldItemQuestion(held, everyName)])),
    );
    const shares = sharedOut(inputTokens, asks.length);
    const byAnswerer = new Map<number, ComponentItemSuggestion[]>();
    named.forEach(({ answerer, key }, i) => {
      byAnswerer.set(answerer, [...(byAnswerer.get(answerer) ?? []), judgementOf(key, answers[questionKey(key)], shares[i])]);
    });
    for (const [answerer, judged] of byAnswerer) await storeJudgements(answerer, model, judged);
    return { read: asks.length, atTheLimit: false };
  } catch (error) {
    // The items keep their parts until a pass that can ask: nothing is taken off on silence.
    console.error('[jev] no judgement for the items held on site %d:', asks[0].held.siteId, error);
    return { read: 0, atTheLimit: error instanceof AISpendingLimitReached };
  }
}

/** A pass over the held items: when to stop, and the items Jev has answered about in it, by either question. */
interface Pass {
  isCancelled: () => boolean;
  answered: Set<string>;
}

/** Read with Jev the items not yet asked about as they stand, some of one site at a time (`askCardsInTurn`). */
async function readWithJev(asks: readonly Asked[], run: Pass): Promise<PassReadings> {
  const toAsk = await unread(asks);
  const cards: Array<{ unread: number; asks: typeof toAsk }> = [];
  for (const one of toAsk) {
    const last = cards.at(-1);
    if (last && last.asks[0].held.siteId === one.held.siteId && last.unread < ASKED_TOGETHER) {
      last.asks.push(one);
      last.unread += 1;
    } else {
      cards.push({ unread: 1, asks: [one] });
    }
  }
  const { read, left } = await askCardsInTurn(cards, run, async (card, room) => {
    const some = card.asks.slice(0, room);
    const answer = await ask(some);
    if (answer.read > 0) some.forEach(({ held }) => run.answered.add(questionKey(held)));
    return { asked: some.length, ...answer };
  });
  return { read, left, kept: asks.length - toAsk.length };
}

interface SureRow {
  answerer: number;
  record_id: number;
  item: string;
  /** How sure Jev was of the item with every name told; null while it was not asked so. */
  confidence: number | null;
}

/**
 * The items asked about that Jev reads as another place, sure of it: held
 * still, and never one a curator took back, decided on or said is the part.
 * Those it was sure of twice, or, not `confirmed`, those not asked about a second time.
 */
async function readAsOthers(asks: readonly Asked[], confirmed: boolean, siteId?: number, db: Queryable = pool): Promise<SureRow[]> {
  if (asks.length === 0 || HELD_ITEM_QUESTION_VERSION !== MEASURED_HELD_QUESTION) return [];
  const { rows } = await db.query<SureRow>(
    `SELECT ${recordAnswererSql('rec')} AS answerer, q.record_id, q.item, again.confidence::float8 AS confidence
       FROM ${ASKED}
       JOIN ${MEMBERSHIPS} rec ON rec.id = q.record_id
      CROSS JOIN LATERAL ${KEPT_ANSWER} kept
       LEFT JOIN LATERAL ${SECOND_ANSWER} again ON true
      WHERE ${saysOther('kept')} AND ${confirmed ? saysOther('again') : 'again.model IS NULL'}
        AND rec.wikidata_items = ARRAY[q.item] AND rec.missing_since IS NULL AND NOT ${claimedSql('rec', 'wikidata_items')}
        AND NOT ${curatorSaidItSql('rec', 'q.item')}
        AND NOT EXISTS (SELECT 1 FROM experience_component_item_proposals p
                         WHERE p.record_id = q.record_id AND p.wikidata_item = q.item
                           AND (p.answer IS NOT NULL OR p.taken_back_at IS NOT NULL))
        AND ($7::int IS NULL OR ${recordAnswererSql('rec')} = $7)
      ORDER BY 1, 2`,
    [...askedParams(asks), SURE_READING, MEASURED_REFUSAL_MODELS, siteId ?? null],
  );
  return rows;
}

/** The refusals of the items Jev was sure of twice, by the place that answers for their part. Asked again under its lock (`answerBySite`). */
async function sureOthers(asks: readonly Asked[], siteId?: number, db: Queryable = pool): Promise<Map<number, CandidateAnswer[]>> {
  const bySite = new Map<number, CandidateAnswer[]>();
  for (const { answerer, record_id: recordId, item, confidence } of await readAsOthers(asks, true, siteId, db)) {
    bySite.set(answerer, [...(bySite.get(answerer) ?? []), { recordId, item, answer: 'refused', confidence: confidence! }]);
  }
  return bySite;
}

/**
 * Ask a second time about the items Jev is sure are another place, with every
 * name Wikidata has for them. Where the names cannot be read nothing is asked,
 * and so nothing refused: the next pass tries again, and until then no such
 * item joins its part with another place (`equalItemMerges.ts`). Answers how
 * many are left for it.
 */
async function readAgain(asks: readonly Asked[], run: Pass): Promise<number> {
  const once = new Set((await readAsOthers(asks, false)).map(row => questionKey({ recordId: row.record_id, item: row.item })));
  const doubted = asks.filter(({ held }) => once.has(questionKey(held)));
  if (doubted.length === 0) return 0;
  const names = await labelsOf([...new Set(doubted.map(({ held }) => held.item))], { isCancelled: run.isCancelled, budget: new WaitBudget(NAMES_WAIT_MS) })
    .catch((error: unknown) => {
      console.error('[Component items] The names of %d items could not be read, so none of them is refused now:', once.size, error);
      return null;
    });
  if (names === null) return doubted.length;
  const { read } = await readWithJev(doubted.map(({ held }) => {
    // Wikidata may have deleted the item since the subset was cut: its names are the subset's then.
    const everyName = [...new Set([...names.get(held.item)?.everyName ?? [], ...held.names])];
    return { held, everyName, asked: confirmingAsked(held, everyName) };
  }), run);
  return doubted.length - read;
}

/** What the step covers: the place `siteId` or everything, and the run whose log names the numbers it did not believe. */
interface Scope {
  siteId?: number;
  logId?: number;
}

/**
 * The parts' records and the items that are another place for them: refused by
 * anybody, or carrying a number the run did not believe (ADR-0298), as its log
 * names them. Of those only the records the run took the item off: the list
 * gives some references to two lines, and the item is right for one of them.
 */
async function itemsOfOtherPlaces({ siteId, logId }: Scope): Promise<CandidateKey[]> {
  const { rows } = await pool.query<{ record_id: number; item: string }>(
    `SELECT p.record_id, p.wikidata_item AS item
       FROM experience_component_item_proposals p JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
      WHERE p.answer = 'refused' AND ($1::int IS NULL OR $1 IN (rec.whole_id, rec.experience_id))
      UNION
     SELECT rec.id, n.item
       FROM experience_sync_logs log
      CROSS JOIN LATERAL jsonb_to_recordset(COALESCE(log.component_items -> 'notBelieved', '[]'::jsonb)) AS n(site text, ref text, item text)
       JOIN ${MEMBERSHIPS} rec ON ${componentRecordSql('rec')} AND lower(rec.external_id) = lower(n.ref)
                               AND NOT COALESCE(rec.wikidata_items @> ARRAY[n.item], false)
       JOIN ${MEMBERSHIPS} site ON ${siteMembershipSql('site', 'rec')} AND site.external_id = n.site
      WHERE log.id = $2
      ORDER BY 1, 2`,
    [siteId ?? null, logId ?? null],
  );
  return rows.map(row => ({ recordId: row.record_id, item: row.item }));
}

/** The records in kinds that joined one part by one item, which leave it together. */
interface Joined {
  place: number;
  item: string;
  /** The kinds' records, one that holds an outline first: the note about the outline goes with that one (`insertSeparatedExperience`). */
  kinds: number[];
  /** The part's own records the item is refused for, or is to be, each with its site. */
  lines: Array<{ record: number; site: number }>;
}

/**
 * The records in kinds that joined a part by one of the items `$1`, `$2` that
 * are another place for it, by part and item. Not where:
 * - the part's item is claimed, or another of its records holds the item
 *   rightly: the kind's record is of the same place then;
 * - a curator said the part is the item (`curatorSaidItSql`);
 * - the part has to keep the item until a curator publishes the change, under
 *   a source that holds its changes: the two would be joined again by it.
 */
const JOINED_BY_ITEM = `
  WITH others AS (SELECT * FROM unnest($1::int[], $2::text[]) AS o(record_id, item))
  SELECT rec.experience_id AS place, others.item,
         (SELECT array_agg(kind.id ORDER BY EXISTS (SELECT 1 FROM record_geometries drawn
                                                     WHERE drawn.record_id = kind.id AND drawn.role = 'outline') DESC, kind.id)
            FROM ${MEMBERSHIPS} kind
           WHERE kind.experience_id = rec.experience_id AND ${kindRecordSql('kind')} AND kind.external_id = others.item) AS kinds,
         jsonb_agg(DISTINCT jsonb_build_object('record', rec.id, 'site', rec.whole_id)) AS lines
    FROM others
    JOIN ${MEMBERSHIPS} rec ON rec.id = others.record_id AND ${partRecordSql('rec')} AND rec.missing_since IS NULL
   WHERE EXISTS (SELECT 1 FROM ${MEMBERSHIPS} kind
                  WHERE kind.experience_id = rec.experience_id AND ${kindRecordSql('kind')} AND kind.external_id = others.item)
     AND NOT ${claimedSql('rec', 'wikidata_items')}
     AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own
                      WHERE own.experience_id = rec.experience_id AND ${componentRecordSql('own')} AND own.wikidata_items @> ARRAY[others.item]
                        AND NOT EXISTS (SELECT 1 FROM others also WHERE also.record_id = own.id AND also.item = others.item))
     AND NOT ${curatorSaidItSql('rec', 'others.item')}
     AND NOT (rec.wikidata_items = ARRAY[others.item] AND ${membershipVisibleSql('rec')}
              AND (SELECT requires_curation FROM experience_sources WHERE id = ${WORLD_HERITAGE_SOURCE_ID}))
   GROUP BY rec.experience_id, others.item`;

/** What the catalogue parts `one` with, all of it under the locks of the part and its site. */
function partingOf(one: Joined, params: readonly unknown[], asks: readonly Asked[], sure: CandidateAnswer | undefined): CatalogueSeparation {
  const [first, ...also] = one.kinds;
  return {
    also,
    siteId: (one.lines.find(line => line.record === sure?.recordId) ?? one.lines[0]).site,
    stillApart: async (client) => {
      const { rows } = await client.query<Joined>(JOINED_BY_ITEM, [...params]);
      const now = rows.find(row => row.place === one.place && row.item === one.item);
      return JSON.stringify(now?.kinds) === JSON.stringify([first, ...also]);
    },
    within: async (client, locks) => {
      if (!sure) return true;
      // Whose the refusal is: the site's, or the part's own where a kind of another item stays on it.
      const { rows: [{ answerer }] } = await client.query<{ answerer: number }>(
        `SELECT ${recordAnswererSql('rec')} AS answerer FROM ${MEMBERSHIPS} rec WHERE rec.id = $1`, [sure.recordId],
      );
      const written = await writeAnswers(client, locks.get(answerer)!.lock, {
        userId: null, logRegionId: null, answers: [sure], contents: new Map(), rule: 'reading',
        ruleStillTakes: async (db) => new Map((await sureOthers(asks, answerer, db)).get(answerer)?.map(a => [keyOf(a), a.answer])),
      });
      return !('refusal' in written);
    },
  };
}

/**
 * Separate what joined a part by an item of `sure`, refusing it, or by one of
 * `others`. Answers the places changed, the new ones among them, how many
 * places were made and how many items refused.
 */
async function separateJoined(
  asks: readonly Asked[], sure: readonly CandidateAnswer[], others: readonly CandidateKey[], isCancelled: () => boolean,
): Promise<{ places: number[]; separated: number; refused: number }> {
  const parted = { places: [] as number[], separated: 0, refused: 0 };
  const items = [...sure, ...others];
  if (items.length === 0) return parted;
  const params = [items.map(one => one.recordId), items.map(one => one.item)];
  const { rows } = await pool.query<Joined>(`${JOINED_BY_ITEM} ORDER BY 1, 2`, params);
  for (const one of rows) {
    if (isCancelled()) break;
    const refusing = sure.find(answer => answer.item === one.item && one.lines.some(line => line.record === answer.recordId));
    const outcome = await separateMembership({
      placeId: one.place, membershipId: one.kinds[0], separatedBy: null, catalogue: partingOf(one, params, asks, refusing),
    });
    if (outcome.refusal) {
      console.log('[Component items] The records of %s stay on the part %d: %s', one.item, one.place, outcome.refusal.error);
      continue;
    }
    parted.places.push(outcome.result!.originalId, outcome.result!.separatedId);
    parted.separated += 1;
    if (refusing) parted.refused += 1;
  }
  return parted;
}

/**
 * Take the items refused for a part or taken back from it off the parts that
 * still hold them, a claimed one aside (`releaseNumberItems`); answers those parts.
 */
async function releaseRefused(siteId: number | undefined, isCancelled: () => boolean): Promise<number[]> {
  const { rows } = await pool.query<{ site: number; numbers: Array<{ ref: string; ordinal: number | null; item: string }> }>(
    `SELECT rec.whole_id AS site, jsonb_agg(jsonb_build_object('ref', rec.external_id, 'ordinal', rec.listing_ordinal, 'item', rec.wikidata_items[1])) AS numbers
       FROM ${MEMBERSHIPS} rec
      WHERE ${partRecordSql('rec')} AND rec.missing_since IS NULL AND cardinality(rec.wikidata_items) = 1
        AND ${itemRefusedSql('rec.experience_id', 'rec.wikidata_items[1]')}
        AND ($1::int IS NULL OR $1 IN (rec.whole_id, rec.experience_id))
      GROUP BY rec.whole_id ORDER BY rec.whole_id`,
    [siteId ?? null],
  );
  const parts: number[] = [];
  for (const { site, numbers } of rows) {
    if (isCancelled()) break;
    // No run is named: under a source that holds its changes the part keeps its item here, and the
    // site's next run, which reads the refusal, files the change for a curator with its changeset.
    const released = await releaseNumberItems(
      site, numbers.map(({ ref, ordinal, item }) => ({ ref, item, ...(ordinal === null ? {} : { ordinal }) })),
      { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null },
    );
    parts.push(...released.parts);
  }
  return parts;
}

/**
 * Take the picture and the text off the parts a kind's record left by the
 * catalogue's separation, where no item, kind or curator's choice stands behind
 * them any more: the kind had put them there. What a curator claimed stays.
 */
async function emptySeparated(siteId: number | undefined, isCancelled: () => boolean): Promise<void> {
  const { rows } = await pool.query<{ site: number; lines: Array<{ ref: string; ordinal: number | null }> }>(
    `SELECT rec.whole_id AS site, jsonb_agg(jsonb_build_object('ref', rec.external_id, 'ordinal', rec.listing_ordinal)) AS lines
       FROM ${MEMBERSHIPS} rec JOIN experiences part ON part.id = rec.experience_id
      WHERE ${partRecordSql('rec')} AND rec.missing_since IS NULL AND NOT ${placeHoldsKindSql('part.id')}
        AND EXISTS (SELECT 1 FROM experience_separations left_it
                     WHERE left_it.original_id = part.id AND left_it.undone_at IS NULL AND ${separatedByCatalogueSql('left_it')})
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own
                         WHERE own.experience_id = part.id AND ${componentRecordSql('own')}
                           AND (own.wikidata_items[1] IS NOT NULL OR ${claimedSql('own', 'wikidata_items')}))
        AND COALESCE(NULLIF(part.image_url, ''), NULLIF(part.subtitle, ''), NULLIF(part.metadata ->> 'wikipediaUrl', ''),
                     NULLIF(part.metadata ->> 'website', '')) IS NOT NULL
        AND ($1::int IS NULL OR $1 IN (rec.whole_id, rec.experience_id))
      GROUP BY rec.whole_id ORDER BY rec.whole_id`,
    [siteId ?? null],
  );
  for (const { site, lines } of rows) {
    if (isCancelled()) break;
    await writeComponentContents(site, lines.map(({ ref, ordinal }) => ({
      ref, ...(ordinal === null ? {} : { ordinal }), imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null,
    })), { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null });
  }
}

/**
 * The items to ask about, or none where Jev or the local Wikidata subset is not
 * there to ask with. A Cancel aborts the read of the subset, which is no failure
 * of the step: nothing is asked then.
 */
async function itemsToAsk(siteId: number | undefined, isCancelled: () => boolean): Promise<Asked[]> {
  if (!jevConfigured() || !(await heldSubset())) return [];
  const held = await readHeldItems({ apartM: SURE_OTHER_DISTANCE_M, siteId, isCancelled }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'AbortError' && isCancelled()) return [];
    throw error;
  });
  return held.map(one => ({ held: one, asked: heldItemAsked(one) }));
}

/** The whole step: the module note says what it does and in which order. */
export const settleHeldItems: SettleHeldItems = async ({ siteId, logId, asksJev, isCancelled }) => {
  const asks = asksJev ? await itemsToAsk(siteId, isCancelled) : [];
  const pass: Pass = { isCancelled, answered: new Set() };
  const readings = asks.length > 0 ? await readWithJev(asks, pass) : { read: 0, left: 0, kept: 0 };
  const waiting = await readAgain(asks, pass);
  const sure = [...(await sureOthers(asks)).values()].flat();
  // The candidate row a refusal is written on, first: the separation writes its refusal in its own transaction.
  const refusing = new Set(sure.map(questionKey));
  await proposeHeldItems(asks.flatMap(({ held }) => (refusing.has(questionKey(held)) ? [held] : [])));
  const joined = await separateJoined(asks, sure, await itemsOfOtherPlaces({ siteId, logId }), isCancelled);
  const { refused } = await answerBySite((site, db) => sureOthers(asks, site, db), 'reading', { isCancelled });
  const released = await releaseRefused(siteId, isCancelled);
  await emptySeparated(siteId, isCancelled);
  return {
    kept: readings.kept, read: pass.answered.size, left: readings.left + waiting,
    refused: refused + joined.refused, separated: joined.separated, released, places: [...new Set([...joined.places, ...released])],
  };
};
