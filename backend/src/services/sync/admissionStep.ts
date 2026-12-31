/**
 * The admission step of a run, after its items: restore what the run admitted
 * again and sweep what it did not name, for a source that recomputes its whole
 * membership (ADR-0024), then ask a curator again about the pins it disagrees
 * with (#1367).
 *
 * The writes themselves are `admission.ts`'s; this decides which of them a run
 * may make, in what order, and what the changeset says about them.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import type { ChangeRecord } from './changeRecorder.js';
import { type Refusal, admissionSweepSkipReason, markNotAdmitted, restoreAdmission, unnamedRows } from './admission.js';
import { asksAgain, pinnedRows, stillAsks, writePinQuestions, type PinnedRow, type PinQuestion, type RunView } from './pinQuestion.js';
import type { FetchResult, SyncServiceConfig } from './syncContract.js';
import type { PinTally, SyncProgress } from './types.js';
import { whyLine } from './whyLine.js';

/**
 * Why a row is out that the run said nothing of and could give no reason for
 * (#2650, #3887): its source could not be asked, as for a marker whose words
 * went unread, or asking it failed. The run's changeset says so in words.
 */
const NOT_IN_RUN = why('not-in-run');
const NOT_ADMITTED_REASON =
  'this run selected nothing that belongs to it';

/**
 * What the sweep step did, for the writes that come after it.
 *
 * Two facts and not one, because "no skip reason" is not "the sweep ran": a
 * source that does not recompute its membership skips nothing and sweeps
 * nothing, and a caller told only the reason would read that silence as a run
 * that decided every row it did not name. `swept` is the one any such caller
 * has to ask; `skipReason` is the run row's reason for the card
 * (`admission_sweep_skipped_reason`, #751) and the line in the log.
 */
export interface SweepOutcome {
  /** Whether `markNotAdmitted` really decided the rows this run did not name. */
  swept: boolean;
  /** Why it did not, where a guard refused it. Null both when it ran and when it does not apply. */
  skipReason: string | null;
  /** Why each row the run did not name is out, by external id, where the run knows. */
  reasons: ReadonlyMap<string, AdmissionWhy>;
}

const NO_REASONS: ReadonlyMap<string, AdmissionWhy> = new Map();

/** The sweep does not apply to this source at all: nothing skipped, nothing decided. */
const NO_SWEEP: SweepOutcome = { swept: false, skipReason: null, reasons: NO_REASONS };

/** What the run knows of why each row it did not name is out. A question that fails costs the words, never the sweep. */
async function reasonsFor<T>(
  config: SyncServiceConfig<T>, whyOut: FetchResult<T>['whyOut'], except: readonly string[],
): Promise<ReadonlyMap<string, AdmissionWhy>> {
  if (!whyOut) return NO_REASONS;
  try {
    const rows = await unnamedRows(config.sourceId, except);
    return rows.length ? await whyOut(rows) : NO_REASONS;
  } catch (error) {
    console.error('%s Why the rows it did not name are out could not be read:', config.logPrefix, error);
    return NO_REASONS;
  }
}

/**
 * Restore, then sweep — the second half of admission, for a source that
 * recomputes its whole membership rather than publishing a list (ADR-0024).
 *
 * The two are order-independent: restore only touches rows that are refused and
 * present in the admitted set, the sweep only rows that are admitted and absent
 * from it. What matters is that both run after `markRefused`, so a row this run
 * named as filtered *and* admitted ends the run admitted rather than hidden.
 */
export async function applyAdmissionSweep<T>(
  config: SyncServiceConfig<T>,
  progress: SyncProgress,
  admittedExternalIds: string[],
  previousAdmittedCount: number,
  changes: ChangeRecord[],
  unread: string[] = [],
  spareTier?: 'surroundings',
  /** The rows the run named and refused (`markRefused`), whose codes are their rules'. */
  named: readonly string[] = [],
  whyOut?: FetchResult<T>['whyOut'],
): Promise<SweepOutcome> {
  if (!config.recomputesMembership || progress.logId === null) return NO_SWEEP;

  const restored = await restoreAdmission(config.sourceId, admittedExternalIds, progress.dryRun);
  for (const row of restored) {
    console.log(`${config.logPrefix} Re-admitted ${row.name} (${row.externalId})`);
  }

  const skipReason = admissionSweepSkipReason({
    errors: progress.errors,
    cancelled: progress.cancel,
    admittedCount: admittedExternalIds.length,
    previousAdmittedCount,
  });
  if (skipReason !== null) return { swept: false, skipReason, reasons: NO_REASONS };

  // A row the run could not read is not one it stopped admitting (`FetchResult.unread`).
  const spared = [...admittedExternalIds, ...unread];
  const reasons = await reasonsFor(config, whyOut, [...spared, ...named]);
  const swept = await markNotAdmitted(
    config.sourceId, spared, NOT_IN_RUN, progress.dryRun, progress.logId, spareTier, named, reasons,
  );
  for (const row of swept) {
    progress.filtered++;
    const reason = reasons.get(row.externalId);
    changes.push({
      syncLogId: progress.logId,
      experienceId: row.id,
      externalId: row.externalId,
      nameSnapshot: row.name,
      changeType: 'filtered',
      changedFields: null,
      contents: null,
      significance: null,
      error: reason ? whyLine(reason) : NOT_ADMITTED_REASON,
    });
  }
  return { swept: true, skipReason: null, reasons };
}

/**
 * What this run says of a pinned row: admitted, refused with the rule's
 * reason, refused by the sweep where the sweep decided the rows the run did
 * not name, or nothing at all — for a row it could not read (#1462) and for a
 * row of a tier it did not read (#2178), whose pin keeps what was asked before.
 */
function runViewOf(
  refusals: Refusal[], admittedExternalIds: string[], sweep: SweepOutcome, unread: string[], spareTier?: 'surroundings',
): (pin: PinnedRow) => RunView | null {
  const notRead = new Set(unread);
  const admitted = new Set(admittedExternalIds);
  const refused = new Map(refusals.map((refusal) => [refusal.externalId, refusal.why]));
  return (pin) => {
    if (notRead.has(pin.externalId) || (spareTier !== undefined && pin.tier === spareTier)) return null;
    if (admitted.has(pin.externalId)) return { verdict: 'admitted', why: null };
    const reason = refused.get(pin.externalId);
    if (reason !== undefined) return { verdict: 'refused', why: reason };
    return sweep.swept ? { verdict: 'refused', why: sweep.reasons.get(pin.externalId) ?? NOT_IN_RUN } : null;
  };
}

/**
 * What a run says of one pin it read, as its tally counts it: a question asked
 * anew, one standing that it still asks, agreement, or a disagreement it
 * leaves as the curator answered. A question the run still says stays: one a
 * run started to ask again raised is a question an ordinary run would not have
 * asked, and waits for its curator rather than being withdrawn (`stillAsks`).
 * It is told apart from one asked anew, since nothing new reaches the curator.
 */
function whatTheRunSays(pin: PinnedRow, now: RunView, askAll: boolean): keyof PinTally {
  if (now.verdict === pin.answer) return 'agreed';
  if (stillAsks(pin, now)) return 'waiting';
  const answered = pin.answeredVerdict === null ? null : { verdict: pin.answeredVerdict, why: pin.answeredWhy };
  return askAll || asksAgain({ answer: pin.answer, answered }, now) ? 'asked' : 'standing';
}

/**
 * Ask a curator again about each pin this run disagrees with, and close the
 * questions it no longer does (#1367): the last step of admission, once the
 * run has said everything it will about the source's rows.
 *
 * What the run says of a pinned row is what it would have written there: an
 * admission where it recomputes its membership and selected the row — which
 * wins over a refusal by name, as `restoreAdmission` after `markRefused` makes
 * it win —, the rule's reason where it named the row and turned it down, and
 * the sweep's reason where the sweep decided the rows it did not name. A row
 * it said nothing about keeps whatever was asked before. Whether that is a
 * question is `asksAgain`'s — or, on a run an admin started to ask again about
 * the source's pins (#1370), every pin it disagrees with, the ones whose reason
 * is the one the curator answered included. What it said of them is tallied on
 * `progress.pins` for the run's closing line.
 */
export async function questionPins<T>(
  config: SyncServiceConfig<T>,
  progress: SyncProgress,
  refusals: Refusal[],
  admittedExternalIds: string[],
  sweep: SweepOutcome,
  /** Rows the run could not read (#1462): no view of theirs, so a pin on one keeps what was asked before. */
  unread: string[] = [],
  /** Ask about every pin the run disagrees with, not only those whose reason changed (#1370). */
  askAll = false,
  /** A tier the run did not read (`FetchResult.spareTier`, #2178): no view of its pins, as of an unread row's. */
  spareTier?: 'surroundings',
): Promise<void> {
  if (progress.logId === null) return;
  const viewOf = runViewOf(
    refusals, config.recomputesMembership ? admittedExternalIds : [], sweep, unread, spareTier,
  );

  const asked: PinQuestion[] = [];
  const settled: number[] = [];
  const tally: PinTally = { asked: 0, waiting: 0, agreed: 0, standing: 0 };
  for (const pin of await pinnedRows(config.sourceId)) {
    const now = viewOf(pin);
    if (now === null) continue;
    const said = whatTheRunSays(pin, now, askAll);
    tally[said] += 1;
    if (said === 'asked' || said === 'waiting') {
      asked.push({ membershipId: pin.membershipId, ...now, read: pin });
      const line = said === 'waiting' ? 'Still asking about the pin on' : 'Asking again about the pin on';
      console.log(`${config.logPrefix} ${line} ${pin.name} (${pin.externalId}): ${now.why?.code ?? 'admitted'}`);
    } else {
      settled.push(pin.membershipId);
    }
  }
  progress.pins = tally;
  await writePinQuestions(asked, settled, progress.logId, progress.dryRun);
}
