/** A curator certifies a particular set under the group's part and region locks (ADR-0269). */
import type { PoolClient } from 'pg';
import type { LockedExperience } from './experienceWriter.js';
import { logCurationAct } from './curationLogWriter.js';
import { createError } from '../middleware/errorHandler.js';

export async function writeGroupCertification(
  client: PoolClient, whole: LockedExperience, members: readonly number[], certified: boolean,
  curatorId: number, regionId: number | null,
) {
  const ids = [...members].sort((a, b) => a - b);
  const changed = await client.query(certified
    ? `INSERT INTO group_certifications (whole_id, members)
       SELECT $1::int, $2::int[] WHERE certifiable_members($1) = $2
       ON CONFLICT DO NOTHING`
    : 'DELETE FROM group_certifications WHERE whole_id = $1 AND members = $2::int[]',
  [whole.id, ids]);
  if (!changed.rowCount) {
    throw createError('Review the current parts. Progress needs a complete group of visible, individual places outside World Heritage.', 409);
  }
  await client.query('SELECT refresh_whole_counted(ARRAY[$1::int])', [whole.id]);
  await logCurationAct(client, {
    experienceId: whole.id, curatorId, regionId, action: 'edited',
    details: { groupCertification: { certified, members: ids } },
  });
  return { certified };
}
