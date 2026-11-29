/**
 * Who may answer a run's reading against a corrected World Heritage fact
 * (#2648): a curator whose scope reaches the place on UNESCO's source, as the
 * correction itself asks (`heritageCorrectionController.ts`). The place's
 * other fields are answered by any curator of the place, since every kind of
 * it shows them; the criteria, the area and the Danger List stays are the World
 * Heritage membership's own, so a curator of Places of worship who may answer
 * a run's new name for the Ajanta Caves does not hand their stays back.
 *
 * The permission is resolved before the writer's transaction, as other
 * writers resolve scope (`scopedSourceIds` in `chooseViewsUnderLock`): read
 * under the lock it would check out a second connection while the writer
 * holds its own and the row. What the answer takes is decided under the lock,
 * of the fields still open there (`open` in the accept and decline writers),
 * since which facts are still claimed, and which place a proposal belongs to,
 * change with a correction or a merge.
 */

import { pool } from '../../db/index.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { isHeritageField } from '../../services/sync/heritageWrites.js';
import type { UserRole } from '../../types/auth.js';
import { resolveExperienceScope } from './experienceScope.js';

const FORBIDDEN = 'World Heritage facts are answered by a curator of UNESCO’s list for this place';

/**
 * Whether the caller may answer a World Heritage fact of the place: their
 * scope reaches it on UNESCO's source. An answer that names fields, none of
 * them a heritage fact, asks nothing.
 */
export async function mayAnswerHeritage(
  experienceId: number, userId: number, fields: readonly string[] | 'all',
): Promise<boolean> {
  if (fields !== 'all' && !fields.some(isHeritageField)) return true;
  const user = await pool.query<{ role: UserRole }>('SELECT role FROM users WHERE id = $1', [userId]);
  const role = user.rows[0]?.role;
  if (!role) return false;
  return (await resolveExperienceScope(userId, role, experienceId, UNESCO_SOURCE_ID)).permitted;
}

/**
 * Why an answer may not take the fields still open under the lock: none is
 * left (someone answered while the request was in flight), or one is a World
 * Heritage fact the caller may not answer (403). Undefined when it may.
 */
export function openAnswerRefusal(
  open: readonly string[], heritageAllowed: boolean,
): { status?: number; error: string } | undefined {
  if (open.length === 0) return { error: 'None of the requested fields is still an open conflict' };
  if (!heritageAllowed && open.some(isHeritageField)) return { status: 403, error: FORBIDDEN };
  return undefined;
}
