/**
 * The sites a place stood at before (#2893), as the curate dialog's Dates
 * section lists and changes them: a curator adds one by hand or takes one off.
 * A source's view is answered on the review page, as any held list is
 * (`answerHeldPeriod`).
 */

import {
  getExperiencesByIdPastPositions,
  postExperiencesByIdPastPositions,
  type ClosuresChanged,
  type PastPositionChangeBody,
  type PlacePastPositions,
} from './curatorClient.generated';

export type { PastPosition, PastPositionChangeBody, PastSite, PlacePastPositions } from './curatorClient.generated';

/** The place's past positions, in time order, each with the region its site lies in and whose word it is. */
export async function fetchPastPositions(experienceId: number): Promise<PlacePastPositions> {
  return getExperiencesByIdPastPositions(experienceId);
}

/** Add a site the place stood at, with its days, or take one off. */
export async function changePastPosition(experienceId: number, body: PastPositionChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdPastPositions(experienceId, body);
}
