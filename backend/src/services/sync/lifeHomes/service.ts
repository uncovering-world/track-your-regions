/**
 * Famous people's houses (source 15, ADR-0293), the second source of Famous
 * people's places: the house itself, keyed by its Wikidata item. A marker on a
 * wall leads to a famous person's place only where somebody put one up; this
 * source finds the flat in Mexico City and the museum in Klushino by the
 * person's own data and by what the house's Wikipedia article says.
 *
 * A run computes the whole membership again: the buildings the listed people's
 * statements name (`statements.ts`), the places that may be a home
 * (`candidates.ts`), their articles (`articles.ts`, kept between runs), what each
 * says of the people it names (`whose.ts`), whose house each is (`choice.ts`) and
 * what they did there (`reading.ts`). What it does not choose leaves by the
 * ordinary sweep (ADR-0024), except a held house it could not read, which
 * stands (`FetchResult.unread`).
 *
 * The first run reads about ten thousand articles and takes hours. Every
 * article and every answer is kept as it comes, so a run cancelled or cut off
 * goes on from there the next time.
 *
 * A house another kind already holds is the same place with one more record
 * (ADR-0143), and a person's marker within 150 m becomes the house
 * (`controllers/experience/lifeHouseJoin.ts`). It runs alone, never in the place pass.
 *
 * It reads no dates of a house: one pulled down is still where somebody lived
 * (ADR-0293 decision 8).
 */

import { sourcePlacesSql } from '../../../db/membership.js';
import { pool } from '../../../db/index.js';
import { readFamousPeople, type ListedPerson } from '../../famousPeople/people.js';
import type { ActsReading } from '../../jev/actsQuestion.js';
import { withPlaceArticles } from '../articleChoice.js';
import { creditToWrite, fetchCommonsCredits, readStoredCredits, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import { upsertExperienceRecord } from '../experienceUpsert.js';
import { liveSparql } from '../landmarkSyncService.js';
import { whoTheyWere, type WhoTheyWere } from '../places/whoTheyWere.js';
import { subsetPlacedPoolOfIds } from '../subset/publicArt.js';
import { subsetRunner } from '../subset/reader.js';
import { subsetRunDoor, unreadOnSubset } from '../subset/runDoor.js';
import type { FetchResult, ProcessItemResult, SyncRunContext, SyncServiceConfig } from '../syncContract.js';
import { orchestrateSync } from '../syncOrchestrator.js';
import type { SyncProgress, SyncRunOptions } from '../types.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import { CATEGORY_WAIT_BUDGET_MS } from '../wikipediaCategories.js';
import { delay, isQid, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, waitMessage, WIKIDATA_USER_AGENT } from '../wikidataUtils.js';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import {
  LIFE_ACTS, LIFE_HOMES_SOURCE_ID, LIFE_HOUSE, LIFE_MARKERS_SOURCE_ID, lifeOf, type CommemoratedSubject, type Commemorates,
} from '@tyr/shared/commemorates';
import { typeValues } from '@tyr/shared/placeTypes';
import { placesOfSource, type House, type JoinMarkers, type LifePlace } from '../lifeMarkers/houses.js';
import { heldLifePlace, livesAfter, madeOf } from '../lifeMarkers/lifePlace.js';
import { studiedOnly } from '../lifeMarkers/studies.js';
import { ArticleReader } from './articles.js';
import { articleOf, databaseArticles, type ArticleStore } from './articleStore.js';
import { homePool } from './candidates.js';
import { chooseHomes, isTheirMuseum, type ChosenHome, type HomeChoice, type HomeLife, type HomePlace } from './choice.js';
import { homeKey, type HomePair } from './homeText.js';
import { homePlaces } from './places.js';
import { readHomeActs } from './reading.js';
import { databaseHomeReadings, type HomeReadingStore } from './readingStore.js';
import { buildingsOfLives, namesOfPeople } from './statements.js';
import { editionsOf, languageOfWiki, whoseHomes, type WhoseHomes } from './whose.js';

const LOG_PREFIX = '[Famous People\'s Houses Sync]';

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
  isCancelled: () => boolean;
  onPhase: (message: string) => void;
  onWait?: (wait: Parameters<typeof waitMessage>[1], budget: WaitBudget) => void;
}

/** The items the source knows places by. */
async function heldHomes(): Promise<Set<string>> {
  const { rows } = await pool.query<{ external_id: string }>(
    `SELECT m.external_id FROM ${sourcePlacesSql('e', 'm')} WHERE m.source_id = $1 AND m.external_id ~ '^Q[1-9][0-9]*$'`,
    [LIFE_HOMES_SOURCE_ID],
  );
  return new Set(rows.map(row => row.external_id));
}

/** Every place that may be a home: by the people's statements, by the pool, and those already held. */
export async function candidateHomes(
  listed: ReadonlyMap<string, ListedPerson>, held: ReadonlySet<string>, run: Pick<HomeRun, 'wikidata' | 'onPhase'>,
): Promise<HomePlace[]> {
  const statements = await buildingsOfLives(run.wikidata, [...listed.keys()]);
  run.onPhase('Reading which museums and houses may be somebody\'s home...');
  const homes = await homePool(listed.values());
  return homePlaces([...homes, ...statements.keys(), ...held], statements);
}

/** What the articles say, and which places the run chooses by them and by the people's statements. */
export async function readAndChoose(
  places: readonly HomePlace[], listed: ReadonlyMap<string, ListedPerson>, held: ReadonlySet<string>, run: HomeRun,
): Promise<HomeChoice & Pick<WhoseHomes, 'articles' | 'why'> & { articlesFailed: boolean }> {
  const { isCancelled, onPhase } = run;
  const budget = new WaitBudget(CATEGORY_WAIT_BUDGET_MS);
  const reader = new ArticleReader({
    store: run.articles, wikidata: run.wikidata, onPhase,
    door: { userAgent: WIKIDATA_USER_AGENT, budget, isCancelled, onWait: wait => run.onWait?.(wait, budget) },
  });
  const languages = [...new Set([...editionsOf(places).values()].map(({ wiki }) => languageOfWiki(wiki)))].sort();
  const names = await namesOfPeople(run.wikidata, [...listed.keys()], languages);
  const { read, articles, why: unreadWhy } = await whoseHomes(places, {
    reader, listed, names, onPhase, jev: { store: run.readings, isCancelled },
  });
  return { ...chooseHomes(places, read, listed, held), articles, why: unreadWhy, articlesFailed: reader.failed };
}

/** Each admitted person with the text that says so, for what they did there. */
const pairsOf = (chosen: readonly ChosenHome[]): HomePair[] => chosen.flatMap(({ lives }) =>
  lives.flatMap(({ person, name, article }) => (article ? [{ person, name, article }] : [])));

/** What a run holds between its fetch and its writes. */
interface RunState {
  credits: Map<string, ImageCredit>;
  stored: Map<string, StoredCredit>;
  acts: ReadonlyMap<string, ActsReading>;
  /** Who each person was and their article, by item. */
  who: ReadonlyMap<string, WhoTheyWere>;
  /** The markers of the kind no house has taken yet, and what joins them with the houses near them. */
  markers: LifePlace[];
  joinMarkers: JoinMarkers;
}

async function creditsOf(homes: readonly WrittenHome[], progress: SyncProgress): Promise<Map<string, ImageCredit>> {
  progress.statusMessage = 'Asking Commons who took the pictures...';
  const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  return fetchCommonsCredits(homes.map(({ facts }) => facts.imageUrl), {
    userAgent: WIKIDATA_USER_AGENT,
    budget,
    isCancelled: () => progress.cancel,
    onWait: (wait) => { progress.statusMessage = waitMessage('Commons', wait, budget); },
    pause: () => delay(SPARQL_DELAY_MS),
  });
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
export async function withoutStudies(homes: readonly WrittenHome[], acts: RunState['acts']): Promise<WrittenHome[]> {
  const left: WrittenHome[] = [];
  for (const home of homes) {
    const held = await heldLifePlace(pool, { sourceId: LIFE_HOMES_SOURCE_ID, ref: home.place.item });
    const lives = livesAfter(held, { via: LIFE_HOUSE, subjects: subjectsOfHome(home, { acts, who: new Map() }) });
    if (!studiedOnly(lives) || isTheirMuseum(home)) left.push(home);
  }
  return left;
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
    isCancelled: () => progress.cancel,
    onPhase: (message) => { progress.statusMessage = message; },
    onWait: (wait, budget) => { progress.statusMessage = waitMessage('Wikipedia', wait, budget); },
  };
}

async function fetchHomes(state: RunState, progress: SyncProgress): Promise<FetchResult<WrittenHome>> {
  if (!await subsetRunDoor(LIFE_HOMES_SOURCE_ID, progress)) {
    throw new Error('Famous people\'s houses are read from the local Wikidata subset: switch the source to it, then start this sync again');
  }
  const run = runOf(progress);
  const listed = readFamousPeople();
  const [held, gone] = [await heldHomes(), await unreadOnSubset(LIFE_HOMES_SOURCE_ID)];
  // What the subset does not hold it says nothing about: such a house stands.
  for (const { externalId } of gone) held.delete(externalId);
  const places = await candidateHomes(listed, held, run);
  const { chosen, standing, waiting, articles, why: unreadWhy, articlesFailed } = await readAndChoose(places, listed, held, run);
  const acts = await readHomeActs(pairsOf(chosen), {
    store: run.readings, isCancelled: run.isCancelled,
    onAsked: (asked, of) => run.onPhase(`Reading what each person did there: ${asked} of ${of}`),
  });
  if (progress.cancel) throw new Error('Sync cancelled');
  state.acts = acts.byPair;
  const homes = await withFacts(chosen);
  const items = await withoutStudies(homes, state.acts);
  state.who = await whoTheyWere(items.flatMap(({ lives }) => lives.map(({ person }) => person)));
  state.markers = await placesOfSource(LIFE_MARKERS_SOURCE_ID);
  state.stored = await readStoredCredits(LIFE_HOMES_SOURCE_ID);
  state.credits = await creditsOf(items, progress);
  progress.lifeHomes = {
    articles, standing: standing.length, waiting, why: unreadWhy, articlesFailed, actsUnread: acts.unread, actsWhy: acts.why,
    studied: homes.length - items.length,
  };
  return {
    items,
    fetchedCount: places.length,
    typeVocabulary: TYPES,
    unread: [...gone, ...standing.map(({ item, titles }) => ({ externalId: item, name: Object.values(titles)[0] ?? item }))],
  };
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

/** Joins the house with the markers that are it, which no later house then takes. Answers whether one waits for the house to be written. */
async function joinWith(state: RunState, house: House, syncLogId: number | null): Promise<boolean> {
  const { left, waiting } = await state.joinMarkers([house], state.markers, syncLogId);
  state.markers = left;
  return waiting.length > 0;
}

async function writeHome(state: RunState, home: WrittenHome, context: SyncRunContext): Promise<ProcessItemResult> {
  const { facts, place: { item } } = home;
  const commemorates: Commemorates = { via: LIFE_HOUSE, subjects: subjectsOfHome(home, state) };
  const house = { externalId: item, lon: facts.lon, lat: facts.lat, people: home.lives.map(({ person }) => person) };
  const waits = !context.dryRun && await joinWith(state, house, context.syncLogId);
  const held = await heldLifePlace(pool, { sourceId: LIFE_HOMES_SOURCE_ID, ref: item });
  const { type, types } = madeOf(held, livesAfter(held, commemorates))!;
  const { imageUrl } = facts;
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
    itemPictures: facts.itemPictures,
    admissionWhy: homeAdmittedFor(home),
    metadata: {
      wikidataQid: item,
      sitelinksCount: facts.sitelinks,
      wikipediaUrl: facts.articleUrl,
      website: facts.website,
      ...creditToWrite(imageUrl === null ? undefined : state.credits.get(imageUrl), state.stored.get(item), imageUrl),
    },
    subjects: { commemorates, depicts: null },
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt });
  if (waits) await joinWith(state, house, context.syncLogId);
  if (!context.dryRun && groundMoved) context.onLocationsChanged(experienceId);
  return { outcome: changeSet.changeType, experienceId: experienceId || null, nameSnapshot, changeSet, returnedFromMissing };
}

/** The source's run, as the orchestrator takes it. */
export function lifeHomesSource(joinMarkers: JoinMarkers): SyncServiceConfig<WrittenHome> {
  const state: RunState = { credits: new Map(), stored: new Map(), acts: new Map(), who: new Map(), markers: [], joinMarkers };
  return {
    sourceId: LIFE_HOMES_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // The rule chooses among the places it reads, so one it no longer names has left the rule, not the ground.
    sourceCompleteness: 'ranked',
    recomputesMembership: true,
    fetchItems: progress => fetchHomes(state, progress),
    processItem: (home, _progress, context) => writeHome(state, home, context),
    getItemName: ({ facts }) => facts.label,
    getItemId: ({ place }) => place.item,
  };
}

/** Run Famous people's houses, as the admin panel starts it, handing it the joining of a marker with its house. */
export async function syncLifeHomes(triggeredBy: number | null, options: SyncRunOptions, joinMarkers: JoinMarkers): Promise<void> {
  await orchestrateSync(lifeHomesSource(joinMarkers), triggeredBy, options);
}
