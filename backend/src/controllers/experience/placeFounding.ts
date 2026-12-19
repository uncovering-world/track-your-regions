/**
 * A curator's word on an institution's founding (#3174, ADR-0217 decisions 2
 * and 3), from the curate dialog's Dates section, through the standing's own
 * endpoint (`setExperienceStanding`): set it where the run read none, change
 * a year its item misstates, or take it off a place read as an institution
 * that is not one. The Gemäldegalerie was founded in 1830.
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

import { samePlaceDate, PLACE_FOUNDED, PLACE_STOOD, type PlaceDate } from '@tyr/shared/lifetime';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import type { ExperienceStandingResult } from '../../api/responses/curation.js';
import { withClaimSql } from '../../db/claims.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience, updateExperienceColumns } from '../../db/experienceWriter.js';
import { heldPeriodsOf, refuseAskedFounding, setPlaceFounding } from '../../db/placePeriodsWriter.js';
import { decidedByCurator } from '../../services/sync/standingByRole.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { standingReasons } from '../../types/index.js';
import { sourcedDay } from './kindListingController.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** What a curator sends about a place's founding, and the founding as they saw it. */
export interface FoundingVerdict {
  /** The day it was founded, or null to take the founding off. */
  founded: { year: number; month: number | null; day: number | null } | null;
  reasonCode: CurationReasonCode;
  note?: string;
  expected: { founded: PlaceDate | null };
}

/** The log's name for a standing's start that moved with the founding. */
const STOOD_FROM = 'stoodFrom';

/** A founding as the log keeps it: its date to its precision, or null for none. */
const loggedDate = (date: PlaceDate | null) =>
  (date ? { year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa } : null);


/**
 * The answer, in one transaction under the place's lock. A founding the
 * curator saw that is no longer the one held is refused, as a standing
 * answered first by another curator is, and so is one that changes nothing.
 */
export async function answerFoundingUnderLock(
  experienceId: number, userId: number, logRegionId: number | null, verdict: FoundingVerdict,
): Promise<{ result?: ExperienceStandingResult; refusal?: AnswerRefusal }> {
  if (!standingReasons('founded', false).includes(verdict.reasonCode)) {
    return { refusal: { status: 400, error: 'Choose a reason this answer offers' } };
  }
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locked = await lockExperience<{ gone: boolean }>(client, experienceId, 'gone');
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const held = await heldPeriodsOf(client, experienceId);
    const before = held[PLACE_FOUNDED]?.periods[0]?.from ?? null;
    if (!samePlaceDate(before, verdict.expected.founded)) {
      return await refuse({ status: 409, error: 'Someone else changed the founding first. Reload to see it' });
    }
    const founded = sourcedDay(verdict.founded);
    if (samePlaceDate(before, founded)) {
      return await refuse({ status: 409, error: 'Already answered: nothing here differs from what is recorded' });
    }
    // A standing a curator holds is their word on the building, which no founding moves.
    const written = await setPlaceFounding(
      client, locked.lock, { was: before, now: founded, moves: !decidedByCurator(held[PLACE_STOOD]) }, userId,
    );
    if ('fault' in written) {
      return await refuse({ status: 400, error: 'That day is not one a founding can be on. Choose a day that has passed' });
    }
    await updateExperienceColumns(client, locked.lock, [`curated_fields = ${withClaimSql('experiences', PLACE_FOUNDED)}`], []);
    await refuseAskedFounding(client, locked.lock, userId);
    await logCurationAct(client, {
      experienceId, curatorId: userId, regionId: logRegionId, action: 'edited', reasonCode: verdict.reasonCode,
      details: {
        [PLACE_FOUNDED]: { old: loggedDate(before), new: loggedDate(founded) },
        ...(written.moved ? { [STOOD_FROM]: { old: loggedDate(written.moved.from), new: loggedDate(written.moved.to) } } : {}),
        ...(verdict.note ? { note: verdict.note } : {}),
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, gone: locked.row.gone } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
