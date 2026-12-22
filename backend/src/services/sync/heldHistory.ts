/**
 * The history of a World Heritage Site the catalogue already holds as former
 * and this model has not written yet (#2648): no inscription row, as on the
 * first run after migration 269, which emptied the three tables while the
 * memberships stayed. The run reads its history from Wikidata as it reads a
 * delisted site's it takes in (`delistedSites.ts`): Liverpool, held as former
 * with no dates, gets its listing of 2004 – 21 July 2021 and its stay from 2012.
 *
 * Only the history is written, through the gate onto the site's UNESCO
 * membership under the place's lock (`writeHeritage`). Nothing else of the
 * place is touched: UNESCO's description and parts stay as they are, which
 * taking the site in again from Wikidata would overwrite. A listing a curator
 * ended stays as they ended it (`listingsOf`), and the ended listing keeps the
 * membership former (`listing_derives_membership()`).
 */

import { pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heritageOf } from '../../db/heritageWriter.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import type { ChangeSetResult } from './changeSet.js';
import { GATE, PLACE_HELD } from './experienceUpsert.js';
import { withFiled } from './gate.js';
import { decideHeritage, UNESCO_SOURCE_ID, writeHeritage, type HeritageReading } from './heritageWrites.js';

/** The held record a history is written onto. */
export interface HeldRecord { recordId: number; experienceId: number }

const NOTHING_ELSE: ChangeSetResult = { changeType: 'unchanged', changedFields: [], significance: null, curatedConflicts: [], heldFields: [] };

/** Write a held former site's history, or in a preview only decide it, and answer the change set it files. */
export async function writeHeldHistory(
  record: HeldRecord, reading: HeritageReading, options: { dryRun?: boolean } = {},
): Promise<{ experienceId: number; name: string; changeSet: ChangeSetResult }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await lockExperience<{ id: number; name: string }>(client, record.experienceId, 'id, name');
    // The hold as the upsert reads it, off the place as `e` and the run's own membership as `sm`.
    const gate = (await client.query<{ gated: boolean; held: boolean; claimed: string[] | null }>(
      `SELECT ${GATE} AS gated, ${PLACE_HELD} AS held, sm.curated_fields AS claimed
         FROM experiences e JOIN ${MEMBERSHIPS} sm ON sm.experience_id = e.id
        WHERE e.id = $2 AND sm.id = $3`,
      [UNESCO_SOURCE_ID, record.experienceId, record.recordId],
    )).rows[0];
    if (!locked || !gate) throw new Error(`The held record ${record.recordId} is not on place ${record.experienceId}`);
    const asked = { gated: gate.gated, held: gate.held, claimed: gate.claimed ?? [] };
    const decision = options.dryRun
      ? decideHeritage(await heritageOf(client, record.recordId), reading, asked)
      : await writeHeritage(client, locked.lock, record.recordId, reading, asked);
    await client.query(options.dryRun ? 'ROLLBACK' : 'COMMIT');
    return { experienceId: record.experienceId, name: locked.row.name, changeSet: withFiled(NOTHING_ELSE, decision) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
