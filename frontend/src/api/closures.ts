/**
 * A place's closures and seasons, as a curator answers and keeps them (#2649,
 * mocks C6 and C7): the answer to a proposal OpenStreetMap's opening hours
 * made, and the curate dialog's list with its entry by hand, end, correction
 * and removal, each of the place or of a named part of it (#3378).
 */

import {
  getExperiencesByIdClosures,
  postExperiencesByIdClosures,
  postExperiencesByIdSeasons,
  postExperiencesByIdTimeProposals,
  type ClosureChangeBody,
  type ClosuresChanged,
  type PlaceClosuresAndSeasons,
  type SeasonChangeBody,
  type TimeProposalAnswerBody,
  type TimeProposalAnswered,
} from './curatorClient.generated';

export type {
  ClosureChangeBody,
  ClosuresChanged,
  PlaceClosure,
  PlaceClosuresAndSeasons,
  PlaceSeason,
  SeasonChangeBody,
  TimeProposal,
  TimeProposalAnswerBody,
  TimeProposalAnswered,
} from './curatorClient.generated';

/** Confirm a proposed closure or season, completed where the curator gives more, or refuse it. */
export async function answerTimeProposal(experienceId: number, body: TimeProposalAnswerBody): Promise<TimeProposalAnswered> {
  return postExperiencesByIdTimeProposals(experienceId, body);
}

/** The place's closures and seasons, each with where it was read and who confirmed it. */
export async function fetchPlaceClosures(experienceId: number): Promise<PlaceClosuresAndSeasons> {
  return getExperiencesByIdClosures(experienceId);
}

/** Add a closure of the place or of a part of it, end one, or correct it. */
export async function changePlaceClosure(experienceId: number, body: ClosureChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdClosures(experienceId, body);
}

/** Add a season of the place or of a part of it, correct one, or remove it. */
export async function changePlaceSeason(experienceId: number, body: SeasonChangeBody): Promise<ClosuresChanged> {
  return postExperiencesByIdSeasons(experienceId, body);
}
