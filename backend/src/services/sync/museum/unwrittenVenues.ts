/**
 * The works at the venues a works run holds a record of and does not write
 * (#3236): what every kind that hangs works off a venue needs to put each work
 * where it is now, whether the run writes the venue or not. The kind's pipeline
 * says what it places at each such venue (`unwrittenVenuesOf`); the run decides
 * before its first write whether it may withdraw there (`unwrittenRunOf`) and
 * writes the works once every item is (`writeUnwrittenVenues`), through the
 * writer a written venue's works go through (`writeWorks`).
 */

import { inTransaction, pool } from '../../../db/index.js';
import { lockExperience } from '../../../db/experienceWriter.js';
import { MEMBERSHIPS, kindRecordSql } from '../../../db/membership.js';
import { hereBy } from '../../../db/linkPeriodsWriter.js';
import { clearPartsProposal } from '../heldProposalPointer.js';
import type { LinePair } from '../sourceLine.js';
import type { AfterItemsOutcome, SyncRunContext } from '../syncContract.js';
import { contentsHeld, type ContentsDelta, type ProcessedContent } from '../types.js';
import { fetchWikipediaEditions, type SparqlFn } from '../wikidataQueries.js';
import { POOL_MIN_SITELINKS } from './queries.js';
import { upsertVenueTreasures, type TreasureCredits } from './treasureWriter.js';
import { unwrittenFloorReason } from './worksCoverage.js';

/** A venue with the works the run places there. */
export interface VenueWorks {
  qid: string;
  /** What hangs there today with when it came, then what left on a stated day, as an item's contents. */
  artworks: ProcessedContent[];
}

/**
 * A venue this source holds a record of that the run does not write (#3236),
 * with the works the run places there: the Scrovegni Chapel below the tier's
 * line, holding Giotto's *Lamentation*, or an admitted museum with no
 * coordinate. Its works are written as a written museum's are; the venue's own
 * record is not.
 */
export type UnwrittenVenue = VenueWorks;

/** A place this source holds a record of, by the record's item. */
export interface RecordedVenue {
  experienceId: number;
  name: string;
  /** Whether the record points at a run's held proposal (`clearPartsProposal`). */
  pointed: boolean;
}

/**
 * Every place this source holds a record of, whatever its admission (#3236):
 * where the run writes the works it places, since a placement is this
 * record's. A venue with no record of this source holds none of its works.
 */
export async function readRecordedVenues(sourceId: number): Promise<Map<string, RecordedVenue>> {
  const { rows } = await pool.query<{ external_id: string; experience_id: number; name: string; pointed: boolean }>(
    `SELECT m.external_id, m.experience_id, e.name, m.pending_change_sync_log_id IS NOT NULL AS pointed
       FROM ${MEMBERSHIPS} m JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND ${kindRecordSql('m')}`,
    [sourceId],
  );
  return new Map(rows.map((row) => [
    row.external_id, { experienceId: row.experience_id, name: row.name, pointed: row.pointed },
  ]));
}

/**
 * Where the run places each work today whatever admits the venue (#3236): its
 * placements once the folds have settled, less an entity the kind keeps out by
 * name (`keptOut`), a list of the kind's own: Art Museums keeps the British
 * Museum out, and Archaeology shows it.
 */
export function placedWhateverAdmits(
  works: Iterable<string>, afterFolds: Record<string, string[]>, keptOut: Readonly<Record<string, string>>,
): Record<string, string[]> {
  const placedAt: Record<string, string[]> = {};
  for (const qid of works) placedAt[qid] = (afterFolds[qid] ?? []).filter((venue) => !keptOut[venue]);
  return placedAt;
}

/** The works the run places at any venue today, written or not: what the floor at unwritten venues counts. */
export const placedAnywhere = (placedAt: Record<string, string[]>): string[] =>
  Object.keys(placedAt).filter((qid) => placedAt[qid].length > 0);

/**
 * Every venue of `recorded` the run does not write, each with the works it
 * places there, possibly none. An entity kept out by name is left alone: the
 * run places nothing there, and a venue it places nothing at would have every
 * link withdrawn.
 */
export function unwrittenVenuesOf(
  recorded: ReadonlySet<string>, written: ReadonlySet<string>, artworksAt: (venue: string) => ProcessedContent[],
  keptOut: Readonly<Record<string, string>>,
): UnwrittenVenue[] {
  return [...recorded].filter((venue) => !written.has(venue) && !keptOut[venue])
    .map((venue) => ({ qid: venue, artworks: artworksAt(venue) }));
}

/**
 * The works this source placed at a museum `at` names, no longer placed,
 * whose Wikipedia editions are now below the pools' floor (#1536). An edition
 * count of 0 is no reading at all and is left to the floor.
 */
export async function belowFameFloor(
  sparql: SparqlFn,
  stored: Record<string, string[]>,
  placed: { has: (work: string) => boolean },
  at: (venue: string) => boolean,
  /** Paced and cancellable like every other question of the run. */
  before: () => Promise<void>,
): Promise<Set<string>> {
  const unplaced = Object.entries(stored)
    .filter(([work, venues]) => !placed.has(work) && venues.some(at))
    .map(([work]) => work);
  if (!unplaced.length) return new Set();
  const editions = await fetchWikipediaEditions(sparql, unplaced, before);
  return new Set(unplaced.filter((work) => {
    const count = editions.get(work) ?? 0;
    return count > 0 && count < POOL_MIN_SITELINKS;
  }));
}

/** What hangs at a venue today, by the works' ids: a work it lists as no longer here is placed elsewhere or nowhere. */
export const hangingAt = (venue: VenueWorks): { qid: string; works: string[] } => ({
  qid: venue.qid, works: venue.artworks.filter((a) => hereBy(a.linkPeriods)).map((a) => a.externalId),
});

/** Where the run places each work, by the work's id, over every venue it writes works at. */
export function placedByWork(venues: ReadonlyArray<{ qid: string; works: readonly string[] }>): Map<string, Set<string>> {
  const placed = new Map<string, Set<string>>();
  for (const venue of venues) {
    for (const work of venue.works) {
      const at = placed.get(work) ?? new Set<string>();
      at.add(venue.qid);
      placed.set(work, at);
    }
  }
  return placed;
}

/**
 * The venues this source holds a record of that the run does not write
 * (#3236), each with the works the run places there, and why it may not
 * withdraw there, or null (`unwrittenFloorReason`). A record the run could not
 * read is not among them. Their works are written once every item is.
 */
export interface UnwrittenRun {
  venues: Array<UnwrittenVenue & RecordedVenue>;
  skippedReason: string | null;
}

/** The unwritten venues with their records, less the ones the run could not read, which stay as they are. */
export function readableVenues(
  unwritten: readonly UnwrittenVenue[], recorded: ReadonlyMap<string, RecordedVenue>, unread: ReadonlyArray<{ externalId: string }> = [],
): UnwrittenRun['venues'] {
  const unreadQids = new Set(unread.map((u) => u.externalId));
  return unwritten.filter((venue) => !unreadQids.has(venue.qid))
    .map((venue) => ({ ...venue, ...recorded.get(venue.qid)! }));
}

/**
 * The floor over the venues the run does not write (#3236), over the works
 * this source's links hold there today (`stored`, as `readPreviousPlacements`
 * reads it), less those the run's own rule no longer takes (`decided`, asked
 * of the same venues).
 */
export async function unwrittenRunOf(input: {
  venues: UnwrittenRun['venues'];
  stored: Record<string, string[]>;
  placedToday: readonly string[];
  decided: (placed: ReadonlySet<string>, at: (venue: string) => boolean) => Promise<ReadonlySet<string>>;
}): Promise<UnwrittenRun> {
  const { venues, stored, decided } = input;
  const qids = new Set(venues.map((venue) => venue.qid));
  const at = (venue: string) => qids.has(venue);
  const today = new Set(input.placedToday);
  const heldThere = new Set(Object.keys(stored).filter((work) => stored[work].some(at)));
  return { venues, skippedReason: unwrittenFloorReason(heldThere, today, await decided(today, at)) };
}

/** What a run tells the works writer, the same at every venue. */
export interface WorksRun {
  sourceId: number;
  logPrefix: string;
  credits: TreasureCredits;
  /** The line the run badges a work at, where it is not the art museums' own (`TreasureWriteRun.iconicLine`). */
  iconicLine?: LinePair;
  /**
   * Where this run places each work, by the work's id: the venues it writes
   * the work at in the proposal, the items and the venues it does not write
   * (#3236). For the hold on a moved work's old link (ADR-0044 decision 5): the
   * museum it moved to may be written after the one it left, so the writer
   * cannot learn from the table alone that a new place is coming.
   */
  placedThisRun: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * The works this run places at another venue and not at this one.
 * What the writer holds a visible link for while the new place is unread.
 */
function placedElsewhereFor(placedThisRun: WorksRun['placedThisRun'], venueQid: string): string[] {
  const elsewhere: string[] = [];
  for (const [work, venues] of placedThisRun) {
    if (!venues.has(venueQid) && venues.size > 0) elsewhere.push(work);
  }
  return elsewhere;
}

/**
 * The works the run places at a venue, written there with the writer every
 * venue's works go through, whether the run writes the venue or not (#3236).
 * The floor's verdict goes with the run's id: the writer marks a link only
 * where the collector saw enough of the works to vouch for what left.
 */
export function writeWorks(
  run: WorksRun,
  experienceId: number,
  venue: VenueWorks,
  context: SyncRunContext,
  withdrawalSkippedReason: string | null,
): Promise<ContentsDelta> {
  return upsertVenueTreasures(
    experienceId,
    venue.artworks,
    run.credits,
    {
      syncLogId: context.syncLogId, withdrawalSkippedReason, sourceId: run.sourceId, readAt: context.readAt,
      ...(run.iconicLine ? { iconicLine: run.iconicLine } : {}),
    },
    placedElsewhereFor(run.placedThisRun, venue.qid),
  );
}

/**
 * The works at each venue this source holds a record of and the run does not
 * write (#3236), once every item is written: added, given back, rewritten and
 * withdrawn as at a written museum, the venue's own record, name, picture and
 * admission left as they stand. *The Night Watch*'s link at the Amsterdam
 * Museum loses the run's placement once the run places it at the Rijksmuseum
 * alone; Giotto's *Lamentation* stays at the Scrovegni Chapel, below the tier's
 * line. Withdrawal waits on both floors, the run's and the one over these
 * venues, whose skip the fetch reports (`scopedWithdrawalSkippedReason`). A
 * venue whose write fails is answered as failed, and the next one is written.
 */
export async function writeUnwrittenVenues(
  run: WorksRun, { venues, skippedReason }: UnwrittenRun, context: SyncRunContext,
): Promise<AfterItemsOutcome[]> {
  if (context.dryRun) return [];
  const answered: AfterItemsOutcome[] = [];
  for (const venue of venues) {
    const at = { experienceId: venue.experienceId, externalId: venue.qid, nameSnapshot: venue.name };
    try {
      const treasures = await writeWorks(run, venue.experienceId, venue, context, context.withdrawalSkippedReason ?? skippedReason);
      // No object upsert clears a proposal of the venue's works this run no longer holds.
      if (venue.pointed && !contentsHeld({ treasures })) await withdrawPartsProposal(venue.experienceId, run.sourceId);
      answered.push({ ...at, contents: { treasures } });
    } catch (error) {
      console.error('%s The works at %s (%s) could not be written:', run.logPrefix, venue.name, venue.qid, error);
      answered.push({ ...at, error: error instanceof Error ? error.message : String(error) });
    }
  }
  console.log('%s Works written at %d venues the run does not write%s', run.logPrefix, venues.length,
    skippedReason ? `; withdrawals there skipped: ${skippedReason}` : '');
  return answered;
}

/** `clearPartsProposal` under the venue's lock, taken in a statement of its own (`db/locks.ts`). */
async function withdrawPartsProposal(experienceId: number, sourceId: number): Promise<void> {
  await inTransaction(async (client) => {
    if (await lockExperience(client, experienceId)) await clearPartsProposal(client, experienceId, sourceId);
  });
}
