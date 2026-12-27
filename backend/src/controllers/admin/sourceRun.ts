/**
 * One run of a source from its start to the end of its after-steps: what the
 * panel's *Start Sync* starts and does not wait for, and what a run on a copy
 * of the database waits for (`scripts/runOnCopy.ts`, #3459), so the two write
 * the same rows.
 */

import type { ExperienceSourcesRow } from '../../db/schema.generated.js';
import { pool } from '../../db/index.js';
import { badRequest, createError, notFound } from '../../middleware/errorHandler.js';
import { copiesMissing } from '../../services/dumps/runInputs.js';
import type { DumpKey } from '../../services/dumps/catalog.js';
import { syncLifeHomes, syncLifeMarkers, syncPlacePass, syncUnescoSites } from '../../services/sync/index.js';
import { passOf, PLACE_PASS } from '../../services/sync/passes.js';
import { passIsRunning } from '../../services/sync/syncPass.js';
import type { SyncRunOptions } from '../../services/sync/types.js';
import { readOpenCandidates } from '../experience/componentItemSuggestionController.js';
import { acceptExactCandidates } from '../experience/exactCandidates.js';
import { joinMarkers } from '../experience/lifeHouseJoin.js';
import { readOpenPairs } from '../experience/mergeProposalSuggestionController.js';
import { answerSurePairs } from '../experience/sureNearPairs.js';
import { answerSureReadings } from '../experience/sureReadings.js';
import { afterRun } from './afterRun.js';

const UNESCO_SOURCE_ID = 1;

type PassSource = Pick<ExperienceSourcesRow, 'id' | 'name' | 'is_active' | 'wikidata_reader'>;

/** Registry mapping source IDs to their sync functions */
const syncRegistry: Record<
  number,
  (triggeredBy: number | null, options: SyncRunOptions) => Promise<void>
> = {
  1: syncUnescoSites,
  // The place pass (ADR-0132, #1820): a start of any of them runs them all.
  // Art Museums is its last source, for the one gather of works (#1821).
  2: syncPlacePass,
  3: syncPlacePass,
  6: syncPlacePass,
  4: syncPlacePass,
  5: syncPlacePass,
  7: syncPlacePass,
  8: syncPlacePass,
  9: syncPlacePass,
  13: syncPlacePass,
  // Famous people's markers (ADR-0277): read from the OpenStreetMap layer, so a run of its own.
  14: (triggeredBy, options) => syncLifeMarkers(triggeredBy, options, joinMarkers),
  // Famous people's houses (ADR-0293): the one source that reads articles, so a run of its own too.
  15: (triggeredBy, options) => syncLifeHomes(triggeredBy, options, joinMarkers),
};

/**
 * Refuse a start of a pass one of whose sources it would run wrongly. The pass
 * runs every source of it, so one switched off would run anyway. And the
 * gather reads its places through the first source's Wikidata reader while
 * the rest of each run reads through its own (#1820): a pass whose sources
 * read different copies would mix two dates of Wikidata in one run.
 */
function refuseAPassItCannotRun(
  pass: readonly number[],
  members: PassSource[],
): void {
  if (pass.length < 2) return;
  const off = members.filter((row) => !row.is_active).map((row) => row.name);
  if (off.length) {
    throw badRequest(`${off.join(' and ')} runs in one pass with this source and is not active`);
  }
  if (new Set(members.map((row) => row.wikidata_reader)).size > 1) {
    const readers = members.map((row) => `${row.name}: ${row.wikidata_reader === 'subset' ? 'local subset' : 'live service'}`);
    throw badRequest(
      `The sources of this pass read different copies of Wikidata (${readers.join(', ')}). `
      + 'Switch them to the same one: the pass reads its places through the first and the rest of each run through its own.',
    );
  }
}

/**
 * The copies a pass does not read, so an empty one does not stop it: the Wikivoyage usage outside the
 * place kinds and English Wikipedia's structure in the World Heritage run. Wikidata's is never one:
 * with a source set to the live service too, who a marker's people were and the articles that date a
 * site's parts come from the copy. The crowded cities counted after a run keep what a missing copy
 * last said.
 */
function copiesUnread(pass: readonly number[]): DumpKey[] {
  return [
    ...(pass.some((id) => PLACE_PASS.includes(id)) ? [] : ['wikivoyage-usage' as const]),
    ...(pass.includes(UNESCO_SOURCE_ID) ? ['enwiki-page' as const] : []),
  ];
}

/**
 * Refuse a start over a copy the pass reads that is empty or not whole (ADR-0334). A step reads it as
 * an answer, and the run would turn away what it could not read: the Kelvingrove Art Gallery stands on
 * the readers of Dalí's *Christ of Saint John of the Cross* alone.
 */
async function refuseWithoutItsCopies(pass: readonly number[]): Promise<void> {
  const missing = await copiesMissing(copiesUnread(pass));
  if (missing.length === 0) return;
  throw createError(
    `The run did not start, because it reads data that is missing now: ${missing.join(', ')}. `
    + `${missing.length === 1 ? 'Press Build or Update on its card' : 'Press Build or Update on each card in that order'} under Public Dumps, then start the run again.`,
    409,
  );
}

/** The source a run is asked for, by name, and every source it runs with in one pass (ADR-0132); refuses one that cannot run now. */
export async function sourceToRun(sourceId: number): Promise<{ name: string; pass: readonly number[] }> {
  const pass = passOf(sourceId);
  const members = await pool.query<PassSource>(
    'SELECT id, name, is_active, wikidata_reader FROM experience_sources WHERE id = ANY($1::int[])',
    [[...pass]]
  );
  const source = members.rows.find((row) => row.id === sourceId);
  if (!source) throw notFound('Source not found');
  if (!source.is_active) throw badRequest('Source is not active');
  refuseAPassItCannotRun(pass, members.rows);
  if (!syncRegistry[sourceId]) throw badRequest(`Sync not implemented for source: ${source.name}`);

  await refuseWithoutItsCopies(pass);
  // A source that shares a gather starts its whole pass, so the start is
  // refused while any source of the pass is running. Asked last, with nothing
  // awaited after it: of two starts pressed together, the second finds the first.
  if (passIsRunning(pass)) {
    throw createError(
      pass.length > 1 ? 'Sync already in progress for this source or one it runs with' : 'Sync already in progress for this source',
      409,
    );
  }
  return { name: source.name, pass };
}

/**
 * Run a source, with every source of its pass, and then the steps a current
 * catalogue still needs once the items are written (#1805, `afterRun.ts`): the
 * join of the places claiming one item, the items of the components this run
 * left without one, the near-places pairing, Jev's reading of the open pairs
 * and the catalogue's answer to the ones Jev is sure of — reported as steps of
 * the run on its card. Here rather than inside the run, since each is a
 * curation write the sync layer sits below. A run that failed says so in its
 * log and takes its steps all the same.
 *
 * The run's progress is still the source's entry when the steps begin: nothing
 * else starts in between, and a pass holds every one of its sources' entries
 * until its last run ends (`runSyncPass`).
 *
 * Answers the after-steps that failed, by name (`afterRun`). How each run ended
 * stands on its log row, and one that threw before it had a row has none.
 */
export async function runSource(sourceId: number, triggeredBy: number | null, options: SyncRunOptions): Promise<string[]> {
  await syncRegistry[sourceId](triggeredBy, options).catch((err) => {
    console.error('[Sync Controller] Sync error for source %s:', sourceId, err);
  });
  return afterRun(sourceId, passOf(sourceId), acceptExactCandidates, {
    read: readOpenCandidates, answerRead: answerSureReadings, readPairs: readOpenPairs, answerPairs: answerSurePairs,
  });
}
