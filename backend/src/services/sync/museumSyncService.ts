/**
 * Museum Sync Service
 *
 * Collects the works the world knows, then admits the museums that hold them. The selection
 * itself lives in `museum/` — one tested module per rule, composed by `museum/pipeline.ts`;
 * this file is the run around it: read what the last run left, hand the proposal to the
 * orchestrator, and write museums as experiences and their works as treasures.
 *
 * The rule it replaced asked which Wikidata entity owns famous paintings and called the answer
 * a museum, which is how the catalogue came to hold four Louvre departments and no Louvre.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { upsertExperienceRecord, upsertSingleLocation } from './syncUtils.js';
import { orchestrateSync, getSyncStatus, cancelSync } from './syncOrchestrator.js';
import type { FilteredEntity, ProcessItemResult, SyncRunContext, SyncServiceConfig } from './syncContract.js';
import type { PlaceGather } from './places/gather.js';
import { sharedWorksOf } from './places/sharedWorks.js';
import { venueEnd } from './places/gone.js';
import type { SharedWorks } from './museum/worksGather.js';
import type { ChangeSetResult } from './changeSet.js';
import type {
  SyncProgress,
  CollectedMuseum,
  ContentsDelta,
  SyncRunOptions,
} from './types.js';
import { withCache, type CacheDescriptor } from './wikidataCache.js';
import { collectTier1Museums } from './museum/pipeline.js';
import {
  delay,
  WaitBudget,
  SPARQL_DELAY_MS,
  SPARQL_WAIT_BUDGET_MS,
  waitMessage,
  WIKIDATA_USER_AGENT,
  wikidataDoor,
  type SparqlBinding,
} from './wikidataUtils.js';
import { upsertVenueTreasures } from './museum/treasureWriter.js';
import { POOL_MIN_SITELINKS } from './museum/queries.js';
import { fetchWikipediaEditions, MUSEUM_ROOT, type SparqlFn } from './wikidataQueries.js';
import { measureWorksCoverage, worksCoverageSkipReason } from './museum/worksCoverage.js';
import {
  fetchCommonsCredits,
  readStoredCredits,
  readStoredTreasureCredits,
  creditToWrite,
  type ImageCredit,
  type StoredCredit,
} from './imageCredit.js';
import { makeWikidataPictureRepair } from './wikidataPictureRepair.js';
import { readHandOvers } from './handOvers.js';
import { articleHoldingsReader } from './museum/articleHoldings.js';
import { readershipDoorFor } from './readershipDoor.js';
import { ART_MUSEUM_DOOR, ICONIC_SITELINKS } from './museum/tier1.js';
import { readsSubset } from './subset/reader.js';
import { unreadOnSubset, wikidataRunDoor } from './subset/runDoor.js';
// Museums use remote Wikimedia URLs, no local image storage

const MUSEUM_SOURCE_ID = 2;

const LOG_PREFIX = '[Museum Sync]';

/**
 * The same door, but it tells the screen when it is waiting for Wikidata.
 *
 * The collection phase has no denominator — nothing knows how many museums there
 * are until the pool comes back — so the bar sits at zero for all of it, and a
 * run waiting out a bad quarter-hour is indistinguishable from a run that has
 * hung. Run 61 was exactly that: over a minute of backoff, visible only in a
 * container log, and then a failure.
 *
 * The sentence is written for the person watching rather than for the log: what
 * the service said, which attempt this is, how long until the next one, and how
 * much of the budget is gone — so "it is stuck" becomes "it is waiting, and it
 * will stop waiting at some point I can predict".
 */
function pacedSparql(progress: SyncProgress): (query: string) => Promise<SparqlBinding[]> {
  // One budget for the whole run, spent by whichever queries need it. Per query
  // it would be arithmetic nobody meant: a collection sends a few hundred, and a
  // quarter of an hour of patience each is hours of a run nobody is watching.
  return wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), LOG_PREFIX);
}

/**
 * The same door again, with the answers kept.
 *
 * Two reasons, and the second is the one that matters today. Their front end
 * caches nothing we send, because we POST — so a class closure that has not
 * moved in months is recomputed by their cluster on every run. And a collection
 * that fails in its third phase currently starts the next attempt at the first:
 * run 61 threw away 1166 artwork classes it had already paid for.
 *
 * `refreshCache` turns it off for one run, which is the point of the button: a
 * cache nobody can bypass is a fork of reality. A hit says so on screen, because
 * an admin who cannot tell a cached phase from a fetched one will eventually
 * debug an answer from last week.
 */
function collectingSparql(
  progress: SyncProgress, refreshCache: boolean,
): (query: string, descriptor?: CacheDescriptor) => Promise<SparqlBinding[]> {
  return withCache(pacedSparql(progress), {
    sourceId: MUSEUM_SOURCE_ID,
    enabled: !refreshCache,
    onHit: (descriptor, rows) => {
      progress.statusMessage = `${descriptor.label}: ${rows} rows, from cache`;
    },
  });
}

// =============================================================================
// Fetch
// =============================================================================

/**
 * The works this source placed at a museum the run admits, no longer placed,
 * whose Wikipedia editions are now below the pools' floor (#1536). An edition
 * count of 0 is no reading at all and is left to the floor.
 */
async function belowFameFloor(
  sparql: SparqlFn,
  stored: Record<string, string[]>,
  placed: ReadonlyMap<string, unknown>,
  admitted: ReadonlySet<string>,
  /** Paced and cancellable like every other question of the run. */
  before: () => Promise<void>,
): Promise<Set<string>> {
  const unplaced = Object.entries(stored)
    .filter(([work, venues]) => !placed.has(work) && venues.some((venue) => admitted.has(venue)))
    .map(([work]) => work);
  if (!unplaced.length) return new Set();
  const editions = await fetchWikipediaEditions(sparql, unplaced, before);
  return new Set(unplaced.filter((work) => {
    const count = editions.get(work) ?? 0;
    return count > 0 && count < POOL_MIN_SITELINKS;
  }));
}

/**
 * Where the last run left each work.
 *
 * Read from what is actually stored rather than from a record of the previous proposal, because
 * that is what the placement diff has to be measured against: a work the database holds under a
 * museum this run no longer names is the thing worth printing — and, since ADR-0044, the thing
 * the coverage floor is measured against and the withdrawal arm then marks.
 *
 * Offered links this source placed (#1536): a work another kind placed at the same venue is not
 * this run's to place again, so the floor would count it unseen on every run. Offered only: a
 * link an earlier run already marked is not a placement the catalogue
 * shows, so it is neither something this run can withdraw again nor something its floor should
 * count as still held: measured with the marked rows in, a museum whose works really left would
 * drag the ratio down on every later run, for works nobody sees. The literal rather than the
 * controllers' `offeredLinkSql`, because no service imports a controller module; it has to track
 * that definition.
 *
 * Exported for its test — which rows it reads is the whole of what the floor and the diff see —
 * and, since #753, for the worship run, which hangs treasures off venues by the same rule and
 * takes the source as an argument. Asking the question twice in two files is how the floor and
 * the diff come to disagree about what the last run left.
 */
export async function readPreviousPlacements(sourceId: number): Promise<Record<string, string[]>> {
  const result = await pool.query(
    `SELECT t.external_id AS work, sm.external_id AS venue
       FROM experience_treasures et
       JOIN treasures t ON t.id = et.treasure_id
       JOIN ${MEMBERSHIPS} sm ON sm.experience_id = et.experience_id
      WHERE sm.source_id = $1
        AND et.missing_since IS NULL
        -- The source's own placement (#1536): a work another kind placed at the
        -- same venue is that kind's to see again, not this run's. A link no
        -- membership places is the run's as well, the scope the withdrawal arm
        -- marks in (linkWithdrawal.ts).
        AND (EXISTS (SELECT 1 FROM experience_treasure_placements p
                      WHERE p.link_id = et.id AND p.membership_id = sm.id)
             OR NOT EXISTS (SELECT 1 FROM experience_treasure_placements p WHERE p.link_id = et.id))`,
    [sourceId],
  );
  const placements: Record<string, string[]> = {};
  for (const row of result.rows as { work: string; venue: string }[]) {
    const held = placements[row.work] ?? [];
    held.push(row.venue);
    placements[row.work] = held;
  }
  return placements;
}

/**
 * Credits for every photograph this run shows, keyed by image URL: the venues'
 * and the works' alike, filled by one call in `fetchMuseumItems`.
 *
 * Both in one map deliberately — it is what stops a work and the museum holding
 * it crediting the same file differently — which is why `processMuseum` hands
 * this same map to `upsertVenueTreasures` for the works it writes.
 *
 * Module state for the same reason the UNESCO run keeps its Wikipedia links that
 * way: the orchestrator hands `processItem` one museum at a time, and asking
 * Commons per museum would be one request each where a handful covers them all.
 */
let imageCredits = new Map<string, ImageCredit>();

/** What each museum's row already says about who took its picture, by external id. */
let storedCredits = new Map<string, StoredCredit>();

/**
 * The same for the works on its walls, by the work's own id.
 *
 * Separate from the museums' map and not merged into it: both are keyed by a
 * Wikidata QID, and a venue and a work are different rows in different tables
 * that can hold different pictures. One map would let a museum's stored credit
 * answer for a painting of the same id, which cannot happen today only because
 * nothing is both.
 */
let storedTreasureCredits = new Map<string, StoredCredit>();

/**
 * Where this run places each work, by the work's id: the admitted museums
 * holding it in the proposal. Built once in `fetchMuseumItems` and read per
 * museum in `processMuseum`, for the hold on a moved work's old link (ADR-0044
 * decision 5): the museum it moved to may be written after the one it left, so
 * the writer cannot learn from the table alone that a new place is coming.
 *
 * Module state for the reason the credits are: the orchestrator hands
 * `processItem` one museum at a time, and this is a fact about the whole run.
 */
let placedThisRun = new Map<string, Set<string>>();

/**
 * The works this run places at another admitted museum and not at this one.
 * What the writer holds a visible link for while the new place is unread.
 */
function placedElsewhereFor(museumQid: string): string[] {
  const elsewhere: string[] = [];
  for (const [work, venues] of placedThisRun) {
    if (!venues.has(museumQid) && venues.size > 0) elsewhere.push(work);
  }
  return elsewhere;
}

/** This run's credit, or the one already stored. The rule lives in `imageCredit.ts`. */
function creditPatch(externalId: string, imageUrl: string | null): { imageCredit?: ImageCredit | null } {
  return creditToWrite(
    imageUrl ? imageCredits.get(imageUrl) : undefined,
    storedCredits.get(externalId),
    imageUrl,
  );
}


async function fetchMuseumItems(
  progress: SyncProgress,
  refreshCache: boolean,
  works?: SharedWorks,
): Promise<{
  items: CollectedMuseum[];
  fetchedCount: number;
  filtered: FilteredEntity[];
  refusedContents: FilteredEntity[];
  withdrawalSkippedReason: string | null;
  unread?: Array<{ externalId: string; name: string }>;
}> {
  const previousPlacements = await readPreviousPlacements(MUSEUM_SOURCE_ID);
  imageCredits = new Map();
  storedCredits = await readStoredCredits(MUSEUM_SOURCE_ID);
  storedTreasureCredits = await readStoredTreasureCredits();

  // The reporting door for the long half: everything in `collectTier1Museums`
  // runs before the first museum is written, which is where a wait is
  // invisible — and where an answer is worth keeping, since a collection that
  // fails late otherwise starts the next attempt at its first phase. Or the
  // local subset, where the admin switched the source to it (#1460).
  const sparql = await wikidataRunDoor(MUSEUM_SOURCE_ID, progress, () => collectingSparql(progress, refreshCache));
  const { items, fetched, filtered, refusedContents } = await collectTier1Museums({
    sparql,
    // In the place pass, its works are a share of the pass's one gather of
    // works (#1821); what the venue-side read asks after them goes through this
    // source's own door.
    works,
    previousPlacements,
    // What other kinds refused as held at a museum (ADR-0102).
    handOvers: await readHandOvers(MUSEUM_SOURCE_ID),
    // What English Wikipedia files in each admitted museum's collection (ADR-0166).
    articleHoldings: await articleHoldingsReader(LOG_PREFIX),
    // A work below the line the world reads (ADR-0056), while the gate is on.
    openDoor: await readershipDoorFor(MUSEUM_SOURCE_ID, ICONIC_SITELINKS, LOG_PREFIX, ART_MUSEUM_DOOR),
    onPhase: (message) => { progress.statusMessage = message; },
    checkCancel: () => {
      if (progress.cancel) throw new Error('Sync cancelled');
    },
    // The pause spares the query service; the subset is our own database.
    pause: readsSubset(sparql) ? undefined : () => delay(SPARQL_DELAY_MS),
  });

  // Whether the run saw enough of what the catalogue holds to be believed
  // about what left it (ADR-0044) — measured here, before a single museum is
  // written, over the same placements the diff above was measured against, and
  // handed to the orchestrator: it decides the run's status and reaches every
  // museum's writer through the run context, which is what keeps the order —
  // floor first, withdrawal second — out of this file's hands.
  const coverage = {
    stored: previousPlacements,
    admitted: items.map((m) => ({ qid: m.qid, works: m.artworks.map((a) => a.externalId) })),
  };
  placedThisRun = new Map();
  for (const museum of coverage.admitted) {
    for (const work of museum.works) {
      const venues = placedThisRun.get(work) ?? new Set<string>();
      venues.add(museum.qid);
      placedThisRun.set(work, venues);
    }
  }
  // A work the run no longer places because it is now below the fame floor
  // every path into an art museum uses is the run's own decision, not a work
  // it failed to see (#1536): it leaves the floor's base and is withdrawn.
  // Counted with the reader the pools count with; an item it finds in no
  // Wikipedia at all is not counted (a deleted item, or one the subset does
  // not hold), so the floor still guards it.
  const decided = await belowFameFloor(sparql, previousPlacements, placedThisRun, new Set(coverage.admitted.map((m) => m.qid)), async () => {
    if (progress.cancel) throw new Error('Sync cancelled');
    if (!readsSubset(sparql)) await delay(SPARQL_DELAY_MS);
  });
  const measured = measureWorksCoverage({ ...coverage, decided });
  console.log(
    `${LOG_PREFIX} Works coverage: ${measured.seen} of ${measured.stored} works offered at the `
    + `${measured.museums} admitted museums placed again; ${decided.size} below the fame floor left the floor's base`,
  );
  const withdrawalSkippedReason = worksCoverageSkipReason({ ...coverage, decided }, 'museums');

  // Whose photographs these are. Asked after the collection rather than during
  // it: only the admitted venues are worth crediting, which is a handful of
  // requests instead of one per candidate the pool ever named.
  //
  // The works are asked about in the same breath, and the reason is the map
  // rather than the arithmetic: one map means a work and the museum holding it
  // cannot end up crediting the same file differently. Batching the two sets
  // together saves at most one request — sharing a batch cannot reduce the
  // number of titles, only the number of half-empty batches — so the saving is
  // not why it is done.
  //
  // Most of the works are photographs of paintings and come back "Public
  // domain", where Commons names the painter rather than a photographer. A
  // minority are CC BY or CC BY-SA, which of a screen showing a picture ask the
  // photographer's name, and the run cannot know which is which without asking.
  progress.statusMessage = 'Asking Commons who took the pictures...';
  const creditBudget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  imageCredits = await fetchCommonsCredits([
    ...items.map((m) => m.details?.imageUrl),
    ...items.flatMap((m) => m.artworks.map((a) => a.imageUrl)),
  ], {
    userAgent: WIKIDATA_USER_AGENT,
    // Its own patience: the collection's is spent by the time this runs.
    budget: creditBudget,
    isCancelled: () => progress.cancel,
    onWait: (wait) => {
      progress.statusMessage = waitMessage('Commons', wait, creditBudget);
    },
    pause: () => delay(SPARQL_DELAY_MS),
  });

  // What the subset cannot read is left as it is, not read as gone.
  const unread = readsSubset(sparql) ? await unreadOnSubset(MUSEUM_SOURCE_ID) : undefined;
  return { items, fetchedCount: fetched, filtered, refusedContents, withdrawalSkippedReason, unread };
}

// =============================================================================
// Write
// =============================================================================

/**
 * Upsert a museum as an experience.
 *
 * No type: an art museum is a kind, not a type within "Museums" (ADR-0045 decision 1), and a
 * literal `art` on every row says nothing the kind does not (#814). `country` is
 * deliberately absent from the metadata — `country_names` already carries it, and when both
 * existed they disagreed.
 */
async function upsertMuseumExperience(
  museum: CollectedMuseum,
  context: SyncRunContext,
): Promise<{ experienceId: number; changeSet: ChangeSetResult; nameSnapshot: string;
             returnedFromMissing: boolean; locations?: ContentsDelta }> {
  const details = museum.details!;

  // A fame measure over the works this pass placed, recorded on the venue and
  // read back by nothing: which museums are admitted and in what order is
  // decided inside the run, off live Wikidata (`museum/pipeline.ts`).
  const totalSitelinks = museum.artworks.reduce((sum, a) => sum + a.sitelinksCount, 0);

  const metadata = {
    wikidataQid: museum.qid,
    website: details.website,
    wikipediaUrl: details.articleUrl || null,
    // Bookkeeping this run keeps about its own pass, so it goes past the gate
    // and past a claim, and no card is ever raised about it
    // (`SYNC_OWNED_METADATA_KEYS`, #571).
    artworkCount: museum.artworks.length,
    totalArtworkSitelinks: totalSitelinks,
    // The picture is served from Commons and taken by somebody, usually under a
    // licence that asks for them to be named. What goes here is what
    // this run fetched, or the row's own credit where the picture has not
    // changed — never the one from a different photograph. See `creditToWrite`.
    ...creditPatch(museum.qid, details.imageUrl),
    // The question a museum the readership door alone admitted puts to a
    // curator (ADR-0056), null where it asks none. The kind's own, kept on its
    // membership beside the counts above (`kindFacts.ts`).
    admissionNote: museum.readershipNote ?? null,
  };

  // Store remote Wikimedia URL directly (thumbnailing handled by frontend)
  const imageUrl = details.imageUrl || null;

  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, location } = await upsertExperienceRecord({
    sourceId: MUSEUM_SOURCE_ID,
    externalId: museum.qid,
    name: details.museumLabel,
    nameLocal: { en: details.museumLabel },
    subtitle: details.description,
    description: null,
    // No type: an art museum is a kind, not a type within "Museums" (ADR-0045
    // decision 1), and a literal `art` on every row says nothing the kind does
    // not (#814).
    type: null,
    tags: ['museum'],
    lon: details.lon!,
    lat: details.lat!,
    countryCodes: [],
    countryNames: details.countryLabel ? [details.countryLabel] : [],
    imageUrl,
    itemPictures: details.itemPictures,
    metadata,
    // The reason this membership exists, nameable: the most famous iconic work
    // the museum holds. On the membership rather than in metadata since #822 —
    // it is what the kind says about the place, not the place.
    admittedFor: museum.admittedFor ?? null,
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes });

  // Undefined on a preview, which writes no point and so has none to report — as
  // against an empty delta, which says the question was asked (ADR-0026).
  let locations: ContentsDelta | undefined;

  if (!context.dryRun) {
    // The must-see flag is not written here. Every museum admitted here holds a work above the
    // iconic threshold, so the flag is a property of belonging to this source rather than a
    // field the source proposes — and it is written where belonging is settled, after the run's
    // restore step (`markIconic`, admission.ts), so a cancelled run never badges a row it did
    // not re-admit (#760).
    // At the coordinate the record reports, chosen among the item's for this place (ADR-0204).
    const written = await upsertSingleLocation(
      experienceId, museum.qid, location?.lon ?? details.lon!, location?.lat ?? details.lat!,
      { syncLogId: context.syncLogId, sourceId: MUSEUM_SOURCE_ID },
    );
    // Registered here rather than returned: `upsertVenueTreasures` runs after
    // this and can throw, and a returned field would be lost with it while the
    // point had already moved on disk.
    if (written.needsAssignment.length > 0 || written.unoffered > 0) {
      context.onLocationsChanged(experienceId);
    }
    locations = written.delta;
  }

  return { experienceId, changeSet, nameSnapshot, returnedFromMissing, locations };
}

/**
 * Process a single museum: upsert experience + treasures
 */
async function processMuseum(
  museum: CollectedMuseum,
  _progress: SyncProgress,
  context: SyncRunContext,
): Promise<ProcessItemResult> {
  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, locations } =
    await upsertMuseumExperience(museum, context);

  // Treasures hang off a row a preview never wrote. The floor's verdict goes
  // with the run's id: the writer marks a link only where the collector, up in
  // `fetchMuseumItems`, saw enough of the works to vouch for what left.
  let treasures: ContentsDelta | undefined;
  if (!context.dryRun) {
    treasures = await upsertVenueTreasures(
      experienceId,
      museum.artworks,
      { fetched: imageCredits, stored: storedTreasureCredits },
      {
        syncLogId: context.syncLogId,
        withdrawalSkippedReason: context.withdrawalSkippedReason,
        sourceId: MUSEUM_SOURCE_ID,
      },
      placedElsewhereFor(museum.qid),
    );
  }

  return {
    outcome: changeSet.changeType,
    // 0 is previewUpsert's stand-in for a row that does not exist yet and would
    // violate the FK; a real id is worth keeping even in a preview.
    experienceId: experienceId || null,
    nameSnapshot,
    changeSet,
    returnedFromMissing,
    // Both kinds a museum holds, from the two writers that touched them. The
    // recorder drops whichever did nothing, so a venue that only gained a
    // painting carries no points key at all.
    contents: { locations, treasures },
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Art Museums as a run's source: in the place pass (#1821), with its works a
 * share of the pass's one gather of works; alone, with a gather of its own.
 */
export function museumSource(
  gather: ((progress: SyncProgress) => Promise<PlaceGather>) | null,
  options: SyncRunOptions,
): SyncServiceConfig<CollectedMuseum> {
  return {
    sourceId: MUSEUM_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // The list length is a property of the data — the museums holding an iconic work — but it
    // is still a fame ranking: a museum absent from a run lost the work that admitted it, which
    // says nothing about whether it still exists.
    sourceCompleteness: 'ranked',
    // It does, however, say that the museum is not one of ours. Every run
    // recomputes the whole membership from the whole pool rather than fetching a
    // published list, so absence from the admitted set is this source's own
    // decision and belongs on the admission axis (ADR-0024) — which is a
    // different question from whether the place still exists, and is why both
    // lines stand together.
    recomputesMembership: true,
    // And belonging is the badge: a museum is admitted for holding a work above
    // the fame line, so every row this run admits carries is_iconic for that
    // (ADR-0023) — written once admission is settled, not per museum (#760).
    badgesAdmitted: true,
    // The one place the run's options reach the collection: everything else the
    // orchestrator threads for us, but the cache is a property of *this* run
    // rather than of the source.
    fetchItems: (progress) => fetchMuseumItems(
      progress, options.refreshCache === true, gather ? sharedWorksOf(gather, progress) : undefined,
    ),
    processItem: processMuseum,
    // Each venue's lifetime, from its own item: the building read as a building,
    // and a museum's own closing as its Art Museums membership's (#1719, #2649).
    lifetimeReading: { end: venueEnd, membership: { house: MUSEUM_ROOT } },
    lifetimeItem: (m) => m.qid,
    getItemName: (m) => m.details?.museumLabel || m.label,
    getItemId: (m) => m.qid,
  };
}

/**
 * Art Museums alone, gathering its own works: what a spec runs. The admin
 * panel starts the place pass, of which Art Museums is a source (`PLACE_PASS`).
 */
export function syncMuseums(
  triggeredBy: number | null,
  options: SyncRunOptions = {},
): Promise<void> {
  return orchestrateSync<CollectedMuseum>(museumSource(null, options), triggeredBy, options);
}

/**
 * Get current museum sync status
 */
export function getMuseumSyncStatus() {
  return getSyncStatus(MUSEUM_SOURCE_ID);
}

/**
 * Cancel running museum sync
 */
export function cancelMuseumSync() {
  return cancelSync(MUSEUM_SOURCE_ID);
}

/**
 * The museum instance of the Wikidata picture repair (`wikidataPictureRepair.ts`):
 * same mechanism as `syncMuseums` reaching for a picture, run by hand from the
 * admin panel against rows already stored rather than during a sync pass.
 */
export const fixMuseumImages = makeWikidataPictureRepair(MUSEUM_SOURCE_ID, LOG_PREFIX, {
  singular: 'museum',
  plural: 'museums',
});
