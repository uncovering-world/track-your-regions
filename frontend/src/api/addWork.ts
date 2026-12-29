/** Adding a work to a place by hand (#3741): its search, what Wikidata says of one, and the addition. */

import type { AddWorkBody, WorkAdded, WorkCandidates, WorkItemFacts } from './curatorClient.generated';
import {
  getExperiencesByIdWorksItemsByItem,
  getExperiencesByIdWorksSearch,
  postExperiencesByIdWorks,
} from './curatorClient.generated';

export type { WorkItemFacts } from './curatorClient.generated';
export type HeldWorkCandidate = WorkCandidates['held'][number];
export type WorkItemCandidate = NonNullable<WorkCandidates['items']>[number];

/** The works a name, a Wikidata id or a link finds, in the catalogue and on Wikidata. */
export async function searchWorksToAdd(placeId: number, words: string): Promise<WorkCandidates> {
  return getExperiencesByIdWorksSearch(placeId, { q: words });
}

/** What Wikidata says of one work, with its picture's credit. */
export async function fetchWorkItemFacts(placeId: number, item: string): Promise<WorkItemFacts> {
  return getExperiencesByIdWorksItemsByItem(placeId, item);
}

/** Add a work to the place; visitors see it there at once. */
export async function addWork(placeId: number, work: AddWorkBody): Promise<WorkAdded> {
  return postExperiencesByIdWorks(placeId, work);
}
