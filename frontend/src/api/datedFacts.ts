/**
 * The dated facts of a place a curator corrects, as the curate dialog's Dates
 * section lists and changes them (#3353, ADR-0302): when it stood in ruins,
 * when a place of worship was not in worship, what it was used as, when it
 * was founded, when it became what a kind offers it as, when a World Heritage
 * Site stood on the Danger List and until when the place stood. One read holds
 * them all, and one call adds a period of a fact, dates or ends one, or takes
 * one off.
 */

import {
  getExperiencesByIdDatedFacts,
  postExperiencesByIdDatedFacts,
  type ClosuresChanged,
  type DatedFactChangeBody,
  type PlaceDatedFacts,
} from './curatorClient.generated';

export type { DatedFactChangeBody, HeldDatedFact, Period, PlaceDatedFacts } from './curatorClient.generated';

/** The place's periods of every dated fact, whose word each list is, and what may be added to it. */
export async function fetchDatedFacts(experienceId: number): Promise<PlaceDatedFacts> {
  return getExperiencesByIdDatedFacts(experienceId);
}

/** Add a period, date or end one, or take one off: `seen`, the period as it was read, says which. */
export async function changeDatedFact(experienceId: number, body: DatedFactChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdDatedFacts(experienceId, body);
}
