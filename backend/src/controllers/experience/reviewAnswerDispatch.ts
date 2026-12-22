/**
 * One review row, one answer: which writer that is, and what it is told
 * (#852).
 *
 * Every row in the review feed is a change the source proposes, and a
 * proposal has two answers — accept it or reject it — whatever the row's
 * kind. This module is the table that says what each answer *does* for each
 * kind, and it does none of it itself: every arm calls the `*UnderLock`
 * function the single-row card already calls, so one row and a hundred are
 * decided by the same statements, under the same lock, with the same
 * refusals. The batch controller loops; this dispatches.
 *
 * | kind | accept | reject | lost |
 * |---|---|---|---|
 * | waiting, arrival | publish the object and what arrived with it | keep it out (a curator's refusal, with the batch's reason; refused without one) | — |
 * | waiting, held | publish every open held field and part, and the unread contents | refuse every open held row, and the unread contents | — |
 * | waiting, contents only | release the unread parts and works | refuse them | — |
 * | conflict | take the source's value for every open field | keep ours for every open field | — |
 * | sources | refused: which source is chosen on the card | keep what the place shows for every open field | — |
 * | component-items | confirm the exact candidates: the same name at the same spot, save one taken back, holding another part of the site, placed in another site by Wikidata, whose component's reference another item carries too, or competing with another for its component or its item (`openCandidates`) | turn down every open candidate | — |
 * | merge-proposals | make the exact pairs one place: the same name within fifty metres | keep every open near pair two places | — |
 * | pin-question | refused: a pin is a person's answer, answered on its card | refused, the same | — |
 * | visit-question | refused: a refusal pins the place out of its kind, answered on its card | keep it in the kind; refused on a question whether the place is gone, whose day is given on its card | — |
 * | approximate-points | refused: where a component stands is read off its card's map | refused, the same | — |
 * | approximate-unhinted | refused, as approximate-points | refused, the same | — |
 * | find-sites | refused: where a find comes from is read one find at a time | refused, the same | — |
 * | held-periods | refused: a place's dates are read off its card, one list at a time | refused, the same | — |
 * | time-proposals | refused: a closure's end or a season's months is completed on its card | refused, the same | — |
 * | hand-placements | refused: where a record goes is a region chosen on its card | refused, the same | — |
 * | series-questions | refused: a group's parts are ticked on its card | one place: never asked again | — |
 * | border-asks | refused: which side is answered on its card | refused, the same | — |
 * | refused | keep it out (confirm, unpinned) | put it back for now (override, unpinned; publishes an arrival) | — |
 * | missing | former: delisted, still there | the object stays: false alarm | no longer exists |
 * | missing, one kind (#1264) | no longer that kind (former, or out of the kind) | it stays in the kind | — |
 * | withdrawn | every open line: former | every open line: stays | every open line: lost |
 *
 * **What is asked is re-asked under the lock, never trusted from the row.** A
 * `waiting` row's sub-kinds are read here from the membership, not from the
 * client; the held and conflict writers compare `runId` with the pointer and
 * refuse a replaced proposal; the two verdict writers take the `expected`
 * block an open row means and refuse a row that moved. What the client sends
 * is which row and which answer — the same two things a click sends.
 */

import { chooseViewsUnderLock, keepingChoices } from './viewChoiceController.js';
import {
  answerComponentItemsUnderLock, openCandidates, readItemContents,
} from './componentItemController.js';
import { answerMergeProposalsOneByOne, openPairs, type AdmittedPairs } from './mergeProposalController.js';
import { answerVisitQuestionUnderLock } from './visitQuestionController.js';
import { answerOnePlaceUnderLock } from './seriesAnswers.js';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, membershipToAnswerSql, recordsAnsweredUnderSql } from '../../db/membership.js';
import { acceptSourceUnderLock } from './acceptSourceController.js';
import { refuseArrivalUnderLock, refuseContentsUnderLock } from './curatorRefusalController.js';
import { declineSourceUnderLock } from './declineSourceController.js';
import { refuseUnderLock } from './declineHeldController.js';
import {
  answerAdmissionUnderLock, answerStateUnderLock, type AnswerRefusal,
} from './lifecycleController.js';
import { answerPartRecordStateUnderLock } from './partRecordStateController.js';
import { answerStandingUnderLock } from './standingController.js';
import { publishUnderLock } from './publishController.js';
import {
  membershipMissingOpenSql, missingOpenSql, refusedOpenSql, withdrawnContainerOpenSql, withdrawnPartRecordOpenSql,
} from './reviewQueuePredicates.js';
import { arrivalWaitingSql, contentsWaitingSql, heldWaitingSql } from './waitingCounts.js';

// A batch names a row by its question's class and answers with one of the three
// answers, in the queue's own words (`reviewQueueVocabulary.ts`).
import type { PlacementFailure, PublishResult } from '../../api/responses/curation.js';
import type { ReviewAnswerDid } from '../../api/responses/reviewQueue.js';
import type { QueueKind as AnswerKind, ReviewAnswer as Answer } from './reviewQueueVocabulary.js';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import type { CurationReasonCode } from '@tyr/shared/curationLog';

export type { AnswerKind, Answer };

export interface AnswerRow {
  kind: AnswerKind;
  id: number;
  /** The run the curator saw the question asked by — the key's own `runId`. */
  runId: number | null;
  /** The membership the row is about (#1264), or null for the one each writer picks. */
  membershipId: number | null;
}

/** What one answer did, counted: the answer's schema, `ReviewAnswerDid` (ADR-0066). */
export type Did = ReviewAnswerDid;

/** The world views an answer's re-placement failed for, in `PublishResult`'s words. */
export interface Placement {
  worldViews: PlacementFailure[];
}

export type Outcome =
  | { did: Did; placement?: Placement }
  | { refusal: AnswerRefusal };

type Answerer = {
  experienceId: number; userId: number; logRegionId: number | null; runId: number | null;
  /** For a `sources` row, the sources its scope was resolved over (`resolveEverySourceScope`). */
  scopedSourceIds?: readonly number[];
  /** For a `merge-proposals` row, the pairs its scope admits, each with its history row's region (`mergeProposalsScope`). */
  scopedPairs?: AdmittedPairs;
  /** The membership the row named (#1264), or null for the one each writer picks. */
  membershipId: number | null;
  /**
   * The batch an answer over a selection of many is one of (#863). Every arm
   * that publishes, turns away, puts back or answers a source's value names it
   * on its log entry, so a considered act is told from a batch's in one query.
   */
  batchId?: string;
  /**
   * Why a rejection turns an arrival away, or why a lost answer's places are
   * gone, and the curator's words: one for every row (#863).
   */
  reasonCode?: CurationReasonCode;
  note?: string;
};


/** Answer one row; the caller has resolved the scope and catches what throws. */
export async function answerRow(
  who: Answerer, kind: AnswerKind, answer: Answer,
): Promise<Outcome> {
  if (answer === 'lost' && kind !== 'missing' && kind !== 'withdrawn') {
    return refused(409, 'Lost is an answer about an object or a part that has left, not about this row');
  }
  switch (kind) {
    case 'waiting': return answerWaiting(who, answer);
    case 'conflict': return answerConflict(who, answer);
    case 'sources': return answerSources(who, answer);
    case 'component-items': return answerComponentItems(who, answer);
    case 'merge-proposals': return answerMergeProposals(who, answer);
    // A pin is a person's answer to one row, and a batch neither makes one nor
    // takes one back (ADR-0067, ADR-0096): the card asks it (#1367).
    case 'pin-question': return refused(409, 'A pin is answered on its own card, where the curator\'s answer and the run\'s are read side by side');
    case 'visit-question': return answerVisitQuestion(who, answer);
    // Where a component stands is a pin placed on a map, one point at a time,
    // never a batch's verdict (#1853).
    case 'approximate-points':
    case 'approximate-unhinted': return refused(409, 'Where a component stands is answered on its card, one point at a time, off its map');
    // A find's point says where it comes from, what a painting shows or where a
    // lost original stood: each is read on its own, never a batch's verdict (#2304).
    case 'find-sites': return refused(409, 'Where a find comes from is answered on its card, one find at a time');
    // A place's time is a date and a word read off its card, never a batch's verdict (#2649).
    case 'held-periods': return refused(409, "A place's dates are answered on their card, one list at a time");
    // A closure's end or a season's months is a curator's completion of what
    // OpenStreetMap says, read on its card (#2649).
    case 'time-proposals': return refused(409, 'A closure or a season is answered on its card, one proposal at a time');
    // Where a hand-placed record goes is a region a curator picks on its card (#2652).
    case 'hand-placements': return refused(409, 'Where a record goes is answered on its card, one placement at a time');
    case 'series-questions': return answerSeriesQuestion(who, answer);
    case 'border-asks': return refused(409, 'Which side of a border a place is on is answered on its card, one place at a time');
    case 'refused': return answerRefused(who, answer);
    case 'missing': return answerMissing(who, answer);
    case 'withdrawn': return answerWithdrawn(who, answer);
  }
}

function refused(status: number, error: string): Outcome {
  return { refusal: { status, error } };
}

/** The writers' own refusal shapes, folded into one: some carry no status. */
function refusedBy(refusal: { status?: number; error: string }): Outcome {
  return { refusal: { ...refusal, status: refusal.status ?? 409 } };
}

function placementOf(
  result: Pick<PublishResult, 'placementFailed' | 'placementFailedWorldViews'>,
): Placement | undefined {
  return result.placementFailed ? { worldViews: result.placementFailedWorldViews ?? [] } : undefined;
}

const RELOAD_RUN = 'This row names no run — reload to see which run proposed it';

/** The membership a row named, as a writer's input takes it: absent where it named none (#1264). */
function named(membershipId: number | null): { membershipId?: number } {
  return membershipId === null ? {} : { membershipId };
}

/**
 * The three gated sub-kinds, read from the membership rather than taken from
 * the client: an object is one row in the feed however many it holds
 * (ADR-0051 decision 2), and the answer reaches all of them.
 */
async function answerWaiting(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, runId, membershipId } = who;
  const read = await pool.query(
    `SELECT (${arrivalWaitingSql()}) AS arrival,
            (${heldWaitingSql()}) AS held,
            (${contentsWaitingSql()}) AS contents
       FROM experiences e
       JOIN ${MEMBERSHIPS} m ON m.id = ${membershipToAnswerSql('e.id', 'waiting', '$2::int')}
      WHERE e.id = $1`,
    [experienceId, membershipId],
  );
  const subs = read.rows[0] as WaitingSubs | undefined;
  if (!subs || (!subs.arrival && !subs.held && !subs.contents)) {
    return refused(409, 'Already answered: this object is not waiting on anything');
  }
  if (subs.held && runId === null) return refused(409, RELOAD_RUN);
  return answer === 'accept' ? acceptWaiting(who, subs) : rejectWaiting(who, subs);
}

type WaitingSubs = { arrival: boolean; held: boolean; contents: boolean };

/**
 * The publish body a whole-card answer sends, the three shapes the card's own
 * `publishBodyFor` sends: an arrival's publish takes what arrived with it; a
 * held object's takes every open row of the proposal *and* the unread
 * contents; contents alone is the third.
 */
function publishBodyFor(subs: WaitingSubs, runId: number | null) {
  if (subs.arrival) return {};
  if (subs.held) return { expectedSyncLogId: runId as number };
  return { contentsOnly: true as const };
}

async function acceptWaiting(who: Answerer, subs: WaitingSubs): Promise<Outcome> {
  const { experienceId, userId, logRegionId, runId, membershipId, batchId } = who;
  const outcome = await publishUnderLock(experienceId, userId, logRegionId, {
    ...publishBodyFor(subs, runId), ...named(membershipId),
  }, undefined, { batchId });
  if (outcome.refusal) return refusedBy(outcome.refusal);
  const r = outcome.result!;
  // `fields` only where the row held a proposal: the report tells an arrival,
  // a held change and unread contents apart by which counts are present.
  return {
    did: {
      published: subs.arrival ? 1 : 0,
      ...(subs.held ? { fields: r.appliedFields.length + r.appliedParts.length } : {}),
      locations: r.locationsPublished,
      treasureLinks: r.treasureLinksPublished,
      treasures: r.treasuresPublished,
    },
    placement: placementOf(r),
  };
}

/**
 * An arrival turned away with a reason, in a batch as on its card
 * (`refuseArrivalBodySchema`): the batch's one reason is every row's, and an
 * arrival rejected without one is refused.
 */
async function turnArrivalAway(who: Answerer): Promise<Outcome> {
  const { experienceId, userId, logRegionId, membershipId, reasonCode, note } = who;
  if (reasonCode === undefined) return refused(400, 'Turning an arrival away needs a reason, chosen under Turn away');
  const outcome = await refuseArrivalUnderLock(experienceId, userId, logRegionId, {
    ...named(membershipId), reasonCode, note, batchId: who.batchId,
  });
  return outcome.refusal ? refusedBy(outcome.refusal) : { did: { published: 0 } };
}

async function rejectWaiting(who: Answerer, subs: WaitingSubs): Promise<Outcome> {
  const { experienceId, userId, logRegionId, runId, membershipId } = who;
  if (subs.arrival) return turnArrivalAway(who);
  const did: Did = {};
  let placement: Placement | undefined;
  if (subs.held) {
    const outcome = await refuseUnderLock(
      experienceId, userId, logRegionId, null, runId as number, membershipId, who.batchId,
    );
    if (outcome.refusal) return refusedBy(outcome.refusal);
    // Every held row refused, the object's own fields and the parts' alike —
    // one count, as the accept side counts what it applied.
    did.fields = outcome.result!.declinedFields.length
      + outcome.result!.declinedParts.reduce((n, part) => n + part.fields.length, 0);
  }
  if (subs.contents) {
    const outcome = await refuseContentsUnderLock(experienceId, userId, logRegionId, {
      ...named(membershipId), batchId: who.batchId,
    });
    // A held refusal that landed is an answer even where the contents moved
    // in between; only a row with nothing else to answer reports the miss.
    if (outcome.refusal && !subs.held) return refusedBy(outcome.refusal);
    did.locations = (did.locations ?? 0) + (outcome.result?.locationsRefused ?? 0);
    did.treasureLinks = outcome.result?.treasureLinksRefused ?? 0;
    if (outcome.result) placement = placementOf(outcome.result) ?? placement;
  }
  return { did, placement };
}

async function answerConflict(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId, runId } = who;
  if (runId === null) return refused(409, RELOAD_RUN);
  if (answer === 'accept') {
    const outcome = await acceptSourceUnderLock(experienceId, userId, logRegionId, 'all', runId, who.batchId);
    if (outcome.refusal) return refusedBy(outcome.refusal);
    const r = outcome.result!;
    return {
      did: { fields: r.applied.length + r.released.length },
      placement: placementOf(r),
    };
  }
  const outcome = await declineSourceUnderLock(experienceId, userId, logRegionId, 'all', runId, undefined, who.batchId);
  if (outcome.refusal) return refusedBy(outcome.refusal);
  return { did: { fields: outcome.result!.declined.length } };
}

/**
 * A place two data sources describe differently (#1246). Keeping is one answer
 * for every open field: the place goes on showing what it shows. Taking a
 * source's value is a choice between sources, which a row of a batch cannot
 * name, so it is made on the card.
 */
async function answerSources(who: Answerer, answer: Answer): Promise<Outcome> {
  if (answer === 'accept') {
    return refused(409, 'Which source to take is chosen on the place\'s card, field by field');
  }
  const { experienceId, userId, logRegionId, scopedSourceIds = [] } = who;
  const choices = await keepingChoices(experienceId);
  if (choices.length === 0) return refused(409, 'The sources no longer disagree about this place — reload to see where it stands');
  const outcome = await chooseViewsUnderLock(experienceId, userId, logRegionId, choices, scopedSourceIds);
  if (outcome.refusal) return refusedBy(outcome.refusal);
  return { did: { fields: outcome.result!.fields.length }, placement: placementOf(outcome.result!) };
}

/**
 * The candidate Wikidata items of a serial site's components (#1272). A batch
 * confirms only the exact candidates — the same name at the same spot, which
 * is what the product review allowed a batch to take — save one a curator took
 * back, one that holds another part of the site, one Wikidata places in
 * another site, one whose component's reference another item carries too, or
 * one that competes with another for its component or its item
 * (`openCandidates`, #1944), and turns
 * every open one down; the rest is judged on the card, candidate by candidate.
 * Through the card's own writer, with the items' contents read first as the
 * card reads them.
 */
async function answerComponentItems(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId } = who;
  const keys = await openCandidates(experienceId, answer === 'accept' ? 'exact' : 'all');
  if (keys.length === 0) {
    return answer === 'accept'
      ? refused(409, 'No candidate here can be confirmed all at once — confirm them on the site\'s card')
      : refused(409, 'Already answered: this site has no candidate items waiting');
  }
  const verdict = answer === 'accept' ? 'accepted' : 'refused';
  const answers = keys.map(key => ({ ...key, answer: verdict } as const));
  const contents = answer === 'accept'
    ? await readItemContents(keys.map(key => key.item))
    : new Map();
  const outcome = await answerComponentItemsUnderLock(experienceId, userId, logRegionId, answers, contents);
  if (outcome.refusal) return refusedBy(outcome.refusal);
  return { did: { items: outcome.result!.accepted + outcome.result!.refused } };
}

/**
 * Two near places with similar names (#1249). A batch makes one place only of
 * the exact pairs — one and the same name within fifty metres — and keeps
 * every open near pair two places; which is the part, a pair that is alike
 * but not the same name, and a pair one Wikidata item proposed (#2126), are
 * judged on the card, pair by pair. Through the card's
 * own writer, each pair its own act; a batch whose every pair was refused is
 * the row refused with the first reason.
 */
async function answerMergeProposals(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId } = who;
  const ids = await openPairs(experienceId, answer === 'accept' ? 'exact' : 'all');
  if (ids.length === 0) {
    return answer === 'accept'
      ? refused(409, 'No pair here is the same name at the same spot — answer on the place\'s card')
      : refused(409, 'No near place waits here — answer on the place\'s card');
  }
  const verdict = answer === 'accept' ? 'one' : 'two';
  // The pairs the row's scope admitted the curator to (`mergeProposalsScope`,
  // through `scopeOfRow`), each by its own place and sources.
  const outcome = await answerMergeProposalsOneByOne(
    experienceId, { id: userId, role: null }, ids.map(proposalId => ({ proposalId, answer: verdict })),
    who.scopedPairs ?? new Map(),
  );
  const answered = outcome.merged.length + outcome.two + outcome.partOf;
  if (answered === 0) return refused(409, outcome.refused[0]?.error ?? 'No pair could be answered');
  return { did: { pairs: answered } };
}

/**
 * A question about an offered place with nothing to see (#1770), answered per
 * membership: reject keeps the place, as its card does. Accept, the refusal,
 * is the card's alone: the kind's rule admits the place, so a refusal holds
 * only by pinning `admission`, and a batch answer pins nothing (ADR-0067
 * decision 2). A row names the membership its question is about, one per kind
 * the card asks about. A question whether the place is gone (#3085) is not
 * kept by a batch: its answer is a day or that it still stands, given on its
 * card, so the answer refuses it.
 */
async function answerVisitQuestion(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId, membershipId } = who;
  if (answer === 'accept') {
    return refused(409, 'A refusal pins the place out of its kind, which only its card does — refuse it there');
  }
  if (membershipId === null) return refused(409, 'This row names no kind — reload to see which kind is asked about');
  const outcome = await answerVisitQuestionUnderLock(experienceId, userId, logRegionId, {
    decision: 'keep', membershipId,
  });
  if (outcome.refusal) return refusedBy(outcome.refusal);
  return { did: { visitQuestions: 1 } };
}

/**
 * Whether a place is one place or a group of places (#2126). A group names its
 * parts, ticked among the places the card offers, so it is answered there;
 * reject is *one place*, the answer alone, which never asks the place again.
 */
async function answerSeriesQuestion(who: Answerer, answer: Answer): Promise<Outcome> {
  if (answer === 'accept') return refused(409, "A group of places is answered on its card, where its parts are ticked");
  const { experienceId, userId, logRegionId } = who;
  const outcome = await answerOnePlaceUnderLock(experienceId, userId, logRegionId);
  return outcome.refusal ? refusedBy(outcome.refusal) : { did: { seriesQuestions: 1 } };
}

/**
 * A refusal row's two answers. The admission writer carries its own
 * "already answered" — the pin or a batch's mark — and, for a batch, turns
 * away any answered row under the lock, so the open-question read here is
 * only what keeps a batch from answering a row that is not refused at all.
 */
async function answerRefused(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId, membershipId } = who;
  const open = await pool.query(
    `SELECT 1 FROM ${MEMBERSHIPS} m
      WHERE m.id = ${membershipToAnswerSql('$1::int', 'refused', '$2::int')} AND ${refusedOpenSql('m')}`,
    [experienceId, membershipId],
  );
  if (open.rows.length === 0) {
    return refused(409, 'Already answered: this row is not waiting on a refusal decision');
  }
  // A refusal card proposes the refusal, so accepting it keeps the row out
  // (ADR-0067). Neither answer pins: a batch closes the question or puts the
  // row back for now, and the next run applies the rule again.
  const outcome = await answerAdmissionUnderLock(experienceId, userId, logRegionId, {
    decision: answer === 'accept' ? 'confirm' : 'override',
    pin: false,
    ...named(membershipId),
    batchId: who.batchId,
  });
  if (outcome.refusal) return refusedBy(outcome.refusal);
  const r = outcome.result!;
  return {
    did: {
      published: r.published ? 1 : 0,
      locations: r.locationsPublished,
      treasureLinks: r.treasureLinksPublished,
      treasures: r.treasuresPublished,
    },
    placement: placementOf(r),
  };
}

/** A place's listing as the queue showed it, and whether it is gone (`experiences.gone`). */
type PlaceAxes = { source_membership: SourceMembership; gone: boolean; missing_since: Date | null };
/** A part's line as the queue showed it: its record's listing, and whether the part is gone. */
type LineAxes = { id: number; source_membership: SourceMembership; gone: boolean; missing_since: Date | null };

/** The listing verdict the answer names on a place: accept is *former*, reject the false alarm. */
function placeVerdictFor(answer: Exclude<Answer, 'lost'>): { membership: SourceMembership } {
  return { membership: answer === 'accept' ? 'former' : 'present' };
}

/** The verdict the answer names on a part's line. */
function lineVerdictOf(answer: Answer): { membership?: SourceMembership; gone?: true } {
  if (answer === 'lost') return { gone: true };
  return { membership: answer === 'accept' ? 'former' : 'present' };
}

/** The `expected` block an open place's listing means — the row as the queue showed it. */
function placeExpectedOf(row: PlaceAxes) {
  return { membership: row.source_membership, flagged: row.missing_since != null };
}

/** The `expected` block an open line means. */
function lineExpectedOf(row: LineAxes) {
  return { membership: row.source_membership, gone: row.gone, flagged: row.missing_since != null };
}

async function answerMissing(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId, membershipId } = who;
  if (membershipId !== null) return answerKindMissing(who, answer, membershipId);
  const open = await pool.query(
    `SELECT e.source_membership, e.gone, e.missing_since
       FROM experiences e
      WHERE e.id = $1 AND ${missingOpenSql('e')}`,
    [experienceId],
  );
  const row = open.rows[0] as PlaceAxes | undefined;
  if (!row) return refused(409, 'Already answered: this object is not waiting on a decision');
  if (answer === 'lost') {
    // Lost is the place's standing, not its listing: it closes the standing
    // periods, and a place gone asks no listing question (`missingOpenSql`).
    // It says why, the batch's one reason for every place it reaches (#863).
    if (who.reasonCode === undefined) return refused(400, 'Recording a place as gone needs a reason, chosen under Lost');
    const outcome = await answerStandingUnderLock(experienceId, userId, logRegionId, {
      answer: 'gone', reasonCode: who.reasonCode, note: who.note, expected: { gone: row.gone },
    });
    return outcome.refusal ? refusedBy(outcome.refusal) : { did: {} };
  }
  const outcome = await answerStateUnderLock(experienceId, userId, logRegionId, {
    ...placeVerdictFor(answer), expected: placeExpectedOf(row),
  });
  return outcome.refusal ? refusedBy(outcome.refusal) : { did: {} };
}

/**
 * One kind whose source stopped listing a place another source still lists
 * (#1264), through the same writer as its card. "Lost" is not an answer here:
 * other sources still list the place.
 */
async function answerKindMissing(who: Answerer, answer: Answer, membershipId: number): Promise<Outcome> {
  const { experienceId, userId, logRegionId } = who;
  if (answer === 'lost') {
    return refused(409, 'Other sources still list this place, so it is not answered as lost here');
  }
  const open = await pool.query(
    `SELECT m.source_membership, e.gone, m.missing_since
       FROM experiences e JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
      WHERE e.id = $1 AND m.id = $2 AND ${membershipMissingOpenSql('m', 'e')}`,
    [experienceId, membershipId],
  );
  const row = open.rows[0] as PlaceAxes | undefined;
  if (!row) return refused(409, 'Already answered: this kind is not waiting on a decision');
  const outcome = await answerStateUnderLock(experienceId, userId, logRegionId, {
    ...placeVerdictFor(answer), expected: placeExpectedOf(row), membershipId,
  });
  return outcome.refusal ? refusedBy(outcome.refusal) : { did: {} };
}

/**
 * The withdrawn card's open lines of the place `experienceId`: its parts'
 * lines the list withdrew, answered on the part's record (ADR-0216).
 */
async function openWithdrawnLines(experienceId: number): Promise<LineAxes[]> {
  const lines = await pool.query<LineAxes>(
    `SELECT rec.id, rec.source_membership, part.gone, rec.missing_since
       FROM ${recordsAnsweredUnderSql('$1::int', 'rec')}
       JOIN experiences part ON part.id = rec.experience_id
       JOIN experiences e ON e.id = $1
      WHERE ${withdrawnPartRecordOpenSql('rec', 'part')}
        AND ${withdrawnContainerOpenSql('e')}
      ORDER BY rec.id`,
    [experienceId],
  );
  return lines.rows;
}

/** The verdict the answer names on one open line: a line recorded as lost keeps the batch's note, as a place does. */
function lineVerdictFor(answer: Answer, line: LineAxes, note: string | undefined) {
  return {
    ...lineVerdictOf(answer), expected: lineExpectedOf(line),
    ...(answer === 'lost' && note !== undefined ? { note } : {}),
  };
}

/**
 * Every part's line the list withdrew, each through the record's writer — its
 * own lock, its own audit row, its own placement — so the batch's unit of work
 * is the card's, and a line that moved refuses on its own without taking the
 * others with it.
 */
async function answerWithdrawn(who: Answerer, answer: Answer): Promise<Outcome> {
  const { experienceId, userId, logRegionId } = who;
  const lines = await openWithdrawnLines(experienceId);
  if (lines.length === 0) {
    return refused(409, 'Already answered: this object has no part waiting on a decision');
  }
  const did: Did = { points: 0, pointsRefused: 0 };
  const worldViews: Placement['worldViews'] = [];
  let firstRefusal: AnswerRefusal | null = null;
  for (const line of lines) {
    const verdict = lineVerdictFor(answer, line, who.note);
    const outcome = await answerPartRecordStateUnderLock(line.id, experienceId, userId, logRegionId, verdict);
    if (outcome.refusal) {
      did.pointsRefused! += 1;
      firstRefusal ??= outcome.refusal;
      continue;
    }
    did.points! += 1;
    // Once per world view, not once per line: every line of the row places
    // on its own, and a broken world view fails each of them with the same
    // entry — a sentence meant for an admin must not name it three times.
    for (const view of placementOf(outcome.result!)?.worldViews ?? []) {
      if (!worldViews.some(seen => seen.id === view.id)) worldViews.push(view);
    }
  }
  if (did.points === 0 && firstRefusal) return { refusal: firstRefusal };
  return { did, ...(worldViews.length === 0 ? {} : { placement: { worldViews } }) };
}
