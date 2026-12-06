/**
 * A curator taking back the Wikidata item confirmed for a World Heritage
 * component (#1317).
 * POST /api/experiences/:id/component-items/:recordId/take-back
 *
 * The confirmation (#1314) wrote the item on the component's record — a
 * part's in its site, or a site's of its own list line — as the curator's
 * choice: `wikidata_items`, with a claim on it among that record's claims
 * (ADR-0200), and what the item gave a part: its picture, credit, description
 * and article. The take-back is the way back a merge has (ADR-0086): the item
 * and its claim come off, and the picture, the description and the article
 * come off with them where no curator has claimed the field since — a part
 * with no item has no run-written picture or description, so an unclaimed one
 * is the confirmation's; the candidate is open again (#1336), so the
 * component is asked about on the card with it at once — a no or a second yes
 * there is the answer on record — and the component is searched again on the
 * finder's next pass, since it has no item. Only a confirmation is taken back:
 * an item a run recorded off the component's reference carries no claim, and
 * is the source's to change.
 *
 * Under the place the record answers under (`recordAnswererSql`), the one the
 * card answered it on, in the scope the confirmation had: the World Heritage
 * membership's source of the site the record is in, falling back to the place
 * as a whole where it has none. The request names the item the history
 * showed: a history read before another curator took that item back and
 * confirmed a different one cannot take the newer one off.
 */

import type { z } from 'zod/v4';
import type { PointItemTakenBack } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { claimedSql } from '../../db/claims.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { MEMBERSHIPS, componentRecordSql, recordAnswererSql, siteMembershipSql } from '../../db/membership.js';
import type { componentRecordParamsSchema, takeBackPointItemBodySchema } from '../../types/index.js';
import { releaseRecordItem, reopenConfirmed } from './componentItemAnswers.js';
import { resolveExperienceScope } from './experienceScope.js';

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
      `SELECT pl.name, rec.wikidata_items[1] AS wikidata_item, ${claimedSql('rec', 'wikidata_items')} AS claimed,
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

    const item = record.wikidata_item;
    const cleared = await releaseRecordItem(client, lock, recordId);
    await reopenConfirmed(client, lock, { recordId, item });
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'component_item_taken_back', regionId: logRegionId,
      details: { recordId, point: record.name, item, label: record.label, cleared },
    });
    await client.query('COMMIT');
    return { result: { recordId, item, cleared } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

export async function takeBackPointItem(
  { params: { id, recordId }, body, caller }: {
    params: z.output<typeof componentRecordParamsSchema>; body: z.output<typeof takeBackPointItemBodySchema>; caller: Express.User;
  },
): Promise<PointItemTakenBack> {
  // The source of the site's World Heritage membership, as the confirmation
  // was scoped; the place as a whole where there is none.
  const found = await pool.query<{ source_ids: number[] | null }>(
    `SELECT (SELECT array_agg(DISTINCT m.source_id) FROM ${MEMBERSHIPS} m
              WHERE ${siteMembershipSql('m', 'rec')}) AS source_ids
       FROM ${MEMBERSHIPS} rec
      WHERE rec.id = $1 AND ${componentRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
    [recordId, id],
  );
  const row = found.rows[0];
  if (!row) throw notFound('No component of this place has that record');
  let logRegionId: number | null = null;
  let permitted = false;
  for (const sourceId of row.source_ids?.length ? row.source_ids : ['place' as const]) {
    const scope = await resolveExperienceScope(caller.id, caller.role, id, sourceId);
    if (scope.permitted) { ({ permitted, logRegionId } = scope); break; }
  }
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const outcome = await takeBackRecordItemUnderLock(recordId, id, caller.id, logRegionId, body.item);
  if (outcome.refusal) {
    const { status, ...rest } = outcome.refusal;
    throw new Refusal(status, rest);
  }
  return outcome.result!;
}
