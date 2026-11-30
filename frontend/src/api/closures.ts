/**
 * A place's closures and seasons, as a curator answers and keeps them (#2649,
 * mocks C6 and C7): the answer to a proposal OpenStreetMap's opening hours
 * made, and the curate dialog's list with its end, correction and removal.
 */

import {
  getExperiencesByIdClosures, postExperiencesByIdClosures, postExperiencesByIdSeasons, postExperiencesByIdTimeProposals,
  type ClosureChangeBody, type ClosuresChanged, type PlaceClosuresAndSeasons, type SeasonChangeBody,
  type TimeProposalAnswerBody, type TimeProposalAnswered,
} from './client.generated';

export type {
  ClosureChangeBody, ClosuresChanged, PlaceClosure, PlaceClosuresAndSeasons, PlaceSeason, SeasonChangeBody,
  TimeProposal, TimeProposalAnswerBody, TimeProposalAnswered,
} from './client.generated';

/** Confirm a proposed closure or season, completed where the curator gives more, or refuse it. */
export async function answerTimeProposal(experienceId: number, body: TimeProposalAnswerBody): Promise<TimeProposalAnswered> {
  return postExperiencesByIdTimeProposals(experienceId, body);
}

/** The place's closures and seasons, each with where it was read and who confirmed it. */
export async function fetchPlaceClosures(experienceId: number): Promise<PlaceClosuresAndSeasons> {
  return getExperiencesByIdClosures(experienceId);
}

/** End one of the place's closures, or correct its reason and end. */
export async function changePlaceClosure(experienceId: number, body: ClosureChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdClosures(experienceId, body);
}

/** Correct the months of one of the place's seasons, or remove it. */
export async function changePlaceSeason(experienceId: number, body: SeasonChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdSeasons(experienceId, body);
}
