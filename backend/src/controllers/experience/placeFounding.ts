/**
 * A curator's word on an institution's founding (#3174, ADR-0217 decisions 2
 * and 3), from the curate dialog's Dates section, as a dated fact of the
 * place (`founded`, `datedFacts.ts`, ADR-0302): set it where the run read
 * none, change a year its item misstates, or take it off a place read as an
 * institution that is not one. The Gemäldegalerie was founded in 1830.
 *
 * The founding is written as the curator's list (`setPlaceFounding`), so a run
 * that reads another keeps it (`decidedByCurator`), and the place claims it
 * (`founded` in its claims), so a founding taken off stays off: the run reads
 * the claim as the curator's empty list (`placeStandingsOf`). A source's view
 * the run held back is settled with it (`refuseAskedFounding`). A standing
 * the old founding started, the run's reading of it, moves with it
 * (`standingFromFounding`): the Gemäldegalerie corrected from 1930 to 1830
 * stands from 1830, not "in this building since 1930". A curator's standing,
 * a start of the building's own and every standing on a founding taken off
 * are left as they stand.
 *
 * The log names the act as a correction of the place's own field by hand
 * (`edited`), as a work's made date and a World Heritage site's Danger List
 * stays are, with the founding before and after, and the standing's start
 * where it moved (`stoodFrom`).
 */

import type { PoolClient } from 'pg';
import { PLACE_FOUNDED, PLACE_STOOD } from '@tyr/shared/lifetime';
import { withClaimSql } from '../../db/claims.js';
import { updateExperienceColumns, type LockedExperience } from '../../db/experienceWriter.js';
import { heldPeriodsOf, refuseAskedFounding, setPlaceFounding } from '../../db/placePeriodsWriter.js';
import { decidedByCurator } from '../../services/sync/standingByRole.js';
import type { DatedFactMove, DatedFactRefusal } from './datedFacts.js';
import { loggedDate } from './kindStart.js';

/** Write a curator's founding under the place's lock, or take it off, with what moves with it; the log names a standing that moved. */
export async function writeFounding(
  client: PoolClient, lock: LockedExperience, { was, now }: DatedFactMove, curatorId: number,
): Promise<{ refusal: DatedFactRefusal } | { moved: Record<string, unknown> }> {
  // A standing a curator holds is their word on the building, which no founding moves.
  const moves = !decidedByCurator((await heldPeriodsOf(client, lock.id))[PLACE_STOOD]);
  const written = await setPlaceFounding(client, lock, { was: was?.from ?? null, now: now?.from ?? null, moves }, curatorId);
  if ('fault' in written) {
    return { refusal: { status: 400, error: 'That day is not one a founding can be on. Choose a day that has passed' } };
  }
  await updateExperienceColumns(client, lock, [`curated_fields = ${withClaimSql('experiences', PLACE_FOUNDED)}`], []);
  await refuseAskedFounding(client, lock, curatorId);
  return { moved: written.moved ? { stoodFrom: { old: loggedDate(written.moved.from), new: loggedDate(written.moved.to) } } : {} };
}
