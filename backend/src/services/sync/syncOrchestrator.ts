/**
 * Sync Orchestrator
 *
 * Generic orchestration for experience sync services: progress tracking,
 * cancellation, the order of a run's phases, error handling, and runningSyncs
 * cleanup. Each phase's writes live beside it — the item outcome
 * (`itemOutcome.ts`), missing detection (`missingDetection.ts`), the admission
 * step (`admissionStep.ts`), the run log (`runLog.ts`) and placement
 * (`placement.ts`) — and each sync service provides domain-specific callbacks
 * via `SyncServiceConfig` (`syncContract.ts`).
 */

import { createSyncLog, updateSyncLog } from './syncUtils.js';
import { startProgressWriter } from './syncProgressWriter.js';
import type { ChangeRecord } from './changeRecorder.js';
import { finishPlacement, enterAssigningPhase, takeOverUnplaced, terminalStatus } from './placement.js';
import { countAdmitted, filePutBackTypes, markRefused } from './admission.js';
import { recordHandOvers } from './handOvers.js';
import {
  missingDetectionSkipReason,
  flagMissingExperiences,
  countActiveExperiences,
  countSeenAmongActive,
} from './missingDetection.js';
import { recordItemOutcome, recordItemFailure, recordFilteredEntities, recordPutBackTypes } from './itemOutcome.js';
import { applyAdmissionSweep, questionPins } from './admissionStep.js';
import { askVisitQuestions } from './visit/visitQuestions.js';
import { proposeOpeningTimes } from './timeProposals.js';
import { refreshWikipediaEditions } from './wikipediaEditions.js';
import { proposeFindSites } from './findSiteProposals.js';
import {
  completionMessage,
  computeFinalStatus,
  recordChangesetOrMark,
  type GuardSkips,
  recordSyncFailure,
  runCounters,
} from './runLog.js';
import type { SyncRunContext, SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, RunVerdict, ErrorDetail, SyncRunOptions } from './types.js';
import { runningSyncs, isTerminalSyncStatus } from './types.js';
import { passOf } from './passes.js';
import { refreshRobotsForRun } from '../robots/robotsSignals.js';
import type { LifetimeView } from './lifetimeWrites.js';
import { readLifetimes } from './places/lifetime.js';
import { fetchItemCountries, resolveCountries, type NamedCountries } from './sourceCountries.js';
import { wikidataReadDay, wikidataRunDoor } from './subset/runDoor.js';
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

/** The source's own door to Wikidata for a read before the items: the subset, or the live service paced. */
function runDoorOf<T>(config: SyncServiceConfig<T>, progress: SyncProgress) {
  return wikidataRunDoor(config.sourceId, progress, () => {
    const door = wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), config.logPrefix);
    return (query) => door(query);
  });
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
    return qid ? [{ key: config.getItemId(item), qid }] : [];
  });
  // An item the source read and found no one item for has an empty view, so
  // the dates its source wrote before are taken off through the gate.
  const empty = items.filter((item) => lifetimeItem(item) === null).map((item) => [config.getItemId(item), { place: {} }] as const);
  try {
    progress.statusMessage = 'Reading when each place began and ended...';
    const sparql = await runDoorOf(config, progress);
    return new Map([...empty, ...await readLifetimes(sparql, asked, config.lifetimeReading)]);
  } catch (error) {
    console.error('%s Could not read the places\' lifetimes; their records keep what they hold:', config.logPrefix, error);
    return new Map();
  }
}

/**
 * The countries each item names (#2135), as ids of the registry of countries:
 * the keys a source names itself (`countryKeys`), or its Wikidata item's,
 * read through the source's own door in one pass before the first item is
 * written, as the lifetimes are. A preview writes no record's view and reads
 * none; a door that does not answer leaves every record's countries as they
 * stand.
 */
async function runCountries<T>(config: SyncServiceConfig<T>, items: T[], progress: SyncProgress, dryRun: boolean): Promise<ReadonlyMap<string, readonly number[] | null>> {
  const { countriesItem, countryKeys } = config;
  if ((!countriesItem && !countryKeys) || dryRun) return new Map();
  const named = new Map<string, NamedCountries>();
  for (const item of items) {
    // A list that cannot be read is its own item's: that record keeps what it holds, and the run goes on.
    try {
      const keys = countryKeys?.(item);
      if (keys !== undefined) named.set(config.getItemId(item), { keys });
    } catch (error) {
      console.error('%s Could not read the countries %s names; its record keeps what it holds:', config.logPrefix, config.getItemId(item), error);
    }
  }
  const asked = items.flatMap((item) => {
    const qid = countriesItem?.(item);
    return qid ? [{ key: config.getItemId(item), qid }] : [];
  });
  try {
    if (asked.length) {
      progress.statusMessage = 'Reading the countries Wikidata names for each place...';
      const sparql = await runDoorOf(config, progress);
      const read = await fetchItemCountries(sparql, asked.map((item) => item.qid));
      for (const { key, qid } of asked) if (read.has(qid)) named.set(key, { items: read.get(qid) });
    }
    return await resolveCountries(named, config.logPrefix);
  } catch (error) {
    console.error('%s Could not read the places\' countries; their records keep what they hold:', config.logPrefix, error);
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
    // loop that drops it — on both exits, since a cancelled run still enters
    // the placement phase for what it moved, with the finished item's name
    // still set (the throw fires before the next item's is assigned). The
    // panel shows the name whenever it is non-empty, and nothing after this
    // point handles one object: left set, the last object's name sat under
    // the bar through the tidying up and the whole placement phase, as if
    // the run were still on it.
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
 * The two copies a real run takes from the local Wikidata subset for readers and
 * curators, never the run's own work: every edition of the articles the catalogue
 * now links, for a reader's languages (#2209), and the sites the finds with no
 * place of discovery stand on, for a curator (#2242). A failure of either is
 * logged and its table keeps what the last run left; a dry run writes nothing.
 */
async function keepSubsetCopies(dryRun: boolean, logPrefix: string): Promise<void> {
  if (dryRun) return;
  await refreshWikipediaEditions().then((kept) => {
    if (kept) console.log(`${logPrefix} Kept ${kept.editions} Wikipedia editions of ${kept.items} items`);
  }).catch((error: unknown) => {
    console.error('%s Keeping the Wikipedia editions failed:', logPrefix, error);
  });
  await proposeFindSites().then((proposed) => {
    if (proposed) console.log(`${logPrefix} Proposed ${proposed} finds' sites`);
  }).catch((error: unknown) => {
    console.error('%s Proposing the finds\' sites failed:', logPrefix, error);
  });
}

/**
 * Run a sync operation with full lifecycle management.
 *
 * Handles: already-running check, progress init, sync log, fetch, processing
 * loop with cancellation, changeset recording, missing detection, final status,
 * error handling, and delayed runningSyncs cleanup.
 *
 * A dry run walks the same path — same fetch, same diff, same changeset — and
 * writes everything except the experiences themselves. That makes a real source
 * delta reviewable without spending it.
 */
export async function orchestrateSync<T>(
  config: SyncServiceConfig<T>,
  triggeredBy: number | null,
  options: SyncRunOptions = {},
  pass?: PassSlot,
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
  // Every run asks each host's robots.txt afresh before its first call
  // (ADR-0148); a start refused above leaves the running one's reads alone.
  refreshRobotsForRun();

  // Taken up in place rather than replaced, so the pass's sources stay on it.
  const progress = pass ? Object.assign(pass.progress, initSyncProgress(dryRun)) : initSyncProgress(dryRun);
  runningSyncs.set(sourceId, progress);
  // Experiences whose geometry moved, so their region assignment is stale.
  const movedExperiences = new Set<number>();
  // The row follows the memory from here to the close (#1131), so a restart
  // leaves a row that says how far the run got, and what it moved and has not
  // placed yet (#1152).
  const progressWriter = startProgressWriter(progress, { logPrefix, moved: movedExperiences });
  // Earlier runs' rows whose unplaced objects this run took over.
  let inheritedLogIds: number[] = [];
  const errorDetails: ErrorDetail[] = [];
  const changes: ChangeRecord[] = [];
  // The verdict the run reached, applied once placement has also finished.
  let finishedStatus: RunVerdict | undefined;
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
    progress.logId = await createSyncLog(sourceId, triggeredBy, dryRun, pass?.firstLogId ?? null);
    console.log(`${logPrefix} Started sync (log ID: ${progress.logId})${dryRun ? ' [DRY RUN]' : ''}`);
    inheritedLogIds = await takeOverUnplaced(sourceId, progress.logId, dryRun, movedExperiences, logPrefix);
    await progressWriter.flush(true);

    const previousActiveCount = await countActiveExperiences(sourceId);
    const fetched = await config.fetchItems(progress, errorDetails);
    // Read before the run writes — the fetch reads only — so the sweep's floor
    // compares like with like: over the tiers the run read (`spareTier`, #2178).
    const previousAdmittedCount = config.recomputesMembership ? await countAdmitted(sourceId, fetched.spareTier) : 0;
    const { items, fetchedCount, filtered } = fetched;
    const withdrawalSkippedReason = fetched.withdrawalSkippedReason ?? null;
    skipped.withdrawal = withdrawalSkippedReason;
    // fetchItems may append pre-processing errors before the loop counts errors itself
    progress.errors = errorDetails.length;
    if (withdrawalSkippedReason !== null) {
      console.log(`${logPrefix} Withdrawals skipped: ${withdrawalSkippedReason}`);
    }
    const unread = (fetched.unread ?? []).map((row) => row.externalId);
    if (unread.length) {
      const named = (fetched.unread ?? []).map((row) => row.name + ' (' + row.externalId + ')').join(', ');
      console.log(`${logPrefix} Left as they are, unread on the local Wikidata subset: ${named}`);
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
    recordFilteredEntities(filtered ?? [], progress, changes, refusedRows);
    // An object a row holds is reported the same way and marked nowhere: it
    // is not a row of this source, whatever id it shares with one. And named
    // once: a chapel the fame door refused that an admitted basilica's `P276`
    // names is in both lists, and two rows for one entity would count it
    // twice — every producer keeps that rule inside its own list, and this is
    // where the two lists meet. A refusal that stands is no row of its own, so
    // it shadows none (#2650).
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
      countries: await runCountries(config, items, progress, dryRun),
      readAt: await wikidataReadDay(sourceId),
    };
    await processItemsLoop(config, items, progress, errorDetails, changes, context);
    // The loop reads the flag before each item, so a press during the last one
    // would otherwise go unread. Later windows are closed at the other end:
    // `cancelSync` refuses once there is no item left to interrupt.
    if (progress.cancel) throw new Error('Sync cancelled');
    // A summary the whole pass makes is the run's own record, not its work:
    // a failure is logged, and missing detection, the sweep and the changeset
    // still run on writes that have already landed.
    await config.afterItems?.(progress, context).catch((error: unknown) => {
      console.error('%s The run\'s after-items step failed:', logPrefix, error);
    });

    skipped.detection = await detectMissing(
      config, progress, previousActiveCount, seenCount, changes, [...seenExternalIds, ...unread],
    );

    const sweep = await applyAdmissionSweep(
      config, progress, seenExternalIds, previousAdmittedCount, changes, unread, fetched.spareTier,
      (filtered ?? []).map((entity) => entity.externalId),
    );
    skipped.admissionSweep = sweep.skipReason;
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

    await keepSubsetCopies(dryRun, logPrefix);

    // Computed after that attempt: a run whose per-object record never landed is
    // not a clean run, whatever the items themselves did, and an operator
    // reading `success` over a missing changeset would be misled.
    const finalStatus = computeFinalStatus(progress, skipped);
    // Everything that is not `failed` is a run that reached `complete`: the
    // log row's `partial` is not a progress state (`computeFinalStatus` names
    // the three things called `partial`).
    //
    // Not 'complete' yet either way: placement runs in the `finally` below and
    // is part of finishing the run, so declaring the run over here would let a
    // poller see `running: false` while it is still going — and read a status
    // the placement may be about to downgrade.
    finishedStatus = finalStatus === 'failed' ? 'failed' : 'complete';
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
    await progressWriter.close();
    await recordSyncFailure(
      config, progress, err, errorDetails, changes, changesRecorded, finishedStatus,
      skipped);
    throw err;
  } finally {
    // Both paths above have closed it already; this is for a path that forgot.
    await progressWriter.close();

    // The run is not over, but it is no longer processing items: placement is
    // its own phase, and a window of its own on a first run, where the whole
    // source lands in `movedExperiences` and every world view gets its own
    // transaction (seconds per world view, #851). Naming the phase
    // keeps `isSyncStillRunning` true — the poller must keep polling — while
    // giving `cancelSync` something to refuse and the panel something truthful
    // to show. Without it the panel offers a Cancel that nothing reads, beside
    // a completion message and a full bar.
    enterAssigningPhase(progress, movedExperiences, dryRun, finishedStatus);

    // Placed on the way out, not on the success path. A cancel is a button, and
    // a run stopped halfway has already moved the points it got to — leaving
    // those unplaced would put real objects in the wrong region, or nowhere,
    // until someone noticed. The set holds what was actually written, and
    // what earlier runs wrote and never placed, so placing it is right however
    // the run ended. It reports rather than throws,
    // so it cannot displace the failure that brought us here.
    const placed = await finishPlacement(config, progress, errorDetails, movedExperiences, {
      dryRun, finishedStatus, logPrefix, inheritedLogIds,
    });

    // Only now is the run over, so only now may a poller see it that way. Both
    // paths set `finishedStatus` before anything that can reject — the success
    // path at the end of the try, the failure path as the catch's first
    // statement — so it is always one of the three terminal values here. The
    // default is `failed` rather than the run's own status: if a path is ever
    // added that forgets, a run reported as failed is recoverable, while one
    // left non-terminal spins a poller forever and answers retries with 409.
    progress.status = terminalStatus(placed, finishedStatus);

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
 * places (#1770), a step that reads the flag and stops on it alone, or while
 * the steps one Start Sync runs after the run go (`continues`, #1805), which
 * read it between their requests and between the runs they pair. Past the
 * last item nothing else reads it — detection, changeset recording, log
 * closure and placement never look at it — so accepting there would report a
 * cancellation that does not happen and let the run finish as a success.
 *
 * Exported because the admin panel disables its button on exactly this rule.
 * Derived twice, the two would drift, and the drift shows up as a button
 * promising something the server refuses.
 */
export function isCancellable(progress: SyncProgress): boolean {
  return progress.status === 'fetching'
    || (progress.status === 'processing' && progress.progress < progress.total)
    || progress.askingVisitQuestions === true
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
 * save while the run asks about its offered places, which the flag stops alone.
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
