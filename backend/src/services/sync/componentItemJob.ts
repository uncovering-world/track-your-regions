/**
 * The admin panel's "Find component items" (#1272): `findComponentItems` run in
 * the background for the World Heritage source, reported through the same
 * status the source's card polls for a sync or a picture repair — and the
 * same search run as a step of the source's own run, for the components the
 * run has just left without an item (#1805, `afterRun.ts`).
 *
 * Before the search it settles the items the components hold by their own
 * World Heritage number (`SettleHeldItems`, ADR-0301), so that a component one
 * is taken off is searched in the same pass.
 *
 * It writes proposals, and a curator's answer is what records an item on a
 * point (ADR-0046), save one kind whose answer is already known: an exact
 * candidate nothing contradicts, which the pass then accepts itself through
 * `accept` (ADR-0141), the caller's, since the answer is a curator-side write.
 * It can be run again:
 * a second pass replaces what is still unanswered and never brings back a
 * candidate a curator refused. Given a site (#1429), it asks about that site's
 * components only, for a curator working through one site or a change measured
 * on the site it was made for, under the same manners and the same report.
 */

import { sentenceFor } from '../../api/readerFacingError.js';
import type { PassReadings } from '../jev/jevPass.js';
import { Operation } from '../operationProgress.js';
import { FINDER_STEPS, findComponentItems, type ComponentItemReport } from './componentItemFinder.js';
import { findPointHints, type PointHintsReport } from './pointHints.js';
import { tableHints } from './componentTables/tableHints.js';
import type { TableReport } from './componentTables/matchRows.js';
import { WaitBudget } from './sourceRetry.js';
import { isTerminalSyncStatus, runningSyncs, type SyncProgress } from './types.js';
import { SPARQL_WAIT_BUDGET_MS, sayWait } from './wikidataUtils.js';
import { holdCopiesForReading } from '../dumps/swapGuard.js';
import { readOutlinesAfterCommit } from './osm/outlinesAfterCommit.js';

const UNESCO_SOURCE_ID = 1;
const LOG_PREFIX = '[Component items]';

/**
 * What the pass's own answers recorded: the components, the candidates refused
 * (on Jev's sure reading of another place, ADR-0271), on how many sites, and
 * the candidates left for the next pass.
 */
export interface CatalogueAnswers {
  accepted: number;
  refused: number;
  sites: number;
  leftForNextPass: number;
}

/** The catalogue's own answer to the candidates its rule answers (ADR-0141, ADR-0264, ADR-0271), the controller's. */
export type AcceptExact = (
  siteId: number | undefined, run: { isCancelled: () => boolean; onConfirmed?: OnConfirmed },
) => Promise<CatalogueAnswers>;

/**
 * What the pass read with Jev of its open candidates (#1408): the answers
 * recorded, their sites, what is left unread, and the candidates whose kept
 * answer stands, so Jev was not asked again (#3108).
 */
export interface JevReadings extends PassReadings {
  sites: number;
}

/** Jev's reading of the open candidates `candidateUnreadSql` names (#1408), of the component records named where a run names them (#3138), the controller's. */
export type ReadOpen = (
  siteId: number | undefined, run: { isCancelled: () => boolean }, recordIds?: readonly number[],
) => Promise<JevReadings>;

/**
 * What settling the items held by number came to (ADR-0301): what Jev read,
 * the items refused as another place, the kinds' records taken off their
 * parts, the parts whose item was taken back, and every place that changed.
 */
export interface HeldItemsSettled extends PassReadings {
  refused: number;
  separated: number;
  released: number[];
  places: number[];
}

/**
 * The items the components hold by their own number, read and the ones of
 * other places taken off (`heldItemStep.ts`), the controller's: of one place
 * or of all, after the run whose log is named, asking Jev only where it may be.
 */
export type SettleHeldItems = (
  scope: { siteId?: number; logId?: number; asksJev: boolean; isCancelled: () => boolean },
) => Promise<HeldItemsSettled>;

/** What one search covers: every component, one site's (#1429), or the component records named (#1805). */
export interface SearchScope {
  site?: { id: number; name: string };
  recordIds?: readonly number[];
}

/**
 * Told the parts each committed answer of the catalogue gave an item, exact or
 * on Jev's sure reading, whose outlines the caller reads (#3293). Told as each
 * site commits, so a search that fails later loses none of them.
 */
type OnConfirmed = (parts: readonly number[]) => void;

/** What one search came to: its closing sentence, the candidates it proposed, and what it cost. */
export interface SearchOutcome {
  sentence: string;
  candidates: number;
  /** The requests sent to Wikidata, which the job's finish line records: the cost a change to the search is measured by. */
  queries: number;
}

/**
 * Run the finder on `progress`, reporting its steps through `operation`, then
 * accept the exact candidates nothing contradicts, then ask Jev about the
 * candidates left open that `candidateUnreadSql` names. Answers what the search
 * came to, or null where it was cancelled. The caller owns the entry, its
 * status and its counts; this writes the status message and the operation's
 * steps.
 */
export async function runComponentItemSearch(
  progress: SyncProgress,
  operation: Operation,
  scope: SearchScope & { onConfirmed?: OnConfirmed },
  accept?: AcceptExact,
  read?: ReadOpen,
  answerRead?: AcceptExact,
): Promise<SearchOutcome | null> {
  const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  const { report } = await findComponentItems({
    write: true,
    siteId: scope.site?.id,
    recordIds: scope.recordIds,
    hooks: {
      budget,
      isCancelled: () => progress.cancel,
      onAnswered: (count) => { operation.advance(count); },
      onWait: (wait) => { sayWait(progress, 'Wikidata', wait, budget); },
    },
    onStep: (index, sentence, total) => {
      progress.statusMessage = sentence;
      operation.step(index, sentence, total);
    },
  });
  if (progress.cancel) return null;
  const answering = { isCancelled: () => progress.cancel, onConfirmed: scope.onConfirmed };
  progress.statusMessage = 'Recording the exact candidates nothing contradicts...';
  const taken = accept ? await accept(scope.site?.id, answering) : null;
  if (progress.cancel) return null;
  progress.statusMessage = 'Asking Jev about the open candidates...';
  const readings = read ? await read(scope.site?.id, { isCancelled: () => progress.cancel }, scope.recordIds) : null;
  if (progress.cancel) return null;
  progress.statusMessage = 'Answering the candidates Jev is sure of...';
  const sure = answerRead ? await answerRead(scope.site?.id, answering) : null;
  if (progress.cancel) return null;
  return {
    sentence: sentenceOf(report, scope.site) + acceptedSentence(taken) + readSentence(readings) + sureSentence(sure),
    candidates: report.partOf + report.near + report.toponym + report.numbered,
    queries: report.queries,
  };
}

/** The step before the search, where the job is given one: the places it changed, and what the job's closing sentence says of it. */
async function settleFirst(
  progress: SyncProgress, settle: SettleHeldItems | undefined, scope: { siteId?: number; asksJev: boolean },
): Promise<{ places: readonly number[]; sentence: string }> {
  if (!settle) return { places: [], sentence: '' };
  progress.statusMessage = HELD_ITEMS_STEP;
  const settled = await settle({ ...scope, isCancelled: () => progress.cancel });
  const said = heldSentence(settled);
  return { places: settled.places, sentence: said === null ? '' : `. ${said}` };
}

export async function findUnescoComponentItems(
  _triggeredBy: number | null,
  site?: { id: number; name: string },
  accept?: AcceptExact,
  read?: ReadOpen,
  answerRead?: AcceptExact,
  settle?: SettleHeldItems,
): Promise<void> {
  const existing = runningSyncs.get(UNESCO_SOURCE_ID);
  if (existing && !isTerminalSyncStatus(existing.status)) {
    throw new Error('UNESCO sync already in progress');
  }

  const progress: SyncProgress = {
    cancel: false,
    kind: 'components',
    status: 'fetching',
    statusMessage: site
      ? `Reading the components of ${site.name} no Wikidata item records...`
      : 'Reading the components no Wikidata item records...',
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
    dryRun: false,
  };
  const operation = new Operation(LOG_PREFIX, FINDER_STEPS);
  progress.operation = operation;
  runningSyncs.set(UNESCO_SOURCE_ID, progress);
  // The search reads the local Wikidata subset with no run's row to say so: it
  // holds the copies as a pass does, so no swap lands under it (#2415).
  let releaseCopies: (() => Promise<void>) | null = null;
  const confirmed = new Set<number>();

  try {
    releaseCopies = await holdCopiesForReading();
    const onConfirmed = (parts: readonly number[]) => { for (const part of parts) confirmed.add(part); };
    // Before the search, which then covers the components left without an item.
    const settled = await settleFirst(progress, settle, { siteId: site?.id, asksJev: read !== undefined });
    onConfirmed(settled.places);
    const found = await runComponentItemSearch(progress, operation, { site, onConfirmed }, accept, read, answerRead);
    if (found === null) {
      progress.status = 'cancelled';
      progress.statusMessage = 'Cancelled.';
      operation.finish('cancelled');
      return;
    }
    // The job's own entry, so what it proposed is what it created; as a step
    // of a run the count stays the run's.
    progress.created += found.candidates;
    progress.statusMessage = 'Finding where the components placed only roughly may stand...';
    const tables = await tableHints(site?.id);
    for (const report of tables.reports) operation.note(tableLine(report));
    const hints = await findPointHints(site?.id, tables);
    if (progress.cancel) {
      progress.status = 'cancelled';
      progress.statusMessage = 'Cancelled.';
      operation.finish('cancelled');
      return;
    }
    progress.status = 'complete';
    progress.statusMessage = found.sentence + hintsSentence(hints) + settled.sentence;
    operation.finish(`${found.queries} requests to Wikidata's API. ${progress.statusMessage}`);
  } catch (err) {
    progress.status = progress.cancel ? 'cancelled' : 'failed';
    progress.statusMessage = progress.cancel ? 'Cancelled.' : sentenceFor(err, 'the server log has the cause.');
    operation.finish(progress.cancel ? 'cancelled' : 'failed');
    console.error('[Component items] Search failed:', err);
    throw err;
  } finally {
    await releaseCopies?.();
    // The items the catalogue's answers gave may be the tags of the areas the
    // parts stand in (ADR-0242): their outlines are read from the layer in
    // place once the job is over and the copies are let go (#3293), after one
    // that failed too, since its earlier answers stand, and never after one
    // that was cancelled. As a step of a run, the run reads them with its
    // moved places.
    if (progress.status !== 'cancelled') readOutlinesAfterCommit([...confirmed]);
    // The captured reference, so a later run's entry is never the one deleted.
    const thisProgress = progress;
    setTimeout(() => {
      if (runningSyncs.get(UNESCO_SOURCE_ID) === thisProgress) runningSyncs.delete(UNESCO_SOURCE_ID);
    }, 60000);
  }
}

/**
 * What one State Party's table gave the pass, for its log: the parts it
 * matched and how, and the references of the parts it did not, which a
 * curator places by hand.
 */
export function tableLine(report: TableReport): string {
  if (report.failed !== null) return `${report.table} was not read: ${report.failed}. The hints the last pass kept from it stand.`;
  const { reference, name, order } = report.matched;
  const unmatched = report.unmatched.length === 0 ? 'none' : report.unmatched.join(', ');
  return `${report.table} holds ${report.rows} rows. ${reference + name + order} of ${report.parts} parts matched one: `
    + `${reference} by reference, ${name} by name, ${order} by order. Not matched: ${unmatched}.`;
}

/** Where the roughly placed components may stand, as the closing line's last clause. */
function hintsSentence(hints: PointHintsReport): string {
  return hints.points > 0 ? `. ${hints.hints} hints of where ${hints.points} roughly placed components may stand` : '';
}

/** A count and its noun, singular for one. */
const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** What a run's card says while the items held by number are settled. */
export const HELD_ITEMS_STEP = 'Checking the items components hold by their World Heritage number...';

/** What settling the items held by number came to, as one clause, or null where nothing was asked and nothing changed. */
export function heldSentence({ read, left, refused, separated, released }: HeldItemsSettled): string | null {
  const said = [
    read > 0 ? `Jev read ${counted(read, 'item')} held by a component's number` : null,
    left > 0 ? `${left} left for the next pass` : null,
    refused > 0 ? `${refused} refused as another place` : null,
    separated > 0 ? `${counted(separated, 'place')} of another kind separated from a component` : null,
    released.length > 0 ? `${counted(released.length, 'component')} left without that item` : null,
  ].filter((words): words is string => words !== null);
  return said.length > 0 ? said.join(', ') : null;
}

/** What the pass read with Jev, as a sentence of the closing line, or nothing where it read nothing and left nothing. */
function readSentence(readings: JevReadings | null): string {
  if (!readings || (readings.read === 0 && readings.left === 0 && readings.kept === 0)) return '';
  const left = readings.left > 0 ? `, and ${counted(readings.left, 'open candidate')} left for the next pass` : '';
  const kept = readings.kept > 0 ? `. Read from Jev's kept answers, their question unchanged: ${readings.kept}` : '';
  return `. Jev read ${counted(readings.read, 'open candidate')} on ${counted(readings.sites, 'site')}${left}${kept}`;
}

/**
 * What the pass answered on Jev's sure readings, as a sentence of the closing
 * line: the candidates recorded as the same place (ADR-0264) and refused as
 * another place (ADR-0271), side by side.
 */
export function sureSentence(sure: CatalogueAnswers | null): string {
  if (!sure) return '';
  const left = sure.leftForNextPass > 0 ? `. Left for the next pass: ${sure.leftForNextPass}` : '';
  return `. Answered without a curator on Jev's sure reading, on ${counted(sure.sites, 'site')}: `
    + `${sure.accepted} recorded as the same place, ${sure.refused} refused as another place${left}`;
}

/** What the pass's own answers recorded, as a sentence of the closing line. */
function acceptedSentence(taken: CatalogueAnswers | null): string {
  if (!taken) return '';
  const left = taken.leftForNextPass > 0 ? `. Left for the next pass: ${taken.leftForNextPass}` : '';
  return `. Recorded without a curator, of the same name at the point: ${taken.accepted}, on ${counted(taken.sites, 'site')}${left}`;
}

/** What a finished pass found, as the source's card says it. */
function sentenceOf(report: ComponentItemReport, site?: { id: number; name: string }): string {
  return (site ? `${site.name}: ` : '')
    + `${report.partOf + report.near + report.toponym} of ${report.points} components without an item have a candidate`
    + `. Named as parts of their site: ${report.partOf}. Found near the point: ${report.near}`
    + (report.toponym > 0 ? `. Near the point and carrying a place name of the component's: ${report.toponym}` : '')
    + `. Of the same name at the point: ${report.exact}`
    + (report.numbered > 0 ? `. Also carrying a component's number under another inscription: ${report.numbered}` : '')
    + (report.wholeSites > 0 ? `. Standing for their whole site, not searched: ${report.wholeSites}` : '')
    + (report.settlements > 0 ? `. Settlements set aside: ${report.settlements}` : '')
    + (report.atTheComponent > 0 ? `. Near candidates standing at their component, set aside: ${report.atTheComponent}` : '')
    + `. Read from the Wikidata subset of the ${report.dumpDate} dump`;
}
