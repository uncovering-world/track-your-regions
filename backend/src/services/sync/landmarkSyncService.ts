/**
 * Landmark Sync Service — the Public art and the Monuments & memorials sources.
 *
 * Collects the outdoor art and monuments the world knows, in stages
 * (`publicArt/pipeline.ts`), admits what each kind's rule admits and refuses
 * what it refuses with the reason on the row (ADR-0024), keeps Wikidata's
 * answers between runs (ADR-0030), and writes each landmark as one experience
 * at one coordinate, or a work cast more than once as a whole of its casts. No grouping, and no treasures but a street-art place's
 * murals (#2055, `publicArt/streetArtWorks.ts`) — simpler than museums, and
 * since #754 the same shape.
 *
 * Each source is a member of the place pass (ADR-0132, `places/placePass.ts`):
 * the places are gathered once for every source of `PLACE_PASS`, and each of
 * these two decides from its kind's share by its kind's rule
 * (`publicArt/kindRules.ts`) and writes its own kind.
 */

import { readsSubset } from './subset/reader.js';
import { whyPlacesOut } from './unnamedPlaces.js';
import { unreadOnSubset } from './subset/runDoor.js';
import { upsertExperienceRecord } from './syncUtils.js';
import { writeCasts } from '../../db/castWriter.js';
import type { SyncProgress, WikidataLandmark, LandmarkCast, ContentsByKind } from './types.js';
import { getSyncStatus, cancelSync } from './syncOrchestrator.js';
import type {
  CreatedCast, FetchResult, FilteredEntity, ProcessItemResult, SyncRunContext, SyncServiceConfig,
} from './syncContract.js';
import { admittedExternalIds } from './admission.js';
import { withPlaceArticles } from './articleChoice.js';
import { placesOtherSourcesOffer } from './shownElsewhere.js';
import {
  classifyPublicArt, monumentCategoryCandidates, noClassAdmits, PUBLIC_ART_KIND, publicArtVerdictOf, streetArtCandidates,
  type GatheredPublicArt,
} from './publicArt/pipeline.js';
import { categoryWhy, filedAsMonument, readMonumentCategories } from './publicArt/monumentCategories.js';
import type { FiledAsMonument } from './publicArt/publicArtTest.js';
import { mergeSurroundings, surroundingsReader, type SurroundingsKind, type SurroundingsReader } from './places/surroundingsTier.js';
import { refuseNeverBuilt, structureEnd, workEnd, type EndRule } from './places/gone.js';
import type { LifetimeReading } from './places/lifetime.js';
import { MONUMENTS_KIND_ID, START_READINGS } from './places/kindStarts.js';
import { attachMakers, worksBeside } from './places/attachMakers.js';
import { commemorationWiki, readCommemorates } from './places/commemorates.js';
import { CLAUDE_LEAD_MODEL } from '../ai/leadDedicationModels.js';
import { leadDedicationReader, settleUnavailableMark } from './places/leadDedication.js';
import { lineCheck, lineCheckTally, type LineCheck } from './places/lineCheck.js';
import { lineAnswerStore } from './places/lineCheckStore.js';
import { settledLines } from './curatorLines.js';
import type { SubjectReading } from './subjectWrites.js';
import { worldHistory, type WorldHistory } from './places/worldMemory.js';
import { readStreetArt } from './publicArt/streetArtPlaces.js';
import { streetArtContents, type PlaceContents } from './publicArt/streetArtWorks.js';
import { shareOf, type GatheredPlaces, type PlaceGather } from './places/gather.js';
import { PUBLIC_CLOCK_CLASSES, STREET_ART_CLASSES, type PublicArtTrees } from './publicArt/classes.js';
import type { SparqlFn } from './wikidataQueries.js';
import { MONUMENTS_RULE, PUBLIC_ART_RULE, typeByDepicted, type KindRule } from './publicArt/kindRules.js';
import { PUBLIC_ART_SOURCES } from './passes.js';
import { SUBJECT_LINE_SOURCE_IDS } from '@tyr/shared/commemorates';
import { withCache, type CacheDescriptor } from './wikidataCache.js';
import {
  WaitBudget,
  SPARQL_WAIT_BUDGET_MS,
  wikidataDoor,
} from './wikidataUtils.js';
import type { SparqlBinding } from './wikidataUtils.js';
import {
  readStoredCredits,
  creditToWrite,
  type ImageCredit,
  type StoredCredit,
} from './imageCredit.js';
import { creditsForRun } from './commonsCredits.js';
import { placeAddressStep, type AddressStep } from './wikidataAddresses.js';

const LANDMARK_SOURCE_ID = 3;
const LOG_PREFIX = '[Landmark Sync]';

/**
 * What a source of the place pass decides by: its classifier over the gather,
 * the type vocabulary it files places under, and the tag its places carry
 * beside their type. A place with one point, written the same way whatever
 * its kind: Public art's and Monuments & memorials' here, every other place
 * kind's in its own `kind.ts`.
 */
export interface PlaceClassifier {
  /**
   * Decide from the gather; `admitted` is what the source holds as admitted
   * before the run, `sparql` the door the gather was read through, for what a
   * classifier asks beyond it, and `history` what the source's world tier last
   * read, for what this run cannot (ADR-0175 decision 6).
   */
  classify(gathered: GatheredPlaces, admitted: ReadonlySet<string>, sparql: SparqlFn, history?: WorldHistory): Promise<{
    items: WikidataLandmark[]; fetched: number; filtered: FilteredEntity[]; handOvers?: FilteredEntity[];
  }>;
  types: readonly string[];
  tag: string;
  /** Other things than its classes name the kind's places, as the monuments categories do: a class outside its own is no change of theirs. */
  namedBesideClasses?: true;
  /** The kind's surroundings tier (ADR-0171, #2178), read after the world tier's decision; absent for a kind without one. */
  surroundings?: SurroundingsReader;
  /** What the kind's places hold, where its places hold works: Public art's street-art places (#2055). */
  contents?: PlaceContents;
  /** How the kind reads that a place ended: a structure's (`structureEnd`, #2649) unless it names its own. */
  end?: EndRule;
  /** How the kind reads its membership's own start, where it reads one: Monuments & memorials' (#3133). */
  begins?: LifetimeReading['begins'];
  /** How the kind reads its places' named uses, where it reads them: a declared kind's (`declaredUses`, #3133). */
  uses?: LifetimeReading['uses'];
  /**
   * A type read from more than the classes, once the tiers and the never-built refusal have
   * decided: Towers files a broadcast mast as a mast from OpenStreetMap's layer (#2275).
   */
  retype?: (items: WikidataLandmark[], sparql: SparqlFn) => Promise<unknown>;
}

/** What a kind of the pass reads beside its rule and the world bars. */
interface ClassifierOptions {
  /**
   * The kind holds the street-art places its entrance names (#2035), reads
   * what their rule asks, and writes the works they hold (#2055).
   */
  streetArt?: boolean;
  /**
   * The kind decides what English Wikipedia's monuments categories alone name
   * (#2171), by its own frame with the category in place of a class.
   */
  monumentCategories?: boolean;
  /**
   * What the kind reads its membership's own start from, where it reads one
   * (`START_READINGS`, #3133): Monuments & memorials offers a memorial from
   * its opening or dedication, not from its building's beginning, so the
   * Valentin submarine pens, built from 1943, are a memorial since 2015.
   */
  begins?: LifetimeReading['begins'];
}


/** What Public art's or Monuments & memorials' rule reads in the surroundings tier beside a survivor's own facts. */
interface SurroundingsContext {
  /** The places a kind outside the two offers a reader (#1444). */
  offered: ReadonlySet<string>;
  /** The survivors the monuments categories alone name, with what the verdict reads of them (#2171). */
  filed: ReadonlyMap<string, FiledAsMonument>;
}

/**
 * Public art or Monuments & memorials in the surroundings tier (ADR-0171, #2178):
 * every item of the kind's classes measured against its surroundings, then the
 * kind's own rule over the survivors, with what holds them and what they
 * depict read by id, as the pool's candidates are judged.
 */
export function publicArtSurroundings(rule: KindRule): SurroundingsKind<PublicArtTrees, SurroundingsContext> {
  const categories = rule === MONUMENTS_RULE;
  return {
    kind: PUBLIC_ART_KIND,
    // Each rule's neighbourhood under its own key: both read one gather kind.
    group: rule.noun,
    // The kind's own classes: Public art's are the sculptural and fountain trees,
    // the public clocks and street art — not the heritage senses of "monument",
    // which its rule refuses by name; Monuments' are every admitting class,
    // since a statue raised to a person is a monument. A victory column that
    // is a statue only below its preferred class enters Public art by the world
    // tier alone, such as the Column of Marcus Aurelius, which is world-tier.
    classesOf: (trees) => (rule === PUBLIC_ART_RULE
      ? new Set([...trees.sculptural, ...trees.fountain, ...Object.keys(PUBLIC_CLOCK_CLASSES), ...Object.keys(STREET_ART_CLASSES)])
      : trees.admitting),
    // What Monuments & memorials measures beside its classes: what the
    // monuments categories named that no class of the kind admits (#2171).
    ...(categories ? { named: (share) => new Set(monumentCategoryCandidates(share as GatheredPublicArt, rule)) } : {}),
    // The type the rule itself files a place under, from its classes alone.
    typeOf: (classes, trees) => rule.type({ classes: [...classes], commemorates: [], genres: [], subjects: [] }, trees),
    context: async (survivors, share, sparql, named) => {
      const offered = await placesOtherSourcesOffer(PUBLIC_ART_SOURCES);
      // A survivor the categories named is decided by them only where no class
      // of the kind admits it now, as in the world tier.
      const byCategory = survivors.map((entity) => entity.qid)
        .filter((qid) => named.has(qid) && noClassAdmits(share as GatheredPublicArt, rule, qid));
      const reading = byCategory.length ? await readMonumentCategories(sparql, byCategory, share.facts) : null;
      const filed = new Map(reading ? byCategory.map((qid) => [qid, filedAsMonument(qid, share.facts.get(qid)?.classes ?? [], reading)]) : []);
      return { offered, filed };
    },
    verdict: (entity, share, { offered, filed }) => {
      const asFiled = filed.get(entity.qid);
      const verdict = publicArtVerdictOf(entity, share as GatheredPublicArt, rule, offered, asFiled);
      return verdict.pass
        ? {
          pass: true, type: verdict.type, artwork: verdict.artwork,
          ...(asFiled ? { why: categoryWhy(asFiled), wikipediaCategories: asFiled.categories } : {}),
        }
        : verdict;
    },
    logPrefix: LOG_PREFIX,
  };
}

/**
 * Public art's and Monuments & memorials' classifier: their kind's rule over
 * the public-art share, then the world bars over the kind's own pool
 * (ADR-0175), with the street-art places where the kind holds them.
 */
function publicArtClassifier(
  rule: KindRule, { streetArt = false, monumentCategories = false, begins }: ClassifierOptions = {},
): PlaceClassifier {
  return {
    // The places a kind outside these two offers a reader, so a work outdoors
    // on a venue no such kind offers stays public art rather than being
    // refused onto no card (#1444).
    classify: async (gathered, admitted, sparql, history) => {
      const share = shareOf(gathered, PUBLIC_ART_KIND);
      const offered = await placesOtherSourcesOffer(PUBLIC_ART_SOURCES);
      const streetArtRead = streetArt
        ? await readStreetArt(sparql, streetArtCandidates(share, rule), share.facts, history?.memory)
        : null;
      const monumentsRead = monumentCategories
        ? await readMonumentCategories(sparql, monumentCategoryCandidates(share, rule), share.facts)
        : null;
      return classifyPublicArt(share, rule, admitted, sparql, offered, { streetArt: streetArtRead, monuments: monumentsRead }, { history });
    },
    types: rule.types,
    tag: 'outdoor',
    namedBesideClasses: true,
    // The surroundings tier (ADR-0171): the cut first over every item of the
    // kind's classes, then the kind's own rule over the few it admits, with
    // what holds them and what they depict read by id.
    surroundings: surroundingsReader(publicArtSurroundings(rule)),
    // A statue or a column houses nothing: its end of existence is its removal
    // unless the item says it stands again (#2280).
    end: workEnd,
    ...(begins ? { begins } : {}),
    ...(streetArt ? { contents: streetArtContents(LANDMARK_SOURCE_ID, LOG_PREFIX) } : {}),
  };
}

/** The classifier each public-art source decides by: Public art alone holds the street-art places. */
const PUBLIC_ART_CLASSIFIERS: Readonly<Record<number, PlaceClassifier>> = {
  [LANDMARK_SOURCE_ID]: publicArtClassifier(PUBLIC_ART_RULE, { streetArt: true }),
  6: publicArtClassifier(MONUMENTS_RULE, { monumentCategories: true, begins: START_READINGS[MONUMENTS_KIND_ID] }),
};

/** The surroundings tier a public-art source decides by: its classifier's, the one its run reads. */
export function publicArtSurroundingsReader(sourceId: number): SurroundingsReader {
  const reader = PUBLIC_ART_CLASSIFIERS[sourceId]?.surroundings;
  if (!reader) throw new Error(`Source ${sourceId} is no public-art source of the pass`);
  return reader;
}

/**
 * A source's credits for its run's photographs, keyed by image URL, and what
 * each of its landmarks' rows already says, so a failed credit pass erases
 * nothing.
 *
 * Held for the run, like the UNESCO run's Wikipedia links: the orchestrator
 * hands `processItem` one landmark at a time, and asking Commons per landmark
 * would be 200 requests where four will do.
 */
interface RunCredits {
  fetched: Map<string, ImageCredit>;
  stored: Map<string, StoredCredit>;
}

/** What one source of the pass keeps for its run: its credits, and what Wikidata and the map say of its places' addresses. */
interface RunFacts {
  credits: RunCredits;
  addresses: AddressStep;
}

/** This run's credit, or the one already stored. The rule lives in `imageCredit.ts`. */
function creditPatch(
  credits: RunCredits, externalId: string, imageUrl: string | null,
): { imageCredit?: ImageCredit | null } {
  return creditToWrite(
    imageUrl ? credits.fetched.get(imageUrl) : undefined,
    credits.stored.get(externalId),
    imageUrl,
  );
}

/**
 * The live service with nothing kept: what a run on the subset asks about
 * what the subset in place does not hold (`publicArt/subjects.ts`). An
 * answer kept here would be read back into a later run on the subset, which
 * no run may mix in (ADR-0119). `budget` is the run's wait budget, or one
 * of its own.
 */
export function liveSparql(
  progress: SyncProgress, budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS),
): (query: string, descriptor?: CacheDescriptor) => Promise<SparqlBinding[]> {
  const door = wikidataDoor(progress, budget, LOG_PREFIX);
  // The descriptor names a cache entry, and there is none to name.
  return (query) => door(query);
}

/**
 * The run's door to Wikidata, with the answers kept.
 *
 * The museum collector's shape (ADR-0030): one wait budget for the whole
 * collection, a cache keyed by the question, and `refreshCache` turning the
 * cache off for one run in both directions — a cache nobody can bypass is a
 * fork of reality. A hit says so on screen, because an admin who cannot tell
 * a cached phase from a fetched one will eventually debug an answer from last
 * week.
 *
 * The pass's gather asks it and keeps its answers under its first source
 * (ADR-0132 decision 5).
 */
export function collectingSparql(
  sourceId: number, progress: SyncProgress, refreshCache: boolean,
): (query: string, descriptor?: CacheDescriptor) => Promise<SparqlBinding[]> {
  return withCache(wikidataDoor(progress, new WaitBudget(SPARQL_WAIT_BUDGET_MS), LOG_PREFIX), {
    sourceId,
    enabled: !refreshCache,
    onHit: (descriptor, rows) => {
      progress.statusMessage = `${descriptor.label}: ${rows} rows, from cache`;
    },
  });
}

/**
 * Whom or what the place commemorates, and the people and figures the work
 * depicts, each the place's own and shown on its card (#2144, #2404, #2436), as
 * Public art's and Monuments & memorials' runs read them for every place they
 * admit: a line no step names anyone on is null, which takes off a line the
 * runs wrote (`subjectWrites.ts`), and one the pass could not read is left
 * as it is. Every other run reads none, and leaves the lines alone while a
 * reading source stands behind them (ADR-0190).
 */
function subjectsOf(sourceId: number, landmark: WikidataLandmark): SubjectReading | undefined {
  if (!SUBJECT_LINE_SOURCE_IDS.includes(sourceId)) return undefined;
  return {
    commemorates: landmark.commemorates ?? null,
    depicts: landmark.depicts ?? null,
    ...(landmark.commemoratesUnread ? { unread: ['commemorates'] as const } : {}),
    ...(landmark.commemoratesDropped ? { dropped: landmark.commemoratesDropped } : {}),
    ...(landmark.commemoratesChecked ? { checked: true } : {}),
  };
}

/**
 * Upsert a landmark as an experience + experience_location, in the kind
 * `sourceId` fills.
 */
async function upsertLandmarkExperience(
  sourceId: number,
  classifier: PlaceClassifier,
  { credits, addresses }: RunFacts,
  landmark: WikidataLandmark,
  context: SyncRunContext,
): Promise<ProcessItemResult> {
  const imageUrl = landmark.imageUrl || null;

  const metadata = {
    wikidataQid: landmark.qid,
    sitelinksCount: landmark.sitelinks,
    // Not `type` here: the column is the type, and storing it twice made every
    // run propose the same change twice — 124 of 1,685 public-art proposals on
    // the development catalogue carried both (#814). Migration 044 cleared the
    // key from the stored rows.
    wikipediaUrl: landmark.articleUrl || null,
    website: landmark.website || null,
    // `creator` is who made the sculpture; this is who photographed it. Two
    // different people, and only one of them has ever been named on the card.
    //
    // What this run fetched, or the row's own credit where the picture has not
    // changed. Resent rather than omitted, because the upsert replaces the whole
    // metadata object — a key left out is a key dropped. See `creditToWrite`.
    ...creditPatch(credits, landmark.qid, imageUrl),
  };

  // A work cast more than once is a whole of its casts (ADR-0232 decision 4):
  // each cast a place of its own (`writeCasts` below), and the work none, with
  // no coordinate of its own. The item's kept coordinate is the work's record's
  // view only. A work standing in one place keeps its coordinate unless the
  // source explicitly names that coordinate as a cast.
  const casts = landmark.casts && landmark.casts.length > 0 ? landmark.casts : null;

  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, groundMoved } = await upsertExperienceRecord({
    sourceId,
    externalId: landmark.qid,
    name: landmark.label,
    nameLocal: { en: landmark.label },
    subtitle: landmark.description,
    description: null,
    type: landmark.type,
    // The kind's own words, so a type the split left outside them is rewritten
    // past the gate rather than asked about (#1807).
    typeVocabulary: classifier.types,
    tags: [classifier.tag, landmark.type],
    lon: landmark.lon,
    lat: landmark.lat,
    // Every class the rule read, and whether an artwork class answered it, for
    // the check that asks what an admitted row is typed as, and the monuments
    // categories that named a place no class of the kind does (#2171): what
    // the entrance keeps it in place by on a run that cannot read them
    // (`heldByCategory`). Kept with the membership (`ruleReads.ts`).
    ruleReads: {
      wikidataClasses: landmark.classes,
      answeredArtwork: landmark.artwork,
      ...(landmark.wikipediaCategories ? { wikipediaCategories: landmark.wikipediaCategories } : {}),
    },
    // The tier that admitted it (ADR-0171).
    tier: landmark.tier ?? 'world',
    // Why the rule admits it, written on the membership as its code and evidence.
    admissionWhy: landmark.admissionWhy ?? null,
    imageUrl,
    stated: landmark.stated,
    metadata,
    subjects: subjectsOf(sourceId, landmark),
    // Who made it and in what role, as the pass's gather read its item (#2651).
    makers: landmark.makers,
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt });

  let contents: ContentsByKind | undefined;
  let castsCreated: CreatedCast[] = [];
  if (!context.dryRun) {
    const run = { syncLogId: context.syncLogId, sourceId };
    if (casts) castsCreated = await writeWorkOfCasts(experienceId, casts, run, context.onLocationsChanged);
    else await writeWorkInOnePlace(experienceId, groundMoved, run, context.onLocationsChanged);
    await addresses.write(landmark.qid);
    // What a street-art place holds (#2055); the floor's verdict goes with the
    // run's id, as a museum's does.
    const treasures = await classifier.contents?.write(experienceId, landmark.qid, context, credits.fetched);
    if (treasures) contents = { treasures };
  }

  return {
    outcome: changeSet.changeType,
    // 0 is a trial run's answer for a place that is not there yet and would
    // violate the FK; a real id is worth keeping even in a trial run.
    experienceId: experienceId || null,
    nameSnapshot,
    changeSet,
    returnedFromMissing,
    contents,
    // The casts given a place of their own, which the run counts as created (#2790).
    ...(castsCreated.length > 0 ? { castsCreated } : {}),
  };
}

/** The run a cast's place and record are written on: its log and its source. */
type CastRun = { syncLogId: number | null; sourceId: number };

/**
 * A work cast more than once (ADR-0232 decision 4): its casts' places and
 * records (`writeCasts`), each cast's place at the coordinate its statement
 * gives and its record holding that view, a cast no longer read ended. Answers
 * the casts this write gave a place.
 */
async function writeWorkOfCasts(
  workId: number, casts: readonly LandmarkCast[], run: CastRun, onLocationsChanged: (placeId: number) => void,
): Promise<CreatedCast[]> {
  const written = await writeCasts(workId, casts, run);
  if (!written) return [];
  for (const cast of written.standing.filter(standing => standing.moved)) onLocationsChanged(cast.placeId);
  return written.standing.filter(cast => cast.created)
    .map(cast => ({ experienceId: cast.placeId, externalId: cast.key, name: cast.name }));
}

/**
 * A work standing in one place: its coordinate is the place's own, written by
 * the upsert, and the casts of a work it no longer reads as cast more than once
 * end (`writeCasts` with none), which gives the work its own ground back.
 */
async function writeWorkInOnePlace(
  workId: number, groundMoved: boolean, run: CastRun, onLocationsChanged: (placeId: number) => void,
): Promise<void> {
  const ended = await writeCasts(workId, [], run);
  if (groundMoved || (ended?.left.length ?? 0) > 0) onLocationsChanged(workId);
}

/**
 * Whom or what each admitted place commemorates and the people and figures
 * it depicts, onto its item, and Public art's plain sculpture that
 * shows one made a religious statue (#2279, `typeByDepicted`).
 */
async function readWhatEachCommemorates(items: WikidataLandmark[], sourceId: number, sparql: SparqlFn, progress: SyncProgress): Promise<void> {
  progress.statusMessage = 'Reading whom or what each place commemorates...';
  const reader = await leadDedicationReader(() => progress.cancel);
  // A line a curator wrote or confirmed is theirs, and nothing is asked about it (ADR-0295 decision 6).
  const check = reader && lineCheck(reader, lineAnswerStore, await settledLines(sourceId, items.map((item) => item.qid)));
  const readings = await readCommemorates(items, sparql, await commemorationWiki(progress), reader, check);
  for (const item of items) {
    const reading = readings.get(item.qid);
    if (reading?.commemorates) item.commemorates = reading.commemorates;
    if (reading?.depicts) item.depicts = reading.depicts;
    if (readings.unread.has(item.qid)) item.commemoratesUnread = true;
    if (check) Object.assign(item, checkedOf(check, item.qid));
    if (sourceId === LANDMARK_SOURCE_ID) item.type = typeByDepicted(item.type, Boolean(reading?.religious)) as typeof item.type;
  }
  if (!check) return;
  progress.lineChecks = lineCheckTally(check);
  await settleUnavailableMark(check.reader);
  // A retired model reads nothing, and the run says so rather than ending success (#3086).
  const { unavailable } = check.reader;
  if (unavailable) progress.unavailableModel = unavailableModelOf(unavailable.model, readings.unreadLeads.size);
}

/** What the check said of one place's line, as its item carries it to the write. */
const checkedOf = (check: LineCheck, qid: string): Pick<WikidataLandmark, 'commemoratesDropped' | 'commemoratesChecked'> => ({
  commemoratesDropped: [...check.dropped.get(qid) ?? []],
  ...(check.checked.has(qid) ? { commemoratesChecked: true } : {}),
});

/** What the run says of the retired model `model`, which left `unread` places without a reading. */
const unavailableModelOf = (model: string, unread: number): SyncProgress['unavailableModel'] => ({
  step: 'dedications from article leads',
  // AI Settings picks only the OpenAI half; Claude's is named in the code.
  setting: model === CLAUDE_LEAD_MODEL ? null : 'Dedication from a lead',
  model, unread,
});

/**
 * Decide from the gather, and ask Commons about the pictures of what was
 * admitted.
 *
 * The refusals come back as the run's `filtered`, which is what the
 * orchestrator marks on the rows (ADR-0024); what the source already admits
 * is read first, so the collection's stay line has something to hold.
 */
async function fetchLandmarkItems(
  sourceId: number,
  classifier: PlaceClassifier,
  { credits, addresses }: RunFacts,
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  progress: SyncProgress,
): Promise<FetchResult<WikidataLandmark>> {
  credits.fetched = new Map();
  credits.stored = await readStoredCredits(sourceId);
  // The world tier's rows alone, so the bars' stay share never holds a row
  // the surroundings tier admitted (#2178); the surroundings tier's are its own step's.
  const admitted = await admittedExternalIds(sourceId, undefined, 'world');

  const { gathered, sparql, run, surroundings: surroundingsPool } = await gather(progress);
  // What the source's world tier last read, for what this run cannot (ADR-0175 decision 6).
  const history = await worldHistory(sourceId, progress.logId);
  const { items, fetched, filtered, handOvers } = await classifier.classify(gathered, admitted, sparql, history);
  // The surroundings tier after the world tier has decided (ADR-0171, #2178): what
  // the world bars left out, measured against its surroundings.
  let spareTier: 'surroundings' | undefined;
  if (classifier.surroundings) {
    const surroundingsHeld = await admittedExternalIds(sourceId, undefined, 'surroundings');
    const pool = await surroundingsPool();
    await history.keepSurroundings(pool);
    const surroundings = await classifier.surroundings.arrivals(
      run, sparql, gathered, new Set(items.map((item) => item.qid)), pool, surroundingsHeld, history.memory,
    );
    mergeSurroundings(items, filtered, surroundings, (item) => item.qid, surroundingsHeld);
    // Not read this run (`surroundings.skipped`): its rows stay as they are.
    if (surroundings.skipped) spareTier = 'surroundings';
  }
  // A place Wikidata says was never built is refused whichever tier admitted it (#2259); one
  // that stood and went, a work removed or destroyed among them, is not: its periods say it
  // ended (#2280, #2649).
  await refuseNeverBuilt(items, filtered, sparql, { id: (item) => item.qid, name: (item) => item.label, type: (item) => item.type }, LOG_PREFIX);
  await classifier.retype?.(items, sparql);
  // Who made each admitted place, read once for the pass whichever kind asked (#2651).
  await attachMakers(items, { gathered, run }, await worksBeside(sourceId));
  // Whom or what each admitted place commemorates, and the people and figures
  // it depicts, once the kinds have decided (#2144, #2404, #2436): Public
  // art's and Monuments & memorials' alone. Every other kind leaves the lines.
  if (SUBJECT_LINE_SOURCE_IDS.includes(sourceId)) await readWhatEachCommemorates(items, sourceId, sparql, progress);
  // What the admitted places hold, read before the first is written, so the
  // coverage floor is measured over the whole run (ADR-0044).
  const held = await classifier.contents?.read(items, sparql, progress);
  // The article a place with no English one stores (#1964), once every step
  // that reads its English article, the leads and the categories, has read it.
  await withPlaceArticles(run, items, (item) => item.qid);

  // After the decision, so the credit pass asks about the rows that will exist
  // rather than every candidate the pool named. Its own patience: the
  // collection's is spent by the time this runs.
  credits.fetched = await creditsForRun([...items.map((l) => l.imageUrl), ...(held?.imageUrls ?? [])], progress);

  await addresses.read(items.map(({ qid, lon, lat, casts }) => ({ item: qid, lon, lat, inSeveralPlaces: Boolean(casts?.length) })), readsSubset(sparql), progress);

  // What the subset cannot read is left as it is, not read as gone.
  const unread = readsSubset(sparql) ? await unreadOnSubset(sourceId) : undefined;
  return {
    items, fetchedCount: fetched, filtered, handOvers, unread, typeVocabulary: classifier.types,
    ...(spareTier ? { spareTier } : {}),
    whyOut: (rows) => whyPlacesOut(rows, readsSubset(sparql), classifier.namedBesideClasses ? null : classifier.surroundings?.classes(gathered) ?? null),
    ...(held ? { withdrawalSkippedReason: held.withdrawalSkippedReason } : {}),
  };
}

/** One public-art source of the pass: its kind's rule, writing the kind `sourceId` fills. */
export function publicArtSource(
  sourceId: number,
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
): SyncServiceConfig<WikidataLandmark> {
  return placeSource(sourceId, gather, PUBLIC_ART_CLASSIFIERS[sourceId]);
}

/** One source of the pass whose places have one point: its classifier, writing the kind `sourceId` fills. */
export function placeSource(
  sourceId: number,
  gather: (progress: SyncProgress) => Promise<PlaceGather>,
  classifier: PlaceClassifier,
): SyncServiceConfig<WikidataLandmark> {
  const facts: RunFacts = { credits: { fetched: new Map(), stored: new Map() }, addresses: placeAddressStep(sourceId) };
  return {
    sourceId,
    logPrefix: LOG_PREFIX,
    // A fame line over a pool, so absence from a run says the row fell below
    // it or stopped passing the rule — nothing about whether it still stands.
    sourceCompleteness: 'ranked',
    // Every run recomputes the whole membership from the whole pool rather than
    // fetching a published list, so absence from the admitted set is this
    // source's own decision and belongs on the admission axis (ADR-0024).
    recomputesMembership: true,
    // Nothing appends to the orchestrator's error list any more: a collection
    // that fails throws, and fails the run.
    fetchItems: (progress) => fetchLandmarkItems(sourceId, classifier, facts, gather, progress),
    processItem: (landmark, _progress, context) => upsertLandmarkExperience(sourceId, classifier, facts, landmark, context),
    // Each place's lifetime, from its own item, with the end the kind's rule reads (#1719, #2649).
    lifetimeItem: (lm) => lm.qid,
    lifetimeType: (lm) => lm.type,
    lifetimeReading: {
      end: classifier.end ?? structureEnd,
      ...(classifier.begins ? { begins: classifier.begins } : {}),
      ...(classifier.uses ? { uses: classifier.uses } : {}),
    },
    getItemName: (lm) => lm.label,
    getItemId: (lm) => lm.qid,
  };
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Get current landmark sync status
 */
export function getLandmarkSyncStatus() {
  return getSyncStatus(LANDMARK_SOURCE_ID);
}

/**
 * Cancel running landmark sync
 */
export function cancelLandmarkSync() {
  return cancelSync(LANDMARK_SOURCE_ID);
}
