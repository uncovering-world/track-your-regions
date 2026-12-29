/**
 * A crowded city, as a curator reads it (ADR-0180, #2282, #2358): the types of
 * the window over a region's places of a kind and type and of one place in its
 * own circle, and the read the review page makes itself, every crowded city by
 * region, kind and type (#3084). The window's own calls, its reads and the
 * answers, are `crowdingAnswers.ts`, which only the window's chunk loads.
 */

import {
  getExperiencesReviewCrowdingGroups,
  type CrowdedGroups,
  type CrowdingAnswersBodyAnswersItem,
} from './curatorClient.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066).
export type {
  CrowdedGroups,
  CrowdedGroupsGroupsItem as CrowdedGroup,
  CrowdingAnswered,
  CrowdingGroup,
  CrowdingGroupPlace,
  CrowdingPlaceView,
  CrowdingPlaceViewAroundItem as CrowdingAroundPlace,
} from './curatorClient.generated';

/** One place's answer: keep it in the list or the shadow, publish it to the rule, refuse it, or hand it back to the rule. */
export type CrowdingAnswer = CrowdingAnswersBodyAnswersItem['answer'];
export type CrowdingAnswerRow = CrowdingAnswersBodyAnswersItem;

/**
 * Every crowded city, each region, kind and type in which the rule shadows a
 * place (#3084), which the queue's sections do not ask about; within a region
 * where one is named (#2349), or the places no region places for `none`.
 */
export function fetchCrowdedGroups(region?: number | 'none'): Promise<CrowdedGroups> {
  return getExperiencesReviewCrowdingGroups(region === undefined ? undefined : { region });
}
