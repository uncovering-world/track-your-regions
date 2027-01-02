/**
 * Sync Orchestrator
 *
 * Generic orchestration for experience sync services: progress tracking,
 * cancellation, the order of a run's phases, error handling, and runningSyncs
 * cleanup. Each phase's writes live beside it — the item outcome
 * (`itemOutcome.ts`), missing detection (`missingDetection.ts`), the admission
 * step (`admissionStep.ts`) and the run log (`runLog.ts`) — and each sync
 * service provides domain-specific callbacks via `SyncServiceConfig`
 * (`syncContract.ts`). Nothing here places what an item moved: the item's own
 * commit does (`settle_place_ground()`), or the item fails.
 */

import { createSyncLog, updateSyncLog } from './syncUtils.js';
import { openWhenHostIsFree } from './runStartWait.js';
import { startProgressWriter } from './syncProgressWriter.js';
import type { ChangeRecord } from './changeRecorder.js';
import { countAdmitted, filePutBackTypes, markRefused } from './admission.js';
import { moveCastVisits } from '../../db/visitWriter.js';
import { recordHandOvers } from './handOvers.js';
import {
  missingDetectionSkipReason,
  flagMissingExperiences,
  countActiveExperiences,
  countSeenAmongActive,
} from './missingDetection.js';
import { recordAfterItemsOutcomes, recordItemOutcome, recordItemFailure, recordFilteredEntities, recordPutBackTypes, withStandingRefusals } from './itemOutcome.js';
import { applyAdmissionSweep, questionPins } from './admissionStep.js';
import { askVisitQuestions } from './visit/visitQuestions.js';
import { proposeOpeningTimes } from './timeProposals.js';
import { keepSubsetCopies } from './subsetCopies.js';
import {
  completionMessage,
  computeFinalStatus,
  recordChangesetOrMark,
  type GuardSkips,
  recordSyncFailure,
  runCounters,
} from './runLog.js';
import type { FilteredEntity, SyncRunContext, SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, RunVerdict, ErrorDetail, SyncRunOptions } from './types.js';
import { runningSyncs, isTerminalSyncStatus } from './types.js';
import { passOf } from './passes.js';
import { countingLiveRequests, liveRequestsOfRun, logLiveRequests } from '../liveRequests.js';
import { countingPaidQuestions, paidQuestionsOfRun } from '../ai/paidQuestions.js';
import type { LifetimeView } from './lifetimeWrites.js';
import { articleYearsRun } from './articleYears/run.js';
import { withArticleYears } from './articleYears/reading.js';
import { readLifetimes } from './places/lifetime.js';
import { followCuratorWorks } from './museum/curatorWorks.js';
import { ruinsTaggedInLayer } from './osm/ruinsTagged.js';
import { wikidataReadDay, wikidataRunDoor } from './subset/runDoor.js';
import type { SparqlFn } from './wikidataQueries.js';
import { SPARQL_WAIT_BUDGET_MS, WaitBudget, wikidataDoor } from './wikidataUtils.js';

// =============================================================================
// Orchestrator
// =============================================================================


function isSyncStillRunning(progress: SyncProgress | undefined): boolean {
  return !!progress
    && !isTerminalSyncStatus(progress.status);
}

/**
 * A run's place in a pass (ADR-0132), handed by `runSyncPass`: the progress
 * the pass registered for the source while it waited, which the run takes up
 * rather than replacing, and the log of the pass's first run, which this
 * run's log names.
 */
export interface PassSlot {
  progress: SyncProgress;
  firstLogId: number | null;
}

function initSyncProgress(dryRun: boolean): SyncProgress {
  return {
    cancel: false,
    kind: 'sync',
    status: 'fetching',
    statusMessage: dryRun ? 'Initializing preview...' : 'Initializing...',
    progress: 0,
    total: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    missing: 0,
    curatedConflicts: 0,
    held: 0,
    filtered: 0,
    errors: 0,
    currentItem: '',
    logId: null,
    dryRun,
  };
}

/** The source's own door to Wikidata: the subset where the admin switched it there, else the live service. */
const doorFor = <T>(config: SyncServiceConfig<T>, progress: SyncProgress) => wikidataRunDoor(config.sourceId, progress, () => {
  const door = wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), config.logPrefix);
  return (query) => door(query);
});

/** The views with the years the places' articles say they were finished (#3477, ADR-0362), and what was left unread on the run's progress. */
async function withYearsOfArticles(
  views: ReadonlyMap<string, LifetimeView>, items: ReadonlyMap<string, string>, sparql: SparqlFn, progress: SyncProgress,
): Promise<ReadonlyMap<string, LifetimeView>> {
  const read = await withArticleYears(views, (key) => items.get(key), articleYearsRun(sparql, progress));
  if (read.tally) progress.articleYears = read.tally;
  return read.views;
}

/**
 * Each item's place's lifetime as the source sees it (#1719), read through the
 * source's own door to Wikidata, the subset or the live service, in one pass
 * before the first item is written. A source that names no item reads none. A
 * door that does not answer leaves every record's view as it stands: the run
 * goes on, as for any answer Wikidata did not give.
 */
async function runLifetimes<T>(config: SyncServiceConfig<T>, items: T[], progress: SyncProgress): Promise<ReadonlyMap<string, LifetimeView>> {
  const { lifetimeItem } = config;
  if (!lifetimeItem) return new Map();
  const asked = items.flatMap((item) => {
    const qid = lifetimeItem(item);
    return qid ? [{ key: config.getItemId(item), qid, type: config.lifetimeType?.(item) ?? null }] : [];
  });
  // An item the source read and found no one item for has an empty view, so
  // the dates its source wrote before are taken off through the gate.
  const empty = items.filter((item) => lifetimeItem(item) === null).map((item) => [config.getItemId(item), { place: {} }] as const);
  try {
    progress.statusMessage = 'Reading when each place began and ended...';
    const sparql = await doorFor(config, progress);
    const views = await readLifetimes(sparql, asked, config.lifetimeReading, ruinsTaggedInLayer);
    return new Map([...empty, ...await withYearsOfArticles(views, new Map(asked.map(({ key, qid }) => [key, qid])), sparql, progress)]);
  } catch (error) {
    console.error('%s Could not read the places\' lifetimes; their records keep what they hold:', config.logPrefix, error);
    return new Map();
  }
}

async function processItemsLoop<T>(
  config: SyncServiceConfig<T>,
  items: T[],
  progress: SyncProgress,
  errorDetails: ErrorDetail[],
  changes: ChangeRecord[],
  context: SyncRunContext,
): Promise<void> {
  progress.status = 'processing';
  progress.total = items.length;
  progress.progress = 0;

  try {
    for (let i = 0; i < items.length; i++) {
      if (progress.cancel) throw new Error('Sync cancelled');
      const item = items[i];
      progress.currentItem = config.getItemName(item);
      progress.statusMessage = `Processing ${i + 1}/${items.length}: ${progress.currentItem}`;
      try {
        const result = await config.processItem(item, progress, context);
        recordItemOutcome(config, item, result, progress, changes);
      } catch (err) {
        recordItemFailure(config, item, err, progress, errorDetails, changes);
      }
      progress.progress = i + 1;
    }
    // The primary line, above the bar: `Processing N/N: <name>` would
    // otherwise stand there through missing detection, the admission sweep,
    // the changeset and the log close, until the completion line replaces
    // it. A cancelled run keeps its own words — the throw above skips this.
    progress.statusMessage = `Processed ${items.length}/${items.length}, tidying up...`;
  } finally {
    // The loop is the only thing that has a current object, so it is the
    // loop that drops it — on both exits, since a cancel throws before the
    // next item's name is assigned. The panel shows the name whenever it is
    // non-empty, and nothing after this point handles one object: left set,
    // the last object's name would sit under the bar through the tidying up,
    // as if the run were still on it.
    progress.currentItem = '';
  }
}

/**
 * Flag what the source stopped listing, unless a guard says the run cannot be
 * trusted to know. Returns the reason detection was skipped, if it was.
 */
async function detectMissing<T>(
  config: SyncServiceConfig<T>,
  progress: SyncProgress,
  previousActiveCount: number,
  seenCount: number,
  changes: ChangeRecord[],
  seenExternalIds: string[],
): Promise<string | null> {
  const skipReason = missingDetectionSkipReason({
    sourceCompleteness: config.sourceCompleteness,
    errors: progress.errors,
    cancelled: progress.cancel,
    seenCount,
    previousActiveCount,
  });

  if (skipReason !== null || progress.logId === null) return skipReason;

  const missing = await flagMissingExperiences(
    config.sourceId, progress.logId, progress.dryRun, seenExternalIds,
  );
  progress.missing = missing.length;
  changes.push(...missing);
  return null;
}

/**
 * What only the whole pass can do (`afterItems`), after the items' writes have
 * landed: a failure of the step is logged, and missing detection, the sweep and
 * the changeset still run on them. What the step answers of each place is
 * folded in as an item's would be (`recordAfterItemsOutcomes`).
 */
async function runAfterItems<T>(
  config: SyncServiceConfig<T>,
  progress: SyncProgress,
  context: SyncRunContext,
  errorDetails: ErrorDetail[],
  changes: ChangeRecord[],
): Promise<void> {
  const answered = await config.afterItems?.(progress, context).catch((error: unknown) => {
    console.error('%s The run\'s after-items step failed:', config.logPrefix, error);
  });
  if (answered) recordAfterItemsOutcomes(answered, progress, errorDetails, changes);
}

/** What Wikidata corrects of the works a curator hung on this source's records (#3741), on every source's run. */
async function runCuratorWorks<T>(
  config: SyncServiceConfig<T>, progress: SyncProgress, context: SyncRunContext, errorDetails: ErrorDetail[], changes: ChangeRecord[],
): Promise<void> {
  const answered = await followCuratorWorks({ id: config.sourceId, logPrefix: config.logPrefix }, () => doorFor(config, progress), progress, context)
    .catch((error: unknown) => {
      console.error('%s The works a curator added could not be read again:', config.logPrefix, error);
      return [];
    });
  recordAfterItemsOutcomes(answered, progress, errorDetails, changes);
}

/**
 * Why the run withdrew nothing somewhere, for its log row and its status: the
 * run's own floor, and a floor over part of what it writes (`FetchResult`), each
 * said where it held; null where neither did.
 */
function withdrawalSkipOf(own: string | null, scoped: string | null): string | null {
  const reasons = [own, scoped].filter((reason): reason is string => reason !== null);
  return reasons.length > 0 ? reasons.join('; ') : null;
}

/**
 * Run a sync operation with full lifecycle management.
 *
 * Handles: already-running check, progress init, sync log, fetch, processing
 * loop with cancellation, changeset recording, missing detection, final status,
 * error handling, and delayed runningSyncs cleanup.
 *
 * A dry run walks the same path — same fetch, same diff, same changeset — and
 * takes each place's write back once the database has judged it
 * (`runTransaction.ts`), so its log and changeset are all it keeps and a place
 * the database refuses is its error as it would be the run's. That makes a real
 * source delta reviewable without spending it.
 */
export function orchestrateSync<T>(
  config: SyncServiceConfig<T>,
  triggeredBy: number | null,
  options: SyncRunOptions = {},
  pass?: PassSlot,
): Promise<void> {
  return countingLiveRequests(
    () => countingPaidQuestions(() => runSource(config, triggeredBy, options, pass)), config.liveRequestsPerRun,
  );
}

/** What the run asked outside and paid for, put where its row and its closing line are written from. */
function noteWhatItAsked(progress: SyncProgress): void {
  progress.liveRequests = liveRequestsOfRun();
  progress.paidQuestions = paidQuestionsOfRun();
}

/** A cast that gave its pin up to a museum leaves its visits to the museum's work (ADR-0355), once no reader is shown it. */
async function leaveCastVisits(dryRun: boolean, refused: readonly FilteredEntity[] = [], handOvers: readonly FilteredEntity[] = []): Promise<void> {
  if (dryRun) return;
  for (const { externalId, heldCasts } of [...refused, ...handOvers]) {
    if (heldCasts?.length) await moveCastVisits(externalId, heldCasts);
  }
}

async function runSource<T>(
  config: SyncServiceConfig<T>,
  triggeredBy: number | null,
  options: SyncRunOptions,
  pass: PassSlot | undefined,
): Promise<void> {
  const { sourceId, logPrefix } = config;
  const dryRun = options.dryRun ?? false;
  // A pass registers its later sources while they wait for their turn, so the
  // panel shows them as running and a second start is refused; that entry is
  // this run's own, and the run takes it up.
  const current = runningSyncs.get(sourceId);
  if (current !== pass?.progress && isSyncStillRunning(current)) {
    throw new Error(`${logPrefix} sync already in progress`);
  }

  // Taken up in place rather than replaced, so the pass's sources stay on it.
  const progress = pass ? Object.assign(pass.progress, initSyncProgress(dryRun)) : initSyncProgress(dryRun);
  runningSyncs.set(sourceId, progress);
  // The places whose ground the run moved, whose outlines are read after it (#3293).
  const movedExperiences = new Set<number>();
  // The row follows the memory from here to the close (#1131), so a restart
  // leaves a row that says how far the run got.
  const progressWriter = startProgressWriter(progress, { logPrefix });
  const errorDetails: ErrorDetail[] = [];
  const changes: ChangeRecord[] = [];
  // The verdict the run reached, applied in the `finally`. `failed` until a
  // path says otherwise: if one is ever added that forgets, a run reported as
  // failed is recoverable, while one left non-terminal spins a poller forever
  // and answers retries with 409.
  let finishedStatus: RunVerdict = 'failed';
  // The failure path also records the changeset, so it has to know whether the
  // success path already did — a throw from updateSyncLog would otherwise
  // insert every row twice.
  let changesRecorded = false;
  // The guards' verdicts, held outside the try so the failure path can record
  // them too: a run that skipped detection, withdrawal or the sweep and then
  // died would otherwise leave NULL on its row, and the card could not say why
  // nothing was delisted, withdrawn or swept before it failed. Every museum run
  // carries the first (its source is ranked), so the shape is the common one
  // and only the throw is rare.
  const skipped: GuardSkips = { detection: null, withdrawal: null, admissionSweep: null };

  try {
    // A run starts only while no dump build or geometry computation works (#3285).
    progress.logId = await openWhenHostIsFree(progress, logPrefix, () => createSyncLog(sourceId, triggeredBy, dryRun, pass?.firstLogId ?? null));
    console.log(`${logPrefix} Started sync (log ID: ${progress.logId})${dryRun ? ' [DRY RUN]' : ''}`);
    await progressWriter.flush(true);

    const previousActiveCount = await countActiveExperiences(sourceId);
    const fetched = await config.fetchItems(progress, errorDetails);
    // Read before the run writes — the fetch reads only — so the sweep's floor
    // compares like with like: over the tiers the run read (`spareTier`, #2178).
    const previousAdmittedCount = config.recomputesMembership ? await countAdmitted(sourceId, fetched.spareTier) : 0;
    const { items, fetchedCount, filtered } = fetched;
    // The run's own floor goes to every item's writer; a floor over part of
    // what it writes is applied there by the source itself, and both reach the
    // log row and the status.
    const withdrawalSkippedReason = fetched.withdrawalSkippedReason ?? null;
    skipped.withdrawal = withdrawalSkipOf(withdrawalSkippedReason, fetched.scopedWithdrawalSkippedReason ?? null);
    // fetchItems may append pre-processing errors before the loop counts errors itself
    progress.errors = errorDetails.length;
    if (skipped.withdrawal !== null) {
      console.log(`${logPrefix} Withdrawals skipped: ${skipped.withdrawal}`);
    }
    const unread = (fetched.unread ?? []).map((row) => row.externalId);
    if (unread.length) {
      const named = (fetched.unread ?? []).map((row) => row.name + ' (' + row.externalId + ')').join(', ');
      console.log(`${logPrefix} Left as they are, unread this run: ${named}`);
    }

    // Unconditional, and before anything else touches admission: the run named
    // these and a rule turned them down, which no coverage floor or error count
    // can make less true (ADR-0024).
    const refusedRows = await markRefused(sourceId, filtered ?? [], dryRun, progress.logId);
    // What a curator put back stays admitted through the refusal, and the run
    // writes nothing else of it, so its type is filed here (ADR-0135).
    recordPutBackTypes(await filePutBackTypes(sourceId, filtered ?? [], fetched.typeVocabulary, dryRun), fetched.typeVocabulary, progress, changes);
    // What the run refused as another place's, and what it admits that one
    // also holds, for the kind that holds that place (ADR-0102): the fetch
    // answered whole, so the set is replaced.
    await recordHandOvers(sourceId, [...(filtered ?? []), ...(fetched.handOvers ?? [])], progress.logId, dryRun);
    // A refusal whose row stood refused for the same reason is no change (#2688).
    const refusals = withStandingRefusals(filtered ?? [], refusedRows);
    recordFilteredEntities(refusals, progress, changes, refusedRows);
    // An object a row holds is reported the same way and marked nowhere: it
    // is not a row of this source, whatever id it shares with one. And named
    // once: a chapel the fame door refused that an admitted basilica's `P276`
    // names is in both lists, and two rows for one entity would count it
    // twice — every producer keeps that rule inside its own list, and this is
    // where the two lists meet. A tier's refusal that stands is no row of its
    // own, so it shadows none (#2650); a rule's refusal shadows the object
    // whether it was written or stood (#2688), or the repeat it no longer
    // writes would come back as the object's line.
    const named = new Set((filtered ?? []).filter((entity) => !entity.standing).map((entity) => entity.externalId));
    recordFilteredEntities(
      (fetched.refusedContents ?? []).filter((entity) => !named.has(entity.externalId)),
      progress, changes,
    );

    // Both sides of the coverage ratio are measured against the table as it
    // stood before this run touched it. Counting afterwards would fold in the
    // rows the run just created and the ones it just cleared missing_since on —
    // neither was in previousActiveCount, and both only lift the ratio past the
    // floor the guard exists to enforce.
    const seenExternalIds = items.map(config.getItemId);
    const seenCount = config.sourceCompleteness === 'authoritative'
      ? await countSeenAmongActive(sourceId, seenExternalIds)
      : 0;

    const context: SyncRunContext = {
      dryRun,
      syncLogId: progress.logId,
      onLocationsChanged: (experienceId) => movedExperiences.add(experienceId),
      withdrawalSkippedReason,
      lifetimes: await runLifetimes(config, items, progress),
      readAt: await wikidataReadDay(sourceId),
    };
    await processItemsLoop(config, items, progress, errorDetails, changes, context);
    // The loop reads the flag before each item, so a press during the last one
    // would otherwise go unread. Later windows are closed at the other end:
    // `cancelSync` refuses once there is no item left to interrupt.
    if (progress.cancel) throw new Error('Sync cancelled');
    await runAfterItems(config, progress, context, errorDetails, changes);
    await runCuratorWorks(config, progress, context, errorDetails, changes);

    skipped.detection = await detectMissing(
      config, progress, previousActiveCount, seenCount, changes, [...seenExternalIds, ...unread],
    );

    const sweep = await applyAdmissionSweep(
      config, progress, seenExternalIds, previousAdmittedCount, changes, unread, fetched.spareTier,
      (filtered ?? []).map((entity) => entity.externalId), fetched.whyOut,
    );
    skipped.admissionSweep = sweep.skipReason;
    await leaveCastVisits(dryRun, filtered, fetched.handOvers);
    if (sweep.skipReason !== null) {
      console.log(`${logPrefix} Admission sweep skipped: ${sweep.skipReason}`);
    }
    await questionPins(config, progress, filtered ?? [], seenExternalIds, sweep, unread, options.askAboutPins === true, fetched.spareTier);

    changesRecorded = await recordChangesetOrMark(changes, errorDetails, progress, logPrefix);

    // What the layer's opening hours propose of the offered places' closures
    // and seasons (#2649): local and quick, a curator's question and never a
    // write to a place, so a failure is logged and said in the closing line.
    await proposeOpeningTimes(sourceId, progress).catch((error: unknown) => {
      console.error('%s Proposing closures and seasons failed:', logPrefix, error);
      progress.timeProposals = { objects: 0, proposed: 0, withdrawn: 0, failed: true };
    });

    // After the changeset, so the run's own record is kept before its longest
    // tail. A question is the run's record, not its work: a failure — Wikidata
    // or Jev unreachable — is logged, said in the closing line, and asks
    // nothing this time; a map batch the mirror drops leaves only its places
    // for the next run, and a Cancel pressed here stops the asking alone
    // (`askVisitQuestions`).
    await askVisitQuestions(sourceId, progress, { refreshCache: options.refreshCache }).catch((error: unknown) => {
      console.error('%s Asking about places with nothing to see failed:', logPrefix, error);
      progress.visitQuestions = { read: 0, short: 0, asked: 0, failed: true };
    });

    // The source's own last step, here for the same two reasons: the changeset is kept, and a Cancel stops the step alone.
    await config.lastStep?.(progress).catch((error: unknown) => {
      console.error('%s The run\'s last step failed:', logPrefix, error);
    });

    await keepSubsetCopies(dryRun, logPrefix);

    // Computed after that attempt: a run whose per-object record never landed is
    // not a clean run, whatever the items themselves did, and an operator
    // reading `success` over a missing changeset would be misled.
    const finalStatus = computeFinalStatus(progress, skipped);
    // Everything that is not `failed` is a run that reached `complete`: the
    // log row's `partial` is not a progress state (`computeFinalStatus` names
    // the two things called `partial`).
    //
    // Not 'complete' yet either way: the row is still open, so declaring the
    // run over here would let a poller see `running: false` over a row that
    // reads `running`.
    finishedStatus = finalStatus === 'failed' ? 'failed' : 'complete';
    noteWhatItAsked(progress);
    progress.statusMessage = completionMessage(progress, finalStatus, skipped);

    // Stopped before the close, so no progress write lands behind it.
    await progressWriter.close();
    await updateSyncLog(progress.logId, finalStatus, runCounters(
      progress, fetchedCount, skipped,
    ), errorDetails.length > 0 ? errorDetails : undefined);

    console.log(`${logPrefix} Complete: created=${progress.created}, updated=${progress.updated}, unchanged=${progress.unchanged}, held=${progress.held}, missing=${progress.missing}, errors=${progress.errors}`);

  } catch (err) {
    // Decided here, before the call: `recordSyncFailure` awaits `updateSyncLog`,
    // and a database outage — the very thing that lands a run here — would
    // reject it. A verdict produced inside would then never come back, leaving
    // the run non-terminal: `isSyncStillRunning` true forever, a spinner over a
    // finished run, and retries answered 409 until the cleanup timer fires.
    finishedStatus = progress.cancel ? 'cancelled' : 'failed';
    noteWhatItAsked(progress);
    await progressWriter.close();
    await recordSyncFailure(
      config, progress, err, errorDetails, changes, changesRecorded, finishedStatus,
      skipped);
    throw err;
  } finally {
    // Both paths above have closed it already; this is for a path that forgot.
    await progressWriter.close();
    logLiveRequests(logPrefix);

    // On every way out: what a cancelled or failed run wrote stands, and the
    // steps after the run read those places' outlines (`afterRun.ts`).
    progress.moved = [...movedExperiences];

    // Only now is the run over, so only now may a poller see it that way. Both
    // paths set the verdict before anything that can reject: the success path
    // at the end of the try, the failure path as the catch's first statement.
    progress.status = finishedStatus;

    releaseLater(sourceId, progress, pass);
  }
}

/**
 * Clean up after delay, but only if this sync's progress is still current.
 *
 * A run of a pass leaves its entry to the pass, which releases every entry
 * once its last run ends: the entry is what a Cancel on this source and the
 * merge of this run's arrivals read while the later runs go on.
 */
function releaseLater(sourceId: number, progress: SyncProgress, pass: PassSlot | undefined): void {
  if (pass) return;
  setTimeout(() => {
    // The run's after-steps hold the entry and release it themselves (#1805).
    if (progress.continues) return;
    if (runningSyncs.get(sourceId) === progress) {
      runningSyncs.delete(sourceId);
    }
  }, 30000);
}

// =============================================================================
// Generic Status & Cancel
// =============================================================================

/**
 * Get sync status for any source by ID.
 */
export function getSyncStatus(sourceId: number): SyncProgress | null {
  return runningSyncs.get(sourceId) || null;
}

/**
 * Can a cancel still be acted on?
 *
 * Only while there is an item loop left to interrupt — fetching, or
 * processing with items remaining — or while the run asks about its offered
 * places (#1770) or dates the parts of extended sites (#3562), steps that read
 * the flag and stop on it alone, or while
 * the steps one Start Sync runs after the run go (`continues`, #1805), which
 * read it between their requests and between the runs they pair. Past the
 * last item nothing else reads it — detection, changeset recording and log
 * closure never look at it — so accepting there would report a cancellation
 * that does not happen and let the run finish as a success.
 *
 * Exported because the admin panel disables its button on exactly this rule.
 * Derived twice, the two would drift, and the drift shows up as a button
 * promising something the server refuses.
 */
export function isCancellable(progress: SyncProgress): boolean {
  return progress.status === 'fetching'
    || (progress.status === 'processing' && progress.progress < progress.total)
    || progress.askingVisitQuestions === true
    || progress.datingParts === true
    || progress.continues === true;
}

/**
 * The entry of a run of the source's pass when the source itself holds none:
 * a dry run of a later kind alone (#2424) is started, followed and cancelled
 * through the pass's card, whose Cancel names the pass's first source, which
 * that run never registered.
 */
function passEntryOf(sourceId: number): SyncProgress | undefined {
  for (const id of passOf(sourceId)) {
    const entry = runningSyncs.get(id);
    if (entry?.passSources) return entry;
  }
  return undefined;
}

/**
 * Cancel a running sync for any source by ID.
 *
 * Answers whether the press was acted on, not whether the run stopped: it sets
 * a flag the item loop reads, and refuses outright once there is no loop left,
 * save while the run is at a last step the flag stops alone.
 *
 * A run that is part of a pass stops the pass (ADR-0132): the flag is set on
 * every source of it that can still read one, the waiting ones included, so
 * none of them starts after the press.
 */
export function cancelSync(sourceId: number): boolean {
  const progress = runningSyncs.get(sourceId) ?? passEntryOf(sourceId);
  if (!progress) return false;
  let acted = false;
  for (const id of progress.passSources ?? [sourceId]) {
    const member = runningSyncs.get(id);
    if (member && isCancellable(member)) {
      member.cancel = true;
      member.statusMessage = 'Cancelling...';
      member.operation?.cancel();
      acted = true;
    }
  }
  return acted;
}
