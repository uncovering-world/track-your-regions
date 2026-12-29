/**
 * What the List says of a World Heritage Site, read from the place's card
 * (#2648): the criteria, the inscribed area and the stays on the List of World
 * Heritage in Danger, and which of them a curator corrected; and the correction
 * of its criteria and area. A stay is corrected as a dated fact (`datedFacts.ts`).
 */

import type { HeritageCorrected, HeritageCorrectionBody, PlaceHeritage } from './curatorClient.generated';
import { getExperiencesByIdHeritage, putExperiencesByIdHeritage } from './curatorClient.generated';

// The answers' types, from the module of the call.
export type { HeritageCorrected, HeritageCorrectionBody, HeritageRecord, PlaceHeritage } from './curatorClient.generated';

/** The place's World Heritage facts; `heritage` is null for a place UNESCO does not hold. */
export async function fetchPlaceHeritage(experienceId: number): Promise<PlaceHeritage> {
  return getExperiencesByIdHeritage(experienceId);
}

/** Correct a site's criteria or area; each fact changed is claimed. */
export async function correctPlaceHeritage(experienceId: number, body: HeritageCorrectionBody): Promise<HeritageCorrected> {
  return putExperiencesByIdHeritage(experienceId, body);
}
