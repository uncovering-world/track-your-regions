/**
 * A curator taking back the Wikidata item confirmed for a World Heritage
 * component (#1317).
 * POST /api/experiences/:id/component-items/:recordId/take-back
 *
 * The confirmation (#1314) wrote the item on the component's record — a
 * part's in its site, or a site's of its own list line — as the curator's
 * choice: `wikidata_items`, with a claim on it among that record's claims
 * (ADR-0200), and what the item gave a part: its picture, credit, description,
 * article and website. The take-back is the way back a merge has (ADR-0086): the item
 * and its claim come off, and the picture, the description, the article and
 * the website come off with them where no curator has claimed the field since — a part
 * with no item has no run-written picture or description, so an unclaimed one
 * is the confirmation's; the candidate is open again (#1336), so the
 * component is asked about on the card with it at once — a no or a second yes
 * there is the answer on record — and the component is searched again on the
 * finder's next pass, since it has no item. No run gives it that item by its
 * World Heritage number either (`db/componentItemRefusal.ts`, #3428). Only a confirmation is taken back:
 * an item a run recorded off the component's reference carries no claim, and
 * is the source's to change.
 *
 * Under the place the record answers under (`recordAnswererSql`), the one the
 * card answered it on, in the scope the confirmation had: the World Heritage
 * membership's source of the site the record is in, falling back to the place
 * as a whole where it has none. The request names the item the history
 * showed: a history read before another curator took that item back and
 * confirmed a different one cannot take the newer one off.
 *
 * The catalogue's refusal of a candidate on Jev's reading (#3139, ADR-0271) is
 * taken back the same way, from its history row:
 * POST /api/experiences/:id/component-items/:recordId/refusal/take-back
 * The candidate is open again, marked so that only a curator answers it again;
 * an item refused as another place though it states the component's number
 * (ADR-0301) is the run's to give again.
 * A curator's refusal is not taken back.
 */

import type { z } from 'zod/v4';
import type { CatalogueRefusalTakenBack, PointItemTakenBack } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { lockPartRows } from '../../db/partFieldsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { claimedSql } from '../../db/claims.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { MEMBERSHIPS, componentRecordSql, recordAnswererSql, siteMembershipSql } from '../../db/membership.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import type { componentRecordParamsSchema, takeBackPointItemBodySchema } from '../../types/index.js';
import { releaseRecordItem, reopenCatalogueRefusal, reopenConfirmed } from './componentItemAnswers.js';
import { readRemainingChoice, refuseChangedChoice } from './partItemContent.js';
import { resolveExperienceScope } from './experienceScope.js';

/** What a release hands a part to, where another site's record of it holds a curator's choice. */
type RemainingChoice = Awaited<ReturnType<typeof readRemainingChoice>>;

interface TakeBackRefusal {
  status: number;
  error: string;
}

/** The record as the take-back finds it under the lock, with the label the candidate was confirmed under. */
interface ConfirmedRecord {
  name: string | null;
  wikidata_item: string | null;
  claimed: boolean;
  label: string | null;
  part_id: number;
}

/**
 * Take the confirmed item off one component's record, under the lock of the
 * place it answers under. Refuses, changing nothing, a record that place does
 * not answer for, one with no item, one whose item is a run's rather than a
 * curator's, and one holding a different item than the caller saw.
 */
export async function takeBackRecordItemUnderLock(
  recordId: number,
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  expectedItem: string,
  remaining?: RemainingChoice,
): Promise<{ result?: PointItemTakenBack; refusal?: TakeBackRefusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (status: number, error: string): Promise<{ refusal: TakeBackRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal: { status, error } };
    };
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse(404, 'Experience not found');
    const { lock } = locked;

    const found = await client.query<ConfirmedRecord>(
      `SELECT pl.name, rec.experience_id AS part_id, rec.wikidata_items[1] AS wikidata_item, ${claimedSql('rec', 'wikidata_items')} AS claimed,
              (SELECT p.item_label FROM experience_component_item_proposals p
                WHERE p.record_id = rec.id AND p.wikidata_item = rec.wikidata_items[1]
                ORDER BY p.id DESC LIMIT 1) AS label
         FROM ${MEMBERSHIPS} rec JOIN experiences pl ON pl.id = rec.experience_id
        WHERE rec.id = $1 AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
      [recordId, experienceId],
    );
    const record = found.rows[0];
    if (!record) return await refuse(404, 'No component of this place has that record');
    if (record.wikidata_item === null) return await refuse(409, 'This component has no item to take back');
    if (!record.claimed) {
      return await refuse(409, "This component's item was recorded by a run off its reference, not confirmed by a curator — nothing to take back");
    }
    if (record.wikidata_item !== expectedItem) {
      return await refuse(409, 'This component now holds a different item than the one shown — reload the history');
    }

    // The part's row after the site's, as a save takes them, so the other site's choice read next is settled.
    await lockPartRows(client, [record.part_id]);
    await refuseChangedChoice(client, recordId, remaining?.choice);
    const item = record.wikidata_item;
    const changed = await releaseRecordItem(client, lock, recordId, remaining?.content);
    // With another site's choice standing (checked above), the part's fields changed to that
    // choice's item rather than coming off: named apart, so the history says which.
    const [cleared, followed] = remaining ? [[], changed] : [changed, []];
    await reopenConfirmed(client, lock, { recordId, item });
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'component_item_taken_back', regionId: logRegionId,
      details: { recordId, point: record.name, item, label: record.label, cleared, followed },
    });
    await client.query('COMMIT');
    return { result: { recordId, item, cleared, followed } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** A candidate as the take-back of a refusal finds it under the lock. */
interface RefusedCandidate {
  name: string | null;
  label: string;
  answer: string | null;
  by_catalogue: boolean;
  holds_item: boolean;
}

/**
 * Take back the catalogue's refusal of one candidate of a component (#3139,
 * ADR-0271), under the lock of the place the component's record answers
 * under: the candidate is open again and marked taken back, so the card asks
 * about it and only a curator answers it again. Refuses, changing nothing, a
 * candidate that place does not answer for, one no longer refused (taken back
 * meanwhile), and a curator's refusal, which stays as it is.
 */
export async function takeBackCatalogueRefusalUnderLock(
  recordId: number,
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  item: string,
): Promise<{ result?: CatalogueRefusalTakenBack; refusal?: TakeBackRefusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (status: number, error: string): Promise<{ refusal: TakeBackRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal: { status, error } };
    };
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse(404, 'Experience not found');
    const { lock } = locked;

    const found = await client.query<RefusedCandidate>(
      `SELECT pl.name, p.item_label AS label, p.answer, p.answered_by_catalogue AS by_catalogue,
              rec.wikidata_items[1] IS NOT NULL AS holds_item
         FROM experience_component_item_proposals p
         JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
         JOIN experiences pl ON pl.id = rec.experience_id
        WHERE p.record_id = $1 AND p.wikidata_item = $2 AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $3`,
      [recordId, item, experienceId],
    );
    const candidate = found.rows[0];
    if (!candidate) return await refuse(404, 'No component of this place has that candidate');
    if (candidate.answer !== 'refused') {
      return await refuse(409, 'This candidate is no longer refused — reload the history');
    }
    if (!candidate.by_catalogue) return await refuse(409, "A curator refused this candidate, and a curator's no stays");
    // A component that holds an item is asked about no candidate, so the one reopened would wait unseen.
    if (candidate.holds_item) {
      return await refuse(409, `${candidate.name} already has an item — take that back first, then this refusal`);
    }

    await reopenCatalogueRefusal(client, lock, { recordId, item });
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'component_item_taken_back', regionId: logRegionId,
      details: { recordId, point: candidate.name, item, label: candidate.label, refusal: true },
    });
    await client.query('COMMIT');
    return { result: { recordId, item } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * Whether the caller may write on a component's record, and the region the act
 * is logged under: in the scope of the source of its site's World Heritage
 * membership, as a confirmation was scoped, else of the place as a whole,
 * read on the place the record answers under. Throws a 404 for a record that
 * place does not answer for.
 */
export async function componentRecordPermission(
  caller: Express.User, recordId: number, answerer: number,
): Promise<{ permitted: boolean; logRegionId: number | null }> {
  const found = await pool.query<{ source_ids: number[] | null }>(
    `SELECT (SELECT array_agg(DISTINCT m.source_id) FROM ${MEMBERSHIPS} m
              WHERE ${siteMembershipSql('m', 'rec')}) AS source_ids
       FROM ${MEMBERSHIPS} rec
      WHERE rec.id = $1 AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
    [recordId, answerer],
  );
  const row = found.rows[0];
  if (!row) throw notFound('No component of this place has that record');
  for (const sourceId of row.source_ids?.length ? row.source_ids : ['place' as const]) {
    const scope = await resolveExperienceScope(caller.id, caller.role, answerer, sourceId);
    if (scope.permitted) return scope;
  }
  return { permitted: false, logRegionId: null };
}

/** The scope of a write on a component's record (`componentRecordPermission`), or a 403. */
export async function componentRecordScope(
  caller: Express.User, recordId: number, answerer: number,
): Promise<{ logRegionId: number | null }> {
  const { permitted, logRegionId } = await componentRecordPermission(caller, recordId, answerer);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return { logRegionId };
}

export async function takeBackPointItem(
  { params: { id, recordId }, body, caller }: {
    params: z.output<typeof componentRecordParamsSchema>; body: z.output<typeof takeBackPointItemBodySchema>; caller: Express.User;
  },
): Promise<PointItemTakenBack> {
  const { logRegionId } = await componentRecordScope(caller, recordId, id);
  // A part whose record in another site holds a curator's choice takes that item's fields: read before the lock (#1944).
  const remaining = await readRemainingChoice(recordId, pool);
  const outcome = await takeBackRecordItemUnderLock(recordId, id, caller.id, logRegionId, body.item, remaining);
  if (outcome.refusal) {
    const { status, ...rest } = outcome.refusal;
    throw new Refusal(status, rest);
  }
  // An outline read off the item taken back goes with it: the parts of the
  // place the record answers under are read after the response (#3293).
  readOutlinesAfterCommit([id]);
  return outcome.result!;
}

export async function takeBackCatalogueRefusal(
  { params: { id, recordId }, body, caller }: {
    params: z.output<typeof componentRecordParamsSchema>; body: z.output<typeof takeBackPointItemBodySchema>; caller: Express.User;
  },
): Promise<CatalogueRefusalTakenBack> {
  const { logRegionId } = await componentRecordScope(caller, recordId, id);
  const outcome = await takeBackCatalogueRefusalUnderLock(recordId, id, caller.id, logRegionId, body.item);
  if (outcome.refusal) {
    const { status, ...rest } = outcome.refusal;
    throw new Refusal(status, rest);
  }
  return outcome.result!;
}
