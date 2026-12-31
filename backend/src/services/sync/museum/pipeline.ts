/**
 * Works first, museums second.
 *
 * Asking which Wikidata entity owns famous paintings and calling the answer a museum yields
 * four Louvre departments and no Louvre. This pipeline collects the works the world knows,
 * decides where each one actually hangs, and then admits the venues holding them — so every
 * row has a reason that can be named.
 *
 * The stages every works-first kind shares are two files: the class closure, the banded pool,
 * the venue statements and the lost tree are the gather of works (`worksGather.ts`, #1821), read
 * once for every kind that asks, and the kind's own keep, venue graph, placement and folds are
 * `worksCollector.ts`, parameterised by roots, pinned classes and a `VenueRule`. What stays here is the museum's own tail: the art
 * test that tells a museum from a church Wikidata also calls one, the tier that decides which
 * admitted venue is worth a visit, and the wiring that composes the two halves.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { selectTier1, ICONIC_SITELINKS, ICONIC_RELEASE, type Tier1Result, type TierWork } from './tier1.js';
import { whyVenueOut, type VenueReading } from './whyVenueOut.js';
import { diffPlacements, type PlacementDiff } from './placementDiff.js';
import { artVerdict, isSculptural, EDITORIAL_OUT } from './artTest.js';
import { museumRule, type VenueRule } from './venueTest.js';
import type { Fold } from './venueFolds.js';
import type { Resolution } from './resolveVenue.js';
import { applyFolds, foldVenues, survivorOf, type VenueGraph } from './venueGraph.js';
import { placedAnywhere, placedWhateverAdmits, unwrittenVenuesOf, type UnwrittenVenue } from './unwrittenVenues.js';
import { linkTimesOf, type LinkTimes } from './linkPeriods.js';
import type { LinkPeriod } from '../../../db/linkPeriodsWriter.js';
import {
  collectWorks,
  heldBy,
  worksOf,
  MUSEUM_WORKS,
  type UnseenWork,
  type WorksCollectorOptions,
} from './worksCollector.js';
import { doorOver, previousLessSwapped, swapSeriesForVersions, timesOver, type SeriesSwap } from './seriesVersions.js';
import { copiesOf, type CopyAt } from './workCopies.js';
import type { FileCategories } from './pictureHolders.js';
import { withArticles } from './workArticles.js';
import { withPlaceArticles } from '../articleChoice.js';
import type { SharedWorks } from './worksGather.js';
import { holdingWhy, keptElsewhere, readVenueSide, refusedHoldingWhy, type HandOver } from './venueSide.js';
import { fetchMuseumClasses, type PoolWork, type RawStatement } from './queries.js';
import { unplacedWorksOf, type UncreditedWork } from './unplacedWorks.js';
import type { ClosureOptions } from '../classClosure.js';
import { unique, type QueryRunner, type SparqlFn } from '../wikidataQueries.js';
import type { FilteredEntity } from '../syncContract.js';
import type { CollectedMuseum, ProcessedContent } from '../types.js';
import { admittingWork, doorArrival, openedAt, readContent, type DoorWork, type ReadershipDoor } from '../readershipDoor.js';
import type { ArticleHoldingsReader } from './articleHoldings.js';

const LOG_PREFIX = '[Museum Sync]';

/** The noun this kind's phase lines use for what it collects. */
const MUSEUM_NOUN = { work: 'work of art', works: 'artworks' };

export interface PipelineDeps {
  sparql: SparqlFn;
  /** Where the previous run left each work, so this run can say what it moved. */
  previousPlacements: Record<string, string[]>;
  /** Injected by the test; fetched from Wikidata (`fetchMuseumClasses`) otherwise. */
  museumClasses?: ReadonlySet<string>;
  /** The pass's gather of works (#1821), which this kind's works are a share of; absent, the run gathers its own. */
  works?: SharedWorks;
  closure?: ClosureOptions;
  onPhase?: (message: string) => void;
  /** Throws to abandon the run; called before every query. */
  checkCancel?: () => void;
  /** Rate limiting between queries. The test passes nothing. */
  pause?: () => Promise<void>;
  /**
   * Works other kinds refused as held at a place (ADR-0102), which the
   * venue-side read keeps at a venue this kind admits. Read by the run
   * (`readHandOvers`); the test passes none.
   */
  handOvers?: ReadonlyMap<string, HandOver>;
  /** What Commons files a picture under, which says whose sheet of a print it shows (#1733); a test that passes none reads none. */
  fileCategories?: FileCategories;
  /** What English Wikipedia files in the admitted venues' collections (ADR-0166), or none without a copy of its structure. */
  articleHoldings?: ArticleHoldingsReader;
  /**
   * The readership door over the pool's works (ADR-0056, `openReadershipDoor`),
   * which answers null where no year of readership is read. A run always passes
   * it, whatever the source's gate (ADR-0258); it is absent only in a test that
   * asks no readership.
   */
  openDoor?: (works: DoorWork[]) => Promise<ReadershipDoor | null>;
  /**
   * The venues this source holds a record of (#3236), by item: where the run
   * writes the works it places even when it does not write the venue. Read by
   * the run (`readRecordedVenues`); the test passes none.
   */
  recorded?: ReadonlySet<string>;
}

export interface PipelineResult {
  items: CollectedMuseum[];
  fetched: number;
  filtered: FilteredEntity[];
  /**
   * The objects the admitted museums hold that the pool's vocabulary refused,
   * each with its classes (#890) — reported, never marked (`FetchResult`).
   */
  refusedContents: FilteredEntity[];
  diff: PlacementDiff;
  /**
   * Every venue of `recorded` the run does not write, each with the works it
   * places there (possibly none), save an entity kept out by name (`EDITORIAL_OUT`).
   */
  unwritten: UnwrittenVenue[];
  /** The works the run places at any venue today, written or not: what the floor at unwritten venues counts. */
  placedToday: string[];
  /**
   * The series the run now writes at no venue, a version standing for each
   * wherever it hung (`seriesVersions.ts`): the run's own decision, never a
   * work it failed to see.
   */
  replaced: string[];
  /** The famous works no venue of any kind holds, each a question to a curator (#1751); null where they could not be read. */
  unplacedWorks: UncreditedWork[] | null;
  /** Why each venue of `recorded` the run neither admits nor names in `filtered` is out, by item (#3887). */
  whyOut: ReadonlyMap<string, AdmissionWhy>;
}

/** Enough of the diff to read in a log; the whole of it is returned to the caller. */
const DIFF_LINES = 20;

// =============================================================================
// The museum's own tail
// =============================================================================

/** Whether a work can admit a venue: any of them, or the one named. */
type Admits = (work: PoolWork, venue?: string) => boolean;

/**
 * Venues worth putting the art test to: those holding at least one work above the iconic
 * threshold, which is to say every venue that could otherwise reach `selectTier1`. A venue whose
 * placements are all sub-iconic was never going to be admitted regardless of what the test says,
 * and running it anyway would put noise on the curation screen for nothing the catalogue loses.
 */
function candidateVenues(
  pool: Map<string, PoolWork>,
  placements: Record<string, string[]>,
  admits: Admits,
): Set<string> {
  const venues = new Set<string>();
  for (const work of pool.values()) {
    for (const venue of placements[work.qid] ?? []) if (admits(work, venue)) venues.add(venue);
  }
  return venues;
}

/**
 * The art test (`artTest.ts`): whether a venue that resolution and folding already settled on is
 * an *art* museum — its art class, a class naming another purpose, its painting share — and the
 * four named entities kept out regardless of what their classes say (`EDITORIAL_OUT`). The
 * site-class veto already ran inside venue resolution: a site with no art class fails
 * `venueVerdict` itself, so it never reaches this stage at all.
 *
 * Decided after folds, not before: a fold can hand a surviving venue works it never itself had a
 * statement for, and the painting share has to be measured on what a venue actually ends up
 * holding, not on what it was named for before its duplicates merged into it.
 */
function applyArtTest(
  pool: Map<string, PoolWork>,
  placements: Record<string, string[]>,
  graph: VenueGraph,
  admits: Admits,
): { placements: Record<string, string[]>; rejected: FilteredEntity[] } {
  const held = heldBy(pool, placements);
  // Every holder of an admitting work is tested, since each counts towards the cap on holders
  // (`placedUnderCap`); one the work's door did not open for is not told it was refused.
  const candidates = candidateVenues(pool, placements, (work) => admits(work));
  const couldEnter = candidateVenues(pool, placements, admits);
  const admitted = new Set<string>();
  const rejected: FilteredEntity[] = [];

  for (const venue of candidates) {
    const name = graph.details.get(venue)?.label ?? venue;
    const editorial = EDITORIAL_OUT[venue];
    if (editorial) {
      if (couldEnter.has(venue)) rejected.push({ externalId: venue, name, why: why('editorial', { note: editorial }) });
      continue;
    }
    const classes = graph.facts(venue)?.classes ?? [];
    const works = (held.get(venue) ?? []).map((w) => ({ sculptural: isSculptural(w.type) }));
    const verdict = artVerdict(classes, works);
    if (verdict.art) {
      admitted.add(venue);
    } else if (couldEnter.has(venue)) {
      rejected.push({ externalId: venue, name, why: verdict.why });
    }
  }

  const kept: Record<string, string[]> = {};
  for (const [work, venues] of Object.entries(placements)) {
    kept[work] = venues.filter((venue) => !candidates.has(venue) || admitted.has(venue));
  }
  return { placements: kept, rejected };
}

// =============================================================================
// What the run hands back
// =============================================================================

/** What a venue holds today with when each work came, then what left it on a stated day (#2622). */
type ArtworksAt = (venue: string) => ProcessedContent[];

function artworksOf(
  pool: Map<string, PoolWork>,
  placements: Record<string, string[]>,
  door: ReadershipDoor | null,
  times: LinkTimes,
  versionOf: SeriesSwap['versionOf'],
  copyAt: CopyAt,
): ArtworksAt {
  const held = heldBy(pool, placements);
  const left = leftBy(pool, times);
  return (venue) => [
    ...(held.get(venue) ?? []).map((work) => {
      const series = versionOf(work.qid, venue);
      return { ...readContent(work, door), linkPeriods: times.at(work.qid, venue), copy: copyAt(work.qid, venue), ...(series.length ? { versionOf: series } : {}) };
    }),
    ...(left.get(venue) ?? []).map(({ work, periods }) => ({ ...readContent(work, door), linkPeriods: periods })),
  ];
}

function buildItems(
  tier: Tier1Result,
  pool: Map<string, PoolWork>,
  graph: VenueGraph,
  door: ReadershipDoor | null,
  artworksAt: ArtworksAt,
): CollectedMuseum[] {
  const items: CollectedMuseum[] = [];

  for (const [venue, iconic] of tier.museums) {
    const row = graph.details.get(venue);
    if (!row || row.lat === null || row.lon === null) continue;
    const admitting = admittingWork(iconic, pool, door);

    items.push({
      qid: venue,
      label: row.label,
      admittedFor: admitting ? { qid: admitting.work.qid, label: admitting.work.label } : undefined,
      ...(admitting?.read && door ? doorArrival(admitting.work, admitting.read) : {}),
      artworks: artworksAt(venue),
      details: {
        museumQid: venue,
        museumLabel: row.label,
        description: row.description,
        lat: row.lat,
        lon: row.lon,
        imageUrl: row.imageUrl,
        stated: row.stated,
        website: row.website,
        articleUrl: row.articleUrl,
      },
    });
  }
  return items.sort((a, b) => b.artworks.length - a.artworks.length);
}

/** The works each venue the run writes works at holds no longer, with the view of when each was there. */
function leftBy(pool: Map<string, PoolWork>, times: LinkTimes): Map<string, Array<{ work: PoolWork; periods: LinkPeriod[] }>> {
  const left = new Map<string, Array<{ work: PoolWork; periods: LinkPeriod[] }>>();
  for (const work of pool.values()) {
    for (const [venue, periods] of times.left(work.qid)) left.set(venue, [...left.get(venue) ?? [], { work, periods }]);
  }
  return left;
}

/**
 * Why a candidate the works pointed at is not in the catalogue.
 *
 * Restricted to candidates an *iconic* work named, plus every fold of a venue that received a
 * work: a rejection that cost the catalogue nothing is noise on the curation screen, and the
 * pool names some 1500 entities. A door's own fold — written when the door walk goes on from a
 * door to the door's door — is not reported: the door held no work and was never proposed, so
 * a line about it would count a loss the catalogue did not have.
 */
function nameFiltered(
  pool: Map<string, PoolWork>,
  statements: Map<string, RawStatement[]>,
  resolution: (qid: string) => Resolution,
  graph: VenueGraph,
  folds: Record<string, Fold>,
  venues: ReadonlySet<string>,
  admits: Admits,
): FilteredEntity[] {
  const nameOf = (qid: string) => graph.details.get(qid)?.label ?? qid;
  const filtered = new Map<string, FilteredEntity>();

  for (const work of pool.values()) {
    if (!admits(work)) continue;
    for (const statement of statements.get(work.qid) ?? []) {
      // An unknown value named no venue to resolve, and a venue the work left is no candidate.
      if (statement.venue === null || statement.ended || !admits(work, statement.venue)) continue;
      const found = resolution(statement.venue);
      if ('venue' in found || filtered.has(statement.venue)) continue;
      filtered.set(statement.venue, {
        externalId: statement.venue,
        name: nameOf(statement.venue),
        why: { code: found.unresolved.code, evidence: { ...found.unresolved.evidence, namedBy: work.label, namedByEditions: work.sitelinks } },
      });
    }
  }

  for (const [qid, fold] of Object.entries(folds)) {
    if (!venues.has(qid)) continue;
    filtered.set(qid, {
      externalId: qid,
      name: nameOf(qid),
      why: why('folded-into', { into: fold.into, intoLabel: nameOf(fold.into), why: fold.kind, metres: fold.metres }),
    });
  }
  return [...filtered.values()];
}

/**
 * Why a museum that held only works nobody can see is not in the catalogue (#868).
 *
 * The Isabella Stewart Gardner Museum was in the world tier for *The Storm on the Sea of
 * Galilee* and *The Concert*, both stolen in 1990. Placed nowhere, they admit nothing, and the
 * sweep would refuse the museum as "this run selected nothing that belongs to it" — true, and
 * useless to the curator reading it. So the tier is asked again over the unseen works alone,
 * where their statements would have put them, and a venue that only they would have admitted is
 * refused with their names and the reason each cannot be seen. A venue the run admits anyway is
 * not reported: it lost a work, not its place.
 *
 * The counterfactual is the whole placement as if the unseen works could be seen — the real
 * placements with the would-be ones laid over them, folded and put to the art test as the real
 * run's are. Whole, because the art test's painting share is measured on what a venue holds
 * (`applyArtTest`): a venue with no art class holding six sub-iconic statues and one unseen
 * iconic painting is not an art museum, and judged on the painting alone it would be. A quarter
 * the editors excluded, or a natural-history museum, was never going to be admitted and is not
 * told its works cannot be seen. The folds are computed over that same counterfactual, not
 * taken from the run: `foldVenues` folds only venues that received a work, and a venue only
 * unseen works name received none — as if seen, a collection housed in a better-known palace
 * folds into the palace, and if the palace is admitted the collection lost a work, not its
 * place. Only the tier is then asked over the unseen works alone.
 */
function unseenLosses(
  pool: Map<string, PoolWork>,
  unseen: Record<string, UnseenWork>,
  placed: Record<string, string[]>,
  rule: VenueRule,
  editionClasses: ReadonlySet<string>,
  admitted: ReadonlySet<string>,
  graph: VenueGraph,
): FilteredEntity[] {
  const asIfSeen: Record<string, string[]> = { ...placed };
  for (const [qid, work] of Object.entries(unseen)) asIfSeen[qid] = work.wouldBe;
  const folds = foldVenues(asIfSeen, graph, rule);
  // Measured on the line alone: an unseen work is reported for what it would
  // have admitted by its fame, and the readership door reads only works a
  // visitor can see.
  const atTheLine = (work: PoolWork) => work.sitelinks >= ICONIC_SITELINKS;
  const { placements: afterArtTest } = applyArtTest(pool, applyFolds(asIfSeen, folds), graph, atTheLine);
  const tier = selectTier1(Object.keys(unseen).map((qid) => {
    const work = pool.get(qid);
    return {
      qid,
      sitelinks: work?.sitelinks ?? 0,
      venues: afterArtTest[qid] ?? [],
      multipleMedium: work?.typeQid != null && editionClasses.has(work.typeQid),
    };
  }));

  const losses: FilteredEntity[] = [];
  for (const [venue, works] of tier.museums) {
    if (admitted.has(venue)) continue;
    const named = works
      .map((qid) => pool.get(qid))
      .filter((work): work is PoolWork => !!work)
      .sort((a, b) => b.sitelinks - a.sitelinks);
    losses.push({
      externalId: venue,
      name: graph.details.get(venue)?.label ?? venue,
      why: why('works-unseen', { works: named.map((work) => work.label), unseen: named.map((work) => unseen[work.qid].reason) }),
    });
  }
  return losses;
}

/** Why a recorded venue no rule named is out: kept out by name, admitted with nowhere to stand, or by what it holds (`whyVenueOut`). */
function unnamedVenueWhy(venue: string, works: readonly PoolWork[], admitted: ReadonlySet<string>, reading: VenueReading): AdmissionWhy {
  if (EDITORIAL_OUT[venue]) return why('editorial', { note: EDITORIAL_OUT[venue] });
  return admitted.has(venue) ? why('no-coordinate') : whyVenueOut(venue, works, reading);
}

function logUnseen(unseen: Record<string, UnseenWork>, nameOf: (qid: string) => string): void {
  const entries = Object.entries(unseen);
  for (const [qid, work] of entries.slice(0, DIFF_LINES)) {
    console.log(
      `${LOG_PREFIX}   unseen ${nameOf(qid)}: ${work.reason}`
      + (work.wouldBe.length ? `, statements name ${work.wouldBe.map(nameOf).join(', ')}` : ''),
    );
  }
  if (entries.length > DIFF_LINES) console.log(`${LOG_PREFIX}   … and ${entries.length - DIFF_LINES} more`);
}

function logDiff(diff: PlacementDiff, nameOf: (qid: string) => string): void {
  console.log(
    `${LOG_PREFIX} Placement diff: ${diff.moved.length} moved, ${diff.gained.length} gained, `
    + `${diff.lost.length} lost, ${diff.dropped.length} dropped`,
  );
  for (const move of diff.moved.slice(0, DIFF_LINES)) {
    console.log(
      `${LOG_PREFIX}   moved ${nameOf(move.work)}: `
      + `${move.from.map(nameOf).join(', ')} -> ${move.to.map(nameOf).join(', ')}`,
    );
  }
  for (const work of diff.lost.slice(0, DIFF_LINES)) {
    console.log(`${LOG_PREFIX}   lost ${nameOf(work)}: still in the pool, placed nowhere`);
  }
}

function makeRun(deps: PipelineDeps): QueryRunner {
  return {
    sparql: deps.sparql,
    phase: (message) => deps.onPhase?.(message),
    step: async () => {
      deps.checkCancel?.();
      if (deps.pause) await deps.pause();
    },
  };
}

// =============================================================================
// The pipeline
// =============================================================================

export async function collectTier1Museums(deps: PipelineDeps): Promise<PipelineResult> {
  const run = makeRun(deps);

  let museumClasses = deps.museumClasses ?? await deps.works?.museumClasses();
  if (!museumClasses) {
    run.phase('Fetching the classes a museum can be...');
    museumClasses = await fetchMuseumClasses(run.sparql, () => run.step());
  }

  const rule = museumRule(museumClasses);
  const options: WorksCollectorOptions = {
    ...MUSEUM_WORKS,
    noun: MUSEUM_NOUN,
    rule,
    closure: deps.closure,
    logPrefix: LOG_PREFIX,
  };
  const collected = deps.works ? await worksOf(run, await deps.works.gathered(), options) : await collectWorks(run, options);

  // The second door (ADR-0056): a work below the line the world reads admits
  // its holder as a work at the line does.
  run.phase('Reading what the world reads of the works below the line...');
  const door = deps.openDoor
    ? await deps.openDoor([...collected.pool.values()].map(({ qid, sitelinks }) => ({ qid, sitelinks, venues: collected.afterFolds[qid] ?? [] })))
    : null;
  const admits: Admits = (work, venue) => work.sitelinks >= ICONIC_SITELINKS || openedAt(door, work.qid, venue);

  run.phase('Asking whether each venue is an art museum...');
  const { placements: afterArtTest, rejected: notArt } =
    applyArtTest(collected.pool, collected.afterFolds, collected.graph, admits);

  const tierWorks = new Map([...collected.pool.values()].map((work): [string, TierWork] => [work.qid, {
    qid: work.qid,
    sitelinks: work.sitelinks,
    venues: afterArtTest[work.qid] ?? [],
    multipleMedium: work.typeQid !== null && collected.editionClasses.has(work.typeQid),
    read: openedAt(door, work.qid),
    readOnlyAt: door?.opened.get(work.qid)?.onlyAt,
  }]));
  const tier = selectTier1([...tierWorks.values()]);
  const admitted = new Set(tier.museums.keys());

  // What the admitted museums hold that no class question asked for (#890),
  // read once admission is settled and judged by the pool's own vocabulary.
  // The tier is not asked again: a museum is admitted for a work the pool
  // knows, and an object found from the venue's side is listed on its card.
  const side = await readVenueSide(run, collected, options, {
    admitted,
    handedOver: deps.handOvers,
    articleHoldings: deps.articleHoldings,
    // Named where a work of this kind would keep its badge: what the museums
    // hold below that is the long tail of every collection on Wikidata.
    reportFloor: ICONIC_RELEASE,
  });
  const { pool, statements, graph, editionClasses, resolver, placed, unseen, folds, afterFolds } =
    side.collection;

  // What the run will actually write: a work is only stored as a treasure of a museum this run
  // admits, so the diff has to be measured against the same thing the database will hold. An
  // object read from the venue's side was never put to the art test — its placements are the
  // folded ones — and the same filter keeps it to the museums the test admitted.
  const current: Record<string, string[]> = {};
  for (const [qid, work] of pool) {
    // A pool work the art test placed nowhere that the venue-side read then
    // placed at an admitted museum — by a shelf (ADR-0166) or handed over by
    // another kind (ADR-0112) — has its placement from the read, not the test.
    const readPlaced = work.placedBy === 'shelf' || work.handedBy !== undefined;
    const venues = (readPlaced ? afterFolds[qid] : afterArtTest[qid] ?? afterFolds[qid]) ?? [];
    current[qid] = venues.filter((venue) => admitted.has(venue));
  }
  // Where the run places each work today whatever admits the venue (#3236):
  // the placements before the art test, which asks only whether a venue is
  // an art museum. A venue it refuses still holds the work (the Imperial War
  // Museum, Sargent's *Gassed*); a site or a virtual museum never got this far
  // (`venueVerdict`). An entity kept out by name is left out here too.
  const placedAt = placedWhateverAdmits(pool.keys(), afterFolds, EDITORIAL_OUT);

  // The run writes works at the museums it admits and at every venue this
  // source holds a record of, whether it writes that venue or not (#3236).
  const recorded = deps.recorded ?? new Set<string>();

  // A museum that holds a version of a painting series shows it in place of
  // the series (#1733), and a famous series that stands nowhere brings its
  // versions to theirs. After admission, which reads the series alone.
  const swap = await swapSeriesForVersions(run, { collection: side.collection, current, placedAt, recorded, admitted }, options);
  // The times keep each series placed where it was: one whose version stands
  // for it never left on a date, and its link is withdrawn as any the run no longer writes.
  const times = timesOver(linkTimesOf({
    statements: swap.statements,
    venueOf: (qid) => {
      const venue = swap.resolver.resolve(qid);
      return venue === null ? null : survivorOf(folds, venue);
    },
    placedToday: swap.afterFolds,
    written: swap.current,
    venues: new Set([...admitted, ...recorded]),
  }), swap.inPlace);
  const shownDoor = doorOver(door, swap.seriesOf);
  // Which copy of a print each museum holds (#1733), of all the run writes works at.
  const copyAt = await copiesOf(run, {
    collection: side.collection, resolver: swap.resolver, logPrefix: LOG_PREFIX,
    fileCategories: deps.fileCategories ?? (async () => new Map()),
    writtenAt: (work) => [...swap.current[work] ?? [], ...(swap.placedAt[work] ?? []).filter((venue) => recorded.has(venue))],
  });
  const contentsAt = (at: Record<string, string[]>) => artworksOf(swap.pool, at, shownDoor, times, swap.versionOf, copyAt);
  const items = buildItems(tier, pool, graph, door, contentsAt(swap.current));
  const written = new Set(items.map((item) => item.qid));
  const unwritten = unwrittenVenuesOf(recorded, written, contentsAt(swap.placedAt), EDITORIAL_OUT);
  await withArticles(run, [...items, ...unwritten].flatMap((venue) => venue.artworks));
  // The article a museum with no English one stores (#1964), once the venue
  // side has read the English articles it finds a collection's holdings by (ADR-0166).
  await withPlaceArticles(run, items.flatMap((item) => (item.details ? [item.details] : [])), (details) => details.museumQid);
  const venues = new Set(Object.values(placed).flat());
  // A venue named once: the unseen losses come last, so a venue the resolver or the art test
  // already refused keeps that reason rather than being told its works cannot be seen.
  const filtered = new Map<string, FilteredEntity>();
  for (const entry of [
    ...nameFiltered(pool, statements, resolver.resolution, graph, folds, venues, admits),
    ...notArt,
    ...unseenLosses(pool, unseen, placed, rule, editionClasses, admitted, graph),
  ]) {
    if (!filtered.has(entry.externalId)) filtered.set(entry.externalId, entry);
  }
  // The works admission was asked of, where the run places them: not what a card lists besides, which brought nobody in.
  const heldAt = heldBy(collected.pool, collected.afterFolds);
  const whyOut = new Map([...recorded].filter((venue) => !written.has(venue) && !filtered.has(venue))
    .map((venue) => [venue, unnamedVenueWhy(venue, heldAt.get(venue) ?? [], admitted, { door, tierWorks })]));
  const diff = diffPlacements(previousLessSwapped(deps.previousPlacements, swap.replacedAt), swap.current);

  const nameOf = (qid: string) => swap.pool.get(qid)?.label ?? graph.details.get(qid)?.label ?? qid;
  console.log(
    `${LOG_PREFIX} Admitted ${items.length} museums; ${Object.keys(folds).length} folds, `
    + `${tier.homeless.length} iconic works with no venue, ${tier.shared.length} held too widely, `
    + `${Object.keys(unseen).length} works nobody can see, `
    + `${side.kept.size} works read from the venue's side`,
  );
  logUnseen(unseen, nameOf);
  logDiff(diff, nameOf);

  // What the read kept and the run still writes nowhere: a fresco whose own
  // statements resolve to a church, or to nothing. Reported beside what the
  // vocabulary refused, with the reason the placement gave.
  const elsewhere = keptElsewhere(side, swap.current).map((refusal) => ({
    externalId: refusal.qid,
    name: refusal.label,
    why: holdingWhy(refusal, unseen[refusal.qid]
      ? why('works-unseen', { works: [refusal.label], unseen: [unseen[refusal.qid].reason] })
      : why('placed-at-no-venue', { holder: 'museum' }), nameOf),
  }));
  // A row this run admits is never also a refusal, whichever question refused
  // it — the rule every kind's `filtered` already keeps, kept here too for an
  // object that is also a museum the run writes.
  const refusedContents = [
    ...side.reported.map((refusal) => ({
      externalId: refusal.qid,
      name: refusal.label,
      why: refusedHoldingWhy(refusal, MUSEUM_NOUN, nameOf),
    })),
    ...elsewhere,
  ].filter((entry) => !admitted.has(entry.externalId));

  // The museums are collected by now: a failure to read the questions costs none of them.
  // A series whose versions are placed is no question.
  const unplacedWorks = await unplacedWorksOf(run, { pool, statements, placed: { ...afterFolds, ...swap.broughtTo }, unseen }, (qid) => graph.details.get(qid)?.label)
    .catch((error: unknown) => {
      deps.checkCancel?.();
      console.error('%s The works placed nowhere could not be read:', LOG_PREFIX, error);
      return null;
    });

  return {
    items,
    // Every object the run asked the source about: the pool, and what the
    // venues hold that the pool never asked for, kept or refused.
    fetched: swap.pool.size + side.refused.length,
    filtered: [...filtered.values()],
    refusedContents,
    diff,
    unwritten,
    // A series its versions stand for is seen, as its versions are.
    placedToday: unique([...placedAnywhere(placedAt), ...swap.added]),
    replaced: swap.replaced,
    unplacedWorks,
    whyOut,
  };
}
