/**
 * Review queue API client
 *
 * The curator's review queue (ADR-0051): the page of open questions and the
 * shapes of its rows, the same questions as points on a map (#2477), a run's
 * batch set aside and brought back, and a page of rows answered at once (#852)
 * — every endpoint under `/api/experiences/review/`.
 */

import type {
  ReviewAnswer,
  ReviewAnswerResult,
  ReviewQueue,
  ReviewQueueMap,
  ReviewQueueMapNames,
  ReviewRegionSearchResults,
  RunSetAside,
  UnplacedWorkAnswerBody,
  UnplacedWorkAnswered,
  WorkVenueCandidates,
} from './curatorClient.generated';
import {
  deleteExperiencesReviewSetAsideBySyncLogId,
  getExperiencesReviewQueue,
  getExperiencesReviewQueueMap,
  getExperiencesReviewQueueMapNames,
  getExperiencesReviewUnplacedWorksVenues,
  postExperiencesReviewUnplacedWorksByItemAnswer,
  getExperiencesReviewRegionsSearch,
  postExperiencesReviewAnswer,
  putExperiencesReviewSetAsideBySyncLogId,
  type GetExperiencesReviewQueueMapParams,
  type ReviewAnswerBodyReasonCode,
  type ReviewAnswerBodyRowsItem,
} from './curatorClient.generated';
import type { ReviewAddress } from '../utils/appUrl';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `curatorClient.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type {
  AnsweredPoint,
  ChangedField,
  CountedWork,
  EarlierAnswer,
  FieldClaim,
  FieldEvidence,
  HeldPart,
  HeritageFacts,
  PendingPoint,
  PendingWork,
  PlaceNear,
  ProposedField,
  QueueFacets,
  QueueMapPlace,
  QueueMapQuestion,
  RegionCrossing,
  QueueKind,
  QueueOrderEntry,
  RefusedPoint,
  RefusedWork,
  ReviewAnswer,
  ReviewAnswerDid,
  ReviewAnswerResult,
  ReviewQueue,
  ReviewQueueItem,
  ReviewQueueMap,
  ReviewRegionSearchResult,
  ReviewRegionSearchResults,
  RunSetAside,
  UnplacedWorkCard,
  WaitingSub,
  WithdrawnPoint,
} from './curatorClient.generated';

/**
 * The regions a curator may narrow the feed to, found by name across every
 * public world view (#1920): each with its path and world view, at most ten,
 * best first. Nothing for fewer than two characters, which the field says.
 */
export async function searchReviewRegions(query: string): Promise<ReviewRegionSearchResults> {
  const typed = query.trim();
  if (typed.length < 2) return [];
  return getExperiencesReviewRegionsSearch({ query: typed });
}

/**
 * The three answered lists that still page by their own offset, outside the
 * cursor order: `keptOut`, `answeredWithdrawals` and `refusedParts` are not
 * open questions and only ever grow, so `fetchReviewQueue`'s `keptOutOffset` /
 * `answeredWithdrawalsOffset` / `refusedPartsOffset` name them by this word.
 */
export type ReviewQueueKind = 'keptOut' | 'answeredWithdrawals' | 'refusedParts';

/**
 * The chips of the review page's address in the query words both reads of the open
 * questions take — the list's page and the map's points — so the two cannot select
 * different questions. An empty chip sends nothing, and the generated call skips it.
 */
function selectionParams(params: ReviewAddress): GetExperiencesReviewQueueMapParams {
  return {
    q: params.q || undefined,
    source: params.sourceIds.length > 0 ? params.sourceIds.join(',') : undefined,
    kind: params.kinds.length > 0 ? params.kinds.join(',') : undefined,
    region: params.regionId ?? undefined,
    run: params.runId ?? undefined,
    aside: params.showAside ? 'show' : undefined,
  };
}

/**
 * What needs a curator's judgement, within their scope — a filtered,
 * ordered, cursor-paged page (ADR-0051). `params` is the review page's
 * address (`ReviewAddress`) plus the cursor and the three offsets the answered
 * lists still page by. The address's `row` names the selected card and is not
 * sent with every read: `anchor`, the same question in the server's words, is
 * sent once, for the first page of a list a link opened (#843).
 */
export async function fetchReviewQueue(params: ReviewAddress & {
  cursor?: string;
  /** `kind:id` in the answer's own words: open the first page one key before this question. */
  anchor?: string;
  /** Where a list opened at a row began (`paging.from`): its first page read again from there. */
  from?: string;
  limit?: number;
  keptOutOffset?: number;
  answeredWithdrawalsOffset?: number;
  refusedPartsOffset?: number;
}): Promise<ReviewQueue> {
  // The generated call writes the entries in this order and skips an
  // undefined one, so an empty address sends no query at all.
  return getExperiencesReviewQueue({
    sort: params.sort === 'question' ? 'question' : undefined,
    ...selectionParams(params),
    cursor: params.cursor || undefined,
    row: params.anchor || undefined,
    from: params.from || undefined,
    limit: params.limit,
    keptOutOffset: params.keptOutOffset || undefined,
    answeredWithdrawalsOffset: params.answeredWithdrawalsOffset || undefined,
    refusedPartsOffset: params.refusedPartsOffset || undefined,
  });
}

/**
 * Every open question the address's chips select, one entry per place with its point,
 * and how many have no point to draw (#2477): the list's questions with no order and
 * no page. The order, the open row and the tab are the page's and ask nothing here.
 */
export async function fetchReviewQueueMap(params: ReviewAddress): Promise<ReviewQueueMap> {
  return getExperiencesReviewQueueMap(selectionParams(params));
}

/**
 * The names of the places a short list on the map shows (#2501), which the map's read
 * leaves out. The answer holds only the places this curator has an open question about;
 * the request names at most `QUEUE_MAP_NAMES_MAX` of them (`@tyr/shared/reviewQueue`).
 */
export async function fetchQueueMapNames(placeIds: readonly number[]): Promise<ReviewQueueMapNames> {
  return getExperiencesReviewQueueMapNames({ ids: placeIds.join(',') });
}

/**
 * A curator's "not now" on a whole run's batch of open questions (ADR-0051
 * decision 4). `bringRunBack` is the way back. Both echo the run id and the
 * state the caller asked for — a second click on either is the same 200 as
 * the first (`reviewQueueSetAside.ts`).
 */
export async function setRunAside(syncLogId: number): Promise<RunSetAside> {
  return putExperiencesReviewSetAsideBySyncLogId(syncLogId);
}

/** Undoes `setRunAside`: brings a set-aside run's batch back into view. */
export async function bringRunBack(syncLogId: number): Promise<RunSetAside> {
  return deleteExperiencesReviewSetAsideBySyncLogId(syncLogId);
}

/** A row as the batch names it: the server's kind word, the object, the run it was asked by. */
export type ReviewAnswerRow = ReviewAnswerBodyRowsItem;

/** The most rows one request answers — the queue's own page maximum. */
export const REVIEW_ANSWER_ROWS_MAX = 100;

/**
 * Why a rejection turns arrivals away (#863): one reason for every arrival in
 * the batch, and the curator's words where the reason is "other".
 */
export interface BatchReason {
  reasonCode: ReviewAnswerBodyReasonCode;
  note?: string;
}

/**
 * Answer a page of review rows with one answer (#852). Each object is its own act
 * on the server, so the report names what refused rather than failing the batch.
 * A rejection that reaches an arrival carries the reason it is turned away for;
 * the server refuses such an arrival without one.
 */
export async function answerReviewRows(
  rows: ReviewAnswerRow[],
  answer: ReviewAnswer,
  reason?: BatchReason,
): Promise<ReviewAnswerResult> {
  return postExperiencesReviewAnswer({ rows, answer, ...reason });
}

/** One place a name finds on Wikidata, and the catalogue's place it is, where it holds one (#1751). */
export type WorkVenue = WorkVenueCandidates['candidates'][number];

/** The places a name, a Wikidata id or a link finds, for where a famous work is shown (#1751). */
export async function searchWorkVenues(query: string): Promise<WorkVenue[]> {
  return (await getExperiencesReviewUnplacedWorksVenues({ q: query })).candidates;
}

/** A curator's answer to where a famous work is shown, by the work's Wikidata item (ADR-0345). */
export async function answerUnplacedWork(item: string, body: UnplacedWorkAnswerBody): Promise<UnplacedWorkAnswered> {
  return postExperiencesReviewUnplacedWorksByItemAnswer(item, body);
}
