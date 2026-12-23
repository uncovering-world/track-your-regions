/**
 * Re-fetching a picture from Wikidata for a row that already exists, on demand
 * from the admin panel — the museums' familiar "fix missing images" action,
 * pulled out of `museumSyncService.ts` so a second kind whose rows also carry
 * a Wikidata QID can run its own repair through the same mechanism rather than
 * sharing the museum's. `makeWikidataPictureRepair` closes over what makes one
 * source's repair different from another's: which source's rows to look at,
 * and the line its log messages carry.
 */

import { pool } from '../../db/index.js';
import { Operation } from '../operationProgress.js';
import { sourcePlacesSql } from '../../db/membership.js';
import { ReaderFacingError, sentenceFor } from '../../api/readerFacingError.js';
import { heldSubset } from '../dumps/wikidata/subsetTables.js';
import { fetchCommonsCredits, type ImageCredit } from './imageCredit.js';
import { writeFoundPicture } from './pictureRepair.js';
import { fetchEntityDetails, isQid } from './museum/queries.js';
import type { SparqlFn } from './wikidataQueries.js';
import { entitiesOf } from './subset/entities.js';
import { wikidataReaderOf } from './subset/reader.js';
import { pictureOf } from './subset/values.js';
import {
  delay,
  WaitBudget,
  SPARQL_DELAY_MS,
  SPARQL_WAIT_BUDGET_MS,
  sayWait,
  WIKIDATA_USER_AGENT,
  wikidataDoor,
} from './wikidataUtils.js';
import { isTerminalSyncStatus, runningSyncs, type SyncProgress } from './types.js';

const ENTITY_BATCH = 50;

/** The repair's steps, as its progress counts them (#1356). */
const STEP = { find: 1, images: 2, credits: 3, write: 4 } as const;

/** Wikimedia image URLs for a set of QIDs, batched. */
async function fetchWikidataImages(
  qids: string[],
  progress: SyncProgress,
  logPrefix: string,
): Promise<Map<string, string>> {
  const images = new Map<string, string>();
  // The same door as every other query this service sends — cancel check,
  // reporter, shared budget. A bare `sparqlQuery` has none of the three and
  // mints a fresh fifteen minutes *per batch*.
  // At `ENTITY_BATCH = 50` that is hours for a few hundred museums, none of it
  // interruptible, while `runningSyncs` shows the card as running with a Cancel
  // button on it. Raising the retry ceiling is what made the arithmetic bite.
  const door = wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), logPrefix);
  // `SparqlFn`'s second parameter is a cache descriptor and the door's is a
  // retry count, so the two signatures cannot be passed for each other. This
  // pass describes no question and caches nothing, which is why the descriptor
  // is dropped rather than forwarded.
  const sparql: SparqlFn = (query) => door(query);
  progress.operation?.step(STEP.images, `Fetching image URLs from Wikidata for ${qids.length} items`, qids.length);
  for (let i = 0; i < qids.length; i += ENTITY_BATCH) {
    if (progress.cancel) throw new Error('Sync cancelled');
    progress.statusMessage =
      `Fetching image URLs from Wikidata (${Math.min(i + ENTITY_BATCH, qids.length)}/${qids.length})...`;
    const details = await fetchEntityDetails(sparql, qids.slice(i, i + ENTITY_BATCH), { recount: false });
    for (const [qid, row] of details) {
      if (row.imageUrl) images.set(qid, row.imageUrl);
    }
    progress.operation?.advance(Math.min(ENTITY_BATCH, qids.length - i));
    if (i + ENTITY_BATCH < qids.length) await delay(SPARQL_DELAY_MS);
  }
  return images;
}

/**
 * The picture each item holds in the local Wikidata subset, folded as a run
 * folds it (`pictureOf`), for a source whose runs read the subset (#3096). A
 * source reads one Wikidata of one date (ADR-0119 decision 2): a picture the
 * live service gained after the copy was built is taken when the next copy is
 * read, since a repair that read it live would hand the next run of the older
 * copy a picture to propose taking away (Shanti Stupa in Pokhara, 2026-12-16).
 * With no copy held, it refuses rather than report every row as one with no
 * picture: the subset's tables are unlogged, and a database crash empties them
 * while the build's record stands.
 */
async function subsetImages(qids: string[], progress: SyncProgress): Promise<Map<string, string>> {
  if (!await heldSubset()) {
    throw new ReaderFacingError(
      'The local Wikidata copy is not built, or a database crash emptied it. Build it under Public Dumps, then fix the pictures',
    );
  }
  progress.operation?.step(STEP.images, `Reading image URLs from the local Wikidata copy for ${qids.length} items`, qids.length);
  progress.statusMessage = 'Reading image URLs from the local Wikidata copy...';
  const images = new Map<string, string>();
  for (const [qid, { entity }] of await entitiesOf(qids)) {
    const url = pictureOf(entity.claims.P18);
    if (url) images.set(qid, url);
  }
  progress.operation?.advance(qids.length);
  return images;
}

/**
 * Write every picture this action found, and report what happened to each row.
 *
 * Three outcomes rather than two, because they have different causes and only
 * one of them is a problem: `fixed` is a picture written, `failed` is a row
 * Wikidata offered none for, and `kept` is a row whose picture a curator owns,
 * or one where a curator declined the very file found.
 * Folding the last into either of the others would blame the source for a
 * person's decision, or claim a write that never happened.
 */
async function writeFixedImages(
  rows: { id: number; external_id: string; name: string }[],
  images: Map<string, string>,
  credits: Map<string, ImageCredit>,
  progress: SyncProgress,
): Promise<{ fixed: number; failed: number; kept: number }> {
  let fixed = 0;
  let failed = 0;
  let kept = 0;
  progress.operation?.step(STEP.write, `Fixing the pictures of ${rows.length} rows`, rows.length);

  for (let i = 0; i < rows.length; i++) {
    if (progress.cancel) throw new Error('Sync cancelled');

    const row = rows[i];
    const imageUrl = images.get(row.external_id);
    progress.currentItem = row.name;
    progress.statusMessage = `Fixing ${i + 1}/${rows.length}: ${row.name}`;
    progress.progress = i + 1;
    progress.operation?.advance();

    if (!imageUrl) {
      failed++;
      continue;
    }
    // A file Wikidata calls an image and is not one counts as none found: the
    // writer refuses it, and this row is asked about again next time.
    const wrote = await writeFoundPicture(row, imageUrl, credits.get(imageUrl));
    if (wrote === 'written') fixed++;
    else if (wrote === 'kept' || wrote === 'declined') kept++;
    else failed++;
  }

  return { fixed, failed, kept };
}

/**
 * Who took the pictures this action is about to put on cards.
 *
 * Asked before the write loop rather than per row: it is one batch of up to
 * fifty files per request either way, and a card must never appear with a
 * photograph and no name — the standing rule is that anything displaying an
 * experience picture shows the credit with it.
 */
async function creditsForFixedImages(
  imageUrls: string[],
  progress: SyncProgress,
): Promise<Map<string, ImageCredit>> {
  progress.statusMessage = 'Asking Commons who took the pictures...';
  progress.operation?.step(STEP.credits, `Asking Commons who took ${imageUrls.length} pictures`);
  const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  return fetchCommonsCredits(imageUrls, {
    userAgent: WIKIDATA_USER_AGENT,
    budget,
    isCancelled: () => progress.cancel,
    // Nothing else writes the status between the SPARQL pass and the write
    // loop, so without this a bad day at Commons is a sentence frozen on the
    // panel for as long as the budget lasts — the hung-looking run this whole
    // change set exists to stop showing.
    onWait: (wait) => { sayWait(progress, 'Commons', wait, budget); },
    pause: () => delay(SPARQL_DELAY_MS),
  });
}

/**
 * Build the repair for one source: fix missing images — re-fetch a Wikidata
 * picture for every row of `sourceId` that has none, or still carries an old
 * local path. `sourceId` picks the rows and doubles as the `runningSyncs`
 * key it refuses a second start under; `logPrefix` names the source in the
 * lines it logs and in the message of the "already running" refusal, the way
 * `syncOrchestrator.ts` names a sync; `noun` names what a row *is* in those
 * same lines, so a museum's repair reads "museums" and a place of worship's
 * reads "places" rather than borrowing the other source's word.
 */
export function makeWikidataPictureRepair(
  sourceId: number, logPrefix: string, noun: { singular: string; plural: string },
): (triggeredBy: number | null) => Promise<void> {
  return async function fixImages(_triggeredBy: number | null): Promise<void> {
    // Check if already running
    const existing = runningSyncs.get(sourceId);
    if (existing && !isTerminalSyncStatus(existing.status)) {
      throw new Error(`${logPrefix} sync already in progress`);
    }

    const progress: SyncProgress = {
      cancel: false,
      kind: 'repair',
      status: 'processing',
      statusMessage: `Fixing missing ${noun.singular} images...`,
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
    const operation = new Operation(`${logPrefix} Fix images:`, Object.keys(STEP).length);
    progress.operation = operation;
    runningSyncs.set(sourceId, progress);

    try {
      operation.step(STEP.find, `Finding ${noun.plural} without a picture`);
      // Find rows missing an image or with an old local path
      const result = await pool.query(`
        SELECT e.id, sm.external_id, e.name, e.metadata
        FROM ${sourcePlacesSql('e', 'sm')}
        WHERE sm.source_id = $1
          AND (e.image_url IS NULL OR e.image_url = '' OR e.image_url LIKE '/images/%')
          AND e.metadata IS NOT NULL
      `, [sourceId]);

      const rows = result.rows;
      progress.total = rows.length;
      progress.statusMessage = `Found ${rows.length} ${noun.plural} without images`;
      operation.advance(rows.length);

      if (rows.length === 0) {
        progress.status = 'complete';
        progress.statusMessage = `All ${noun.plural} already have images`;
        operation.finish(progress.statusMessage);
        return;
      }

      // Re-fetch image URLs from Wikidata for these rows.
      //
      // Filtered to real QIDs: a curator can create a row by hand, and its key
      // is `curator-<id>-<ts>`, which interpolates into the VALUES clause as
      // `wd:curator-5-1754…` and makes Wikidata reject the whole batch — so one
      // hand-made row would cost every other row on the page its image.
      const qids = rows
        .map((m: { external_id: string }) => m.external_id)
        .filter(isQid);
      // From the Wikidata the source's runs read: the local copy, or the live service (#3096).
      const images = await wikidataReaderOf(sourceId) === 'subset'
        ? await subsetImages(qids, progress)
        : await fetchWikidataImages(qids, progress, logPrefix);

      const credits = await creditsForFixedImages([...images.values()], progress);

      const { fixed, failed, kept } = await writeFixedImages(rows, images, credits, progress);

      progress.status = 'complete';
      progress.created = fixed;
      progress.errors = failed;
      const curated = kept > 0 ? `, ${kept} left as the curator set them` : '';
      progress.statusMessage = `Fixed images: ${fixed} updated, ${failed} no image found${curated}`;
      operation.finish(progress.statusMessage);
    } catch (err) {
      progress.status = progress.cancel ? 'cancelled' : 'failed';
      // The card puts "The picture repair failed: " before it.
      progress.statusMessage = progress.cancel
        ? 'Cancelled.'
        : sentenceFor(err, 'the server log has the cause.');
      operation.finish(progress.cancel ? 'cancelled' : 'failed');
      console.error('%s Fix images failed:', logPrefix, err);
      throw err;
    } finally {
      const thisProgress = progress;
      setTimeout(() => {
        if (runningSyncs.get(sourceId) === thisProgress) {
          runningSyncs.delete(sourceId);
        }
      }, 30000);
    }
  };
}
