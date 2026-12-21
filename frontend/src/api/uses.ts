/**
 * A place's uses, as the curate dialog's Dates section lists and changes them
 * (#3133): what the place was used as, each a type of a kind it is in. A
 * curator adds a use, dates or renames one, or takes one off.
 */

import { getExperiencesByIdUses, postExperiencesByIdUses, type ClosuresChanged, type PlaceUses, type UseChangeBody } from './client.generated';

export type { PlaceUse, PlaceUses, UseChangeBody } from './client.generated';

/** The place's uses in time order, whose word they are, and what a use may be named. */
export async function fetchUses(experienceId: number): Promise<PlaceUses> {
  return getExperiencesByIdUses(experienceId);
}

/** Add a use, date or rename one, or take one off: the endpoint refuses a use no kind of the place names. */
export async function changeUse(experienceId: number, body: UseChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdUses(experienceId, body);
}
