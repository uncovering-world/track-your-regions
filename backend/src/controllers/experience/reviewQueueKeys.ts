/**
 * The review queue's open questions as one dated list of keys (ADR-0051).
 *
 * The queue is one predicate per kind (`QUEUE_KINDS`) over the tables they read, and
 * until now it was also one statement per kind, each with its own
 * `LIMIT`/`OFFSET` and its own `ORDER BY`.
 * This is the other half of that shape: a `UNION ALL` of the same predicates
 * selecting nothing but the key of each question — its kind, the object it is
 * about, the run that asked it, the source, and, for the three gated kinds, the
 * sub-kinds the object holds — ordered and paged across all of them at once.
 * `reviewQueueController.ts` then hydrates the page's ids with the statements
 * that already know how to draw a card.
 *
 * **One statement, not one per kind and a merge.** The order is over the union, so a
 * page cannot be assembled from per-kind pages without reading all of them
 * whole — which is the read this replaces. The filters and the facet counts are
 * the same reason: a chip states what picking it would leave, which is a count
 * over the union under the other chips, and a client holding one page can
 * count nothing.
 *
 * **How a kind is dated** (ADR-0051 decision 1): every open question was asked
 * by a run, and a run has `completed_at`. `held` reads it through the
 * membership's `pending_change_sync_log_id`, `arrival` through the membership's
 * `first_seen_sync_log_id`, `conflict` through the changeset row's own
 * `sync_log_id`; `contents` has no run pointer and is dated by the newest
 * pending part it holds, `withdrawn` by the newest point a run marked,
 * `missing` by the object's own `missing_since`. `refused` dates loosely and
 * says so: a refusal is written on the membership, which carries no run, so it
 * takes the arrival run's date and falls back to the membership's `updated_at`.
 *
 * **The predicates are the queue's, shared.** Every branch below composes the
 * same `reviewQueuePredicates.ts` function its hydration statement in
 * `reviewQueueController.ts` / `reviewQueueContents.ts` does — `missingOpenSql`,
 * `refusedOpenSql`, `arrivalOpenSql`, `heldOpenSql`, `contentsWaitingSql`,
 * `withdrawnPartRecordOpenSql`/`withdrawnContainerOpenSql`, `conflictChangeOpenSql`
 * — plus the same claim-key formula, `claimKeySql`. ADR-0051 names the cost of
 * the design as what makes a question open having two places to land in one
 * endpoint; #805 Task 5 closed the gap that left between them — one function
 * per predicate, called from both — which is why both live in this directory
 * and why the facet counts read this union rather than re-deriving it.
 *
 * Measured on the development catalogue (2026-09-07, 1 621 open questions in
 * admin scope) for a page of 25 with its facets, either order, with or without
 * a search, a region, a kind or a run on it: **115–130 ms**, against 590 ms
 * for the nine statements the endpoint sends today.
 *
 * Counting the region facet by walking the region tree cost 330 ms on its
 * own. Counting through the root row placement already writes (see
 * `facet_region`, `reviewQueueFacets.ts`) removes the walk, and the facets are
 * identical row for row.
 */

import { CHANGE_FIELDS, firstAskedSql } from '../../db/changeFields.js';
import { pool } from '../../db/index.js';
import { isReadableInstant } from '../../types/instants.js';
import type { QueueFacets, QueueOrderEntry } from '../../api/responses/reviewQueue.js';
import { EMPTY_FACETS, FACETS_JSON_SQL, facetsSql, regionRootsCte } from './reviewQueueFacets.js';
import { QUEUE_KINDS, WAITING_SUBS, type QueueKind, type WaitingSub } from './reviewQueueVocabulary.js';
import {
  MEMBERSHIPS, claimsFacingSql, membershipOfferedSql, placeSourceIdsSql, kindRecordSql, recordAnswererSql, siteMembershipSql,
} from '../../db/membership.js';
import { linkableFindSql, mayBeFindOriginSql } from './siteFinds.js';
import { CURATOR_SCOPED_REGIONS_CTE, curatorPlaceScopeExists, curatorUnrestrictedScopeExists } from '../../middleware/auth.js';
import { placedLinkSql } from '../../db/readerPredicates.js';
import {
  contentsWaitingSql, linkMembershipSql, partRecordsReachedSql, unreadLinkSql,
} from './waitingCounts.js';
import { CLAIM_KEY_BY_FAMILY, CURATED_KEY_BY_FIELD } from '../../services/sync/changeSet.js';
import { answeredValueSql } from '../../db/refusals.js';
import {
  approximatePointAskedSql, approximatePointsOpenSql, arrivalOpenSql, claimKeySql, componentItemsOpenSql,
  conflictChangeOpenSql, heldOpenSql,
  membershipMissingOpenSql, mergeGroupCardsSql, mergeProposalOpenSql, missingOpenSql, openProposalSql, pairAnchorSql, pairCardSql,
  pairMembershipSql,
  pinQuestionOpenSql,
  refusedOpenSql,
  sourcesOpenSql, visitQuestionOpenSql, withdrawnContainerOpenSql, withdrawnPartRecordOpenSql,
} from './reviewQueuePredicates.js';
import { heldPeriodsKeysSql } from './heldPeriodPredicates.js';
import { handPlacementScopeSql, handPlacementsKeysSql } from './handPlacements.js';
import { timeProposalsKeysSql } from './timeProposalPredicates.js';
import { seriesQuestionsKeysSql } from './seriesQuestionPredicates.js';
import { borderAsksKeysSql } from './borderAskPredicates.js';
import { successorsKeysSql } from './reviewQueueSuccessors.js';
import { unplacedWorksKeysSql } from './unplacedWorkPredicates.js';
import { placeViewSourcesSql } from '../../db/sourceViews.js';
import { KEPT_KEYS, freshAdminKeys } from './reviewQueueKept.js';
import { isReadOnlyPreview } from '../../config/previewMode.js';

/**
 * The class order: what a curator works down when they sort by question rather
 * than by date. The two disagreements first, because they are the kinds where
 * the catalogue is actively saying two things — a source against a curator,
 * then two sources against each other; then what is waiting to be seen, then
 * what has left, then the two verdicts a rule already took. Last, the
 * candidate items of a site's components (#1272): every other question hides
 * or misdescribes something readers see, and this one adds what a component's
 * item would give it. Then two near places with similar names (#1249): nothing
 * is wrong on either card, and the question is whether readers should see one
 * card or two. A pin a run no longer agrees with (#1367) comes after all: the
 * place is as a curator left it, and the question is whether that answer still
 * stands. Last, a place a kind offers that few witnesses vouch for and Jev
 * reads as nothing to see (#1770): a suggestion, which a curator confirms or
 * turns down, about a place no source disputes. After it, what Wikidata says
 * replaced a place (#3022): both cards are right without it. Then a closure or a season
 * OpenStreetMap's opening hours propose (#2649): readers see nothing of it
 * until a curator says yes. Then a hand placement an edit of a world view
 * moved (#2652): readers find the place where the edit put it meanwhile. Last,
 * whether a place is one place or a group of places (#2126): readers see it as
 * one place with one pin until a curator answers. Last of all, a point near a
 * border (#2999): readers find it where its point lies meanwhile, which is
 * right for most of them. After all of them, a famous work no place is known to
 * show (#1751): readers see nothing of it until a curator names the place.
 */
export const KIND_RANK: Record<QueueKind, number> = {
  conflict: 1, sources: 2, waiting: 3, withdrawn: 4, refused: 5, missing: 6, 'component-items': 7,
  'merge-proposals': 8, 'pin-question': 9, 'visit-question': 10, 'approximate-points': 11, 'approximate-unhinted': 12,
  'find-sites': 13, successors: 14, 'held-periods': 15, 'time-proposals': 16, 'hand-placements': 17,
  'series-questions': 18, 'border-asks': 19, 'unplaced-works': 20,
};

// The words a `kind` chip may carry, and the only ones, are `QUEUE_KINDS` and
// `WAITING_SUBS` (`reviewQueueVocabulary.ts`). Passed on from here because the
// controller drops anything else out of the request before it gets here.
export { QUEUE_KINDS, WAITING_SUBS };
export type { QueueKind, WaitingSub };

/**
 * The filters that choose which open questions a curator is shown, however they
 * are shown: the list pages and orders them (`queryQueueKeys`), the map draws
 * every one of them (`reviewQueueMapController.ts`, #2477). One type and one
 * binding (`scopedQuestions`), so both read the same questions under the
 * same chips.
 */
export interface QueueSelection {
  q?: string;
  sourceIds?: number[];
  /** `arrival` | `held` | `contents` select waiting rows carrying that sub-kind. */
  kinds?: Array<QueueKind | WaitingSub>;
  /** The subtree of that region, or the rows in no region at all. */
  regionId?: number | 'none';
  runId?: number;
  showAside?: boolean;
}

/** A selection as the list reads it: ordered, and one page of it. */
export interface QueueFilters extends QueueSelection {
  sort: 'date' | 'question';
  cursor?: string;
  /**
   * The question a link names (`?row=waiting:126`, ADR-0051 decision 5). Read only
   * when there is no cursor: the first page then opens one key before it, so the
   * list arrives with the row on it and the row above for context (#843). A row
   * the filters exclude anchors nothing, and the first page is the list's top.
   */
  row?: { kind: QueueKind; id: number };
  /**
   * Where a list opened at a row began, as the page that answered it said
   * (`from` in the result): the first page read again from that key, inclusive.
   * What a refetch asks once the linked row may have been answered, so the list
   * stays where it was (#843). A cursor wins over it, and it over a row.
   */
  from?: string;
  limit: number;
}

/** One open question as the keys phase answers it: the entry the answer's `order` carries. */
export type QueueKey = QueueOrderEntry;

// The facets are the answer's own `QueueFacets` (`api/responses/reviewQueue.ts`).
export type { QueueFacets };

interface Cursor { askedAt: string | null; rank: number; id: number }

/** The curator whose scope and set-aside rows the statement reads: always `$1`. */
const USER_ID = '$1';

export function encodeCursor(k: Cursor): string {
  return Buffer.from(JSON.stringify(k)).toString('base64url');
}

/**
 * The cursor as it was written, or null for anything else.
 *
 * A cursor is a query parameter, so it arrives from wherever the reader's
 * address bar has been. An unreadable one opens the first page rather than an
 * error (`docs/tech/addresses.md`: a parameter that does not parse degrades
 * silently), and this returns the null that says so.
 */
export function decodeCursor(s: string): Cursor | null {
  try {
    const raw: unknown = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
    if (typeof raw !== 'object' || raw === null) return null;
    const { askedAt, rank, id } = raw as Record<string, unknown>;
    if (!Number.isInteger(rank) || !Number.isInteger(id)) return null;
    // A date the database will refuse is refused here instead: the value is
    // bound as `$n::timestamptz`, so `{"askedAt":"garbage"}` in someone's
    // address bar, or an offset Postgres cannot read, would be a 500 rather
    // than the first page (`isReadableInstant`, #2516).
    if (askedAt !== null && (typeof askedAt !== 'string' || !isReadableInstant(askedAt))) {
      return null;
    }
    return { askedAt: askedAt as string | null, rank: rank as number, id: id as number };
  } catch {
    return null;
  }
}

/**
 * A conflict: the newest changeset row still arguing with a claim the curator
 * holds. `queryConflicts` (`reviewQueueConflicts.ts`) is the authority — the
 * `DISTINCT ON`, the landed-changeset clause that stops a silent agreement
 * from looking like a standing disagreement, and the by-value refusal test.
 *
 * The claim test sits **outside** the `DISTINCT ON`, where the card asks it as
 * `WHERE q.proposed IS NOT NULL`: the newest changeset row is chosen first, and
 * only then asked whether anything on it is still open. Asked in the inner
 * `WHERE` it would be a different question — an older row whose field is
 * unanswered would win the pick and raise a card the queue does not have.
 * Aksum is that shape today: its newest proposal was refused by value on
 * 2026-08-14, so it is the one candidate row and it raises no card.
 */
function conflictKeysSql(scopeFilter: string, claimKey: (field: string) => string): string {
  return `
    SELECT 'conflict'::text AS kind, ${KIND_RANK.conflict} AS rank, q.id, q.name,
           ARRAY[q.source_id] AS source_ids, q.first_run_id AS run_id, q.first_asked_at AS asked_at,
           ARRAY[]::text[] AS subs
    FROM (
      -- Dated by the run that first asked (ADR-0174): the newest of the newest
      -- changeset row's claimed fields' first runs, which a run proposing the
      -- same again keeps.
      SELECT DISTINCT ON (e.id) e.id, e.name, l.source_id, ${claimsFacingSql('e', 'l.source_id')} AS curated_fields,
             ch.id AS change_id, COALESCE(first.run, ch.sync_log_id) AS first_run_id,
             COALESCE(fl.completed_at, l.completed_at) AS first_asked_at
      FROM experience_sync_changes ch
      JOIN experiences e ON e.id = ch.experience_id
      JOIN experience_sync_logs l ON l.id = ch.sync_log_id
      CROSS JOIN LATERAL (SELECT ${firstAskedSql('ch', 'curatedConflict')} AS run) first
      LEFT JOIN experience_sync_logs fl ON fl.id = first.run
      WHERE ${conflictChangeOpenSql('e', 'ch', 'l')}
        AND ${scopeFilter}
      ORDER BY e.id, ch.id DESC
    ) q
    WHERE EXISTS (
      SELECT 1 FROM ${CHANGE_FIELDS} cf
      WHERE cf.change_id = q.change_id AND cf.curated_conflict
        AND ${claimKey('cf.field')} = ANY(q.curated_fields)
        AND NOT EXISTS (SELECT 1 FROM experience_conflict_decisions d
                        WHERE d.experience_id = q.id AND d.field = cf.field
                          AND ${answeredValueSql('cf.field', 'd.declined', 'cf.new')}))`;
}

/**
 * An arrival: a membership from a gated source nobody has passed (ADR-0025),
 * any membership of the place (#1264) — the Capitoline Museums' Archaeology
 * arrival is asked about whichever source brought the place first.
 */
function arrivalKeysSql(scopeFilter: string): string {
  return `
        SELECT e.id, e.name, m.source_id, m.first_seen_sync_log_id AS run_id,
               l.completed_at AS asked_at, 'arrival'::text AS sub
        FROM experiences e
        JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
        LEFT JOIN experience_sync_logs l ON l.id = m.first_seen_sync_log_id
        WHERE ${arrivalOpenSql('e', 'm')}
          AND ${scopeFilter}`;
}

/**
 * A held proposal: a visible row whose newest content proposal the gate kept
 * out. The join to the log is what the card's `pending_change_sync_log_id IS
 * NOT NULL` says. The question is dated by the run that first asked it
 * (ADR-0174): the newest of the changeset row's held values' first runs
 * (`firstAskedSql`), so a run that proposes the same again leaves the date and
 * the run it is filed under alone.
 *
 * The changes are read from the memberships that point at one, materialized,
 * before the open test runs (#2719): joined plainly, the test is a filter on
 * the changes and runs on every changeset row the catalogue holds (34,009 on
 * the development catalogue on 2026-12-02) to keep the 430 a membership
 * points at, and the planner, estimating 7 of them, then loops over every
 * place for each.
 */
function heldKeysSql(scopeFilter: string): string {
  return `
        SELECT e.id, e.name, m.source_id, COALESCE(first.run, m.pending_change_sync_log_id),
               COALESCE(fl.completed_at, l.completed_at), 'held'
        FROM experiences e
        JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
        JOIN experience_sync_logs l ON l.id = m.pending_change_sync_log_id
        JOIN (WITH pointed AS MATERIALIZED (
                SELECT pch.* FROM experience_sync_changes pch
                 WHERE EXISTS (SELECT 1 FROM ${MEMBERSHIPS} pm
                                WHERE pm.experience_id = pch.experience_id
                                  AND pm.pending_change_sync_log_id = pch.sync_log_id))
              SELECT * FROM pointed) ch ON ch.experience_id = e.id
                                       AND ch.sync_log_id = m.pending_change_sync_log_id
        CROSS JOIN LATERAL (SELECT ${firstAskedSql('ch', 'held')} AS run) first
        LEFT JOIN experience_sync_logs fl ON fl.id = first.run
        WHERE ${heldOpenSql('e', 'm', 'ch')}
          AND ${scopeFilter}`;
}

/**
 * Unread contents: a visible row holding unread parts or works
 * (`reviewQueueContents.ts` § queryContents). No run pointer exists for it, so
 * the date is the newest such row's own — the record or the link a run wrote
 * when it brought it. `GREATEST` skips a NULL, so a card holding only works is dated by the
 * works.
 */
function contentsKeysSql(membershipScopeFilter: string): string {
  return `
        SELECT e.id, e.name, m.source_id, NULL, GREATEST(
                 (SELECT max(pr.created_at) FROM ${MEMBERSHIPS} pr
                   WHERE pr.id IN (${partRecordsReachedSql('e.id', 'm.id', 'unread')})),
                 (SELECT max(et.created_at) FROM experience_treasures et
                    JOIN treasures t ON t.id = et.treasure_id
                   WHERE et.experience_id = e.id AND ${placedLinkSql('et')}
                     AND ${unreadLinkSql('et', 't')}
                     AND ${linkMembershipSql('et')} = m.id)
               ), 'contents'
        FROM experiences e
        -- One question per membership holding unread rows it placed (#1290),
        -- whose source the scope and the source chip read; the waiting key
        -- folds the place's memberships into one row.
        JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
        WHERE ${contentsWaitingSql('e', 'm')}
          AND ${membershipScopeFilter}`;
}

/**
 * A run's questions: the ones it asked first (`run_id`, ADR-0174), and the
 * held and conflict questions it proposed again, which a curator looking at
 * what one run found can still reach (#2229).
 */
function runFilterSql(run: string): string {
  return `(k.run_id = ${run}
    OR (k.kind IN ('waiting', 'conflict') AND EXISTS (
      SELECT 1 FROM experience_sync_changes again
       WHERE again.experience_id = k.id AND again.sync_log_id = ${run}
         AND CASE k.kind WHEN 'waiting' THEN ${firstAskedSql('again', 'held')}
                         ELSE ${firstAskedSql('again', 'curatedConflict')} END IS NOT NULL)))`;
}

/**
 * The three gated kinds as one row per object, dated by the newest of them
 * (ADR-0051 decision 2): an object holding an unread arrival *and* unread works
 * is one question in either order, and its key stays `waiting:<id>` across a
 * refetch. `subs` says which of the three it holds, which is what the sub-kind
 * chips filter on and what the card's headings are drawn from.
 */
function waitingKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'waiting', ${KIND_RANK.waiting}, g.id, g.name, g.source_ids,
           g.run_id, g.asked_at, g.subs
    FROM (
      -- The newest sub-kind's run, preferring one that names a run at all:
      -- unread contents have no run pointer, so a place holding contents and a
      -- held proposal would otherwise be dated by the contents and filed under
      -- no run, dropping it out of the run chip that its held half belongs to.
      -- DISTINCT because two changeset rows under one run would otherwise put
      -- 'held' in the list twice, and the sub-kinds are a set.
      -- One row per place, whichever of its memberships ask (#1264): the
      -- sources are every one that asks, which the source chip matches.
      SELECT id, name, array_agg(DISTINCT source_id) AS source_ids,
             (array_agg(run_id ORDER BY (run_id IS NULL), asked_at DESC NULLS LAST))[1] AS run_id,
             max(asked_at) AS asked_at,
             array_agg(DISTINCT sub) AS subs
      FROM (
        ${arrivalKeysSql(membershipScopeFilter)}
        UNION ALL
        ${heldKeysSql(membershipScopeFilter)}
        UNION ALL
        ${contentsKeysSql(membershipScopeFilter)}
      ) gated
      GROUP BY id, name
    ) g`;
}

/**
 * The parts' lines the list withdrew, one row per place that answers for
 * them (`reviewQueueContents.ts` § queryWithdrawn). What counts as open is
 * `withdrawnPartRecordOpenSql`'s reasoning (`reviewQueuePredicates.ts`).
 */
function withdrawnKeysSql(scopeFilter: string): string {
  return `
    SELECT 'withdrawn', ${KIND_RANK.withdrawn}, e.id, e.name, ${placeSourceIdsSql('e')}, NULL,
           max(w.since), ARRAY[]::text[]
    FROM (SELECT ${recordAnswererSql('rec')} AS answerer, rec.missing_since AS since
            FROM ${MEMBERSHIPS} rec JOIN experiences part ON part.id = rec.experience_id
           WHERE ${withdrawnPartRecordOpenSql('rec', 'part')}) w
    JOIN experiences e ON e.id = w.answerer
    WHERE ${withdrawnContainerOpenSql('e')}
      AND ${scopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A rule's refusal nobody has answered, and the object a run stopped finding.
 * Both draw the same predicates the controller's cards do (`refusedOpenSql`,
 * `missingOpenSql`); the refusal's date is the one loose one in the list, and
 * ADR-0051 names it rather than leaving the kind out of the order.
 */
function refusedKeysSql(membershipScopeFilter: string): string {
  // One row per place, whichever of its memberships a rule refused (#1264):
  // the sources are every one that refused it, the run and date the newest.
  return `
    SELECT 'refused', ${KIND_RANK.refused}, g.id, g.name, g.source_ids, g.run_id, g.asked_at, ARRAY[]::text[]
    FROM (
      SELECT e.id, e.name, array_agg(DISTINCT m.source_id) AS source_ids,
             -- Preferring a refusal that names a run, as the waiting keys do, so a
             -- place stays under the run chip of the membership a run refused.
             (array_agg(m.first_seen_sync_log_id
                        ORDER BY (m.first_seen_sync_log_id IS NULL),
                                 COALESCE(l.completed_at, m.updated_at) DESC NULLS LAST))[1] AS run_id,
             max(COALESCE(l.completed_at, m.updated_at)) AS asked_at
      FROM experiences e
      JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
      LEFT JOIN experience_sync_logs l ON l.id = m.first_seen_sync_log_id
      WHERE ${refusedOpenSql('m')}
        AND ${membershipScopeFilter}
      GROUP BY e.id, e.name
    ) g`;
}

function missingKeysSql(scopeFilter: string, membershipScopeFilter: string): string {
  // The place every source stopped listing, or — never both, since the place's
  // flag reads missing only once every membership is — the kinds whose source
  // stopped listing a place another source still lists, one row per place in
  // scope by each of those sources (#1264).
  return `
    SELECT 'missing', ${KIND_RANK.missing}, e.id, e.name, ${placeSourceIdsSql('e')}, NULL,
           e.missing_since, ARRAY[]::text[]
    FROM experiences e
    WHERE ${missingOpenSql('e')}
      AND ${scopeFilter}
    UNION ALL
    SELECT 'missing', ${KIND_RANK.missing}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           max(m.missing_since), ARRAY[]::text[]
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    WHERE ${membershipMissingOpenSql('m', 'e')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A place two data sources describe differently, with a field nobody has
 * answered as the views stand (#1246, `sourcesOpenSql`). A question about every
 * source the place's views come from — its memberships' and a serial site's
 * whose component it is (`placeViewSourcesSql`, #2063) — so it is in a
 * curator's scope only where every one of those sources is, as the answer asks
 * (`resolveEverySourceScope`). Dated by the newest first run among its
 * memberships — the merge or the arrival that made the disagreement possible —
 * and by no run of its own, so it cannot be set aside with a run's batch.
 */
function sourcesKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'sources', ${KIND_RANK.sources}, e.id, e.name, g.source_ids, NULL, g.asked_at, ARRAY[]::text[]
    FROM experiences e
    CROSS JOIN LATERAL (
      SELECT ${placeViewSourcesSql('e.id')} AS source_ids,
             (SELECT max(COALESCE(l.completed_at, m.created_at))
                FROM ${MEMBERSHIPS} m
                LEFT JOIN experience_sync_logs l ON l.id = m.first_seen_sync_log_id
               WHERE m.experience_id = e.id AND ${kindRecordSql('m')}) AS asked_at
    ) g
    WHERE ${sourcesOpenSql('e')}
      AND NOT EXISTS (SELECT 1 FROM unnest(g.source_ids) AS m(source_id) WHERE NOT ${membershipScopeFilter})`;
}

/**
 * A place answering for a component some candidate Wikidata item of which
 * nobody has answered (#1272, `componentItemsOpenSql`): one row per place —
 * the serial site, or a part with a kind of its own (`recordAnswererSql`) —
 * in scope by the source of the site's World Heritage membership, and dated by
 * the newest proposal, since the finder is an admin's pass and not a run; it
 * names no run, so it is never set aside with a batch.
 */
function componentItemsKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'component-items', ${KIND_RANK['component-items']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           max(p.proposed_at), ARRAY[]::text[]
    FROM experience_component_item_proposals p
    JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
    JOIN experiences pl ON pl.id = rec.experience_id
    JOIN experiences e ON e.id = ${recordAnswererSql('rec')}
    JOIN ${MEMBERSHIPS} m ON ${siteMembershipSql('m', 'rec')}
    WHERE ${openProposalSql('p', 'rec', 'pl')}
      AND ${componentItemsOpenSql('e')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A place answering for a component the World Heritage list placed only
 * roughly and nobody has placed since (#1853, `roughRecordOpenSql`): one row
 * per place, in scope by the source of the site's World Heritage membership,
 * as `component-items` is. Undated: the list placed it, no run proposed
 * anything. `hinted` splits the card that asks (`approximate-points`) from the
 * list of components nothing says anything about (`approximate-unhinted`, #1903).
 */
function approximatePointsKeysSql(membershipScopeFilter: string, hinted: boolean): string {
  const kind = hinted ? 'approximate-points' : 'approximate-unhinted';
  return `
    SELECT '${kind}', ${KIND_RANK[kind]}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           NULL, ARRAY[]::text[]
    FROM ${MEMBERSHIPS} rec
    JOIN experiences pl ON pl.id = rec.experience_id
    JOIN experiences e ON e.id = ${recordAnswererSql('rec')}
    JOIN ${MEMBERSHIPS} m ON ${siteMembershipSql('m', 'rec')}
    WHERE ${approximatePointAskedSql(hinted, 'rec', 'pl')}
      AND ${approximatePointsOpenSql('e', hinted)}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * Near places with similar names nobody has answered (#1249,
 * `mergeProposalOpenSql`): one row per card — a group of near places on its
 * lowest id (`mergeGroupCardsSql`, #2829), and a pair one item proposes on
 * its kind's place (`pairCardSql`, #2126) — in scope by the source of any
 * membership of either place of any of its pairs, since a curator of either
 * may say what the two are, a serial site's part by its site's
 * (`pairMembershipSql`, #1250), and in a region by the pair's own place
 * (`pairAnchorSql`), as each pair was when it had a card of its own: a group
 * is listed to a regional curator who may answer one of its pairs. Dated by
 * the newest proposal; the pass is an admin's and names no run, so the row is
 * never set aside with a batch.
 */
function mergeProposalsKeysSql(isAdmin: boolean): string {
  const pairScopeFilter = queueScopeSql(isAdmin, 'm.source_id', pairAnchorSql('p'));
  return `
    SELECT 'merge-proposals', ${KIND_RANK['merge-proposals']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           max(p.proposed_at), ARRAY[]::text[]
    FROM experience_merge_proposals p
    JOIN experiences a ON a.id = p.place_a
    JOIN experiences b ON b.id = p.place_b
    LEFT JOIN ${mergeGroupCardsSql()} cards ON p.found_by <> 'shared_item' AND cards.place_id = p.place_a
    JOIN experiences e ON e.id = ${pairCardSql('p', 'cards')}
    JOIN ${MEMBERSHIPS} m ON ${pairMembershipSql('p', 'm')}
    WHERE ${mergeProposalOpenSql('p', 'a', 'b')}
      AND ${pairScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A curator's admission pin a run no longer agrees with (#1367,
 * `pinQuestionOpenSql`): one row per place, in scope by the source of the
 * membership asked about, under the run that asked and dated by when it first
 * asked — a later run asking the same keeps that date.
 */
function pinQuestionKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'pin-question', ${KIND_RANK['pin-question']}, e.id, e.name, array_agg(DISTINCT m.source_id),
           (array_agg(m.admission_question_sync_log_id ORDER BY m.admission_questioned_at DESC))[1],
           max(m.admission_questioned_at), ARRAY[]::text[]
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    WHERE ${pinQuestionOpenSql('m')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A run's question about an offered place with nothing to see (#1770,
 * `visitQuestionOpenSql`): one row per place, in scope by the source of the
 * membership asked about, under the run that asked and dated by when it
 * asked.
 */
function visitQuestionKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'visit-question', ${KIND_RANK['visit-question']}, e.id, e.name, array_agg(DISTINCT m.source_id),
           (array_agg(q.sync_log_id ORDER BY q.asked_at DESC))[1], max(q.asked_at), ARRAY[]::text[]
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN experience_visit_questions q ON q.membership_id = m.id
    WHERE ${visitQuestionOpenSql('q', 'm', 'e')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/**
 * A site a run proposed finds for, from their own points, that no curator has
 * answered (#2242, #2304, `openFindProposalsSql`): one row per site, in scope
 * by the source of any offered membership of the site, as the answer's place
 * scope is (`findSiteLinksController.ts`), and dated by its newest proposal. The run that proposes is every real run's
 * last step and names no log, so the row is never set aside with a batch.
 */
function findSitesKeysSql(membershipScopeFilter: string): string {
  return `
    SELECT 'find-sites', ${KIND_RANK['find-sites']}, e.id, e.name, array_agg(DISTINCT m.source_id), NULL,
           max(fsl.proposed_at), ARRAY[]::text[]
    FROM find_site_links fsl
    JOIN treasures t ON t.id = fsl.treasure_id
    JOIN experiences e ON e.id = fsl.site_id
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id AND ${membershipOfferedSql('m')}
    WHERE fsl.state = 'proposed'
      AND ${linkableFindSql('t')}
      AND ${mayBeFindOriginSql('e')}
      AND ${membershipScopeFilter}
    GROUP BY e.id, e.name`;
}

/** The order, over the union's own columns. `prefix` qualifies them for `json_agg`. */
function orderSql(sort: 'date' | 'question', prefix = ''): string {
  const date = `COALESCE(${prefix}asked_at, '-infinity') DESC`;
  return sort === 'date'
    ? `${date}, ${prefix}rank, ${prefix}id`
    : `${prefix}rank, ${date}, ${prefix}id`;
}

/**
 * The keyset predicate: everything the order places after the cursor's row.
 *
 * Written as its three cases rather than as a row comparison, because the two
 * orders mix directions — the date descends while the rank and the id ascend —
 * and `(a, b, c) < (x, y, z)` can only compare them all the same way. `NULL`
 * asked_at is `-infinity` on both sides, so a question with no date sorts last
 * in the date order and pages like any other.
 */
function cursorSql(sort: 'date' | 'question', at: string, rank: string, id: string): string {
  const stored = `COALESCE(asked_at, '-infinity')`;
  const given = `COALESCE(${at}::timestamptz, '-infinity')`;
  return sort === 'date'
    ? `(${stored} < ${given}
        OR (${stored} = ${given} AND rank > ${rank})
        OR (${stored} = ${given} AND rank = ${rank} AND id > ${id}))`
    : `(rank > ${rank}
        OR (rank = ${rank} AND ${stored} < ${given})
        OR (rank = ${rank} AND ${stored} = ${given} AND id > ${id}))`;
}

/**
 * The rows the order places strictly before `ref`'s: the keyset predicate turned
 * round, over `k`. What finds the key above a linked row (#843).
 */
function beforeSql(sort: 'date' | 'question', ref: string): string {
  return beforeKeySql(sort, `${ref}.asked_at`, `${ref}.rank`, `${ref}.id`);
}

/** The same, against a key given as three expressions (a bound cursor's values). */
function beforeKeySql(sort: 'date' | 'question', at: string, rank: string, id: string): string {
  const stored = `COALESCE(k.asked_at, '-infinity')`;
  const given = `COALESCE(${at}::timestamptz, '-infinity')`;
  return sort === 'date'
    ? `(${stored} > ${given}
        OR (${stored} = ${given} AND k.rank < ${rank})
        OR (${stored} = ${given} AND k.rank = ${rank} AND k.id < ${id}))`
    : `(k.rank < ${rank}
        OR (k.rank = ${rank} AND ${stored} > ${given})
        OR (k.rank = ${rank} AND ${stored} = ${given} AND k.id < ${id}))`;
}

/** The rows at or after `ref`'s in the order, over `k`: a page that begins with `ref`. */
function atOrAfterSql(sort: 'date' | 'question', ref: string): string {
  return `NOT ${beforeSql(sort, ref)}`;
}

/** The order turned round, so the first row is the one immediately before. */
function reverseOrderSql(sort: 'date' | 'question'): string {
  const date = `COALESCE(k.asked_at, '-infinity') ASC`;
  return sort === 'date'
    ? `${date}, k.rank DESC, k.id DESC`
    : `k.rank DESC, ${date}, k.id DESC`;
}

/**
 * A search reaches the database as one parameter, its wildcards escaped.
 *
 * A curator typing `100%` is looking for a name with a per-cent sign in it, not
 * for every name; the backslash is escaped too, or escaping the other two would
 * be undone by a name that ends in one.
 *
 * Exported because the search reaches four statements and not one: the union
 * here, and the three answered lists that are outside it
 * (`reviewQueueController.ts` § keptOut, `reviewQueueContents.ts` §
 * queryAnsweredWithdrawals, `reviewQueueRefusedParts.ts`). A second spelling of the escaping is how they
 * would come to disagree about what `100%` means.
 */
export function likeParam(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => '\\'.concat(c))}%`;
}

/**
 * The search over a row's name: the place's own, and for a near-places group
 * the name of any of its places (#2829), since a group is listed on its
 * lowest id while the curator may look for any place in it. The groups whose
 * places match are read once, not per row.
 */
function searchSql(q: string): string {
  return `(k.name ILIKE ${q} ESCAPE '\\'
           OR (k.kind = 'merge-proposals' AND k.id IN (
             SELECT cards.card_id FROM ${mergeGroupCardsSql()} cards
               JOIN experiences named ON named.id = cards.place_id
              WHERE named.name ILIKE ${q} ESCAPE '\\')))`;
}

/** A selection's filters as predicates over `scoped k`, with their values bound. */
export interface SelectionBound {
  source: string;
  kind: string;
  region: string;
  run: string;
  search: string;
  aside: string;
  regionCte: string;
}

/** The list's filters: the selection's, and where its page starts and how long it is. */
interface Bound extends SelectionBound {
  /**
   * The bound id of the region `?region=` names, or `NULL` (#1920): the list's
   * facets read it and the map's read does not, so only the list binds it, since
   * Postgres refuses a statement sent a parameter no expression references.
   */
  pickedRegion: string;
  cursor: string;
  /** The linked row and the key before it, when a page opens at a row (#843); '' otherwise. */
  anchorCte: string;
  /** Whether a listed key comes before the page's first: asked only of a page that opened mid-list. */
  midway: string;
  limit: string;
}

/** Every filter of a selection as a predicate over `scoped k`, with its values bound. */
function boundSelection(selection: QueueSelection, bind: (value: unknown) => string): SelectionBound {
  const kinds = selection.kinds ?? [];
  const top = kinds.filter(k => (QUEUE_KINDS as readonly string[]).includes(k));
  const subs = kinds.filter(k => (WAITING_SUBS as readonly string[]).includes(k));
  const region = regionFilter(selection.regionId, bind);
  return {
    source: selection.sourceIds?.length
      ? `k.source_ids && ${bind(selection.sourceIds)}::int[]` : 'TRUE',
    // Both arrays, always, when a kind chip is set: the five top kinds are
    // matched by name and the three sub-kinds against a waiting row's `subs`,
    // and either list may be empty without the other losing its meaning.
    kind: kinds.length
      ? `(k.kind = ANY(${bind(top)}::text[])
          OR (k.kind = 'waiting' AND k.subs && ${bind(subs)}::text[]))` : 'TRUE',
    region: region.predicate,
    regionCte: region.cte,
    run: selection.runId === undefined ? 'TRUE' : runFilterSql(bind(selection.runId)),
    search: selection.q === undefined ? 'TRUE' : searchSql(bind(likeParam(selection.q))),
    aside: selection.showAside
      ? 'TRUE'
      : `NOT EXISTS (SELECT 1 FROM curator_queue_set_aside sa
                      WHERE sa.user_id = ${USER_ID} AND sa.sync_log_id = k.run_id)`,
  };
}

/**
 * The chips' predicate over `scoped k`: the questions a selection lists. The
 * search and the set-aside batches are not in it, since `scoped` has already
 * applied them, and the facets each leave one chip of it out.
 */
export function selectedSql(f: SelectionBound): string {
  return `${f.source} AND ${f.kind} AND ${f.region} AND ${f.run}`;
}

/** The list's filters: the selection's, bound first, then the page's own. */
function boundFilters(filters: QueueFilters, selected: SelectionBound, bind: (value: unknown) => string): Bound {
  const cursor = filters.cursor === undefined ? null : decodeCursor(filters.cursor);
  const from = cursor === null && filters.from !== undefined ? decodeCursor(filters.from) : null;
  const anchored = cursor === null && from === null && filters.row !== undefined;
  const bound: Bound = {
    ...selected,
    pickedRegion: pickedRegionSql(filters.regionId, bind),
    cursor: 'TRUE',
    anchorCte: '',
    midway: 'false',
    limit: bind(filters.limit + 1),
  };
  const listed = () => selectedSql(bound);
  if (from !== null || anchored) {
    bound.midway = `EXISTS (
      SELECT 1 FROM scoped k, (SELECT * FROM page_rows p ORDER BY ${orderSql(filters.sort, 'p.')} LIMIT 1) f
       WHERE ${listed()} AND ${beforeSql(filters.sort, 'f')})`;
  }
  if (from !== null) {
    bound.cursor = `NOT ${beforeKeySql(filters.sort, bind(from.askedAt), bind(from.rank), bind(from.id))}`;
  }
  if (cursor !== null) {
    bound.cursor = cursorSql(filters.sort, bind(cursor.askedAt), bind(cursor.rank), bind(cursor.id));
  }
  if (anchored) {
    // No anchor (the row is filtered out or answered) is the list's top.
    bound.cursor = `(NOT EXISTS (SELECT 1 FROM page_start)
      OR EXISTS (SELECT 1 FROM page_start s WHERE ${atOrAfterSql(filters.sort, 's')}))`;
    // The linked key as the filters list it, then the one the order places right
    // before it — or the linked key itself when it is the first, or when a page of
    // one has no room for the key before it.
    const pageStart = filters.limit === 1 ? 'SELECT a.asked_at, a.rank, a.id FROM anchor a' : `
    SELECT * FROM (
      SELECT k.asked_at, k.rank, k.id FROM scoped k, anchor a
      WHERE ${listed()} AND ${beforeSql(filters.sort, 'a')}
      ORDER BY ${reverseOrderSql(filters.sort)}
      LIMIT 1
    ) before_anchor
    UNION ALL
    SELECT a.asked_at, a.rank, a.id FROM anchor a
    WHERE NOT EXISTS (
      SELECT 1 FROM scoped k WHERE ${listed()} AND ${beforeSql(filters.sort, 'a')}
    )`;
    bound.anchorCte = `
, anchor AS (
    SELECT k.asked_at, k.rank, k.id FROM scoped k
    WHERE ${listed()} AND k.kind = ${bind(filters.row!.kind)} AND k.id = ${bind(filters.row!.id)}
  )
, page_start AS (${pageStart}
  )`;
  }
  return bound;
}

/** The bound id the facets name the picked region by (#1920), or `NULL` for none and for the unplaced bucket. */
function pickedRegionSql(regionId: number | 'none' | undefined, bind: (value: unknown) => string): string {
  return typeof regionId === 'number' ? bind(regionId) : 'NULL';
}

/**
 * The region filter, and the walk it needs.
 *
 * A region chip means the region and everything under it — a curator picking
 * Europe means the sites in France — so the subtree is walked rather than
 * matched. "Unplaced" is the absence of any assignment at all, which is 28
 * objects on the development catalogue today: a control that could not name
 * them would hide them from every curator who touched the region chip.
 */
function regionFilter(
  regionId: number | 'none' | undefined,
  bind: (value: unknown) => string,
): { predicate: string; cte: string } {
  if (regionId === 'none') {
    return {
      predicate: 'NOT EXISTS (SELECT 1 FROM experience_regions er WHERE er.experience_id = k.id)',
      cte: '',
    };
  }
  if (regionId === undefined) return { predicate: 'TRUE', cte: '' };
  // A near-places group is within the region where any of its places is (#2829): it is listed on its lowest id,
  // which may lie outside the region a curator of one of its pairs picks. The groups are read once, not per row.
  return {
    predicate: `(EXISTS (SELECT 1 FROM experience_regions er
                          JOIN region_subtree rs ON rs.id = er.region_id
                         WHERE er.experience_id = k.id)
                 OR (k.kind = 'merge-proposals' AND k.id IN (
                   SELECT cards.card_id FROM ${mergeGroupCardsSql()} cards
                     JOIN experience_regions er ON er.experience_id = cards.place_id
                     JOIN region_subtree rs ON rs.id = er.region_id)))`,
    cte: regionSubtreeCte(bind(regionId)),
  };
}

/**
 * `region_subtree`: the region `regionParam` binds and every region under it,
 * appended to a `WITH RECURSIVE` prelude. What "within a region" means
 * wherever a curator filters by one — the queue's Region chip and the crowded
 * cities' (#2349) — so a place lies within a region when it is placed in the
 * region or anywhere under it.
 */
export function regionSubtreeCte(regionParam: string): string {
  return `
, region_subtree AS (
    SELECT r.id FROM regions r WHERE r.id = ${regionParam}
    UNION
    SELECT r.id FROM regions r JOIN region_subtree p ON r.parent_region_id = p.id
  )`;
}

/** The page, the total under the filter, and the facets, as one row of JSON. */
function resultSql(f: Bound, sort: 'date' | 'question'): string {
  return `
SELECT (SELECT json_agg(p ORDER BY ${orderSql(sort, 'p.')}) FROM page_rows p) AS page,
       (SELECT count(*)::int FROM scoped k
         WHERE ${selectedSql(f)}) AS total,
       ${f.midway} AS midway,
       ${FACETS_JSON_SQL} AS facets`;
}

/** A timestamp as the driver hands it over: `json_agg`'s text, or a `Date`. */
type StoredDate = string | Date | null;

interface KeyRow {
  kind: QueueKind;
  rank: number;
  id: number;
  asked_at: StoredDate;
  run_id: number | null;
  subs: WaitingSub[] | null;
}

/**
 * One ISO string for a date, for the caller.
 *
 * The page arrives as `json_agg`, so a timestamp is already a string —
 * `2026-09-05T19:01:19.748023+00:00`, not the `Date` a plain column read would
 * give. Both are normalised here so a day heading is drawn from the same text
 * whichever way the row was read.
 */
function isoOrNull(value: StoredDate): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The date a cursor carries: the row's own text, at the precision the database
 * stores it.
 *
 * Not `isoOrNull`, and this is the whole of the difference: `toISOString`
 * truncates to milliseconds, so a cursor built from
 * `19:01:19.748023+00:00` says `19:01:19.748Z`, which is *smaller* than the
 * row it came from. The next page asks for rows strictly older than that, and
 * every key sharing the truncated instant is skipped — 1 255 of them share
 * run 98's `completed_at` today, so the page boundary would fall inside that
 * group and silently drop its tail. A `Date` (a plain column read) has only
 * milliseconds to give and is handed on as it is.
 */
function cursorDate(value: StoredDate): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function toKey(row: KeyRow): QueueKey {
  return {
    kind: row.kind,
    id: row.id,
    askedAt: isoOrNull(row.asked_at),
    runId: row.run_id,
    subs: row.subs ?? [],
  };
}

/**
 * The curator's scope over a queue row: an unrestricted scope on what the
 * question belongs to, or a region the place lies in. Correlated on the row
 * rather than on a request filter, since the union spans sources: `'place'`
 * for a question about the place as a whole, which a curator of any source the
 * place holds answers (`curatorPlaceScopeExists`), and `'m.source_id'` for one
 * a membership asks, which is that membership's source's. The region is read
 * on the row's place, or on `placeId` where a membership's question is
 * another place's: a near pair on a group's card is in a region by its own
 * place (#2829).
 */
export function queueScopeSql(isAdmin: boolean, of: 'place' | 'm.source_id', placeId = 'e.id'): string {
  const unrestricted = of === 'place' ? curatorPlaceScopeExists('e.id') : curatorUnrestrictedScopeExists(of);
  return isAdmin
    ? 'TRUE'
    : `(${unrestricted} OR EXISTS (
         SELECT 1 FROM experience_regions er
         JOIN curator_scoped_regions s ON s.id = er.region_id
         WHERE er.experience_id = ${placeId}
       ))`;
}

/**
 * The union of every open question's keys under a curator's scope: the
 * statement the review queue's kept keys are built from for an admin
 * (`reviewQueueKept.ts`), and what a curator of some sources or regions reads
 * live, since that scope folds memberships inside it. Binds the curated-key
 * maps the conflict branch reads; a curator's scope reads `$1`.
 */
function liveKeysSql(isAdmin: boolean, bind: (value: unknown) => string): string {
  // The same scope the card statements carry, correlated on each row's own
  // source rather than on a request filter: the union spans sources.
  const scopeFilter = queueScopeSql(isAdmin, 'place');
  // A question a membership asks is in scope by that membership's source (#1264).
  const membershipScopeFilter = queueScopeSql(isAdmin, 'm.source_id');
  const keyMap = bind(JSON.stringify(CURATED_KEY_BY_FIELD));
  const family = bind(JSON.stringify(CLAIM_KEY_BY_FAMILY));
  const claimKey = (field: string) => claimKeySql(field, keyMap, family);
  return `${conflictKeysSql(scopeFilter, claimKey)}
    UNION ALL${sourcesKeysSql(membershipScopeFilter)}
    UNION ALL${waitingKeysSql(membershipScopeFilter)}
    UNION ALL${withdrawnKeysSql(scopeFilter)}
    UNION ALL${refusedKeysSql(membershipScopeFilter)}
    UNION ALL${missingKeysSql(scopeFilter, membershipScopeFilter)}
    UNION ALL${componentItemsKeysSql(membershipScopeFilter)}
    UNION ALL${mergeProposalsKeysSql(isAdmin)}
    UNION ALL${pinQuestionKeysSql(membershipScopeFilter)}
    UNION ALL${visitQuestionKeysSql(membershipScopeFilter)}
    UNION ALL${approximatePointsKeysSql(membershipScopeFilter, true)}
    UNION ALL${approximatePointsKeysSql(membershipScopeFilter, false)}
    UNION ALL${findSitesKeysSql(membershipScopeFilter)}
    UNION ALL${successorsKeysSql(KIND_RANK.successors, placeId => queueScopeSql(isAdmin, 'm.source_id', placeId))}
    UNION ALL${heldPeriodsKeysSql(KIND_RANK['held-periods'], membershipScopeFilter)}
    UNION ALL${timeProposalsKeysSql(KIND_RANK['time-proposals'], membershipScopeFilter)}
    UNION ALL${handPlacementsKeysSql(KIND_RANK['hand-placements'], handPlacementScopeSql(isAdmin))}
    UNION ALL${seriesQuestionsKeysSql(KIND_RANK['series-questions'], membershipScopeFilter)}
    UNION ALL${borderAsksKeysSql(KIND_RANK['border-asks'], membershipScopeFilter)}
    UNION ALL${unplacedWorksKeysSql(KIND_RANK['unplaced-works'], isAdmin)}`;
}

/** The statement that selects every open question's keys as an admin sees them, with its values. */
export function adminKeysSql(): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  return { sql: `SELECT kind, rank, id, name, source_ids, run_id, asked_at, subs FROM (${liveKeysSql(true, bind)}) k`, params };
}

/**
 * The opening of every statement over the open questions: the union of their
 * keys (`keys`), searched, without the batches this curator set aside
 * (`scoped`), and the region subtree a region chip walks. What a reader of it
 * lists is `selectedSql` of the returned filters over `scoped k`. An admin's
 * keys are the kept ones, built again first where a write marked them stale
 * (ADR-0262); a curator's, and an admin's in a read-only preview, are the
 * union under their scope.
 *
 * Binds, in this order, the curated-key maps a curator's union reads and the
 * selection's values; `$1` must already be the curator's id, which the scope
 * and the set-aside read.
 */
export async function scopedQuestions(
  isAdmin: boolean, selection: QueueSelection, bind: (value: unknown) => string,
): Promise<{ sql: string; selected: SelectionBound }> {
  // A read-only preview cannot build the kept keys again, so an admin there reads the union live.
  const kept = isAdmin && !isReadOnlyPreview();
  if (kept) await freshAdminKeys(adminKeysSql);
  const keys = kept ? `SELECT kind, rank, id, name, source_ids, run_id, asked_at, subs FROM ${KEPT_KEYS}` : liveKeysSql(isAdmin, bind);
  const f = boundSelection(selection, bind);

  const sql = `${CURATOR_SCOPED_REGIONS_CTE}
, keys AS (${keys})
, searched AS (
    SELECT k.kind, k.rank, k.id, k.name, k.source_ids, k.run_id, k.asked_at, k.subs
    FROM keys k
    WHERE ${f.search}
  )
, scoped AS (
    SELECT k.* FROM searched k WHERE ${f.aside}
  )${f.regionCte}`;
  return { sql, selected: f };
}

/**
 * The keys of every open question this curator may be asked, filtered, ordered
 * and paged, with the count each chip would leave.
 */
export async function queryQueueKeys(
  { userId, isAdmin, filters }: { userId: number; isAdmin: boolean; filters: QueueFilters },
): Promise<{ keys: QueueKey[]; nextCursor: string | null; from: string | null; total: number; facets: QueueFacets }> {
  const params: unknown[] = [userId];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const scoped = await scopedQuestions(isAdmin, filters, bind);
  const f = boundFilters(filters, scoped.selected, bind);

  const sql = `${scoped.sql}${regionRootsCte(USER_ID)}${f.anchorCte}
, page_rows AS (
    SELECT k.kind, k.rank, k.id, k.run_id, k.asked_at, k.subs
    FROM scoped k
    WHERE ${selectedSql(f)} AND ${f.cursor}
    ORDER BY ${orderSql(filters.sort)}
    LIMIT ${f.limit}
  )${facetsSql(f, USER_ID, isAdmin ? 'TRUE' : 'w.is_public')}${resultSql(f, filters.sort)}`;

  const { rows } = await pool.query(sql, params);
  const row = (rows[0] ?? {}) as {
    page?: KeyRow[] | null; total?: number; midway?: boolean; facets?: Partial<QueueFacets> | null;
  };
  const page = row.page ?? [];
  // One row more than the page was asked for, so "is there another page" is
  // answered by the rows rather than by a second count.
  const hasMore = page.length > filters.limit;
  const pageRows = page.slice(0, filters.limit);
  const keys = pageRows.map(toKey);
  // Built from the row rather than from the key: the cursor keeps the stored
  // text of the timestamp, which `askedAt` has already rounded to milliseconds.
  const last = pageRows[pageRows.length - 1];
  const firstRow = pageRows[0];
  const keyOf = (k: KeyRow) => encodeCursor({ askedAt: cursorDate(k.asked_at), rank: k.rank ?? KIND_RANK[k.kind], id: k.id });
  const facets = row.facets ?? {};
  return {
    keys,
    nextCursor: hasMore && last ? keyOf(last) : null,
    // The key a page opened mid-list began with, so the list can be read again from
    // there once the row it was opened at is answered; null at the list's top.
    from: row.midway && firstRow ? keyOf(firstRow) : null,
    total: Number(row.total ?? 0),
    facets: { ...EMPTY_FACETS, ...facets },
  };
}
