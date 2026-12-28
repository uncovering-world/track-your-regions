/**
 * A work a curator says is shown at a place, hung there in their name: by the
 * answer to where a famous work is shown (ADR-0345), or from the place's own
 * window (#3741). One act of the place's history either way, `work_placed`,
 * which its undo reads.
 */

import { LINK_PERIODS_FIELD } from '@tyr/shared/lifetime';
import type { PoolClient } from 'pg';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { hereBy, linkViewOf } from '../../db/linkPeriodsWriter.js';
import { recordHeldAnswers } from './heldDecisions.js';
import { placeWorkByHand, type WorkToPlace } from './workWriter.js';

export interface HungAt {
  lock: LockedExperience;
  /** The place's record in the kind the work is placed under. */
  membership: { id: number; kindId: number };
  curatorId: number;
  /** The region the curator's word came from; none where it reaches every one. */
  regionId?: number | null;
  /** The source whose reading of the link the curator answers, and the run that read it. */
  source: { id: number; syncLogId: number | null };
}

/** Hang `work` at the place under its lock, and keep the act. Answers the work's id. */
export async function hangWork(client: PoolClient, work: WorkToPlace, at: HungAt): Promise<{ workId: number; made: boolean }> {
  const { workId, made, linkId, left, before } = await placeWorkByHand(client, at.lock, at.membership.id, work, at.curatorId);
  // The source still says the work left: the curator has just answered that, so its next run does not ask it.
  // The run compares its own reading, which another source's or a curator's periods on the link may differ from.
  if (left.length > 0) {
    const read = await linkViewOf(client, linkId, at.source.id);
    await recordHeldAnswers(client, at.lock.id, at.curatorId, 'refused',
      [{ row: { kind: 'treasures', ref: work.item, name: work.name, field: LINK_PERIODS_FIELD }, value: hereBy(read) ? left : read }],
      at.source.syncLogId);
  }
  await logCurationAct(client, {
    experienceId: at.lock.id, curatorId: at.curatorId, action: 'work_placed', membership: at.membership,
    ...(at.regionId === undefined ? {} : { regionId: at.regionId }),
    details: { workId, item: work.item, name: work.name, was: before },
  });
  return { workId, made };
}
