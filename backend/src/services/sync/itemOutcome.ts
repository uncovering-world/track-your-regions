/**
 * What one item of a run leaves behind: its counters, and the changeset row
 * that says what happened to the object — or why nothing did (ADR-0020).
 *
 * The run's loop hands each processed, failed or filtered item here; nothing
 * in this module writes to the database. The rows are collected and recorded
 * once, by the run log (`runLog.ts`).
 */

import { why } from '@tyr/shared/admission';
import type { ChangeRecord } from './changeRecorder.js';
import { typePass } from './changeSet.js';
import type { AdmissionRow, PutBackType, Refusal, RuleRefusedRow } from './admission.js';
import { whyLine } from './whyLine.js';
import type { AfterItemsOutcome, FilteredEntity, ProcessItemResult, SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, ErrorDetail, ContentsByKind } from './types.js';
import { contentsHeld, recordedContents } from './types.js';

/**
 * The source's gate kept a proposed write out of a row a reader can already
 * see, and a verdict is waiting (#519): the row is held whatever else passed
 * the gate beside it. A date filled where the place held none passes (#1719,
 * ADR-0214), as a re-read credit does, and a row holding a renamed museum is
 * held all the same, or a curator's waiting question reads as an update.
 *
 * The one predicate behind two readers — the changeset row's word and the run's
 * `held` counter — so the two can never disagree, which migration 038 relies on
 * to fill the counter for runs that predate it from the rows they recorded.
 * Not `heldFields` alone: a created row under a gate is written pending rather
 * than refused, and `created` already carries that news. A list of the place's
 * periods the gate held back holds the row too (`periodsAsked`, #2865), though
 * its card reads the list from the record rather than from the row.
 *
 * Either level. A field of a part readers can see is held like the object's own
 * since ADR-0037, and the row is then held whichever level the proposal sits at
 * — every field of the museum's own came through, and what a curator is being
 * asked about is one work's attribution. Read off the *recorded* contents rather
 * than the raw delta, so the same shape the changeset row carries is the one the
 * counter answers for.
 */
function wasHeld(result: ProcessItemResult, contents: ContentsByKind | null): boolean {
  return result.outcome !== 'created'
    && (result.changeSet.heldFields.length > 0 || (result.changeSet.periodsAsked ?? 0) > 0 || contentsHeld(contents));
}

/**
 * Name what happened to a row.
 *
 * Only reached for rows worth storing, so an `unchanged` outcome means the run
 * refused something — a return from missing is the other reason an untouched row
 * is recorded, and it is answered above.
 *
 * The two refusals are two different events and get two different words (#519).
 * `conflict` is a value a curator had claimed: the stored value won on purpose
 * and nothing is waiting. `held` is a value the source's gate kept out of a row
 * a reader can already see: nobody has looked, and a verdict *is* waiting. A row
 * carrying both is `held`, because the held half is the part still unanswered —
 * `conflict` would be false of it, while `held` stays true of the whole row.
 *
 * The same principle holds against `returned`: a row can come back from missing
 * while still sitting on a hold from this very run, and the hold is again the
 * half nobody has answered. So the `held` check runs first, ahead of
 * `returnedFromMissing` — checked second, as this function once had it, a
 * combined row read as `returned` and never turned up under the admin report's
 * `?type=held` filter, the one place a curator would go looking for it.
 *
 * `contents` is the fourth word: a row whose own fields all came through while
 * what it holds moved (ADR-0026). It has to be named because a fall-through that
 * reads every other stored row as a curated divergence would claim a
 * disagreement that never happened, which the admin report's `?type=conflict`
 * filter would then hand back as one. So the claim is asserted rather than
 * inferred: `conflict` requires a `curatedConflicts` entry, and `contents` is what
 * is left. Ordered after `conflict`, because a row carrying both has an unanswered
 * question on it and the delta is news that raises none.
 */
function resolveChangeType(
  result: ProcessItemResult,
  contents: ContentsByKind | null,
): ChangeRecord['changeType'] {
  if (wasHeld(result, contents)) return 'held';
  if (result.returnedFromMissing && result.outcome !== 'created') return 'returned';
  if (result.outcome === 'unchanged' && result.changeSet.curatedConflicts.length > 0) return 'conflict';
  if (result.outcome === 'unchanged' && contents !== null) return 'contents';
  // Unreachable, and kept as the historical value rather than a new invention:
  // `worthRecording` stores an `unchanged` row for exactly the four reasons named
  // above, so nothing reaches this with that outcome today. It is where a *fifth*
  // exception would land silently, which is what happened to the fourth — so a fifth
  // belongs in a branch of its own here, decided before the exception ships rather
  // than discovered in the admin report afterwards.
  if (result.outcome === 'unchanged') return 'conflict';
  return result.outcome;
}

/**
 * The casts an item's write gave a place of their own (#2790), each a place the
 * run created: counted in `created` and in the casts' own tally, which the
 * run's line words, and listed in the changeset as a created place under its
 * key. The work's own row keeps reporting the casts' points among its contents.
 */
function recordCreatedCasts(result: ProcessItemResult, progress: SyncProgress, changes: ChangeRecord[]): void {
  const casts = result.castsCreated ?? [];
  if (casts.length === 0) return;
  progress.created += casts.length;
  const tally = progress.castsCreated ?? { places: 0, works: 0 };
  progress.castsCreated = { places: tally.places + casts.length, works: tally.works + 1 };
  const logId = progress.logId;
  if (logId === null) return;
  changes.push(...casts.map((cast): ChangeRecord => ({
    syncLogId: logId,
    experienceId: cast.experienceId,
    externalId: cast.externalId,
    nameSnapshot: cast.name ?? result.nameSnapshot,
    changeType: 'created',
    changedFields: [],
    contents: null,
    significance: null,
    error: null,
  })));
}

/**
 * The parts of a serial site an item's write created (#2652): counted in
 * `created` and in the parts' own tally, which the run's line words. They are
 * not rows of the changeset: the site's row lists them among its added lines.
 */
function recordCreatedParts(result: ProcessItemResult, progress: SyncProgress): void {
  const parts = result.partsCreated ?? 0;
  if (parts === 0) return;
  progress.created += parts;
  const tally = progress.partsCreated ?? { places: 0, sites: 0 };
  progress.partsCreated = { places: tally.places + parts, sites: tally.sites + 1 };
}

/**
 * Fold one processed item into the run's counters and changeset.
 *
 * Unchanged rows are counted but not stored — a UNESCO run would otherwise
 * write 1247 rows of noise around the few dozen that say anything — unless they
 * carry news of their own, which the body spells out.
 */
export function recordItemOutcome<T>(
  config: SyncServiceConfig<T>,
  item: T,
  result: ProcessItemResult,
  progress: SyncProgress,
  changes: ChangeRecord[],
): void {
  const { changedFields, curatedConflicts, heldFields, significance } = result.changeSet;
  // What the row will carry about the object's contents, decided before the
  // counters: a held field of a part makes the row held (ADR-0037), and the
  // counter has to answer for the same shape the row does.
  const contents = recordedContents(result.contents ?? {});
  // Claimed fields only. A held field is not one a person claimed — the whole
  // difference the two words carry — and `total_curated_conflicts` would stop
  // meaning what its column comment says if it absorbed them.
  progress.curatedConflicts += curatedConflicts.length;

  // A row's own bucket is what was written to it: a row the gate held whole is
  // `unchanged`, so `total_updated`, which counts rows that actually changed,
  // does not move for it (#519); one where a date passed beside the hold is
  // `updated` (#1719).
  if (result.outcome === 'created') progress.created++;
  else if (result.outcome === 'updated') progress.updated++;
  else progress.unchanged++;
  recordCreatedCasts(result, progress, changes);
  recordCreatedParts(result, progress);

  // Counted again, beside its own bucket (#523): `unchanged` where the gate
  // kept every write out, `updated` where something passed beside the hold (a
  // date, #1719). `curatedConflicts` above is the precedent for counting a
  // refusal on top of the outcome buckets, not for the arithmetic: it counts
  // claimed fields, where this counts rows. Without this a
  // gated run reads as a run that touched nothing — run 68 held all 1272
  // UNESCO sites and reported "unchanged 1272".
  if (wasHeld(result, contents)) progress.held++;

  if (progress.logId === null) return;

  // Unchanged rows are normally not stored, but four of them carry news anyway:
  // one whose source diverged from a curator's edit (recorded nowhere else), one
  // whose change the gate held — the proposal a curator will be shown, which
  // lives nowhere else either — one the source has started listing again after we
  // flagged it missing, and one whose own fields all came through while what it
  // holds moved (ADR-0026). The fourth is the case that produced no row at all
  // until this column existed: a serial site gaining a component was recorded
  // nowhere, not merely rendered nowhere.
  const worthRecording = result.outcome !== 'unchanged'
    || curatedConflicts.length > 0
    || heldFields.length > 0
    || (result.changeSet.periodsAsked ?? 0) > 0
    || result.returnedFromMissing
    || contents !== null;
  if (!worthRecording) return;

  const changeType = resolveChangeType(result, contents);

  changes.push({
    syncLogId: progress.logId,
    experienceId: result.experienceId,
    externalId: config.getItemId(item),
    nameSnapshot: result.nameSnapshot,
    changeType,
    // Both refusals travel with the applied changes, each field carrying the
    // reason it was not written: the value the source proposed is stored even
    // though the upsert refused it, or "accept source" and publishing would each
    // later have nothing to apply.
    changedFields: [...changedFields, ...curatedConflicts, ...heldFields],
    contents,
    significance,
    error: null,
  });
}

/** Both deltas as one, kind by kind. */
function joinedContents(was: ContentsByKind, now: ContentsByKind): ContentsByKind {
  const joined: ContentsByKind = { ...was };
  for (const kind of Object.keys(now) as Array<keyof ContentsByKind>) {
    const [a, b] = [was[kind], now[kind]!];
    joined[kind] = a ? {
      added: [...a.added, ...b.added], withdrawn: [...a.withdrawn, ...b.withdrawn],
      returned: [...a.returned, ...b.returned], changed: [...a.changed, ...b.changed],
    } : b;
  }
  return joined;
}

/** Whether a step's answer needs no row of its own: nothing moved, or it joined the place's row. A failure needs one. */
function filed(entry: AfterItemsOutcome, progress: SyncProgress, changes: ChangeRecord[]): boolean {
  if ('error' in entry) return false;
  const contents = recordedContents(entry.contents);
  return contents === null || joinedRow(entry.experienceId, contents, progress, changes);
}

/** Rows that say a place was read, which what a later step changed of its contents joins. */
const READ_ROWS: ReadonlySet<ChangeRecord['changeType']> = new Set(['created', 'updated', 'conflict', 'held', 'contents', 'returned']);

/** The row the run has for the place already, where it read it. */
const readRow = (experienceId: number, changes: readonly ChangeRecord[]): ChangeRecord | undefined =>
  changes.find((change) => change.experienceId === experienceId && READ_ROWS.has(change.changeType));

/**
 * Put `contents` on the row the run has for the place already, and answer
 * whether there was one: a card reads one row of a place and a run, so a second
 * would hide the first or be hidden by it.
 */
function joinedRow(experienceId: number, contents: ContentsByKind, progress: SyncProgress, changes: ChangeRecord[]): boolean {
  const row = readRow(experienceId, changes);
  if (!row) return false;
  row.contents = joinedContents(row.contents ?? {}, contents);
  if (contentsHeld(contents) && row.changeType !== 'created' && row.changeType !== 'held') {
    row.changeType = 'held';
    progress.held++;
  }
  return true;
}

/** A place a later step failed to write: on its row where the run has one, which a row after it would hide, else a row of its own. */
function recordStepFailure(
  entry: Extract<AfterItemsOutcome, { error: string }>, progress: SyncProgress, errorDetails: ErrorDetail[], changes: ChangeRecord[],
): void {
  progress.errors++;
  errorDetails.push({ externalId: entry.externalId, error: entry.error });
  if (progress.logId === null) return;
  const row = readRow(entry.experienceId, changes);
  if (row) {
    row.error = entry.error;
    return;
  }
  changes.push({
    syncLogId: progress.logId,
    experienceId: entry.experienceId,
    externalId: entry.externalId,
    nameSnapshot: entry.nameSnapshot,
    changeType: 'failed',
    changedFields: null,
    contents: null,
    significance: null,
    error: entry.error,
  });
}

/**
 * What a run's `afterItems` step answered of places it did not process as
 * items (#3236), folded in as an item's would be. A place whose contents moved
 * is a `contents` row, or `held` where a field of a part the gate held is among
 * them, by the predicate the item's row and the `held` counter read
 * (`contentsHeld`), so the admin history's held filter finds it and the
 * counter agrees with the rows. A place whose contents did not move is not
 * recorded. A place the step failed to write counts as a failed item: an
 * error of the run, its message among the error details, and on the place's row
 * where the run has one, since a later `failed` row would hide what that row asks;
 * a `failed` row where it has none.
 */
export function recordAfterItemsOutcomes(
  entries: readonly AfterItemsOutcome[], progress: SyncProgress, errorDetails: ErrorDetail[], changes: ChangeRecord[],
): void {
  for (const entry of entries.filter((each) => !filed(each, progress, changes))) {
    if ('error' in entry) {
      recordStepFailure(entry, progress, errorDetails, changes);
      continue;
    }
    const contents = recordedContents(entry.contents);
    if (contents === null) continue;
    const held = contentsHeld(contents);
    if (held) progress.held++;
    if (progress.logId === null) continue;
    changes.push({
      syncLogId: progress.logId,
      experienceId: entry.experienceId,
      externalId: entry.externalId,
      nameSnapshot: entry.nameSnapshot,
      changeType: held ? 'held' : 'contents',
      changedFields: null,
      contents,
      significance: null,
      error: null,
    });
  }
}

/**
 * A record the source lists with nothing the run can place, thrown before any
 * write: a Wikidata item whose coordinate is `Point(0 0)`, read from nothing
 * (#2766). It is no failure of the run (#1814). The record is filtered as
 * `no-coordinate`, still counts as seen, so its place is not marked missing, and
 * it leaves missing detection to run, which an error stops. A World Heritage
 * site sent with no point is not one: it is still on the List, and is written
 * as a place of shape none (#3068).
 */
export class UnplaceableRecord extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'UnplaceableRecord';
  }
}

/**
 * Fold a failed item into the run's counters, error list and changeset. An
 * `UnplaceableRecord` is filtered instead (`recordFilteredEntities`).
 *
 * error_details already carried the message; the changeset row is what ties it
 * to a named object rather than a bare external id.
 */
export function recordItemFailure<T>(
  config: SyncServiceConfig<T>,
  item: T,
  err: unknown,
  progress: SyncProgress,
  errorDetails: ErrorDetail[],
  changes: ChangeRecord[],
): void {
  if (err instanceof UnplaceableRecord) {
    recordFilteredEntities(
      [{ externalId: config.getItemId(item), name: config.getItemName(item), why: why('no-coordinate') }], progress, changes,
    );
    return;
  }
  progress.errors++;
  const errorMsg = err instanceof Error ? err.message : String(err);
  errorDetails.push({ externalId: config.getItemId(item), error: errorMsg });

  if (progress.logId !== null) {
    changes.push({
      syncLogId: progress.logId,
      experienceId: null,
      externalId: config.getItemId(item),
      nameSnapshot: config.getItemName(item),
      changeType: 'failed',
      changedFields: null,
      contents: null,
      significance: null,
      error: errorMsg,
    });
  }

  console.error('%s Error processing %s:', config.logPrefix, config.getItemId(item), errorMsg);
}

/**
 * The run's refusals as its changeset reads them: one whose row stood refused
 * for the same reason is marked `standing`, so it writes no row (#2688).
 */
export function withStandingRefusals<T extends Refusal & { standing?: boolean }>(
  refusals: readonly T[],
  rows: readonly RuleRefusedRow[],
): T[] {
  const stood = new Set(rows.filter((row) => row.stood).map((row) => row.externalId));
  return refusals.map((refusal) => (!refusal.standing && stood.has(refusal.externalId) ? { ...refusal, standing: true } : refusal));
}

/**
 * Fold entities the fetch rejected into the run — as their own count, not as
 * errors. A collection answering a museum query did not fail; it was never a
 * museum.
 *
 * `refused` are the rows the source already held under one of those ids, now
 * marked (ADR-0024). Keying the changeset entry to the row is what lets a
 * curator get from "the run turned this down" to the thing it turned down.
 * A standing refusal (`FilteredEntity.standing`) is no change, and is left out.
 */
export function recordFilteredEntities(
  filtered: FilteredEntity[],
  progress: SyncProgress,
  changes: ChangeRecord[],
  refused: AdmissionRow[] = [],
): void {
  const rowByExternalId = new Map(refused.map((row) => [row.externalId, row.id]));
  for (const entity of filtered) {
    if (entity.standing) continue;
    progress.filtered++;
    if (progress.logId === null) continue;
    changes.push({
      syncLogId: progress.logId,
      experienceId: rowByExternalId.get(entity.externalId) ?? null,
      externalId: entity.externalId,
      nameSnapshot: entity.name,
      changeType: 'filtered',
      changedFields: null,
      contents: null,
      significance: null,
      error: whyLine(entity.why),
    });
  }
}

/**
 * Record the types the run filed on rows a curator put back (`filePutBackTypes`):
 * each one an update past the gate, filed under the class an admitted row's
 * type would pass as (ADR-0135, ADR-0193), so the run's record says what moved
 * and why nobody was asked.
 */
export function recordPutBackTypes(
  written: PutBackType[],
  vocabulary: readonly string[] | undefined,
  progress: SyncProgress,
  changes: ChangeRecord[],
): void {
  for (const row of written) {
    progress.updated++;
    if (progress.logId === null) continue;
    changes.push({
      syncLogId: progress.logId,
      experienceId: row.id,
      externalId: row.externalId,
      nameSnapshot: row.name,
      changeType: 'updated',
      changedFields: [{
        field: 'type', old: row.before, new: row.type, significance: 'minor',
        curatedConflict: false, held: false, passedTheGate: typePass(row.before, row.type, vocabulary) ?? 'type-outside-vocabulary',
      }],
      contents: null,
      significance: 'minor',
      error: null,
    });
  }
}
