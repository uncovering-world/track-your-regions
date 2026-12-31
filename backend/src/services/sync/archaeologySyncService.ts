/**
 * Archaeology Sync Service.
 *
 * The run around the collector. What an archaeology museum is, what a find is,
 * which classes and which Wikipedia categories count, and whether a museum
 * arrives admitted or held all live in `archaeology/` — one tested module per
 * rule, composed by `archaeology/pipeline.ts`. This file does what the museum
 * and worship services do for their own kinds: read what the last run left and
 * what the source row states, open the doors this run asks its questions
 * through, and hand the proposal to the orchestrator. **Writing a row is
 * `archaeology/writer.ts`** — one item at a time, once all of the above has
 * been decided — and what this file learned about the pass reaches it once,
 * before the first write (`rememberRun`).
 *
 * One door, two lines. A museum is here for what it is — Wikidata's class or
 * English Wikipedia's category — and never for a find it holds (ADR-0058
 * decision 2), but a find above the finds' own line carries a museum that
 * already passed that door and stands below the museums' line, which is how the
 * Archaeological Museum of Delphi enters at 15 sitelinks for the Charioteer.
 * Both lines are the source's own fame line (ADR-0045 decision 5), which is why
 * the run recomputes the whole membership every pass — but only one of them is
 * the must-see badge. A museum is badged for holding a find above the finds'
 * line, whichever line let it in: the British Museum enters on its own 109
 * articles and is badged for the Rosetta Stone, while the Bardo, whose whole
 * claim is what it is, stands in the kind without a badge.
 *
 * **The kind's other half is the site a traveller stands on** (ADR-0058
 * decision 1), and it is another door in the same run: `archaeology/sites.ts`
 * collects it, OpenStreetMap judges it where Wikidata's classes cannot
 * (ADR-0059), the place kinds' frame admits it — the world bars over the
 * sites' own pool, and the surroundings tier with two conditions of the kind's
 * own (ADR-0179) — and the writer stores it with the outline OSM drew. One
 * run, because the orchestrator reads absence from a run's items as a
 * withdrawal.
 *
 * The badge differs by door and says so: a site is badged for belonging — it is
 * one of the world's archaeological sites, which is the whole claim — and a
 * museum only for holding a find the world knows.
 */

import { getSyncStatus, cancelSync } from './syncOrchestrator.js';
import type { FetchResult, SyncServiceConfig } from './syncContract.js';
import { readsSubset } from './subset/reader.js';
import { isGone, whyPlacesOut } from './unnamedPlaces.js';
import { shareOf, type PlaceGather } from './places/gather.js';
import { sharedWorksOf } from './places/sharedWorks.js';
import { siteEnd } from './places/gone.js';
import { ARCHAEOLOGY_SITE_KIND } from './archaeology/sites.js';
import { ruinTagOf } from './archaeology/siteTest.js';
import type { SyncProgress, SyncRunOptions } from './types.js';
import { admittedExternalIds } from './admission.js';
import { worksShownByOtherSources } from './shownElsewhere.js';
import { contentsLine, readSourceLine } from './sourceLine.js';
import {
  collectArchaeology,
  type CollectedArchaeologyItem,
  type CollectedArchaeologyMuseum,
} from './archaeology/pipeline.js';
import type { CollectedArchaeologySite } from './archaeology/proposal.js';
import { chooseOsmReader, OSM_READER_VARIABLE } from './osm/readerChoice.js';
import { freshLayerInPlace } from './osm/localOsm.js';
import { keptObjectsOf } from './osm/keptObjects.js';
import { readThroughOneDoor } from './osm/oneDoorPerRun.js';
// Every door a pass asks through, built the same way for the mirror's pass and
// for Overpass's (`archaeology/runDoors.ts`).
import { subsetRunDoor, unreadOnSubset } from './subset/runDoor.js';
import {
  ARCHAEOLOGY_FINDS_DOOR, doorsForAPass, LOG_PREFIX,
} from './archaeology/runDoors.js';
import { ARCHAEOLOGY_SOURCE_ID } from './passes.js';
// One item at a time, once the run has decided: the writers and what they were
// told about this pass (`archaeology/writer.ts`).
import { addresses, processItem, rememberRun, writeAfterItems } from './archaeology/writer.js';
// The museum run's reader, taking the source as an argument since the day the
// floor was written: "where the catalogue offers each work" is the same
// question for any kind that hangs treasures off a venue, and asking it twice
// in two files is how the floor and the diff come to disagree.
import { readPreviousPlacements } from './museumSyncService.js';
import { measureWorksCoverage, worksCoverageSkipReason } from './museum/worksCoverage.js';
// The museums this source holds a record of and does not admit, the Art Museums run's own code for them (#3252).
import { hangingAt, placedByWork, readableVenues, readRecordedVenues, unwrittenRunOf } from './museum/unwrittenVenues.js';
import {
  delay,
  SPARQL_DELAY_MS,
} from './wikidataUtils.js';
import {
  readStoredCredits,
  readStoredTreasureCredits,
} from './imageCredit.js';
import { creditsForRun } from './commonsCredits.js';
import { makeWikidataPictureRepair } from './wikidataPictureRepair.js';
import { readHandOvers } from './handOvers.js';
import { articleHoldingsReader } from './museum/articleHoldings.js';
import { wikipediaStructureFor } from './wikipediaStructure.js';
import { readershipDoorFor, readUnderFloor, type UnderFloorReader } from './readershipDoor.js';
import { POOL_MIN_SITELINKS as WORKS_POOL_FLOOR } from './museum/queries.js';
import { worldHistory } from './places/worldMemory.js';
import { attachMakers, worksBeside } from './places/attachMakers.js';
import { readAdmittedMuseums, refuseHeldInMuseums, statementsThrough } from './places/heldInMuseum.js';

// =============================================================================
// Fetch
// =============================================================================

async function fetchArchaeologyItems(
  progress: SyncProgress,
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  refreshCache: boolean,
): Promise<FetchResult<CollectedArchaeologyItem>> {
  // The lines first, because a run that cannot state its own fame lines has no
  // business sending a query: it would admit a different catalogue than the
  // panel says it does (ADR-0052), and the collector needs the numbers for its
  // very first decision. Two pairs here — the museums' and the finds' — because
  // a find carries fewer articles than the museum showing it (ADR-0058
  // decision 5); the collector falls back to the one line for a source that
  // states no second pair.
  const line = await readSourceLine(ARCHAEOLOGY_SOURCE_ID);
  const findsLine = contentsLine(line);
  const previousPlacements = await readPreviousPlacements(ARCHAEOLOGY_SOURCE_ID);
  const recorded = await readRecordedVenues(ARCHAEOLOGY_SOURCE_ID);
  const handOvers = await readHandOvers(ARCHAEOLOGY_SOURCE_ID);
  // What English Wikipedia files in each admitted museum's collection (ADR-0166).
  const articleHoldings = await articleHoldingsReader(LOG_PREFIX);
  const storedCredits = await readStoredCredits(ARCHAEOLOGY_SOURCE_ID);
  const storedTreasureCredits = await readStoredTreasureCredits();
  // What the source holds as admitted before the run, so the stay of the
  // hysteretic tier has something to hold (ADR-0023) — by door, since each
  // asks after its own rows and no others (`ArchaeologyPipelineDeps`), and by
  // tier for the sites, since a row the surroundings tier admitted is that step's
  // (#2178). And the works another kind already shows a reader: a famous find
  // on a card already makes no question here (ADR-0103).
  const [admittedMuseums, admittedSites, surroundingsSites, shownElsewhere] = await Promise.all([
    admittedExternalIds(ARCHAEOLOGY_SOURCE_ID, 'museum'),
    admittedExternalIds(ARCHAEOLOGY_SOURCE_ID, 'site', 'world'),
    admittedExternalIds(ARCHAEOLOGY_SOURCE_ID, 'site', 'surroundings'),
    worksShownByOtherSources(ARCHAEOLOGY_SOURCE_ID),
  ]);
  // The object that once showed each site, still a ruin or a dig though it no longer carries the item (ADR-0359).
  const keptObjects = await keptObjectsOf(ARCHAEOLOGY_SOURCE_ID, 'site', (object) => ruinTagOf(object) !== null);
  // What the sites' world tier last read, for what this run cannot (ADR-0175 decision 6).
  const history = await worldHistory(ARCHAEOLOGY_SOURCE_ID, progress.logId);

  // A find under the finds' line the world reads counts as one at it (ADR-0164),
  // and a museum such a find alone carries in arrives held (ADR-0258).
  const openFindsDoor = readershipDoorFor(ARCHAEOLOGY_SOURCE_ID, findsLine.enterSitelinks, LOG_PREFIX, ARCHAEOLOGY_FINDS_DOOR);
  // And asks about the finds under the works pool's floor the year reads at
  // that door's bar, or at its exit for one Iconic now; none where no year is
  // read (ADR-0165, ADR-0238).
  const underFloorFinds: UnderFloorReader = (finds) => readUnderFloor(finds, findsLine.enterSitelinks, WORKS_POOL_FLOOR, ARCHAEOLOGY_FINDS_DOOR);

  // The collection, read through the OpenStreetMap door the environment names
  // (`osm/oneDoorPerRun.ts`): unset, the layer while a fresh one is in place
  // and the mirror otherwise; `OSM_READER` names `qlever`, `overpass` or
  // `local` to choose. On the day the mirror fails the run reads again through Overpass
  // from the start. `local` reads the layer cut from the planet with Overpass
  // for its misses, names a door per fact, and takes no second pass. A name
  // that is no door at all ends the run before a question is sent:
  // `chooseOsmReader` throws rather than reading a typo as the default.
  // Wikidata from the local subset, where the admin switched the source to it
  // (#1462): one door for every pass, since the map's fallback changes only
  // the map.
  const subset = await subsetRunDoor(ARCHAEOLOGY_SOURCE_ID, progress);
  // A run on the subset reads English Wikipedia's categories from the copy of
  // its structure too, where one is built (#1440, ADR-0121); the live API
  // otherwise, as a run on the live service always does.
  const structure = subset ? await wikipediaStructureFor(progress) : false;
  const { result: collected, door: osmDoorName } = await readThroughOneDoor({
    preferred: await chooseOsmReader(process.env[OSM_READER_VARIABLE], () => freshLayerInPlace()),
    pass: (reader) => {
      const doors = doorsForAPass(reader, progress, refreshCache, subset, structure);
      return {
        door: doors.osm,
        forget: doors.forgetOsm,
        read: () => collectArchaeology({
          ...doors.deps,
          previousPlacements,
          // Where the run writes the finds it places though it may not write the museum (#3252).
          recorded: new Set(recorded.keys()),
          admittedMuseums,
          admittedSites,
          keptObjects,
          // The sites, and the trees both doors read, come from the pass's
          // gather (#1820); every other question goes through this run's doors.
          sites: async () => shareOf((await gather(progress)).gathered, ARCHAEOLOGY_SITE_KIND),
          // Its finds are a share of the pass's one gather of works (#1821).
          works: sharedWorksOf(gather, progress),
          siteWorld: { history },
          // The pass's surroundings pool, read once for every place kind (ADR-0171).
          surroundings: async () => {
            const pool = await (await gather(progress)).surroundings();
            await history.keepSurroundings(pool);
            return { pool, held: surroundingsSites };
          },
          surroundingsHeld: surroundingsSites,
          shownElsewhere,
          line,
          // What other kinds refused as held at a museum (ADR-0102).
          handOvers,
          articleHoldings,
          openFindsDoor,
          underFloorFinds,
          onPhase: (message) => { progress.statusMessage = message; },
          checkCancel: () => {
            if (progress.cancel) throw new Error('Sync cancelled');
          },
          // The pause spares the query service; the subset is our own database.
          pause: subset ? undefined : () => delay(SPARQL_DELAY_MS),
        }),
      };
    },
    isCancelled: () => progress.cancel,
    logPrefix: LOG_PREFIX,
    onFallback: () => {
      progress.statusMessage = 'The OpenStreetMap mirror failed; reading the map again through Overpass...';
    },
  });
  const { items, fetched, filtered, refusedContents, surroundingsSkipped } = collected;
  // A site a museum holds is the museum's work, handed over to it (#2721): the
  // Pergamon Altar. The museums this run admits hold as the ones already admitted do.
  const museumsNow = await readAdmittedMuseums();
  for (const item of items) if (item.type === 'museum') museumsNow.set(item.qid, item.label);
  // What the gather read of a site is read from there, and only the rest is asked.
  const { gathered: sitesGathered, sparql: sitesDoor } = await gather(progress);
  const heldStatements = statementsThrough(
    sitesDoor, shareOf(sitesGathered, ARCHAEOLOGY_SITE_KIND).facts, readsSubset(sitesDoor) ? undefined : () => delay(SPARQL_DELAY_MS),
  );
  await refuseHeldInMuseums(items, filtered, heldStatements, museumsNow, {
    id: (item) => item.qid, name: (item) => item.label, type: (item) => item.type, judged: (item) => item.type !== 'museum',
  }, LOG_PREFIX);
  // Who made each admitted site, as the pass's gather read its item (#2651); a museum is read by none.
  await attachMakers(
    items.filter((item): item is CollectedArchaeologySite => item.type !== 'museum'), await gather(progress), await worksBeside(ARCHAEOLOGY_SOURCE_ID),
  );

  // The works floor is a question about museums and their finds (ADR-0044). A
  // site holds none, so counting sites here would compare what the catalogue
  // offers at the admitted museums against a list that includes hundreds of
  // rows with nothing inside them — and read the difference as finds that had
  // left.
  const museums = items.filter(
    (item): item is CollectedArchaeologyMuseum => item.type === 'museum',
  );

  // Whether the run saw enough of what the catalogue holds to be believed about
  // what left it (ADR-0044) — measured here, before a single museum is written,
  // over the same placements the collector's diff was measured against, and
  // handed to the orchestrator: it decides the run's status and reaches every
  // museum's writer through the run context, which is what keeps the order —
  // floor first, withdrawal second — out of this file's hands.
  const coverage = {
    stored: previousPlacements,
    admitted: museums.map((m) => ({ qid: m.qid, works: m.treasures.map((t) => t.externalId) })),
  };
  // What the subset cannot read is left as it is, not read as gone: the sites
  // were read through the pass's door, the rest through this run's.
  const { sparql: placesDoor } = await gather(progress);
  const unread = subset || readsSubset(placesDoor) ? await unreadOnSubset(ARCHAEOLOGY_SOURCE_ID) : undefined;
  // Every museum the run writes finds at, the ones it does not write included (#3252).
  const unwrittenVenues = readableVenues(collected.unwritten, recorded, unread);
  const placedThisRun = placedByWork([...coverage.admitted, ...unwrittenVenues.map(hangingAt)]);
  const measured = measureWorksCoverage(coverage);
  console.log(
    `${LOG_PREFIX} Find coverage: ${measured.seen} of ${measured.stored} finds offered at `
    + `the ${measured.museums} admitted museums placed again`,
  );
  const withdrawalSkippedReason = worksCoverageSkipReason(coverage, 'museums');
  // The floor over the museums the run does not write (#3252). A find the run
  // read and its own rule refuses is its decision, not one it failed to see, and
  // leaves this floor's base alone: the one above counts every find (ADR-0339).
  const unwritten = await unwrittenRunOf({
    venues: unwrittenVenues, stored: previousPlacements, placedToday: collected.placedToday,
    decided: async () => collected.refusedFinds,
  });

  // Whose photographs these are. Asked after the collection rather than during
  // it: only the rows this run will write are worth crediting — the museums and
  // the sites both, since a site's photograph is on its card and was taken by
  // somebody too — which is a handful of requests instead of one per candidate
  // the pools ever named. The finds are asked about in the same breath, so that
  // the Rosetta Stone and the British Museum cannot end up crediting the same
  // file differently.
  const imageCredits = await creditsForRun([
    // Both doors' pictures: a site's photograph is shown on its card and was
    // taken by somebody, exactly as a museum's was. Only a museum holds finds.
    ...items.map((item) => item.imageUrl),
    ...museums.flatMap((m) => m.treasures.map((t) => t.imageUrl)),
    ...unwrittenVenues.flatMap((venue) => venue.artworks.map((t) => t.imageUrl)),
  ], progress);

  // The museums' alone: a site is found by the map (#1193).
  await addresses.read(museums.map(({ qid, lon, lat }) => ({ item: qid, lon, lat })), subset !== null, progress);

  // What the writers are told about this pass, once, before the first row is
  // written (`archaeology/writer.ts`).
  rememberRun({
    imageCredits, storedCredits, storedTreasureCredits, placedThisRun, unwritten, findsLine, osmDoor: osmDoorName,
    refusedOutlines: collected.refusedOutlines, writtenItems: items.map((item) => item.qid),
  });

  // Not read this run: the surroundings tier's rows stay as they are (ADR-0175 decision 6).
  const spareTier = surroundingsSkipped ? 'surroundings' as const : undefined;
  return {
    items, fetchedCount: fetched, filtered, refusedContents, withdrawalSkippedReason, unread,
    // Said on the log row and in the status; applied at those museums alone (`writeAfterItems`).
    scopedWithdrawalSkippedReason: unwritten.skippedReason, ...(spareTier ? { spareTier } : {}),
    whyOut: async (rows) => {
      // The sites have entrances besides their classes, so a class outside the kind's says nothing of one.
      const places = await whyPlacesOut(rows, subset !== null || readsSubset(placesDoor));
      const gone = (item: string) => { const reason = places.get(item); return reason !== undefined && isGone(reason); };
      const left = rows.filter((row) => row.type === 'museum' && !gone(row.externalId)).map((row) => row.externalId);
      return left.length ? new Map([...places, ...await collected.whyMuseumsOut(left)]) : places;
    },
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * The source as a member of the place pass (`places/placePass.ts`): it takes
 * the sites the world knows from the pass's gather, and collects the museums it
 * knows for their archaeology, and the finds those museums hold, through its
 * own doors.
 */
export function archaeologySource(
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  options: SyncRunOptions,
): SyncServiceConfig<CollectedArchaeologyItem> {
  return {
    sourceId: ARCHAEOLOGY_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // For a deployment with no local Wikidata subset: there the items of the articles the map names
    // are asked in 49 Wikipedias, a batch of titles in each, and the sites cannot be read without
    // them (`resolveWikipediaArticles`). On the subset they come from it, and none is asked.
    liveRequestsPerRun: 150,
    // A fame line over two pools, so absence from a run says a row fell below
    // it or stopped passing the rule — nothing about whether the museum still
    // opens its doors.
    sourceCompleteness: 'ranked',
    // It does, however, say the museum is not one of ours: every run recomputes
    // the whole membership from the whole pool rather than fetching a published
    // list, so absence from the admitted set is this source's own decision and
    // belongs on the admission axis (ADR-0024).
    recomputesMembership: true,
    // The one place the run's options reach the collection: the cache is a
    // property of *this* run rather than of the source.
    fetchItems: (progress) => fetchArchaeologyItems(progress, gather, options.refreshCache === true),
    // One item at a time, dispatched on its type by `archaeology/writer.ts`.
    processItem,
    // Then the outlines of the sites it refused that another kind admits (ADR-0236),
    // and the finds at the museums it holds a record of and does not write (#3252).
    afterItems: writeAfterItems,
    // Each site's and museum's lifetime, from its own item, with the end a site's
    // rule reads: an end statement is no end of a ruin, Basilica Aemilia's (#1719, #2649).
    lifetimeReading: { end: siteEnd },
    lifetimeItem: (item) => item.qid,
    getItemName: (item) => item.label,
    getItemId: (item) => item.qid,
  };
}

/**
 * Get current archaeology sync status
 */
export function getArchaeologySyncStatus() {
  return getSyncStatus(ARCHAEOLOGY_SOURCE_ID);
}

/**
 * Cancel running archaeology sync
 */
export function cancelArchaeologySync() {
  return cancelSync(ARCHAEOLOGY_SOURCE_ID);
}

/**
 * This source's instance of the Wikidata picture repair
 * (`wikidataPictureRepair.ts`): the same mechanism as a run reaching for a
 * picture, started by hand from the admin panel against rows already stored
 * rather than during a sync pass.
 */
export const fixArchaeologyImages = makeWikidataPictureRepair(ARCHAEOLOGY_SOURCE_ID, LOG_PREFIX, {
  // The sweep is over the source's rows, and from the site door on those are
  // not all museums: an admin reading "40 museums without images" about a list
  // holding Troy is being told something untrue about the catalogue. The
  // worship run's word, for the same reason.
  singular: 'place',
  plural: 'places',
});
