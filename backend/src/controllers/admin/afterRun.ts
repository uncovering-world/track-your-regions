/**
 * What one *Start Sync* does once its run's items are written (#1805): the
 * steps a current catalogue still needs, reported as steps of the run on the
 * source's own card (#1356), so an admin presses one button and reads one
 * closing line.
 *
 * 1. For the World Heritage source, the items its components hold by their own
 *    number are checked (ADR-0301, `heldItemStep.ts`): Jev reads the ones
 *    standing apart from their component, where AI Settings leaves it on, and
 *    the ones that are another place are refused and taken off, with a kind's
 *    record that had joined the component by one. Before the joins, which would
 *    put a place of that item together with the component.
 * 2. The places claiming one Wikidata item are joined (ADR-0046 decision 2,
 *    `equalItemMerges.ts`): a run finds the place an item names before it
 *    creates one (ADR-0143), and what it can still leave is an item recorded
 *    on a place that exists.
 * 3. For the World Heritage source, the items of the components this run left
 *    without one: the component records it created, and the ones it or step 1
 *    took an item off, searched by the same
 *    finder the card's *Find component items* runs over every component
 *    (`componentItemJob.ts`), then the exact candidates nothing contradicts
 *    accepted (ADR-0141). A run that left no such component skips the
 *    search, which is the ordinary run: the list changes yearly, and a full
 *    search costs eight minutes and three hundred requests to Wikidata, so
 *    that stays the card's own action for after a rule changes, or a new
 *    Wikidata copy's (`newCopySearch.ts`). Unless an admin turned it off in
 *    AI Settings (`jevComponentRunsOn`, #3138), Jev then reads the searched
 *    components' open candidates and the ones it is sure of are recorded
 *    (ADR-0264), as the card's pass does.
 * 4. The outlines of the places the runs created or moved, and of the parts
 *    the search's answers gave an item, read from the
 *    OpenStreetMap layer in place (#3293, `placesOutlines.ts`): each World
 *    Heritage site's and square's among them, and every part's of the serial
 *    sites they are or are parts of, with the parts following the outlines
 *    they stand on; each bridge's, street's and promenade's line among them,
 *    by the rules the layer was cut by. A place moved after the layer's build
 *    no longer waits for the next build, and a bridge, a street or a square the
 *    layer was not cut for is read live (`liveOutlines.ts`, ADR-0278).
 *    After the search, whose items tier 4 reads, and before the pairing,
 *    since a part may move onto its outline. No layer held, nothing is read.
 * 5. The places whose pairing inputs the run changed — created, renamed,
 *    moved, admitted, refused — are paired again with near places of similar
 *    names (#1950, `drainPairing`), with every other place marked since.
 * 6. Unless an admin turned it off in AI Settings (`jevComponentRunsOn`), Jev
 *    reads every open near pair it has no kept judgement of (#3370,
 *    `readOpenPairs`), as the pair's card asks it, so that a card is opened
 *    with its judgement on hand. It only reads: no pair is answered by it.
 *    Then, under the same switch, the pairs Jev is sure are two places standing
 *    apart are answered *two places*, naming no curator, the ones read before
 *    among them (`answerSurePairs`, ADR-0291).
 * 7. What a reader is shown in a crowded city is measured again (ADR-0172,
 *    `refreshCrowding`): every place's fame from the run's signals, then the
 *    places ten better-known neighbours of their type crowd out, beside the
 *    ones a curator keeps in the list or the shadow (ADR-0180).
 * 8. For a pass of the Wikidata place kinds, the places a curator added with a
 *    group are given what their Wikidata items state (#3737, `fillAddedParts`):
 *    no source reads them. After the joins, which may bring one a source's
 *    record. It reads the local Wikidata subset, and none held, it waits.
 * 9. For the same pass, the series check asks which
 *    places may be a group of places (#2126, `askSeriesQuestions`), after the
 *    joins and the pairing, which fold places it would otherwise ask about. It
 *    reads the local Wikidata subset, so it waits for it as the search does.
 *    Then the questions the World Heritage list answers are answered, naming
 *    no curator (`answerSeriesFromTheList`, ADR-0260): Hadrian's Wall, all of
 *    whose offered places are components of the Frontiers of the Roman Empire.
 *    Its failure is named on the closing line beside what the check asked.
 *
 * Each step is guarded on its own (#2074): one that fails is logged, named in
 * the closing line, and the steps after it still run. The search needs the
 * local Wikidata subset, so it asks for that first, and a run on a machine
 * that has none says so and leaves the search to the card's action.
 *
 * The steps run here rather than inside the run, since each is a curation
 * write the sync layer sits below. However the run ended: a run cancelled or
 * failed half-way still wrote what it wrote. Every entry of the pass is kept
 * (`progress.continues`); the one the card still follows, the pass's last
 * run's, goes back to `processing` while the steps go and to what the run
 * said at the end, its closing line extended by what the steps did, and a
 * Cancel pressed meanwhile (`isCancellable` accepts one while `continues`)
 * stops the search between its requests, Jev's reading of the near pairs
 * between its calls, the answers to them between two pairs, or the pairing
 * before it starts.
 * The release the run's writer scheduled leaves the entries to the steps,
 * which release them a while after they end, as the writer would have.
 */

import { claimedSql } from '../../db/claims.js';
import { MEMBERSHIPS, componentRecordSql } from '../../db/membership.js';
import { pool } from '../../db/index.js';
import { Operation } from '../../services/operationProgress.js';
import { FINDER_STEPS } from '../../services/sync/componentItemFinder.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { HELD_ITEMS_STEP, heldSentence, runComponentItemSearch, type AcceptExact, type ReadOpen } from '../../services/sync/componentItemJob.js';
import { jevComponentRunsOn } from '../../services/ai/aiSettingsService.js';
import { addedPartsSentence, fillAddedParts } from '../../services/sync/addedPartContents.js';
import { crowdingSentence, refreshCrowding } from '../../services/sync/crowding.js';
import { liveDoor } from '../../services/sync/osm/liveOutlines.js';
import { placesOutlinesSentence, readPlacesOutlines } from '../../services/sync/osm/placesOutlines.js';
import { drainPairing, pairingSentence } from '../../services/sync/mergeProposalFinder.js';
import { PLACE_KIND_SOURCES } from '../../services/sync/passes.js';
import { askSeriesQuestions, seriesSentence } from '../../services/sync/seriesCandidates.js';
import { countingPaidQuestions, paidQuestionsOfRun, togetherPaid } from '../../services/ai/paidQuestions.js';
import { writeClosingLine, writePaidQuestions } from '../../services/sync/syncUtils.js';
import { isTerminalSyncStatus, runningSyncs, type SyncProgress } from '../../services/sync/types.js';
import { joinPlacesClaimingOneItem } from '../experience/equalItemMerges.js';
import { settleHeldItems } from '../experience/heldItemStep.js';
import type { PairReadings } from '../experience/mergeProposalSuggestionController.js';
import type { PairAnswers } from '../experience/sureNearPairs.js';
import { answerSeriesFromTheList } from '../experience/seriesListAnswers.js';
import { holdCopiesForReading } from '../../services/dumps/swapGuard.js';

const UNESCO_SOURCE_ID = 1;
const LOG_PREFIX = '[After run]';
/** How long the entry stays readable once the steps are over, as a run's writer keeps it. */
const RELEASE_AFTER_MS = 30000;

/** The real runs of a pass as their entries stand once the pass is over, keyed by source. */
export function realRunsOf(pass: readonly number[]): Array<{ sourceId: number; progress: SyncProgress }> {
  return pass.flatMap((sourceId) => {
    const progress = runningSyncs.get(sourceId);
    return progress && !progress.dryRun && progress.logId ? [{ sourceId, progress }] : [];
  });
}

/**
 * The records of World Heritage components the run created that no item
 * records and no curator has claimed one for, and of the parts an item was
 * taken off: `released`, and the ones among the run's `moved` places whose
 * number its log says it did not believe (ADR-0298). What the finder is asked
 * about as the run's own step.
 */
async function itemlessComponents(logId: number, released: readonly number[], moved: readonly number[]): Promise<number[]> {
  const result = await pool.query<{ id: number }>(
    `SELECT rec.id
       FROM ${MEMBERSHIPS} rec
       JOIN experience_sync_logs run ON run.id = $1
      WHERE ${componentRecordSql('rec')}
        AND (rec.created_at >= run.started_at OR rec.experience_id = ANY($2::int[])
             OR (rec.experience_id = ANY($3::int[]) AND EXISTS (
                   SELECT 1 FROM jsonb_to_recordset(COALESCE(run.component_items -> 'notBelieved', '[]'::jsonb)) AS n(ref text)
                    WHERE lower(n.ref) = lower(rec.external_id))))
        AND rec.wikidata_items[1] IS NULL AND rec.missing_since IS NULL
        AND NOT ${claimedSql('rec', 'wikidata_items')}
      ORDER BY rec.id`,
    [logId, released, moved],
  );
  return result.rows.map(row => row.id);
}

/**
 * What a run asks Jev, the controllers': the reading of the searched components'
 * open candidates and the catalogue's answer to the sure ones (#3138), and the
 * reading of the open near pairs and its answer to theirs (#3370).
 */
export interface JevSteps {
  read: ReadOpen;
  answerRead: AcceptExact;
  readPairs: (run: { isCancelled: () => boolean }) => Promise<PairReadings>;
  answerPairs: (run: { isCancelled: () => boolean }) => Promise<PairAnswers>;
}

/**
 * The check of the items the components hold by their own number (ADR-0301).
 * Answers its clause; the places it changed are added to `confirmed`, whose
 * outlines the run reads, and the parts it took an item off to `released`.
 */
async function settleItems(
  shown: SyncProgress, operation: Operation, logId: number, asksJev: boolean, confirmed: number[], released: number[],
): Promise<string | null> {
  shown.statusMessage = HELD_ITEMS_STEP;
  const settled = await settleHeldItems({ logId, asksJev, isCancelled: () => shown.cancel });
  confirmed.push(...settled.places);
  released.push(...settled.released);
  const sentence = heldSentence(settled);
  if (sentence !== null) operation.note(sentence);
  return sentence;
}

/**
 * The World Heritage step: the finder on the component records this run left
 * without an item (`itemlessComponents`), or nothing where there is none, then Jev's
 * readings where AI Settings leaves them on. Answers the closing clause, or
 * null where there is nothing to say.
 */
async function searchItemless(
  shown: SyncProgress, operation: Operation, records: readonly number[], accept: AcceptExact, jev: JevSteps | undefined, confirmed: number[],
): Promise<string | null> {
  if (records.length === 0) {
    operation.note('No component this run left without an item: the search is not needed');
    return null;
  }
  if (shown.cancel) {
    operation.note('Cancelled before the search');
    return null;
  }
  if (!(await heldSubset())) {
    operation.note('The local Wikidata subset is not built: the search waits for it');
    const components = `${records.length} component${records.length === 1 ? '' : 's'}`;
    return `${components} left without an item, since the local Wikidata subset is not built: build it under Public Dumps, then Find component items`;
  }
  shown.statusMessage = `Looking for the items of ${records.length} components this run left without one...`;
  const asksJev = jev && await jevComponentRunsOn() ? jev : undefined;
  const found = await runComponentItemSearch(
    shown, operation, { recordIds: records, onConfirmed: parts => { confirmed.push(...parts); } }, accept, asksJev?.read, asksJev?.answerRead,
  );
  if (found === null) {
    operation.note('Cancelled during the search');
    return null;
  }
  operation.note(`${found.queries} requests to Wikidata's API`);
  return found.sentence;
}

/**
 * The outlines and lines of the places the runs created or moved, and the
 * outlines of the parts the search's answers gave an item, read from the
 * OpenStreetMap layer in place (#3293, `placesOutlines.ts`): before the pairing, since a part may move onto
 * its outline. One read for the pass, over every run's places; none where no
 * place moved or took an item, and none where no layer is held, which the log
 * and the closing line say.
 */
async function readMovedOutlines(
  shown: SyncProgress, operation: Operation, index: number, places: readonly number[],
): Promise<string | null> {
  operation.step(index, 'Reading the outlines and lines of the places that moved or took an item', 1);
  if (places.length === 0) {
    operation.note('No place moved or took an item: no outline or line to read');
    return null;
  }
  if (shown.cancel) return 'the outlines and lines of the places that moved or took an item wait for the next layer build';
  shown.statusMessage = 'Reading the outlines and lines of the places that moved or took an item...';
  const read = await readPlacesOutlines(places, liveDoor(shown));
  operation.advance();
  if (read === null) operation.note('No OpenStreetMap layer is held: no outline or line read');
  else {
    operation.note(`Read the outlines and lines of ${places.length} places: ${read.sites.length + read.parts.length} outlines `
      + `and ${read.lines.length} lines changed, ${read.waiting.length} wait for the next layer build`);
  }
  return placesOutlinesSentence(read);
}

/**
 * The pairing step: the places the runs changed, paired again with near places of
 * similar names (#1950). One drain for the pass, whatever number of runs it
 * held, since the marks are the places', not a run's.
 */
async function pairNearPlaces(shown: SyncProgress, operation: Operation, index: number, failures: string[]): Promise<string> {
  operation.step(index, 'Pairing the changed places with near places of similar names', 1);
  // The flag a Cancel sets while the steps go (`isCancellable`): the marks stay,
  // and the next drain pairs them.
  if (shown.cancel) return 'the pairing was cancelled; the next one pairs the places this run changed';
  shown.statusMessage = 'Pairing the changed places with near places of similar names...';
  const drain = await drainPairing();
  // A drain logs its own failure and answers null, and its sentence says so.
  if (drain === null) failures.push('the pairing of near places');
  const sentence = pairingSentence(drain);
  operation.advance();
  return sentence;
}

/**
 * What Jev's reading of the near pairs came to, as the closing line's clause, or
 * null where no pair was there to ask about. A cancelled one that read nothing
 * says what waits.
 */
function pairReadingSentence({ read, left, kept }: PairReadings, cancelled: boolean): string | null {
  if (read === 0 && left === 0) return null;
  if (read === 0 && cancelled) return 'the reading of near pairs with Jev waits for the next run';
  return `read ${read} near pair${read === 1 ? '' : 's'} with Jev`
    + (kept > 0 ? `, ${kept} kept` : '')
    + (left > 0 ? `, ${left} left for the next run` : '');
}

/**
 * Jev's reading of every open near pair it has no kept judgement of (#3370),
 * after the pairing, whose pairs are the ones to ask about. A Cancel stops it
 * between its calls, and one pressed before it leaves every pair to the next run.
 */
async function readNearPairs(
  shown: SyncProgress, operation: Operation, index: number, readPairs: JevSteps['readPairs'],
): Promise<string | null> {
  operation.step(index, 'Reading the open near pairs with Jev', 1);
  if (!(await jevComponentRunsOn())) {
    operation.note('Turned off in AI Settings: Jev reads a near pair when its card is opened');
    return null;
  }
  shown.statusMessage = 'Reading the open near pairs with Jev...';
  const readings = await readPairs({ isCancelled: () => shown.cancel });
  operation.advance();
  operation.note(`${readings.read} near pairs of ${readings.places} places read with Jev, ${readings.kept} kept, ${readings.left} left`);
  return pairReadingSentence(readings, shown.cancel);
}

/**
 * What the catalogue's answers to the near pairs came to, as the closing line's
 * clause, or null where the rule took no pair.
 */
function pairAnswersSentence({ answered, left }: PairAnswers): string | null {
  const pairs = (count: number) => `${count} near pair${count === 1 ? '' : 's'}`;
  if (answered > 0) return `answered ${pairs(answered)} two places on Jev's reading` + (left > 0 ? `, ${left} left for the next run` : '');
  if (left === 0) return null;
  return `${pairs(left)} Jev is sure of wait${left === 1 ? 's' : ''} for the next run`;
}

/**
 * The catalogue's *two places* to the near pairs Jev is sure of (ADR-0291),
 * right after the reading and under its switch, over the pairs read earlier
 * too. A Cancel stops it between two pairs.
 */
async function answerNearPairs(
  shown: SyncProgress, operation: Operation, index: number, answerPairs: JevSteps['answerPairs'],
): Promise<string | null> {
  operation.step(index, 'Answering the near pairs Jev is sure are two places', 1);
  if (!(await jevComponentRunsOn())) {
    operation.note('Turned off in AI Settings: a curator answers every near pair');
    return null;
  }
  shown.statusMessage = 'Answering the near pairs Jev is sure are two places...';
  const answers = await answerPairs({ isCancelled: () => shown.cancel });
  operation.advance();
  operation.note(`${answers.answered} near pairs answered two places on Jev's reading, ${answers.left} left`);
  return pairAnswersSentence(answers);
}

/**
 * The display of crowded cities, after the pairing: a run's admissions and
 * refusals change which places a city's ten are (ADR-0172).
 */
async function recountCrowding(shown: SyncProgress, operation: Operation, index: number): Promise<string> {
  operation.step(index, 'Measuring which places crowded cities show', 1);
  // What was shown stays shown until the next run measures it again.
  if (shown.cancel) return 'the display of crowded cities waits for the next run';
  shown.statusMessage = 'Measuring which places crowded cities show...';
  const sentence = crowdingSentence(await refreshCrowding());
  operation.advance();
  return sentence;
}

/** The places a curator added with a group, given what their Wikidata items state (#3737). */
async function fillAdded(shown: SyncProgress, operation: Operation, index: number, failures: string[]): Promise<string | null> {
  operation.step(index, 'Reading the places added with a group from Wikidata', 1);
  if (shown.cancel) return 'the places added with a group wait for the next run';
  shown.statusMessage = 'Reading the places added with a group from Wikidata...';
  const filled = await fillAddedParts(shown);
  operation.advance();
  if (filled === null) {
    operation.note('The local Wikidata subset is not built: the places added with a group wait for it');
    return null;
  }
  operation.note(`${filled.places} places added with a group, ${filled.changed} changed, ${filled.failed} failed`);
  if (filled.failed > 0) failures.push('the places added with a group');
  return addedPartsSentence(filled);
}

/**
 * The series check over every place, after a pass of the place kinds: the
 * places it asks about anew, and the open questions it no longer asks.
 */
async function askSeries(shown: SyncProgress, operation: Operation, index: number, failures: string[]): Promise<string | null> {
  operation.step(index, 'Asking which places may be groups of places', 1);
  if (shown.cancel) return 'the series check waits for the next run';
  if (!(await heldSubset())) {
    operation.note('The local Wikidata subset is not built: the series check waits for it');
    return null;
  }
  shown.statusMessage = 'Asking which places may be groups of places...';
  const asked = await askSeriesQuestions(null);
  // The questions the World Heritage list answers, once written, so no curator is asked them (ADR-0260).
  // Its failure leaves what the check asked and took back on the closing line.
  let answered = 0;
  let failed = false;
  try {
    answered = await answerSeriesFromTheList(() => { failed = true; });
  } catch (error) {
    console.error('%s the World Heritage list\'s series answers failed:', LOG_PREFIX, error);
    failed = true;
  }
  if (failed) failures.push('the World Heritage list\'s series answers');
  const sentence = seriesSentence({ ...asked, answered });
  operation.advance();
  return failed ? `${sentence}; the World Heritage list's answers failed; the server log has the cause` : sentence;
}

/**
 * One step, answering its clause; a step that fails answers a clause naming
 * it, so that the steps after it still run, and stands in `failed` by its name.
 */
async function guarded(name: string, logId: SyncProgress['logId'], failed: string[], step: () => Promise<string | null>): Promise<string | null> {
  try {
    return await step();
  } catch (error) {
    console.error('%s %s after run %s failed:', LOG_PREFIX, name, logId, error);
    failed.push(name);
    return `${name} failed; the server log has the cause`;
  }
}

/**
 * Put the line the card shows on the run's row, where the history reads it.
 * Nothing waits on it: a line that did not land is a poorer history, not a
 * failed run.
 */
function keepClosingLine({ logId, statusMessage }: SyncProgress): void {
  if (!logId) return;
  writeClosingLine(logId, statusMessage).catch((error: unknown) => {
    console.error('%s The closing line did not reach the run history:', LOG_PREFIX, error);
  });
}

/**
 * Put what the steps' own paid questions cost on the row whose closing line
 * says what the steps did, beside what that run paid. Nothing waits on it, as
 * on the line.
 */
function keepPaidQuestions(shown: SyncProgress): void {
  const paid = paidQuestionsOfRun() ?? {};
  if (!shown.logId || Object.keys(paid).length === 0) return;
  shown.paidQuestions = togetherPaid(shown.paidQuestions ?? {}, paid);
  writePaidQuestions(shown.logId, shown.paidQuestions).catch((error: unknown) => {
    console.error('%s What the steps after the run paid for did not reach the run history:', LOG_PREFIX, error);
  });
}

/**
 * Run the after-steps for the pass `pass` started from `startedId`, on the
 * entry the card is still following, and release every entry of the pass when
 * they end. `accept` is the catalogue's own answer to the exact candidates
 * (ADR-0141), the controller's, since it is a curator-side write. Answers the
 * steps that failed, by name: the panel's card says them, and a run on a copy
 * ends badly by them (`scripts/runOnCopy.ts`).
 */
export function afterRun(startedId: number, pass: readonly number[], accept: AcceptExact, jev?: JevSteps): Promise<string[]> {
  return countingPaidQuestions(() => runSteps(startedId, pass, accept, jev));
}

async function runSteps(startedId: number, pass: readonly number[], accept: AcceptExact, jev: JevSteps | undefined): Promise<string[]> {
  // Every entry read before the first step: a step has no time limit, and
  // meanwhile the writers' release timers run out and, every entry being
  // closed, a new start may replace one.
  const runs = realRunsOf(pass);
  if (runs.length === 0) return [];
  const failures: string[] = [];
  // The pass's last run: on a pass of several sources the first source's run
  // ends minutes before the pass does, and its card has stopped asking about
  // it by then, while the last run's entry is the one the card still reads
  // (`PassCard`). On a source of its own it is the one run there is.
  const shown = runs[runs.length - 1].progress;
  const ended = shown.status;
  const closing = shown.statusMessage;
  // The run's own Cancel is answered: its verdict is in `ended`. The flag is
  // cleared so that the steps read only a Cancel pressed while they go — a
  // cancelled run still wrote what it wrote, and that is paired like any
  // other run's (#1800).
  shown.cancel = false;
  const searches = startedId === UNESCO_SOURCE_ID;
  const asksSeries = pass.some(sourceId => PLACE_KIND_SOURCES.includes(sourceId));
  const before = searches ? FINDER_STEPS : 0;
  // The two steps after the pairing, where the caller hands them over: Jev's reading of the near pairs, and the catalogue's answers on it.
  const paired = before + 2;
  const answered = jev ? paired + 2 : paired;
  const steps = answered + 1 + (asksSeries ? 2 : 0);
  const moved = runs.flatMap(run => run.progress.moved ?? []);
  // The parts the search's answers gave an item, whose fourth tier reads it.
  const confirmed: number[] = [];
  // The parts an item was taken off, which are searched for their own.
  const released: number[] = [];
  const operation = new Operation(LOG_PREFIX, steps);
  for (const run of runs) run.progress.continues = true;
  shown.operation = operation;
  shown.status = 'processing';
  const said: string[] = [];
  const run = async (name: string, step: () => Promise<string | null>) => {
    const sentence = await guarded(name, shown.logId, failures, step);
    if (sentence !== null) said.push(sentence);
  };
  // The steps read the copies built from dumps after the run's row has closed:
  // the component search the subset, the crowding the readership and the
  // guides. They hold the copies as a pass does, so no swap lands under them (#2415).
  // A hold that cannot be taken skips the steps and says so: `afterRun` never
  // throws, since nothing after its caller would catch it.
  let releaseCopies: (() => Promise<void>) | null = null;
  try {
    releaseCopies = await holdCopiesForReading().catch((error: unknown) => {
      console.error('%s The copies could not be held, so the steps after the run did not run:', LOG_PREFIX, error);
      return null;
    });
    if (!releaseCopies) {
      said.push('the steps after the run did not run: the copies built from dumps could not be held');
      operation.finish(said.join('; '));
      return ['the steps after the run, whose copies could not be held'];
    }
    if (searches) {
      const asksJev = jev !== undefined && await jevComponentRunsOn();
      await run('the check of the items held by a component\'s number',
        () => settleItems(shown, operation, shown.logId!, asksJev, confirmed, released));
    }
    await run('the joining of places claiming one item', async () => {
      if (shown.cancel) return 'the joining of places claiming one item waits for the next run';
      if ((await joinPlacesClaimingOneItem()).failed) throw new Error('Some places claiming one item could not be read or joined');
      return null;
    });
    if (searches) {
      await run('the search for the new components\' items', async () =>
        searchItemless(shown, operation, await itemlessComponents(shown.logId!, released, moved), accept, jev, confirmed));
    }
    const outlined = [...new Set([...moved, ...confirmed])].sort((a, b) => a - b);
    await run('the reading of the places\' outlines and lines', () => readMovedOutlines(shown, operation, before + 1, outlined));
    await run('the pairing of near places', () => pairNearPlaces(shown, operation, paired, failures));
    if (jev) {
      await run('the reading of near pairs with Jev', () => readNearPairs(shown, operation, paired + 1, jev.readPairs));
      await run('the answering of near pairs on Jev\'s reading', () => answerNearPairs(shown, operation, answered, jev.answerPairs));
    }
    await run('the display of crowded cities', () => recountCrowding(shown, operation, answered + 1));
    if (asksSeries) {
      await run('the places added with a group', () => fillAdded(shown, operation, answered + 2, failures));
      await run('the series check', () => askSeries(shown, operation, answered + 3, failures));
    }
    operation.finish(said.join('; '));
    return failures;
  } finally {
    await releaseCopies?.();
    // The run's own verdict stands; the steps only add to its line.
    shown.status = isTerminalSyncStatus(ended) ? ended : 'complete';
    shown.statusMessage = said.length > 0 ? `${closing}; ${said.join('; ')}` : closing;
    if (said.length > 0) keepClosingLine(shown);
    keepPaidQuestions(shown);
    for (const run of runs) run.progress.continues = false;
    setTimeout(() => {
      for (const run of runs) {
        if (runningSyncs.get(run.sourceId) === run.progress) runningSyncs.delete(run.sourceId);
      }
    }, RELEASE_AFTER_MS);
  }
}
