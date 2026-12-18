/**
 * When a place stood in ruins (#3135, ADR-0267), as the curate dialog's Dates
 * section lists and changes them: a curator adds a ruin, dates or ends one,
 * or takes one off. A ruin is a condition of the place, never an end.
 */

import {
  getExperiencesByIdRuins, postExperiencesByIdRuins,
  type ClosuresChanged, type PlaceRuins, type RuinChangeBody,
} from './client.generated';

export type { PlaceRuins, Ruin, RuinChangeBody } from './client.generated';

/** The place's ruins, in time order, each with whose word it is. */
export async function fetchRuins(experienceId: number): Promise<PlaceRuins> {
  return getExperiencesByIdRuins(experienceId);
}

/** Add a ruin, date or end one, or take one off. */
export async function changeRuin(experienceId: number, body: RuinChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdRuins(experienceId, body);
}
