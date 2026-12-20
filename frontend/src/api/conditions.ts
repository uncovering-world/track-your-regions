/**
 * A place's conditions, as the curate dialog's Dates section lists and
 * changes them: when it stood in ruins (#3135, ADR-0267) and when, a place of
 * worship, it was not in worship (#3254, ADR-0274). A curator adds a period,
 * dates or ends one, or takes one off. A condition is never an end.
 */

import {
  getExperiencesByIdNotInWorship, getExperiencesByIdRuins, postExperiencesByIdNotInWorship, postExperiencesByIdRuins,
  type ClosuresChanged, type NotInWorshipChangeBody, type PlaceCondition, type RuinChangeBody,
} from './client.generated';

export type { ConditionPeriod, PlaceCondition } from './client.generated';

/** Which condition: the place's ruins, or its spans not in worship. */
export type ConditionName = 'ruined' | 'secular';

/** A change to either condition, its reasons the condition's own. */
export type ConditionChangeBody = RuinChangeBody | NotInWorshipChangeBody;

/** The place's periods of the condition, in time order, each with whose word it is. */
export async function fetchCondition(experienceId: number, says: ConditionName): Promise<PlaceCondition> {
  return says === 'ruined' ? getExperiencesByIdRuins(experienceId) : getExperiencesByIdNotInWorship(experienceId);
}

/** Add a period of the condition, date or end one, or take one off: the endpoint refuses a reason its act does not offer. */
export async function changeCondition(experienceId: number, says: ConditionName, body: ConditionChangeBody): Promise<ClosuresChanged> {
  return says === 'ruined'
    ? postExperiencesByIdRuins(experienceId, body as RuinChangeBody)
    : postExperiencesByIdNotInWorship(experienceId, body as NotInWorshipChangeBody);
}
