/**
 * Taking a work a curator placed off the place again (#3741), from the act's
 * own row of the place's history: *Book of Kells is shown here*, answered on
 * its review card or added on the place. The link is as it was before the act
 * (`takeWorkOff`), and where the act answered "Where is this shown?", the
 * question is asked again.
 */

import { logCurationAct, membershipRead } from '../../db/curationLogWriter.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { inTransaction } from '../../db/index.js';
import { askUnplacedWorkAgain } from '../../db/unplacedWorkWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { takeWorkOff, type LinkBefore } from './workWriter.js';

/** What a `work_placed` row keeps: the work, and its link before the act, absent where the row is older than that note. */
interface Placed { workId: number; was?: LinkBefore | null }

/**
 * Take back the act of row `logId` of the place's history, refused where a later act on the same work came after it.
 * It is logged under the region of the act, whoever the caller is: a history is read by region, and whoever reads the
 * one has to read the other, or the act would look as if it stood.
 */
export async function takeBackWorkPlacement(experienceId: number, logId: number, caller: Express.User): Promise<void> {
  await inTransaction(async (client) => {
    const held = await lockExperience(client, experienceId);
    if (!held) throw notFound('Experience not found');
    const { rows: [act] } = await client.query<{ details: Placed; region_id: number | null; record_id: number | null; kind_id: number | null; answered: boolean }>(
      `SELECT cl.details, cl.region_id, cl.record_id, cl.kind_id, EXISTS (
                SELECT 1 FROM experience_curation_log later
                 WHERE later.experience_id = cl.experience_id AND later.id > cl.id
                   AND later.action IN ('work_placed', 'work_taken_off')
                   AND later.details->'workId' = cl.details->'workId') AS answered
         FROM experience_curation_log cl WHERE cl.id = $1 AND cl.experience_id = $2 AND cl.action = 'work_placed'`,
      [logId, experienceId],
    );
    const { workId, was = null } = act.details;
    const taken = act.answered ? null : await takeWorkOff(client, held.lock, workId, was, caller.id);
    if (!taken) throw createError('This was already taken back.', 409);
    await askUnplacedWorkAgain(client, taken.item);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, action: 'work_taken_off', regionId: act.region_id,
      membership: membershipRead({ membership_id: act.record_id, kind_id: act.kind_id }),
      details: { workId, item: taken.item, name: taken.name, restores: { logId } },
    });
  });
}
