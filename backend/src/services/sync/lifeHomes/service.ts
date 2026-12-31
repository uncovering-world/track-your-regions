/**
 * Famous people's houses (source 15, ADR-0293), the second source of Famous
 * people's places: the house itself, keyed by its Wikidata item. A marker on a
 * wall leads to a famous person's place only where somebody put one up; this
 * source finds the flat in Mexico City and the museum in Klushino by the
 * person's own data and by what the house's Wikipedia article says.
 *
 * A run computes the whole membership again: the buildings the listed people's
 * statements name (`statements.ts`), the places that may be a home
 * (`candidates.ts`), their articles (`articleStore.ts`), what each
 * says of the people it names (`whose.ts`), whose house each is (`choice.ts`), and
 * whether the article means that person or a namesake and what they did there
 * (`namesakes.ts`). What it does not choose leaves by the
 * ordinary sweep (ADR-0024), except a held house it could not read, which
 * stands (`FetchResult.unread`).
 *
 * The articles come from the copy cut from Wikimedia's weekly search indexes
 * (ADR-0300), and without a whole one the run does not start, nor without the copy
 * of what Commons says of its pictures (`needCommonsCopy`). Every answer is
 * kept as it comes, so a run cancelled, cut off or stopped by its own limit
 * (`RUN_LIMIT_USD`) goes on from there the next time.
 *
 * A house another kind already holds is the same place with one more record
 * (ADR-0143), and a person's marker within 150 m becomes the house
 * (`controllers/experience/lifeHouseJoin.ts`). It runs alone, never in the place pass.
 *
 * Each house gets the address Wikidata gives it and the one the map gives the
 * marker at it (`houseAddresses.ts`, ADR-0312). Neither waits for a curator,
 * and neither is a change of the place in the run's report.
 *
 * It reads no dates of a house: one pulled down is still where somebody lived
 * (ADR-0293 decision 8).
 */

import { pool } from '../../../db/index.js';
import { readFamousPeople, type ListedPerson } from '../../famousPeople/people.js';
import type { ActsReading } from '../../jev/actsQuestion.js';
import { runSpend, usdOfTokens, type RunSpend } from '../../jev/jevSpend.js';
import { withPlaceArticles } from '../articleChoice.js';
import { creditsForRun } from '../commonsCredits.js';
import { creditToWrite, readStoredCredits, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import { upsertExperienceRecord } from '../experienceUpsert.js';
import { liveSparql } from '../landmarkSyncService.js';
import { refreshPortraits } from '../places/personPortraits.js';
import { whoTheyWere, type WhoTheyWere } from '../places/whoTheyWere.js';
import { latestArticles } from '../../dumps/houseArticles/articleTables.js';
import { subsetPlacedPoolOfIds } from '../subset/publicArt.js';
import { subsetRunner } from '../subset/reader.js';
import { subsetRunDoor, unreadOnSubset, wikidataReadDay } from '../subset/runDoor.js';
import type { FetchResult, ProcessItemResult, SyncRunContext, SyncServiceConfig, UnnamedRow } from '../syncContract.js';
import { orchestrateSync } from '../syncOrchestrator.js';
import { isGone, whyPlacesOut } from '../unnamedPlaces.js';
import type { SyncProgress, SyncRunOptions } from '../types.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import { delay, isQid, SPARQL_DELAY_MS } from '../wikidataUtils.js';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import {
  LIFE_ACTS, LIFE_HOMES_SOURCE_ID, LIFE_HOUSE, LIFE_MARKERS_SOURCE_ID, lifeOf, type CommemoratedSubject, type Commemorates,
} from '@tyr/shared/commemorates';
import { typeValues } from '@tyr/shared/placeTypes';
import { placesOfSource, type House, type JoinMarkers, type LifePlace } from '../lifeMarkers/houses.js';
import { heldLifePlace, livesAfter, madeOf } from '../lifeMarkers/lifePlace.js';
import { creditedPicture, NO_PLACE_PHOTOS, photosOfPlaces, placePhotosTally, type PlacePhotos } from '../lifeMarkers/placePhotos.js';
import { needCommonsCopy } from '../lifeMarkers/photoStore.js';
import { studiedOnly, type Studied } from '../lifeMarkers/studies.js';
import { articleOf, databaseArticles, type ArticleStore } from './articleStore.js';
import { isTheirMuseum, type ChosenHome, type HeldHomes, type HomeLife, type HomePlace } from './choice.js';
import { addressesOfHouses, NO_ADDRESSES, renewOtherAddresses, writeHouseAddresses, type HouseAddresses } from './houseAddresses.js';
import { homeKey } from './homeText.js';
import { chooseCheckedHomes, type CheckedHomes } from './namesakes.js';
import { candidateHomes, heldHomes } from './pool.js';
import { databaseHomeReadings, type HomeReadingStore } from './readingStore.js';
import { namesOfPeople } from './statements.js';
import { whoseHomes, type WhoseHomes } from './whose.js';

const LOG_PREFIX = '[Famous People\'s Houses Sync]';

/**
 * The most one run spends on Jev, in US dollars at the full price. Reading every
 * article of the copy cost 0.98 (2026-12-24), so the first reading of a new copy
 * takes a run or two more, and a later run asks only of what changed.
 */
export const RUN_LIMIT_USD = 0.5;

const TYPES = typeValues('famous-peoples-places');

/** What the subset says of a house: its name, where it stands, its picture. */
type HomeFacts = Awaited<ReturnType<typeof subsetPlacedPoolOfIds>>[number] & { lat: number; lon: number };

/** A house the run writes: whose it was, and what the subset says of it. */
export interface WrittenHome extends ChosenHome {
  facts: HomeFacts;
}

/** What reading the articles keeps, and how the run is told and stopped. */
export interface HomeRun {
  articles: ArticleStore;
  readings: HomeReadingStore;
  wikidata: QueryRunner;
  spend: RunSpend;
  isCancelled: () => boolean;
  onPhase: (message: string) => void;
}

/** What the articles say, and which places the run chooses by them and by the people's statements. */
export async function readAndChoose(
  places: readonly HomePlace[], listed: ReadonlyMap<string, ListedPerson>, held: HeldHomes, run: HomeRun,
): Promise<CheckedHomes & Omit<WhoseHomes, 'read' | 'why'>> {
  const { isCancelled, onPhase, spend } = run;
  const jev = { store: run.readings, isCancelled, spend };
  const { read, why: articlesUnread, ...rest } = await whoseHomes(places, {
    store: run.articles, listed, onPhase, namesIn: languages => namesOfPeople(run.wikidata, [...listed.keys()], languages), jev,
  });
  const checked = await chooseCheckedHomes(places, { read, listed, held, unknown: rest.unknown, why: articlesUnread }, {
    ...jev, whoTheyWere,
    onAsked: (asked, of) => onPhase(`Reading what each person did there: ${asked} of ${of}`),
  });
  return { ...checked, ...rest };
}

/** What a run holds between its fetch and its writes. */
interface RunState {
  /** The photos of Commons given the houses Wikidata names no picture of. */
  photos: PlacePhotos;
  credits: Map<string, ImageCredit>;
  stored: Map<string, StoredCredit>;
  acts: ReadonlyMap<string, ActsReading>;
  /** Who each person was and their article, by item. */
  who: ReadonlyMap<string, WhoTheyWere>;
  /** The markers of the kind no house has taken yet, and what joins them with the houses near them. */
  markers: LifePlace[];
  joinMarkers: JoinMarkers;
  addresses: HouseAddresses;
}

/**
 * The chosen houses with what the subset says of each: its English name, or the
 * title of the article it was read by, and its English article, or the one its
 * other editions are chosen from. One with no point on earth is no place to go to.
 */
export async function withFacts(chosen: readonly ChosenHome[]): Promise<WrittenHome[]> {
  const facts = new Map<string, HomeFacts>();
  for (const batch of chunk(chosen.map(({ place }) => place.item), 500)) {
    for (const one of await subsetPlacedPoolOfIds(batch)) {
      const { lat, lon } = one;
      if (one.onEarth && lat !== null && lon !== null) facts.set(one.qid, { ...one, lat, lon });
    }
  }
  await withPlaceArticles(subsetRunner(), [...facts.values()], ({ qid }) => qid);
  return chosen.flatMap((home) => {
    const known = facts.get(home.place.item);
    if (!known) return [];
    const label = isQid(known.label) ? articleOf(home.place.titles)?.title.replace(/ \([^()]*\)$/, '') : known.label;
    return label ? [{ ...home, facts: { ...known, label } }] : [];
  });
}

/**
 * The houses but those where the people only studied (ADR-0294 decision 6): a
 * school stays only as the museum of somebody who went to it. A curator's own
 * word on the acts, and the acts a held place keeps, are weighed as the write
 * weighs them.
 */
export async function withoutStudies(homes: readonly WrittenHome[], acts: RunState['acts']): Promise<{ items: WrittenHome[]; studied: Studied }> {
  const items: WrittenHome[] = [];
  const studied = new Map<string, readonly string[]>();
  for (const home of homes) {
    const held = await heldLifePlace(pool, { sourceId: LIFE_HOMES_SOURCE_ID, ref: home.place.item });
    const lives = livesAfter(held, { via: LIFE_HOUSE, subjects: subjectsOfHome(home, { acts, who: new Map() }) });
    if (!studiedOnly(lives) || isTheirMuseum(home)) items.push(home);
    else studied.set(home.place.item, lives.map(({ label }) => label));
  }
  return { items, studied };
}

function runOf(progress: SyncProgress): HomeRun {
  const live = liveSparql(progress);
  return {
    articles: databaseArticles,
    readings: databaseHomeReadings,
    wikidata: {
      sparql: live,
      phase: (message) => { progress.statusMessage = message; },
      step: async () => {
        if (progress.cancel) throw new Error('Sync cancelled');
        await delay(SPARQL_DELAY_MS);
      },
    },
    spend: runSpend(RUN_LIMIT_USD),
    isCancelled: () => progress.cancel,
    onPhase: (message) => { progress.statusMessage = message; },
  };
}

async function fetchHomes(state: RunState, progress: SyncProgress): Promise<FetchResult<WrittenHome>> {
  if (!await subsetRunDoor(LIFE_HOMES_SOURCE_ID, progress)) {
    throw new Error('Famous people\'s houses are read from the local Wikidata subset: switch the source to it, then start this sync again');
  }
  if (!(await latestArticles())?.readable) {
    throw new Error('The copy of the articles about houses is missing or not whole: start its build under Public Dumps, then start this sync again');
  }
  await needCommonsCopy();
  const run = runOf(progress);
  const listed = readFamousPeople();
  const [held, gone] = [await heldHomes(), await unreadOnSubset(LIFE_HOMES_SOURCE_ID)];
  // What the subset does not hold it says nothing about: such a house stands.
  for (const { externalId } of gone) held.delete(externalId);
  const places = await candidateHomes(listed, held, run);
  const { chosen, standing, waiting, articles, noArticle, unknown, namesakes, posts, undrawn, acts, who, actsUnread, why: unreadWhy } = await readAndChoose(places, listed, held, run);
  if (progress.cancel) throw new Error('Sync cancelled');
  state.acts = acts;
  state.who = who;
  const homes = await withFacts(chosen);
  const { items, studied } = await withoutStudies(homes, acts);
  state.markers = await placesOfSource(LIFE_MARKERS_SOURCE_ID);
  state.stored = await readStoredCredits(LIFE_HOMES_SOURCE_ID);
  state.photos = await photosOfPlaces(LIFE_HOMES_SOURCE_ID, items.filter(({ facts }) => facts.imageUrl === null)
    .map(({ place, facts, lives }) => ({ ref: place.item, lon: facts.lon, lat: facts.lat, people: lives.map(({ person }) => person) })));
  state.credits = await creditsForRun([...items.map(({ facts }) => facts.imageUrl), ...[...state.photos.byRef.values()].map(({ imageUrl }) => imageUrl)], progress);
  const readAt = await wikidataReadDay(LIFE_HOMES_SOURCE_ID);
  const { said, tally } = await addressesOfHouses(items.map(houseOf), listed, state.markers, readAt);
  state.addresses = said;
  if (!progress.dryRun) await renewOtherAddresses(items.map(({ place }) => place.item), readAt);
  progress.lifeHomes = {
    articles, standing: standing.length, waiting, noArticle, unknown: unknown.size, why: unreadWhy, actsUnread, namesakes, posts, undrawn,
    studied: studied.size,
    addresses: tally,
    photos: placePhotosTally(state.photos, state.credits, state.stored),
    calls: run.spend.calls, usd: usdOfTokens(run.spend.inputTokens), limitUsd: run.spend.mostUsd,
  };
  return {
    items,
    fetchedCount: places.length,
    typeVocabulary: TYPES,
    whyOut: rows => whyHomesOut(rows, { places, studied }),
    unread: [...gone, ...standing.map(({ item, titles }) => ({ externalId: item, name: Object.values(titles)[0] ?? item }))],
  };
}

/**
 * Why each house the source holds and the run did not choose is out (#3887):
 * its item gone or with nowhere to stand, a tomb, a place where they only
 * studied, or one nothing read ties to the life of somebody a traveller would
 * come for.
 */
export async function whyHomesOut(
  rows: readonly UnnamedRow[], { places, studied }: { places: readonly HomePlace[]; studied: Studied },
): Promise<Map<string, AdmissionWhy>> {
  const gone = new Map([...await whyPlacesOut(rows, true)].filter(([, reason]) => isGone(reason)));
  const tombs = new Set(places.filter(({ tomb }) => tomb).map(({ item }) => item));
  // A record a curator wrote is no item the run could read of.
  return new Map(rows.filter(({ externalId }) => isQid(externalId)).map(({ externalId }) => {
    const school = studied.get(externalId);
    const reason = gone.get(externalId)
      ?? (tombs.has(externalId) ? why('not-this-kind', { label: 'tomb' }) : null)
      ?? (school ? why('only-studied', { people: school }) : why('no-part-of-life', { readFrom: 'article' }));
    return [externalId, reason];
  }));
}

/** Why the rule admits a house: whose it was, and the best list any of them is on. */
export function homeAdmittedFor({ lives }: Pick<ChosenHome, 'lives'>): AdmissionWhy {
  const lists = new Set(lives.map(({ list }) => list));
  const best = (['world', 'local'] as const).find(list => lists.has(list));
  return why('famous-life', { list: best ?? 'none', people: lives.map(({ person }) => person) });
}

/** What one person did at the house: what the article says, and what their own statements do; null where neither was read. */
function lifeHere({ person, statements, article }: HomeLife, acts: ReadonlyMap<string, ActsReading>): Partial<CommemoratedSubject> {
  const read = article ? acts.get(homeKey(person, article)) : undefined;
  if (article && !read && statements.length === 0) return {};
  const did = new Set([...(read?.acts ?? []), ...statements.map(({ act }) => act)]);
  return lifeOf({ acts: LIFE_ACTS.filter(act => did.has(act)), fromYear: read?.fromYear, untilYear: read?.untilYear });
}

/**
 * The people whose house it was, on a list or not, each with where that was
 * read, who they were, their article and what they did there. What was not
 * read of a person is not said, so the line keeps what it holds.
 */
export function subjectsOfHome(
  { lives }: Pick<ChosenHome, 'lives'>, { acts, who }: Pick<RunState, 'acts' | 'who'>,
): CommemoratedSubject[] {
  return lives.map((life) => {
    const { articleUrl = null, description } = who.get(life.person) ?? {};
    return {
      item: life.person,
      label: life.name,
      articleUrl,
      ...(description ? { description } : {}),
      ...(life.article ? { readFrom: 'article' as const } : { readFrom: 'statement' as const, statement: life.statements[0]?.statement }),
      ...lifeHere(life, acts),
    };
  });
}

const houseOf = ({ facts, place, lives }: WrittenHome): House =>
  ({ externalId: place.item, lon: facts.lon, lat: facts.lat, people: lives.map(({ person }) => person) });

/** Joins the house with the markers that are it, which no later house then takes. Answers whether one waits for the house to be written. */
async function joinWith(state: RunState, house: House, syncLogId: number | null): Promise<boolean> {
  const { left, waiting } = await state.joinMarkers([house], state.markers, syncLogId);
  state.markers = left;
  return waiting.length > 0;
}

/** The house's picture with its credit: the one Wikidata names, else a photo of Commons whose credit names somebody. */
function pictureOfHome(
  { facts, place: { item } }: WrittenHome, { photos, credits, stored }: Pick<RunState, 'photos' | 'credits' | 'stored'>,
): ReturnType<typeof creditedPicture> & { photo: string | null } {
  const given = facts.imageUrl === null ? photos.byRef.get(item) : undefined;
  if (given) {
    const credited = creditedPicture(given, credits, stored.get(item));
    return { ...credited, photo: credited.imageUrl === null ? null : given.file };
  }
  const { imageUrl } = facts;
  return { imageUrl, credit: creditToWrite(imageUrl === null ? undefined : credits.get(imageUrl), stored.get(item), imageUrl), photo: null };
}

async function writeHome(state: RunState, home: WrittenHome, context: SyncRunContext): Promise<ProcessItemResult> {
  const { facts, place: { item } } = home;
  const commemorates: Commemorates = { via: LIFE_HOUSE, subjects: subjectsOfHome(home, state) };
  const house = houseOf(home);
  const waits = !context.dryRun && await joinWith(state, house, context.syncLogId);
  const held = await heldLifePlace(pool, { sourceId: LIFE_HOMES_SOURCE_ID, ref: item });
  const { type, types } = madeOf(held, livesAfter(held, commemorates))!;
  const { imageUrl, credit, photo } = pictureOfHome(home, state);
  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, groundMoved } = await upsertExperienceRecord({
    sourceId: LIFE_HOMES_SOURCE_ID,
    externalId: item,
    // The house's own name; what happened there is put before it where the kind is shown (`db/lifePlaceNames.ts`).
    name: facts.label,
    nameLocal: { en: facts.label },
    subtitle: facts.description,
    description: null,
    type,
    typeVocabulary: TYPES,
    tags: [...types],
    lon: facts.lon,
    lat: facts.lat,
    imageUrl,
    stated: facts.stated,
    admissionWhy: homeAdmittedFor(home),
    metadata: {
      wikidataQid: item,
      sitelinksCount: facts.sitelinks,
      wikipediaUrl: facts.articleUrl,
      website: facts.website,
      ...credit,
    },
    subjects: { commemorates, depicts: null },
    ruleReads: photo === null ? null : { photo },
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt });
  if (waits) await joinWith(state, house, context.syncLogId);
  if (!context.dryRun) {
    if (groundMoved) context.onLocationsChanged(experienceId);
    await writeHouseAddresses(item, state.addresses);
  }
  return { outcome: changeSet.changeType, experienceId: experienceId || null, nameSnapshot, changeSet, returnedFromMissing };
}

/** The source's run, as the orchestrator takes it. */
export function lifeHomesSource(joinMarkers: JoinMarkers): SyncServiceConfig<WrittenHome> {
  const state: RunState = { photos: NO_PLACE_PHOTOS, credits: new Map(), stored: new Map(), acts: new Map(), who: new Map(), markers: [], joinMarkers, addresses: NO_ADDRESSES };
  return {
    sourceId: LIFE_HOMES_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // The rule chooses among the places it reads, so one it no longer names has left the rule, not the ground.
    sourceCompleteness: 'ranked',
    recomputesMembership: true,
    fetchItems: progress => fetchHomes(state, progress),
    processItem: (home, _progress, context) => writeHome(state, home, context),
    afterItems: refreshPortraits,
    getItemName: ({ facts }) => facts.label,
    getItemId: ({ place }) => place.item,
  };
}

/** Run Famous people's houses, as the admin panel starts it, handing it the joining of a marker with its house. */
export async function syncLifeHomes(triggeredBy: number | null, options: SyncRunOptions, joinMarkers: JoinMarkers): Promise<void> {
  await orchestrateSync(lifeHomesSource(joinMarkers), triggeredBy, options);
}
