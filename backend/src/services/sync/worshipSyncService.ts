/**
 * Places of Worship Sync Service.
 *
 * The run around the collector. What a place of worship is, which classes count
 * and which of two doors admitted a row all live in `worship/` — one tested
 * module per rule, composed by `worship/pipeline.ts`. This file does what the
 * museum service does for its own kind: read what the last run left and what
 * the source row states, hand the proposal to the orchestrator, and write each
 * place as an experience with one point and its treasures as treasures.
 *
 * Two doors, one tier. A cathedral enters because the world knows the building
 * — the world bars over the kind's own pool (ADR-0175) — or because it holds
 * something the world knows — a relic, a tomb, an altarpiece — at the source's
 * own fame line (ADR-0045 decision 5), which is why the run badges everything
 * it admits and recomputes the whole membership every pass.
 */

import { upsertExperienceRecord } from './syncUtils.js';
import { getSyncStatus, cancelSync } from './syncOrchestrator.js';
import type { FetchResult, ProcessItemResult, SyncRunContext, SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, ContentsDelta, SyncRunOptions } from './types.js';
import { withCache, type CacheDescriptor } from './wikidataCache.js';
import { admittedExternalIds } from './admission.js';
import { withPlaceArticles } from './articleChoice.js';
import { contentsLine, readSourceLine, type LinePair } from './sourceLine.js';
import { collectPlacesOfWorship, type CollectedPlaceOfWorship } from './worship/pipeline.js';
// The museum run's reader, taking the source as an argument since the day the
// floor was written: "where the catalogue offers each work" is the same
// question for any kind that hangs treasures off a venue, and asking it twice
// in two files is how the floor and the diff come to disagree.
import { readPreviousPlacements } from './museumSyncService.js';
import { upsertVenueTreasures } from './museum/treasureWriter.js';
import { measureWorksCoverage, worksCoverageSkipReason } from './museum/worksCoverage.js';
import {
  delay,
  WaitBudget,
  SPARQL_DELAY_MS,
  SPARQL_WAIT_BUDGET_MS,
  wikidataDoor,
  type SparqlBinding,
} from './wikidataUtils.js';
import {
  readStoredCredits,
  readStoredTreasureCredits,
  creditToWrite,
  type ImageCredit,
  type StoredCredit,
} from './imageCredit.js';
import { creditsForRun } from './commonsCredits.js';
import { makeWikidataPictureRepair } from './wikidataPictureRepair.js';
import { readHandOvers } from './handOvers.js';
import { articleHoldingsReader } from './museum/articleHoldings.js';
import { readershipDoorFor } from './readershipDoor.js';
import { readsSubset } from './subset/reader.js';
import { whyPlacesOut } from './unnamedPlaces.js';
import { unreadOnSubset, wikidataRunDoor } from './subset/runDoor.js';
import { shareOf, type PlaceGather } from './places/gather.js';
import { sharedWorksOf } from './places/sharedWorks.js';
import { WORSHIP_KIND } from './worship/places.js';
import { mergeSurroundings, surroundingsArrivals, type SurroundingsKind } from './places/surroundingsTier.js';
import { buildingEnd, fetchStandingFacts, refuseNeverBuilt } from './places/gone.js';
import { readAdmittedMuseums, refuseHeldInMuseums, statementsThrough } from './places/heldInMuseum.js';
import { attachMakers, worksBeside } from './places/attachMakers.js';
import { worldHistory } from './places/worldMemory.js';
import { typeOf, typeToday, worshipVerdict } from './worship/worshipTest.js';
import type { WorshipTrees } from './worship/classes.js';
import { typeValues } from '@tyr/shared/placeTypes';
import type { TypeVocabulary } from './changeSet.js';
import { worshipUses } from './worship/uses.js';
import { placeAddressStep } from './wikidataAddresses.js';

export const WORSHIP_SOURCE_ID = 4;

const LOG_PREFIX = '[Worship Sync]';
/** The words of the kind, and none for a place of worship no word fits: a new type passes the gate (ADR-0318). */
const WORDS = typeValues('places-of-worship');
const TYPES: TypeVocabulary = [...WORDS, null];

/**
 * Places of worship in the surroundings tier (ADR-0171, #2178): every item of the
 * worship and sacred-place trees measured against its surroundings, and the
 * kind's own rule over the survivors, with what holds a holy object read by id.
 */
export const WORSHIP_SURROUNDINGS: SurroundingsKind<WorshipTrees> = {
  kind: WORSHIP_KIND,
  classesOf: (trees) => trees.worship,
  typeOf: (classes, trees) => typeOf([...classes], trees),
  verdict: (entity, share) => {
    const row = share.facts.get(entity.qid);
    const verdict = worshipVerdict({
      qid: entity.qid, classes: row?.classes ?? [], onEarth: entity.onEarth, lat: entity.lat, lon: entity.lon, religions: row?.religions,
      locatedIn: (row?.locations ?? []).flatMap((qid) => {
        const place = share.containers.nodes.get(qid);
        return place ? [{ label: place.label, classes: place.classes }] : [];
      }),
    }, share.trees);
    return verdict.pass ? { pass: true, type: verdict.type ?? '' } : verdict;
  },
  logPrefix: LOG_PREFIX,
};

/**
 * The run's door to Wikidata, with the answers kept.
 *
 * The museum collector's shape (ADR-0030): one wait budget for the whole
 * collection, a cache keyed by the source and the question, and `refreshCache`
 * turning the cache off for one run — a cache nobody can bypass is a fork of
 * reality. A hit says so on screen, because an admin who cannot tell a cached
 * phase from a fetched one will eventually debug an answer from last week.
 *
 * This kind asks more distinct questions than either of the two before it: the
 * worship tree and the type trees, the pools of places and of works, the venue
 * statements, the details and the edges. All of it runs before the first place
 * is written, which is where a wait is invisible and an answer is worth keeping.
 */
function collectingSparql(
  progress: SyncProgress, refreshCache: boolean,
): (query: string, descriptor?: CacheDescriptor) => Promise<SparqlBinding[]> {
  return withCache(wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), LOG_PREFIX), {
    sourceId: WORSHIP_SOURCE_ID,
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
 * Credits for every photograph this run shows, keyed by image URL: the places'
 * and their treasures' alike, filled by one call in `fetchWorshipItems`.
 *
 * Both in one map deliberately — it is what stops a reliquary and the cathedral
 * holding it crediting the same file differently — which is why `processPlace`
 * hands this same map to `upsertVenueTreasures`.
 *
 * Module state for the reason the museum run keeps its credits that way: the
 * orchestrator hands `processItem` one place at a time, and asking Commons per
 * place would be one request each where a handful covers them all.
 */
let imageCredits = new Map<string, ImageCredit>();

/** What each place's row already says about who took its picture, by external id. */
let storedCredits = new Map<string, StoredCredit>();

/**
 * The same for what stands inside it, by the treasure's own id.
 *
 * Separate from the places' map and not merged into it: both are keyed by a
 * Wikidata QID, and a place and a treasure are different rows in different
 * tables that can hold different pictures.
 */
let storedTreasureCredits = new Map<string, StoredCredit>();

/**
 * The line this run's relics are badged at: the source row's own, read once in
 * `fetchWorshipItems` and handed to the treasure writer.
 *
 * This kind states one pair and not two — a relic is written up in about as many
 * languages as the church around it — so `contentsLine` answers with the places'
 * own line, and the place and the thing inside it are judged at one number.
 * Carried at all because the writer's default is the *art museums'* constants
 * (22/18), a different catalogue's line that happens to hold the same numbers
 * today: an admin who moves this source to 30/25 would move the churches and
 * leave the Shroud of Turin at 22, which is the disagreement ADR-0023 decision 2
 * forbids (#883).
 */
let relicLine: LinePair | undefined;

/**
 * That line, or the run's own mistake said out loud — `archaeologySyncService`'s
 * `theFindsLine`, for the same reason: a silent fall back to the constants would
 * badge this kind's relics at a number nothing in the panel names, on rows
 * nothing later re-reads.
 */
function theRelicLine(): LinePair {
  if (!relicLine) {
    throw new Error(`${LOG_PREFIX} the relic line was never read: fetchItems runs before any write`);
  }
  return relicLine;
}

/**
 * Where this run places each treasure, by the treasure's id: the admitted
 * places holding it in the proposal. Built once in `fetchWorshipItems` and read
 * per place in `processPlace`, for the hold on a moved treasure's old link
 * (ADR-0044 decision 5): the place it moved to may be written after the one it
 * left, so the writer cannot learn from the table alone that a new place is
 * coming.
 */
let placedThisRun = new Map<string, Set<string>>();

/**
 * The treasures this run places at another admitted place and not at this one.
 * What the writer holds a visible link for while the new place is unread.
 */
function placedElsewhereFor(placeQid: string): string[] {
  const elsewhere: string[] = [];
  for (const [work, venues] of placedThisRun) {
    if (!venues.has(placeQid) && venues.size > 0) elsewhere.push(work);
  }
  return elsewhere;
}

/** What Wikidata and the map say of the places' addresses (`wikidataAddresses.ts`). */
const addresses = placeAddressStep(WORSHIP_SOURCE_ID);

/** This run's credit, or the one already stored. The rule lives in `imageCredit.ts`. */
function creditPatch(externalId: string, imageUrl: string | null): { imageCredit?: ImageCredit | null } {
  return creditToWrite(
    imageUrl ? imageCredits.get(imageUrl) : undefined,
    storedCredits.get(externalId),
    imageUrl,
  );
}

async function fetchWorshipItems(
  progress: SyncProgress,
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  refreshCache: boolean,
): Promise<FetchResult<CollectedPlaceOfWorship>> {
  // The line first, because a run that cannot state its own fame line has no
  // business sending a query: it would admit a different catalogue than the
  // panel says it does (ADR-0052), and the collector needs the number for its
  // very first decision.
  const line = await readSourceLine(WORSHIP_SOURCE_ID);
  relicLine = contentsLine(line);
  const previousPlacements = await readPreviousPlacements(WORSHIP_SOURCE_ID);
  imageCredits = new Map();
  storedCredits = await readStoredCredits(WORSHIP_SOURCE_ID);
  storedTreasureCredits = await readStoredTreasureCredits();
  // What the source's world tier holds as admitted before the run, so the stay
  // line of the hysteretic tier has something to hold (ADR-0023) — and only
  // what it holds: a row the surroundings tier admitted is that step's (#2178).
  const admitted = await admittedExternalIds(WORSHIP_SOURCE_ID, undefined, 'world');

  // Or the local subset, where the admin switched the source to it (#1461).
  const sparql = await wikidataRunDoor(WORSHIP_SOURCE_ID, progress, () => collectingSparql(progress, refreshCache));
  // What the source last read, for what this run cannot (ADR-0175 decision 6):
  // the world tier's bars and signals, and the guides of both tiers' places.
  const history = await worldHistory(WORSHIP_SOURCE_ID, progress.logId);
  const { items, fetched, filtered, refusedContents } = await collectPlacesOfWorship({
    sparql,
    previousPlacements,
    admitted,
    placeWorld: { history },
    line,
    // What other kinds refused as held at a place of worship (ADR-0102).
    handOvers: await readHandOvers(WORSHIP_SOURCE_ID),
    // What English Wikipedia files in each admitted place's collection (ADR-0166).
    articleHoldings: await articleHoldingsReader(LOG_PREFIX),
    // The places come from the pass's gather (#1820), and the works are a share
    // of its one gather of works (#1821); what the venue-side read asks after
    // them goes through this source's own door.
    places: async () => shareOf((await gather(progress)).gathered, WORSHIP_KIND),
    works: sharedWorksOf(gather, progress),
    // A work below the line the world reads (ADR-0056); what it alone admits arrives held (ADR-0258).
    openDoor: readershipDoorFor(WORSHIP_SOURCE_ID, line.enterSitelinks, LOG_PREFIX),
    onPhase: (message) => { progress.statusMessage = message; },
    checkCancel: () => {
      if (progress.cancel) throw new Error('Sync cancelled');
    },
    // The pause spares the query service; the subset is our own database.
    pause: readsSubset(sparql) ? undefined : () => delay(SPARQL_DELAY_MS),
  });

  // The surroundings tier after the world tier has decided (ADR-0171, #2178): the
  // places the world bars left out, measured against their
  // surroundings, then put to the kind's own rule by id.
  const { gathered, run, surroundings: surroundingsPool } = await gather(progress);
  const surroundingsHeld = await admittedExternalIds(WORSHIP_SOURCE_ID, undefined, 'surroundings');
  const pool = await surroundingsPool();
  await history.keepSurroundings(pool);
  const surroundings = await surroundingsArrivals(run, sparql, WORSHIP_SURROUNDINGS, shareOf(gathered, WORSHIP_KIND).trees, new Set(items.map((p) => p.qid)),
    (entity, classes, { type }, why): CollectedPlaceOfWorship => ({
      qid: entity.qid, label: entity.label, description: entity.description, lat: entity.lat!, lon: entity.lon!,
      imageUrl: entity.imageUrl, stated: entity.stated, sitelinks: entity.sitelinks,
      articleUrl: entity.articleUrl, website: entity.website, type: (type || null) as CollectedPlaceOfWorship['type'], classes,
      artworks: [], door: 'place', admissionWhy: why, tier: 'surroundings',
    }), pool, surroundingsHeld, undefined, history.memory);
  mergeSurroundings(items, filtered, surroundings, (place) => place.qid, surroundingsHeld);
  // Who made each admitted place, as the pass's gather read its item (#2651).
  await attachMakers(items, { gathered, run }, await worksBeside(WORSHIP_SOURCE_ID));
  // Not read this run (`surroundings.skipped`): its rows stay as they are.
  const spareTier = surroundings.skipped ? 'surroundings' as const : undefined;
  // Each place's type is read from the classes that hold today, whichever door or tier typed it (#3255):
  // the Lala Mustafa Pasha Mosque, a cathedral until 1571, is a mosque.
  const standing = await fetchStandingFacts(sparql, items.map((place) => place.qid));
  const { trees, facts } = shareOf(gathered, WORSHIP_KIND);
  for (const place of items) {
    place.type = typeToday(place.classes, place.type, standing.get(place.qid), trees, facts.get(place.qid)?.religions, place.label);
  }
  // A place Wikidata says was never built is refused whichever door or tier admitted it (#2259);
  // one that stood and went is not: its periods say it ended (#2649).
  await refuseNeverBuilt(items, filtered, standing, { id: (place) => place.qid, name: (place) => place.label, type: (place) => place.type }, LOG_PREFIX);
  // A temple a museum holds is the museum's work, handed over to it (#2721): the Temple of Dendur.
  // What the gather read of a place is read from there, and only the rest is asked.
  const heldStatements = statementsThrough(sparql, shareOf(gathered, WORSHIP_KIND).facts, readsSubset(sparql) ? undefined : () => delay(SPARQL_DELAY_MS));
  await refuseHeldInMuseums(items, filtered, heldStatements, await readAdmittedMuseums(),
    { id: (place) => place.qid, name: (place) => place.label, type: (place) => place.type }, LOG_PREFIX);
  // The article a place with no English one stores (#1964), once the collection
  // has read the English article it finds a place's holdings by (ADR-0166).
  await withPlaceArticles(run, items, (place) => place.qid);

  // Whether the run saw enough of what the catalogue holds to be believed about
  // what left it (ADR-0044) — measured here, before a single place is written,
  // over the same placements the collector's diff was measured against, and
  // handed to the orchestrator: it decides the run's status and reaches every
  // place's writer through the run context, which is what keeps the order —
  // floor first, withdrawal second — out of this file's hands.
  const coverage = {
    stored: previousPlacements,
    admitted: items.map((p) => ({ qid: p.qid, works: p.artworks.map((a) => a.externalId) })),
  };
  placedThisRun = new Map();
  for (const venue of coverage.admitted) {
    for (const work of venue.works) {
      const venues = placedThisRun.get(work) ?? new Set<string>();
      venues.add(venue.qid);
      placedThisRun.set(work, venues);
    }
  }
  const measured = measureWorksCoverage(coverage);
  console.log(
    `${LOG_PREFIX} Treasure coverage: ${measured.seen} of ${measured.stored} treasures offered at `
    + `the ${measured.museums} admitted places placed again`,
  );
  const withdrawalSkippedReason = worksCoverageSkipReason(coverage, 'places');

  // Whose photographs these are. Asked after the collection rather than during
  // it: only the admitted places are worth crediting, which is a handful of
  // requests instead of one per candidate the pools ever named. The treasures
  // are asked about in the same breath, so that a reliquary and the cathedral
  // holding it cannot end up crediting the same file differently.
  imageCredits = await creditsForRun([
    ...items.map((p) => p.imageUrl),
    ...items.flatMap((p) => p.artworks.map((a) => a.imageUrl)),
  ], progress);

  // What the subset cannot read is left as it is, not read as gone.
  // Its places were read through the pass's door and its works through its
  // own: either one on the subset leaves what the subset does not hold unread.
  const { sparql: placesDoor } = await gather(progress);
  await addresses.read(items.map(({ qid, lon, lat }) => ({ item: qid, lon, lat })), readsSubset(sparql), progress);
  const unread = readsSubset(sparql) || readsSubset(placesDoor) ? await unreadOnSubset(WORSHIP_SOURCE_ID) : undefined;
  return { items, fetchedCount: fetched, filtered, typeVocabulary: WORDS, refusedContents, withdrawalSkippedReason, unread, ...(spareTier ? { spareTier } : {}),
    whyOut: (rows) => whyPlacesOut(rows, readsSubset(placesDoor), WORSHIP_SURROUNDINGS.classesOf(trees)) };
}

// =============================================================================
// Write
// =============================================================================

/**
 * Write one place of worship: the experience, its point, and what it holds.
 *
 * The type is a word a reader filters the kind by — cathedral, mosque, temple —
 * and it is the column, so the tag beside `worship` is the same word rather than
 * a second copy of it in metadata (#814). Which of the two doors admitted the
 * row is not stored at all: it is the run's own bookkeeping, and the item its
 * rule admitted it for (`ruleReads.ts`) already says whether a treasure opened one.
 */
async function processPlace(
  place: CollectedPlaceOfWorship,
  _progress: SyncProgress,
  context: SyncRunContext,
): Promise<ProcessItemResult> {
  const metadata = {
    wikidataQid: place.qid,
    // How famous the building is: the run's own note about its pass, so it goes
    // past the gate and past a claim and no card is ever raised about it
    // (`SYNC_OWNED_METADATA_KEYS`, #571).
    sitelinksCount: place.sitelinks,
    website: place.website,
    wikipediaUrl: place.articleUrl || null,
    // The picture comes from Commons and was taken by somebody, usually under a
    // licence that asks for them to be named. What goes here is what this run
    // fetched, or the row's own credit where the picture has not changed —
    // never the one from a different photograph. See `creditToWrite`.
    ...creditPatch(place.qid, place.imageUrl),
  };

  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, groundMoved } = await upsertExperienceRecord({
    sourceId: WORSHIP_SOURCE_ID,
    externalId: place.qid,
    name: place.label,
    nameLocal: { en: place.label },
    subtitle: place.description,
    description: null,
    type: place.type,
    typeVocabulary: TYPES,
    tags: place.type ? ['worship', place.type] : ['worship'],
    lon: place.lon,
    lat: place.lat,
    imageUrl: place.imageUrl,
    stated: place.stated,
    metadata,
    // Who made it and in what role, as the pass's gather read its item (#2651).
    makers: place.makers,
    // Why the rule admits it, written on the membership as its code and evidence.
    admissionWhy: place.admissionWhy ?? null,
    // Every class the rule read and the treasures the pass placed: the run's
    // reading, kept with the membership (`ruleReads.ts`).
    ruleReads: {
      wikidataClasses: place.classes,
      artworkCount: place.artworks.length,
      totalArtworkSitelinks: place.artworks.reduce((sum, a) => sum + a.sitelinksCount, 0),
    },
    // The tier that admitted it (ADR-0171).
    tier: place.tier ?? 'world',
    // The reason this membership exists, nameable: the most famous treasure the
    // place holds, where a treasure is what admitted it. A place through door
    // one is admitted for its own fame and names nothing.
    admittedFor: place.admittedFor ?? null,
  }, {
    dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt,
    // A place only the readership door admitted waits for a person whatever the gate (ADR-0258).
    arrivesHeld: place.arrivesHeld,
  });

  // Undefined on a preview, which writes no work and so has none to report — as
  // against an empty delta, which says the question was asked (ADR-0026).
  let treasures: ContentsDelta | undefined;

  if (!context.dryRun) {
    // The place holds the coordinate and the record its view of it (#1246);
    // registered here rather than returned: `upsertVenueTreasures` runs after
    // this and can throw, and a returned field would be lost with it while the
    // place had already moved on disk.
    if (groundMoved) context.onLocationsChanged(experienceId);
    await addresses.write(place.qid);

    // The floor's verdict goes with the run's id: the writer marks a link only
    // where the collector, up in `fetchWorshipItems`, saw enough of the
    // treasures to vouch for what left.
    treasures = await upsertVenueTreasures(
      experienceId,
      place.artworks,
      { fetched: imageCredits, stored: storedTreasureCredits },
      {
        syncLogId: context.syncLogId,
        withdrawalSkippedReason: context.withdrawalSkippedReason,
        sourceId: WORSHIP_SOURCE_ID,
        // The line the places themselves were judged at, so a relic's must-see
        // flag cannot disagree with the church's about the same church
        // (ADR-0023 decision 2, #883).
        iconicLine: theRelicLine(),
      },
      placedElsewhereFor(place.qid),
    );
  }

  return {
    outcome: changeSet.changeType,
    // 0 is a trial run's answer for a place that is not there yet and would
    // violate the FK; a real id is worth keeping even in a trial run.
    experienceId: experienceId || null,
    nameSnapshot,
    changeSet,
    returnedFromMissing,
    // The relics and works a place holds; the recorder drops the key where the writer did nothing.
    contents: { treasures },
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * The source as a member of the place pass (`places/placePass.ts`): it takes
 * the places of worship the world knows from the pass's gather, and the ones
 * the world knows for what they hold from its own works.
 */
export function worshipSource(
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  options: SyncRunOptions,
): SyncServiceConfig<CollectedPlaceOfWorship> {
  return {
    sourceId: WORSHIP_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // A fame line over two pools, so absence from a run says a row fell below
    // it or stopped passing the rule — nothing about whether the building
    // still stands.
    sourceCompleteness: 'ranked',
    // It does, however, say the place is not one of ours: every run recomputes
    // the whole membership from the whole pool rather than fetching a published
    // list, so absence from the admitted set is this source's own decision and
    // belongs on the admission axis (ADR-0024).
    recomputesMembership: true,
    // The one place the run's options reach the collection: the cache is a
    // property of *this* run rather than of the source.
    fetchItems: (progress) => fetchWorshipItems(progress, gather, options.refreshCache === true),
    processItem: processPlace,
    // Each place's lifetime, from its own item, with the end a building's rule reads (#1719, #2649).
    lifetimeItem: (p) => p.qid,
    lifetimeType: (p) => p.type,
    lifetimeReading: { end: buildingEnd, uses: worshipUses },
    getItemName: (p) => p.label,
    getItemId: (p) => p.qid,
  };
}

/**
 * Get current places-of-worship sync status
 */
export function getWorshipSyncStatus() {
  return getSyncStatus(WORSHIP_SOURCE_ID);
}

/**
 * Cancel running places-of-worship sync
 */
export function cancelWorshipSync() {
  return cancelSync(WORSHIP_SOURCE_ID);
}

/**
 * This source's instance of the Wikidata picture repair
 * (`wikidataPictureRepair.ts`): the same mechanism as a run reaching for a
 * picture, started by hand from the admin panel against rows already stored
 * rather than during a sync pass.
 */
export const fixWorshipImages = makeWikidataPictureRepair(WORSHIP_SOURCE_ID, LOG_PREFIX, {
  singular: 'place',
  plural: 'places',
});
