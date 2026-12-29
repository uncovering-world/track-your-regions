/**
 * The one read among the curator's lifecycle endpoints: everything waiting for a
 * decision, in one page.
 *
 * Split from `lifecycleController.ts` (#526), which holds the writes. They share
 * the table and nothing else: this has no transaction and no row lock, its
 * subject is which rows a curator may be *asked* about, and it is the half that
 * keeps growing — Stage 2 rebuilds it and Stage 3 adds counts to it. The moved
 * text is unchanged; the split is a move.
 */

import type { z } from 'zod/v4';
import type { ReviewQueue, ReviewQueueItem } from '../../api/responses/reviewQueue.js';
import { attachPastSiteRegions, attachRegionCrossings } from './reviewQueueRegionCrossings.js';
import { queueItemOf, type QueueRow } from './reviewQueueItem.js';
import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import {
  KINDS, MEMBERSHIPS, actOnMembershipSql, admissionAnsweredSql, admissionWhySql, placeSourceIdsSql, rowKindJoinSql,
} from '../../db/membership.js';
import type { reviewQueueMapQuerySchema, reviewQueueQuerySchema } from '../../types/index.js';
import { CURATOR_SCOPED_REGIONS_CTE, curatorPlaceScopeExists } from '../../middleware/auth.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { TODAY, listKeptOutsideSql } from '../../db/readDays.js';
import {
  objectContextSelectSql, countedWorksSelectSql,
} from './reviewQueueContext.js';
import {
  heldPartsSelectSql, queryAnsweredWithdrawals, queryContents, queryWithdrawn,
} from './reviewQueueContents.js';
import { queryRefusedParts } from './reviewQueueRefusedParts.js';
import { querySources } from './reviewQueueSources.js';
import { queryComponentItems } from './reviewQueueComponentItems.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';
import { queryPinQuestions } from './reviewQueuePinQuestions.js';
import { queryVisitQuestions } from './reviewQueueVisitQuestions.js';
import { queryHeldPeriods } from './heldPeriods.js';
import { queryHandPlacements } from './handPlacements.js';
import { queryTimeProposals } from './timeProposals.js';
import { querySeriesQuestions } from './seriesQuestions.js';
import { queryUnplacedWorks } from './unplacedWorks.js';
import { queryBorderAsks } from './borderAsks.js';
import { queryFindSites } from './reviewQueueFindSites.js';
import { querySuccessors } from './reviewQueueSuccessors.js';
import { queryApproximatePoints } from './reviewQueueApproximatePoints.js';
import { queryConflicts } from './reviewQueueConflicts.js';
import {
  QUEUE_KINDS, WAITING_SUBS, likeParam, queryQueueKeys, queueScopeSql,
} from './reviewQueueKeys.js';
import { pairingSettled } from '../../services/sync/pairingAfterCommit.js';
import type { QueueFilters, QueueKind, QueueSelection, WaitingSub } from './reviewQueueKeys.js';
import {
  arrivalOpenSql, heldOpenSql, membershipMissingOpenSql, missingOpenSql, offeredElsewhereSql, refusedOpenSql,
} from './reviewQueuePredicates.js';
import { heldFieldAnsweredSql } from './heldDecisions.js';
import { changeFieldsSql, firstAskedSql } from '../../db/changeFields.js';
import { withDangerFields } from './experienceDanger.js';
import { attachCrowding } from './reviewQueueCrowding.js';
import { keptListingSiteSql, withListingEndOffers } from './reviewQueueListingEnds.js';
import { heritageFactsSql } from '../../db/inscription.js';
import { PG_INTEGER_MAX } from '../../types/rowId.js';

/** The request as `reviewQueueQuerySchema` leaves it. */
type ReviewQueueQuery = z.output<typeof reviewQueueQuerySchema>;
/** The chips alone, as `reviewQueueMapQuerySchema` leaves them: what the list and the map both take. */
type QueueSelectionQuery = z.output<typeof reviewQueueMapQuerySchema>;

/** The words a `kind` chip may carry: the classes of open question and the three sub-kinds. */
const KIND_WORDS = new Set<string>([...QUEUE_KINDS, ...WAITING_SUBS]);

/**
 * The request's chips as the keys phase reads them: the list's and the map's
 * (`reviewQueueMapController.ts`), so both select the same questions.
 *
 * A word the vocabulary does not know is dropped rather than refused, and a
 * `kind` of nothing but unknown words filters nothing: the filter set is the
 * page's address (ADR-0051 decision 5), and an address that does not parse opens
 * the list rather than an error (`docs/tech/addresses.md`).
 *
 * A source id out of `int4` is dropped by the same rule, and it has to be
 * dropped *here*: the schema bounds the parameter's length but not the value of
 * each id in it, and an id that never reaches the SQL is one Postgres is never
 * asked to fit into an `int[]`.
 */
export function queueSelection(query: QueueSelectionQuery): QueueSelection {
  const words = (value: string | undefined): string[] => (value ? value.split(',') : []);
  return {
    q: query.q,
    sourceIds: query.source === undefined
      ? undefined
      : words(query.source).map(Number).filter(id => id >= 1 && id <= PG_INTEGER_MAX),
    kinds: words(query.kind).filter((k): k is QueueKind | WaitingSub => KIND_WORDS.has(k)),
    regionId: query.region,
    runId: query.run,
    showAside: query.aside === 'show',
  };
}

/** The request as the list reads it: the chips, the order and one page. */
function queueFilters(query: ReviewQueueQuery, limit: number): QueueFilters {
  return {
    ...queueSelection(query),
    sort: query.sort === 'question' ? 'question' : 'date',
    cursor: query.cursor,
    from: query.from,
    row: linkedRow(query.row),
    limit,
  };
}

/** The question a link names, or nothing when its kind or id is not one the queue can hold. */
function linkedRow(row: string | undefined): QueueFilters['row'] {
  if (row === undefined) return undefined;
  const [kind, id] = row.split(':');
  const n = Number(id);
  // A question about no place is numbered below zero (`unplacedWorksKeysSql`), every other above it.
  const known = kind === 'unplaced-works' ? -n : n;
  return (QUEUE_KINDS as readonly string[]).includes(kind) && known >= 1 && known <= PG_INTEGER_MAX
    ? { kind: kind as QueueKind, id: n }
    : undefined;
}

/**
 * The kinds readers already see a place in, through its offered memberships
 * other than the one the card asks about (#1264): a place an Art Museums run
 * published and an Archaeology run has just brought, whose Archaeology
 * membership a rule refused, or whose Archaeology source stopped listing it,
 * is on every map already, and its card must not say nobody can see it.
 * `membership` is the alias of the membership the card asks about.
 */
function seenInSql(membership = 'm'): string {
  return `(SELECT COALESCE(array_agg(sk.name ORDER BY sk.display_priority, sk.id), '{}')
             FROM ${MEMBERSHIPS} sm JOIN ${KINDS} sk ON sk.id = sm.kind_id
            WHERE ${offeredElsewhereSql(membership, 'sm')})`;
}

/**
 * The decisions waiting for a curator, scoped to what they cover.
 * GET /api/experiences/review/queue
 *   ?q=&source=&kind=&region=&run=&aside=&sort=&cursor=&limit=
 *   &keptOutOffset=&answeredWithdrawalsOffset=&refusedPartsOffset=
 *
 * The open kinds of question, and three lists that are not questions at all:
 *
 * - **gone from the source** — a run stamped `missing_since` and stopped there.
 *   Users still see the object exactly as before; nothing about it changes
 *   until someone says whether it was delisted, destroyed, or never gone.
 * - **the source disagrees with an edit** — `curated_fields` refused a change
 *   and the divergence has been accumulating since. The value the source
 *   proposed is carried in the changeset, so it can still be applied.
 * - **its kind turned it down** — a rule refused the row and it is already
 *   hidden (ADR-0024). The one kind of item here that a run has *already* acted
 *   on, and the exception to the page's usual promise that nothing has changed
 *   what visitors see. It sits apart from the first kind because none of those
 *   three verdicts is true of it: the British Museum is open, so not `lost`; it
 *   was never a legitimate member of *Art Museums*, so not `former`; and the
 *   refusal was right, so not a false alarm. Its two answers are its own.
 * - **arrived from a gated source, and nobody has looked** — `curation_state =
 *   'pending'` (ADR-0025). Readers see nothing at this address; a curator sees
 *   the whole object, because the queue is the only place there is anything
 *   to look at yet.
 * - **a visible row is holding a newer proposal** — a gated source proposed a
 *   change to a row that was already published, and the upsert kept the
 *   stored content rather than overwrite what a reader can already see.
 *   `pending_change_sync_log_id` names the run whose proposal is waiting. This
 *   is distinct from `conflicts`: a `curated_fields` claim is answered through
 *   `accept-source`, while a gate-held field is answered through
 *   `POST /:id/publish` — writing the value — or `POST /:id/decline-held` —
 *   refusing it, writing nothing (#722). Either clears this pointer in
 *   response to a person, and only once nothing on the card is left open, so a
 *   card answered one row at a time keeps the rest findable. A later run
 *   proposing nothing clears it too, on its own.
 * - **a visible row is holding unread contents** — its parts or its works
 *   arrived `pending` while the experience itself was already published.
 *   Counted *and* listed: the count is the whole number and the list is its first
 *   `CONTENTS_ROWS_SHOWN` rows, so a card can be decided on without asking a
 *   curator to approve twelve things they cannot see (#524) and without turning a
 *   758-point site into 758 rows.
 * - **the object lost places it is made of** — the list stopped giving their
 *   lines and the run marked their records (ADR-0022), and nobody has said what
 *   any of it means (ADR-0026). The row carries every such part of the object,
 *   since one run can drop several components of a serial site; the verdict is
 *   per part's record rather than per object, which no other kind is, and it is
 *   answered at a different endpoint — `POST /:id/part-records/:recordId/state`.
 *
 * `keptOut`, `answeredWithdrawals` and `refusedParts` are the exception to all of
 * it: those rows are answered, not waiting, and are carried here only because
 * nowhere else can show them — one at the level of an object a rule kept out, one
 * at the level of a part a curator answered and thereby left on no screen (#544),
 * one at the level of a part or work a curator turned down (#859).
 *
 * **The page is chosen before it is drawn** (ADR-0051 decision 2). The open
 * questions are one list: `queryQueueKeys` orders every kind by the date of the
 * run that asked it, filters it, and takes one page of keys by keyset — so this
 * handler pages nothing and takes no per-kind offset. What is left here is drawing the cards: the
 * page's keys are grouped by kind, and each statement below runs once, for the
 * ids of its own kind, or not at all. Each keeps the `ORDER BY` it had, and what
 * that orders is now its own array rather than anything a curator sees: `order`
 * is the page, in the one order across the kinds, and the arrays are a lookup by
 * id beside it. `total` and `facets` are counted over the union under the
 * filter, so the page never has to say "the first N of this kind, and there
 * may be more".
 * `keptOut`, `answeredWithdrawals` and `refusedParts` are outside all of that and
 * keep their own offsets: they are not open questions, carry no date to order the
 * union by, and are not in it. Two of the filters still reach them, as predicates of their own
 * on the object's row — the source chip and the search, because a curator
 * narrowing the queue to one source or looking for one object by name means the
 * whole page. The region, the run and the set-aside do not: a run is what a
 * question was asked by and these are answered, and neither list is counted in
 * the facets that the region chip states.
 */
export async function getReviewQueue(
  { query, caller }: { query: ReviewQueueQuery; caller: Express.User },
): Promise<ReviewQueue> {
  // The near pairs an answer just asked for are written before the queue is
  // read again, so its places are paired as they now stand (#2719).
  await pairingSettled();
  const userId = caller.id;
  const isAdmin = caller.role === 'admin';
  const { limit } = query;
  const filters = queueFilters(query, limit);
  // The three lists that are not open questions keep an offset each: the page
  // renders them in blocks of their own, so a shared number would page one
  // whenever a curator paged another.
  const offsets = {
    keptOut: query.keptOutOffset,
    answeredWithdrawals: query.answeredWithdrawalsOffset,
    refusedParts: query.refusedPartsOffset,
  };

  // Those three ask for one row more than the page, so "is there another page" is
  // answered by the rows themselves rather than by a second count. The open
  // questions do not: the keys phase pages them, and counts them — `total` and
  // the facets are counted under the filter the curator set, which is what lets
  // the page state a number it has actually counted.
  const pageSize = limit + 1;
  const paged = <T extends Record<string, unknown>>(rows: T[]) => ({
    items: rows.slice(0, limit).map(withDangerFields),
    hasMore: rows.length > limit,
  });

  // The rows span sources, so the unrestricted check correlates on each
  // row's own source rather than on the optional request filter.
  const scopeFilter = queueScopeSql(isAdmin, 'place');
  // A question a membership asks is in scope by that membership's source (#1264).
  const membershipScopeFilter = queueScopeSql(isAdmin, 'm.source_id');

  // The source chip, as a predicate on the row's own source. Redundant on the
  // open kinds below — their ids come from the keys phase, which applied it
  // already — and load-bearing on the three lists that are not open questions and
  // are therefore not in that phase: without it a curator narrowing the queue to
  // one source would still be shown every other source's kept-out rows.
  //
  // Only bind what the SQL references. A placeholder that appears in the
  // parameter list but in no expression has no inferable type, and Postgres
  // refuses the whole statement with "could not determine data type".
  const params: unknown[] = [userId];
  let sourceFilter = '';
  let membershipSourceFilter = '';
  if (filters.sourceIds?.length) {
    params.push(filters.sourceIds);
    sourceFilter = `AND ${placeSourceIdsSql('e')} && $${params.length}::int[]`;
    membershipSourceFilter = `AND m.source_id = ANY($${params.length}::int[])`;
  }

  // The search, on the same two lists and for the same reason: a curator looking
  // for one object by name has to find it wherever it is, and these two are the
  // only rows on the page the keys phase never sees. The escaping is
  // `likeParam`'s — the union's own — rather than a second spelling of it, so
  // `100%` means the same thing in all three statements.
  //
  // Bound onto a list of its own rather than onto `params`, by the rule above:
  // the card statements do not carry this predicate, and a parameter they
  // are sent but do not reference is one Postgres can infer no type for. It
  // refuses the whole statement then — which the mocked lane cannot see, so the
  // property is asserted instead ("binds no parameter the SQL does not
  // reference", with a search among its request shapes).
  const answeredParams = filters.q === undefined ? params : [...params, likeParam(filters.q)];
  const nameFilter = filters.q === undefined
    ? ''
    : `AND e.name ILIKE $${answeredParams.length} ESCAPE '\\'`;

  // What the card statements are drawn from: the scope, the source chip and the parameters they bind.
  const queryContext = { scopeFilter, sourceFilter, params };

  // The curation log is scope-filtered **per row**, not per experience, and the
  // conflict card's two subqueries read it (`reviewQueueConflicts.ts`), as do the
  // answered lists that name a curator — so they carry the same predicate
  // `getCurationLog` does.
  // Without it the queue would leak past its own scope: an object assigned to regions A
  // and B admits a curator scoped only to A through the outer filter (an EXISTS over
  // *any* region), while an edit made by a curator of B is logged with `region_id = B`.
  // The card would then name that curator, the date, and the values they applied —
  // exactly the rows the log endpoint drops for the same reader.
  //
  // A row with no region is an act that belonged to no one region (an admin's, a global
  // curator's), and stays visible to everyone, as it is in the log.
  const logScopeFilter = isAdmin
    ? 'TRUE'
    : `(${curatorPlaceScopeExists('e.id')}
         OR log.region_id IS NULL
         OR log.region_id IN (SELECT id FROM curator_scoped_regions))`;

  // The rows a curator confirmed, and the only place they can be seen.
  //
  // Every other verdict is taken back where the object is: `former` never
  // hides it, and `lost` has a reader toggle that reveals it. A confirmed
  // refusal has neither — `placeOfferedSql` is on every read and rides on no
  // toggle, so the row answers 404 by id and appears in no list. Without this
  // query one mis-click would put an object out of the product for good, which
  // is the shape `setExperienceState` (`lifecycleController.ts`) reasoned
  // itself out of, and the one "Take a verdict back" promises against.
  //
  // Deliberately not "open questions": these are answered, and the queue is a
  // list of things waiting. They are returned separately so the page can keep
  // them out of the way of the work.
  //
  // Newest answer first, which is the opposite of the open refusals' order (by
  // id, below) and for the opposite reason. That list is walked down, so it must not
  // reshuffle under the curator. This one is not walked at all — someone comes
  // to it looking for a row they answered a moment ago, having noticed the
  // mis-click, and the row they want is the last one they touched.
  const keptOutRead = pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${admissionWhySql('m', 'admission')} AS admission_why, ${seenInSql()} AS seen_in,
           -- When this membership's refusal was answered, and the note given
           -- (#1264): the latest answer the log records on it.
           answer.at AS answered_at,
           answer.note AS answer_note,
           -- What a script recorded about how the answer came about (the unread
           -- batch's pins, read as a list): the system's words, never the
           -- curator's (#2195).
           answer.system_note AS answer_system_note,
           -- Why a curator kept it out, in their own word (#863): a curator's
           -- refusal is worded from it, never from the membership's code alone.
           answer.reason_code AS answer_reason_code,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'kept-out' AS kind, ${countedWorksSelectSql()},
           NULL::jsonb AS proposed
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    LEFT JOIN LATERAL (
      SELECT cl.created_at AS at, cl.details->>'note' AS note, cl.details->>'systemNote' AS system_note, cl.reason_code
        FROM experience_curation_log cl
       WHERE (cl.action IN ('admission_confirmed', 'arrival_refused', 'kept_out', 'marked_former', 'admission_pin_released', 'admission_pin_kept',
                            'admission_pin_handed_back')
              OR (cl.action = 'visit_question_answered' AND cl.details->>'answer' = 'refused'))
         -- The record's own acts wherever it now stands (a merge moves it), or an act
         -- logged on the place before the log named a record.
         AND ${actOnMembershipSql('cl', 'm', 'e.id')}
       ORDER BY cl.created_at DESC
       LIMIT 1
    ) answer ON TRUE
    WHERE m.admission = 'refused'
      AND ${admissionAnsweredSql('m')}
      ${membershipSourceFilter}
      ${nameFilter}
      AND ${membershipScopeFilter}
    ORDER BY answer.at DESC NULLS LAST, e.id, m.id
    LIMIT $${answeredParams.length + 1} OFFSET $${answeredParams.length + 2}
  `, [...answeredParams, pageSize, offsets.keptOut]);

  // The answered half of the withdrawn kind, and the only list here that names a curator,
  // which is why it takes the log's scope predicate as well as the object's.
  const answeredWithdrawalsRead = queryAnsweredWithdrawals({
    ...queryContext,
    // Its own parameter list, carrying the search: `queryContext.params` is what
    // the card statements are sent, and they do not reference it.
    params: answeredParams,
    nameFilter,
    logScopeFilter,
    pageSize,
    offset: offsets.answeredWithdrawals,
  });

  // The parts a curator turned down (#859): the third list that is not an open
  // question, and the one ADR-0053 left owing. It names a curator too, so it
  // takes the log's scope predicate and the search on the same terms as the one
  // above.
  const refusedPartsRead = queryRefusedParts({
    ...queryContext,
    params: answeredParams,
    nameFilter,
    logScopeFilter,
    pageSize,
    offset: offsets.refusedParts,
  });

  // The three lists that are not open questions do not wait on the keys phase,
  // and the keys phase does not wait on them: they are read beside it (#2719).
  const [{ keys, nextCursor, from, total, facets }, keptOut, answeredWithdrawals, refusedParts] = await Promise.all([
    queryQueueKeys({ userId, isAdmin, filters }), keptOutRead, answeredWithdrawalsRead, refusedPartsRead,
  ]);

  /** The ids of one class on this page. */
  const idsOf = (kind: QueueKind): number[] => keys.filter(k => k.kind === kind).map(k => k.id);
  /**
   * ...and of one sub-kind, which only a waiting row carries. The three gated
   * kinds are one key per object (ADR-0051 decision 2), so an object holding an
   * unread arrival and unread works is one question — and two cards, which is
   * what `subs` splits it back into here.
   */
  const waitingIds = (sub: WaitingSub): number[] => keys
    .filter(k => k.kind === 'waiting' && k.subs.includes(sub)).map(k => k.id);

  /**
   * One kind's cards, asked for only where the page named a row of that kind.
   *
   * A statement per empty list would be six round trips buying nothing: a page
   * of 25 keys is rarely more than two or three kinds. An id whose row the
   * statement's own `WHERE` rejects is simply absent, and the client skips a key
   * with no row — the two predicates are the same one restated, so that is a
   * race with a run, not a disagreement.
   *
   * Every kind carries the object fragment, so every kind goes through the same
   * danger mapping the reader-facing reads use — as do the three answered lists
   * through `paged` above: `in_danger` as a boolean and the open stay's year as
   * `danger_since`, both read from the site's danger stays (`experienceDanger.ts`).
   */
  const hydrate = async (ids: number[], statement: () => Promise<QueryResult>) => (
    ids.length === 0 ? [] : (await statement()).rows.map(withDangerFields)
  );

  // What counts as `missing`, and why refused and unread rows are excluded:
  // the reasoning is on `missingOpenSql` (`reviewQueuePredicates.ts`).
  const missingIds = idsOf('missing');
  // The place every source stopped listing, then one item per kind whose
  // source stopped listing a place another still lists (#1264): the
  // membership's own flag and listing, the kinds readers still see the place
  // in, and whether that kind keeps a delisted place as former.
  const missingRead = hydrate(missingIds, async () => {
    const places = await pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()}, ${keptListingSiteSql('e')} AS kept_listing_site,
           'missing' AS kind, NULL::jsonb AS proposed
    FROM experiences e
    ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
    WHERE ${missingOpenSql('e')}
      ${sourceFilter}
      AND ${scopeFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ORDER BY e.missing_since DESC, e.id
  `, [...params, missingIds]);
    const kinds = await pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           m.source_membership, e.gone, m.missing_since, ${seenInSql()} AS seen_in,
           ${listKeptOutsideSql('m')} AS list_kept_outside, ${objectContextSelectSql()},
           CASE WHEN ${listKeptOutsideSql('m')} THEN m.external_id END AS kept_listing_site,
           'missing' AS kind, NULL::jsonb AS proposed
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE ${membershipMissingOpenSql('m', 'e')}
      ${membershipSourceFilter}
      AND ${membershipScopeFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ORDER BY e.id, kd.display_priority
  `, [...params, missingIds]);
    return { ...places, rows: await withListingEndOffers([...places.rows, ...kinds.rows]) };
  });

  // Ordered by id rather than by time: admission carries no date of its own,
  // and `updated_at` moves for every unrelated edit, so ordering by it would
  // shuffle the queue under a curator working through it. Stable beats fresh
  // here — the page is a list someone is walking down.
  //
  // What counts as `refused` and why an answered row leaves it: the reasoning
  // is on `refusedOpenSql` (`reviewQueuePredicates.ts`).
  //
  // A refusal is a kind's rule refusing that kind's membership, so the
  // refusal and kept-out queues ask every membership of a place (#1264): one
  // item per refused membership, each in scope by its own source. The page
  // groups them by place. An open one is asked only where no other kind offers
  // the place (#1838), so it carries no "readers still see it" line; a kept-out
  // one carries the kinds readers still see the place in.
  const refusedIds = idsOf('refused');
  const refusedRead = hydrate(refusedIds, () => pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${admissionWhySql('m', 'admission')} AS admission_why,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'refused' AS kind, ${countedWorksSelectSql()},
           NULL::jsonb AS proposed
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE ${refusedOpenSql('m')}
      ${membershipSourceFilter}
      AND ${membershipScopeFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ORDER BY e.id, kd.display_priority
  `, [...params, refusedIds]));


  // The two kinds that ask about what an object holds rather than about the
  // object, and the conflict card, each in a module of their own
  // (`reviewQueueContents.ts`, `reviewQueueConflicts.ts`): they are the queue's
  // largest statements, and the handler draws them from the same fragments.
  const conflictIds = idsOf('conflict');
  const conflictsRead = hydrate(
    conflictIds, () => queryConflicts({ ...queryContext, ids: conflictIds, logScopeFilter }),
  );
  // Two data sources describing a place differently (#1246), hydrated by the
  // page's ids: the keys phase is where its scope, every source of the place, was asked.
  const sourcesIds = idsOf('sources');
  const sourcesRead = hydrate(sourcesIds, () => querySources(sourcesIds));
  // The candidate Wikidata items of a serial site's components (#1272),
  // hydrated by the page's ids as the sources card is.
  const componentItemsIds = idsOf('component-items');
  const componentItemsRead = hydrate(componentItemsIds, () => queryComponentItems(componentItemsIds));
  // Two near places with similar names (#1249), one card per place that would
  // stay, hydrated by the page's ids; the keys phase scoped the row by either
  // place's sources.
  const mergeProposalIds = idsOf('merge-proposals');
  const mergeProposalsRead = hydrate(mergeProposalIds, () => queryMergeProposals(mergeProposalIds));
  // A curator's admission pin a run no longer agrees with (#1367), one card
  // per place with a question per membership, scoped per membership as the
  // refusal card is.
  const pinQuestionIds = idsOf('pin-question');
  const pinQuestionsRead = hydrate(pinQuestionIds, () => queryPinQuestions(
    pinQuestionIds, { params, membershipSourceFilter, membershipScopeFilter },
  ));
  // An offered place few witnesses vouch for and Jev reads as nothing to see
  // (#1770), one card per place with a question per membership, scoped per
  // membership as the pin's question is.
  const visitQuestionIds = idsOf('visit-question');
  const visitQuestionsRead = hydrate(visitQuestionIds, () => queryVisitQuestions(
    visitQuestionIds, { params, membershipSourceFilter, membershipScopeFilter },
  ));
  // A site some component of which the list placed only roughly (#1853), one
  // card per site with its points and where each may stand.
  const approximatePointsIds = idsOf('approximate-points');
  const approximatePointsRead = hydrate(approximatePointsIds, () => queryApproximatePoints(approximatePointsIds));
  // The same sites' points nothing says where they may stand (#1903): listed
  // apart, answered on the same card by keeping or placing each by hand.
  const approximateUnhintedIds = idsOf('approximate-unhinted');
  const approximateUnhintedRead = hydrate(approximateUnhintedIds, () => queryApproximatePoints(approximateUnhintedIds, false));
  // A site a run proposed finds for from their own points (#2304), one card per
  // site; its questions are the place dialog's, which the card reads itself.
  const findSitesIds = idsOf('find-sites');
  const findSitesRead = hydrate(findSitesIds, () => queryFindSites(findSitesIds));
  // A place Wikidata says another stands in the stead of (#3022), one card per gone place.
  const successorsIds = idsOf('successors');
  const successorsRead = hydrate(successorsIds, () => querySuccessors(
    successorsIds, userId, placeId => queueScopeSql(isAdmin, 'm.source_id', placeId),
  ));
  // A list of a place's periods a run held back for a curator (#2649), one card per list.
  const heldPeriodsIds = idsOf('held-periods');
  const heldPeriodsRead = hydrate(heldPeriodsIds, () => queryHeldPeriods(
    heldPeriodsIds, { params, membershipSourceFilter, membershipScopeFilter },
  ));
  // A closure or a season OpenStreetMap's opening hours propose (#2649), one card per proposal.
  const timeProposalsIds = idsOf('time-proposals');
  const timeProposalsRead = hydrate(timeProposalsIds, () => queryTimeProposals(
    timeProposalsIds, { params, membershipSourceFilter, membershipScopeFilter },
  ));
  // A hand placement an edit of a world view moved (#2652), one card per
  // placement the curator may answer, scoped per row as the keys phase is.
  const handPlacementsIds = idsOf('hand-placements');
  const handPlacementsRead = hydrate(handPlacementsIds, () => queryHandPlacements(handPlacementsIds, { userId, isAdmin }));
  // Whether a place is one place or a group of places (#2126), one card per place asked.
  const seriesQuestionsIds = idsOf('series-questions');
  const seriesQuestionsRead = hydrate(seriesQuestionsIds, () => querySeriesQuestions(
    seriesQuestionsIds, { params, membershipSourceFilter, membershipScopeFilter, isAdmin },
  ));
  // A point near a border, asked which side it is on (#2999), one card per place.
  const borderAsksIds = idsOf('border-asks');
  const borderAsksRead = hydrate(borderAsksIds, () => queryBorderAsks(
    borderAsksIds, { params, membershipSourceFilter, membershipScopeFilter },
  ));

  // What counts as `arrival`: the reasoning is on `arrivalOpenSql`
  // (`reviewQueuePredicates.ts`).
  //
  // An arrival is a membership arriving (#822): the gate state and the
  // admission are the membership's, the source's observation is the row's.
  // One card per membership (#1264): a place two gated sources brought is two
  // arrivals, each answered for its own kind, and the page groups them.
  const arrivalIds = waitingIds('arrival');
  const arrivalsRead = hydrate(arrivalIds, () => pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           m.curation_state, m.first_seen_sync_log_id AS sync_log_id,
           -- The day it arrived: the run that first brought this membership, never the
           -- newest date of the card, which a held change on the same place moves.
           (SELECT l.completed_at FROM experience_sync_logs l WHERE l.id = m.first_seen_sync_log_id) AS first_asked_at,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'arrival' AS kind, NULL::jsonb AS proposed, ${seenInSql()} AS seen_in,
           ${heritageFactsSql('m')} AS heritage
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    WHERE ${arrivalOpenSql('e', 'm')}
      AND ${membershipScopeFilter} ${membershipSourceFilter}
      AND e.id = ANY($${params.length + 1}::int[])
    ORDER BY m.first_seen_sync_log_id DESC NULLS LAST, e.id, kd.display_priority
  `, [...params, arrivalIds]));

  // held: an already-visible row whose newest content proposal was kept out
  // by the upsert's own gate (ADR-0025 § "A gated source may not overwrite
  // what a reader can already see", `experienceUpsert.ts`) rather than applied.
  //
  // The pointer is set for *any* refused proposal, not only a gate-held one:
  // `experienceUpsert.ts`'s `proposedAnything` fires equally for a field a curator
  // individually claimed. Without the filter below, a row refused only by a
  // `curated_fields` claim would carry the same field under two contradictory
  // cards — `conflicts`, which `accept-source` answers, and `held`, which
  // publishing answers — and after the curator answered via `accept-source` this
  // card would stay behind showing a value already written. `(f->>'held')` keeps
  // the two questions separate: this card is only the fields the *source's
  // gate* held, never one a claim already refused for its own reason.
  //
  // The field says so itself rather than being inferred from the absence of a
  // claim (#519): `NOT (f->>'curatedConflict')::boolean` is right only
  // while the gate is the sole other reason a write can be refused, and a third
  // reason would be reclassified as gate-held here and offered to
  // publishing, which writes all eleven columns.
  //
  // What counts as `held`: the reasoning is on `heldOpenSql`
  // (`reviewQueuePredicates.ts`).
  //
  // `POST /:id/publish` and `POST /:id/decline-held` are what clear this
  // pointer in response to a person — under the same staleness check, whenever
  // a curator's `expectedSyncLogId` matches what is stored (or, for a publish,
  // the call has nothing left to be stale about) — and only once nothing on
  // the card is left open, so answering one row of six leaves the other five
  // findable (#722). `experienceUpsert.ts` is the only other thing that ever clears
  // it, and only when a *later run* proposes nothing at all (the source came
  // back to what is stored). Answering a refusal at `POST /:id/admission` does not, even
  // though an override can publish the same row: admitting it says the object
  // belongs, not what a later proposal against it holds, and that stays a
  // separate question with its own card for a curator to answer through
  // `/publish`.
  //
  // Two halves to one card since ADR-0037: the object's own held fields
  // (`proposed`, off the change's field rows) and the held fields of its parts
  // (`proposed_parts`, off the contents record — a place renamed, a work
  // re-attributed — resolved to the stored rows so the card can open them;
  // `heldPartsSelectSql` says how). A row is a card where either half holds
  // something, which is the pair `heldWaitingSql` counts by, so the panel's
  // number and the queue's cards agree.
  //
  // Both halves are scalar subqueries rather than a lateral join with a `GROUP
  // BY`, and the shape decides where the empty case is decided. A lateral over
  // the field rows filtered on the flag drops a row with nothing held before
  // any aggregate runs; a scalar
  // `jsonb_agg` over an empty set answers NULL instead, on a row the `WHERE`
  // has already admitted for its *other* half. So NULL here is ordinary — the
  // object's half of a card about a part, or the reverse — and the guard below
  // is what keeps a row with nothing on either half from rendering a card with
  // nothing on it, which is worse than no card. Load-bearing now, where it used
  // to be a floor; the neighbouring `conflict` kind's guard has always been.
  const heldIds = waitingIds('held');
  const heldRead = hydrate(heldIds, () => pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT * FROM (
      SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
             ${lifecycleSelectSql()}, ${objectContextSelectSql()},
             ch.sync_log_id, 'held' AS kind,
             -- The run proposing now, and the one that first asked (ADR-0174).
             (SELECT l.completed_at FROM experience_sync_logs l WHERE l.id = ch.sync_log_id) AS run_completed_at,
             ${firstAskedSql('ch', 'held')} AS first_asked_run_id,
             (SELECT fl.completed_at FROM experience_sync_logs fl WHERE fl.id = ${firstAskedSql('ch', 'held')}) AS first_asked_at,
             ${changeFieldsSql('ch', `cf.held AND NOT ${heldFieldAnsweredSql('e.id', 'ch.sync_log_id')}`)} AS proposed,
             ${heldPartsSelectSql('ch', 'e')}
      FROM experiences e
      -- The pointer is the membership's (#822): the proposal was held for the
      -- source that made it, on the membership that source brought — any
      -- membership of the place, one card each (#1264).
      JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
      JOIN ${KINDS} kd ON kd.id = m.kind_id
      JOIN experience_sync_changes ch ON ch.experience_id = e.id
                                     AND ch.sync_log_id = m.pending_change_sync_log_id
      WHERE m.pending_change_sync_log_id IS NOT NULL
        AND ${heldOpenSql('e', 'm', 'ch')}
        AND ${membershipScopeFilter} ${membershipSourceFilter}
        AND e.id = ANY($${params.length + 1}::int[])
    ) q WHERE (q.proposed IS NOT NULL OR q.proposed_parts IS NOT NULL)
    ORDER BY q.sync_log_id DESC, q.id
  `, [...params, heldIds]));

  const contentsIds = waitingIds('contents');
  const contentsRead = hydrate(
    // Scoped and filtered by the source of the membership the contents are
    // answered through (#1264), as the arrival and held reads are by theirs.
    contentsIds, () => queryContents({
      ...queryContext, scopeFilter: membershipScopeFilter, sourceFilter: membershipSourceFilter, ids: contentsIds,
    }),
  );
  const withdrawnIds = idsOf('withdrawn');
  const withdrawnRead = hydrate(
    withdrawnIds, () => queryWithdrawn({ ...queryContext, ids: withdrawnIds }),
  );
  // Every page's cards at once: each kind's statement is its own (#2719).
  const [
    missing, refused, conflicts, sources, componentItems, mergeProposals, pinQuestions, visitQuestions,
    approximatePoints, approximateUnhinted, findSites, successors, heldPeriods, timeProposals, handPlacements, seriesQuestions,
    borderAsks, arrivals, held, contents, withdrawn, unplacedWorks,
  ] = await Promise.all([
    missingRead, refusedRead, conflictsRead, sourcesRead, componentItemsRead, mergeProposalsRead,
    pinQuestionsRead, visitQuestionsRead, approximatePointsRead, approximateUnhintedRead, findSitesRead, successorsRead,
    heldPeriodsRead, timeProposalsRead, handPlacementsRead, seriesQuestionsRead, borderAsksRead, arrivalsRead, heldRead,
    // A famous work no place is known to show (#1751): about no place, so no card of one.
    contentsRead, withdrawnRead, queryUnplacedWorks(idsOf('unplaced-works')),
  ]);

  const keptOutPage = paged(keptOut.rows);
  const answeredPage = paged(answeredWithdrawals.rows);
  const refusedPartsPage = paged(refusedParts.rows);

  // The arrays keep their names and their place at the top level — every reader of this
  // response indexes them by kind. What is new sits beside them: `order` is the page as
  // the keys phase chose it, which is the list the client actually draws (an array is
  // then a lookup by id, not an order of its own); `total` and `facets` are counted over
  // the union under the filter; and `paging` is the one cursor the open kinds share,
  // beside the three offsets that are not part of it.
  const response = {
    missing: cards(missing, isAdmin),
    refused: cards(refused, isAdmin),
    keptOut: cards(keptOutPage.items, isAdmin),
    conflicts: cards(conflicts, isAdmin),
    sources: cards(sources, isAdmin),
    componentItems: cards(componentItems, isAdmin),
    mergeProposals: cards(mergeProposals, isAdmin),
    pinQuestions: cards(pinQuestions, isAdmin),
    visitQuestions: cards(visitQuestions, isAdmin),
    heldPeriods: cards(heldPeriods, isAdmin),
    timeProposals: cards(timeProposals, isAdmin),
    handPlacements: cards(handPlacements, isAdmin),
    seriesQuestions: cards(seriesQuestions, isAdmin),
    borderAsks: cards(borderAsks, isAdmin),
    unplacedWorks,
    approximatePoints: cards(approximatePoints, isAdmin),
    approximateUnhinted: cards(approximateUnhinted, isAdmin),
    findSites: cards(findSites, isAdmin),
    successors: cards(successors, isAdmin),
    arrivals: cards(arrivals, isAdmin),
    held: cards(held, isAdmin),
    contents: cards(contents, isAdmin),
    withdrawn: cards(withdrawn, isAdmin),
    answeredWithdrawals: cards(answeredPage.items, isAdmin),
    refusedParts: cards(refusedPartsPage.items, isAdmin),
    limit,
    order: keys.map(k => ({
      kind: k.kind, id: k.id, askedAt: k.askedAt, runId: k.runId, subs: k.subs,
    })),
    total,
    facets,
    paging: {
      cursor: filters.cursor ?? null,
      nextCursor,
      from,
      keptOut: { offset: offsets.keptOut, hasMore: keptOutPage.hasMore },
      answeredWithdrawals: {
        offset: offsets.answeredWithdrawals, hasMore: answeredPage.hasMore,
      },
      refusedParts: {
        offset: offsets.refusedParts, hasMore: refusedPartsPage.hasMore,
      },
    },
  };
  // Which regions each coordinate move leaves and enters (#2203): the held
  // and conflicted coordinates, and the points a source moved under contents.
  // And how crowded each card's city is (#2282): the window's count and the
  // rule's, so a card reads the window only when a curator opens it. Each
  // writes its own fields, so the two are read at once (#2719).
  await Promise.all([
    attachRegionCrossings([...response.held, ...response.conflicts, ...response.contents]),
    attachCrowding(QUEUE_CARD_LISTS.flatMap(list => response[list]), { userId, isAdmin }),
    attachPastSiteRegions(response.heldPeriods),
  ]);
  return response;
}

/** Every list of cards the page answers, each of which carries `crowding`. */
const QUEUE_CARD_LISTS = [
  'missing', 'refused', 'keptOut', 'conflicts', 'sources', 'componentItems', 'mergeProposals', 'pinQuestions',
  'visitQuestions', 'heldPeriods', 'timeProposals', 'handPlacements', 'seriesQuestions', 'borderAsks', 'approximatePoints', 'approximateUnhinted', 'findSites', 'successors', 'arrivals', 'held',
  'contents', 'withdrawn',
  'answeredWithdrawals', 'refusedParts',
] as const;

/**
 * A query's rows as cards. The one place the queue's rows, which the driver
 * hands over untyped, are read as the columns its queries select (`QueueRow`).
 */
function cards(rows: readonly unknown[], admin: boolean): ReviewQueueItem[] {
  return rows.map(row => queueItemOf(row as QueueRow, { admin }));
}
