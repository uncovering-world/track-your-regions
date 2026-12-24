/**
 * How the run around the worship collector wires the parts it does not own.
 *
 * The collector has its own tests, the coverage floor has one, and so does the
 * writer the works go to. What none of them can see is the join: that the line
 * comes off the source row before a single query is sent, that the floor is
 * measured over the placements the run read *before* writing and reaches the
 * works writer with this source's id, and that a place is written with the
 * classes and the sitelinks the run learned about it rather than with the
 * bookkeeping it keeps to itself.
 *
 * Everything around the join is mocked: the pipeline, Wikidata, Commons, the
 * upserts. The two things under test are the shape of `fetchItems`'s answer and
 * the arguments `processItem` hands the two writers.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));
vi.mock('./syncOrchestrator.js', () => ({
  orchestrateSync: vi.fn().mockResolvedValue(undefined),
  getSyncStatus: vi.fn(),
  cancelSync: vi.fn(),
}));
vi.mock('./syncUtils.js', () => ({
  upsertExperienceRecord: vi.fn(),
}));
vi.mock('./wikidataCache.js', () => ({
  pruneExpired: vi.fn().mockResolvedValue(0),
  withCache: vi.fn((door: unknown) => door),
}));
vi.mock('./pictureRepair.js', () => ({ writeFoundPicture: vi.fn() }));
// Whether a place still stands is its own module's (`places/gone.test.ts`, #2259); here nothing is gone,
// and no item's statements are read unless a test says so.
vi.mock('./places/gone.js', () => ({
  refuseNeverBuilt: vi.fn(async () => 0), buildingEnd: vi.fn(() => null), fetchStandingFacts: vi.fn(async () => new Map()),
}));
vi.mock('./worship/pipeline.js', () => ({ collectPlacesOfWorship: vi.fn() }));
// What a museum holds is its own module's (`places/heldInMuseum.test.ts`, #2721); here no museum holds anything.
vi.mock('./places/heldInMuseum.js', () => ({
  readAdmittedMuseums: vi.fn(async () => new Map()), refuseHeldInMuseums: vi.fn(async () => 0), statementsThrough: vi.fn(),
}));
// The places come from the pass's gather, which the mocked pipeline never asks; its trees type a cathedral, a mosque, a church and a temple,
// and the one place it read, a fixture's own, is a *templo* of the Catholic faith.
vi.mock('./places/gather.js', () => ({
  shareOf: vi.fn(() => ({ trees: { types: new Map([['cathedral', new Set(['Q2977'])], ['mosque', new Set(['Q32815'])], ['church', new Set(['Q16970'])], ['temple', new Set(['Q44539'])]]) },
    facts: new Map([['Q9450501', { religions: ['Q1841'] }]]),
  })),
}));
// The surroundings tier is its own module's (`surroundingsTier.test.ts`); here it brings nothing.
vi.mock('./places/surroundingsTier.js', async (importOriginal) => ({
  mergeSurroundings: (await importOriginal<typeof import('./places/surroundingsTier.js')>()).mergeSurroundings,
  surroundingsArrivals: vi.fn(async () => ({ items: [], filtered: [] })),
}));
// What the source's world tier last read (ADR-0175 decision 6) is its own module's (`places/worldMemory.ts`).
const history = vi.hoisted(() => ({ memory: { bars: null, readers: new Map(), guided: new Map() }, keep: vi.fn(), keepSurroundings: vi.fn() }));
vi.mock('./places/worldMemory.js', () => ({ worldHistory: vi.fn(async () => history) }));
// The type rule stays real (`worship/worshipTest.test.ts`); only the verdict is the pipeline's.
vi.mock('./worship/worshipTest.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./worship/worshipTest.js')>()), worshipVerdict: vi.fn(),
}));
vi.mock('./worship/places.js', () => ({ WORSHIP_KIND: { name: 'places of worship' } }));
vi.mock('./museum/pipeline.js', () => ({ collectTier1Museums: vi.fn() }));
vi.mock('./museum/queries.js', () => ({ fetchEntityDetails: vi.fn(), isQid: vi.fn(), POOL_MIN_SITELINKS: 10 }));
vi.mock('./pinQuestion.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./pinQuestion.js')>()),
  // The run's questions about a curator's pin read and write the database (#1367).
  pinnedRows: vi.fn().mockResolvedValue([]),
  writePinQuestions: vi.fn().mockResolvedValue(undefined),
}));

// What other kinds handed over (ADR-0102): none here, and nothing recorded.
vi.mock('./handOvers.js', () => ({
  recordHandOvers: vi.fn().mockResolvedValue(0),
  readHandOvers: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock('./admission.js', () => ({ admittedExternalIds: vi.fn().mockResolvedValue(new Set()) }));
// The article a place with no English one stores is `articleChoice.test.ts`'s; here, that the writer stores it.
vi.mock('./articleChoice.js', () => ({ withPlaceArticles: vi.fn(async () => undefined) }));
// The module's own rules (its label languages, its picture choice) stay real;
// only what reaches Wikidata or waits is replaced.
vi.mock('./wikidataUtils.js', async importOriginal => ({
  ...await importOriginal<typeof import('./wikidataUtils.js')>(),
  delay: vi.fn(),
  WaitBudget: class WaitBudget {},
  SPARQL_DELAY_MS: 0,
  SPARQL_WAIT_BUDGET_MS: 0,
  waitMessage: vi.fn(),
  WIKIDATA_USER_AGENT: 'test',
  wikidataDoor: vi.fn(() => vi.fn()),
}));
vi.mock('../dumps/wikidata/subsetTables.js', () => ({
  latestSubset: vi.fn().mockResolvedValue({ dumpDate: '2026-10-05', swappedAt: new Date() }),
  entitiesAreHeld: vi.fn().mockResolvedValue(true),
}));
vi.mock('./museum/treasureWriter.js', () => ({
  upsertVenueTreasures: vi.fn().mockResolvedValue({
    added: [], withdrawn: [], returned: [], changed: [],
  }),
}));
vi.mock('./commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));
vi.mock('./imageCredit.js', () => ({
  readStoredCredits: vi.fn().mockResolvedValue(new Map()),
  readStoredTreasureCredits: vi.fn().mockResolvedValue(new Map()),
  creditToWrite: vi.fn().mockReturnValue({}),
}));

import { pool } from '../../db/index.js';
import type { SyncServiceConfig, SyncRunContext } from './syncContract.js';
import { upsertExperienceRecord } from './syncUtils.js';
import { admittedExternalIds } from './admission.js';
import { withPlaceArticles } from './articleChoice.js';
import { collectPlacesOfWorship, type CollectedPlaceOfWorship } from './worship/pipeline.js';
import { upsertVenueTreasures } from './museum/treasureWriter.js';
import { readsSubset } from './subset/reader.js';
import { standingFactsOf } from './subset/standing.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { worshipSource } from './worshipSyncService.js';
import type { SyncProgress } from './types.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedCollect = collectPlacesOfWorship as unknown as ReturnType<typeof vi.fn>;
const mockedAdmitted = admittedExternalIds as unknown as ReturnType<typeof vi.fn>;
const mockedWriter = upsertVenueTreasures as unknown as ReturnType<typeof vi.fn>;
const mockedUpsert = upsertExperienceRecord as unknown as ReturnType<typeof vi.fn>;

/** Cologne Cathedral, whose Shrine of the Three Kings is what the works door names. */
const COLOGNE = 'Q4176';
const SHRINE = 'Q693472';
/** Ten treasures the catalogue offers at the cathedral, as `readPreviousPlacements` answers. */
const STORED = Array.from({ length: 10 }, (_, i) => ({ work: `Q${1000 + i}`, venue: COLOGNE }));

function place(overrides: Partial<CollectedPlaceOfWorship> = {}): CollectedPlaceOfWorship {
  return {
    qid: COLOGNE,
    label: 'Cologne Cathedral',
    description: 'cathedral in Cologne, Germany',
    lat: 50.9413,
    lon: 6.958,
    imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Cologne.jpg',
    itemPictures: [],
    sitelinks: 96,
    articleUrl: 'https://en.wikipedia.org/wiki/Cologne_Cathedral',
    website: 'https://www.koelner-dom.de/',
    type: 'cathedral',
    classes: ['Q2977', 'Q16970'],
    artworks: [{
      externalId: SHRINE, name: 'Shrine of the Three Kings', treasureType: 'reliquary',
      artists: ['Nicholas of Verdun'], made: { year: 1225, month: null, day: null, span: null, circa: false }, imageUrl: null, sitelinksCount: 17,
    }],
    admittedFor: { qid: SHRINE, label: 'Shrine of the Three Kings' },
    door: 'both',
    ...overrides,
  };
}

function progress(): SyncProgress {
  return {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0,
    created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0,
    filtered: 0, errors: 0, currentItem: '', logId: 51, dryRun: false,
  };
}

/** The source row's own line (ADR-0052), as the seed writes it. */
function lineRow(): { rows: { api_config: unknown }[] } {
  return { rows: [{ api_config: { enterSitelinks: 22, staySitelinks: 18 } }] };
}

/**
 * The config the place pass hands the orchestrator for this source. The
 * pipeline is mocked, so the gather is asked only for the door it read the
 * places through: the live service unless a test says otherwise.
 */
async function configOf(placesDoor: unknown = vi.fn()): Promise<SyncServiceConfig<CollectedPlaceOfWorship>> {
  // No surroundings pool in the spec: the tier is its own module's (`surroundingsTier.test.ts`).
  return worshipSource(vi.fn(async () => ({ gathered: { shares: new Map() }, sparql: placesDoor, surroundings: async () => null })) as never, {});
}

/**
 * The config with the run already past its fetch, which is the only order the
 * orchestrator ever uses: the source row read, the relic line in hand, the
 * collection answered. A writer test needs it because the relics' line reaches
 * the treasure writer from there and the run refuses to write without it
 * (`theRelicLine`) — `archaeologySyncService.test.ts`'s `afterFetch`, for the
 * same reason.
 */
async function afterFetch(
  places: CollectedPlaceOfWorship[] = [place()],
): Promise<SyncServiceConfig<CollectedPlaceOfWorship>> {
  mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
  collected(places);
  const config = await configOf();
  await config.fetchItems(progress(), []);
  return config;
}

/** A collection that admits `items`, with nothing refused and nothing moved. */
function collected(items: CollectedPlaceOfWorship[], fetched = 1200): void {
  mockedCollect.mockResolvedValueOnce({
    items, fetched, filtered: [], diff: { moved: [], gained: [], lost: [], dropped: [] },
  });
}

function wrote(experienceId = 7301): void {
  mockedUpsert.mockResolvedValue({
    experienceId,
    changeSet: {
      changeType: 'unchanged', changedFields: [], significance: null,
      curatedConflicts: [], heldFields: [],
    },
    nameSnapshot: 'Cologne Cathedral',
    returnedFromMissing: false,
    groundMoved: false,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedAdmitted.mockResolvedValue(new Set<string>());
  mockedQuery.mockResolvedValue({ rows: [] });
});

describe('what the worship run fetches', () => {
  it('reads Wikidata from the local subset when the source is switched to it, with no pause (#1461)', async () => {
    mockedQuery.mockImplementation(async (sql: string) => ({
      rows: sql.includes('wikidata_reader') ? [{ wikidata_reader: 'subset' }] : [],
    }));
    mockedQuery.mockResolvedValueOnce(lineRow());
    collected([place()]);

    await (await configOf()).fetchItems(progress(), []);

    const deps = mockedCollect.mock.calls[0][0];
    expect(readsSubset(deps.sparql)).toBe(true);
    expect(deps.pause).toBeUndefined();
  });

  it('leaves what the subset does not hold unread when the pass read its places there, its own switch live (#1820)', async () => {
    const { subsetOnlyDoor } = await import('./subset/reader.js');
    mockedQuery.mockResolvedValueOnce(lineRow());
    collected([place()]);
    const unread = [{ externalId: 'Q130000002', name: 'A chapel newer than the dump' }];
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('wikidata_reader')) return { rows: [{ wikidata_reader: 'live' }] };
      return { rows: sql.includes('NOT EXISTS') ? unread : [] };
    });

    const onSubset = await (await configOf(subsetOnlyDoor())).fetchItems(progress(), []);
    expect(onSubset.unread).toEqual(unread);

    mockedQuery.mockResolvedValueOnce(lineRow());
    collected([place()]);
    const live = await (await configOf()).fetchItems(progress(), []);
    expect(live.unread).toBeUndefined();
  });

  it('reads the line off the source row before collecting, and hands it to the collector', async () => {
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    mockedAdmitted.mockResolvedValue(new Set([COLOGNE]));
    collected([place()]);

    const result = await (await configOf()).fetchItems(progress(), []);

    // The line is the source's, not the pipeline's: a run that used a constant
    // would admit a different catalogue than the panel says it does (ADR-0052).
    const [lineSql, lineParams] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(lineSql).toContain('api_config');
    expect(lineParams).toEqual([4]);
    const deps = mockedCollect.mock.calls[0][0];
    expect(deps.line).toEqual({ enterSitelinks: 22, staySitelinks: 18 });
    // What the source already admits, so the stay line has something to hold.
    expect(deps.admitted).toEqual(new Set([COLOGNE]));
    expect(result.fetchedCount).toBe(1200);
  });

  it('hands the collector what the source\'s world tier last read, for what the run cannot read (ADR-0175 decision 6)', async () => {
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    collected([place()]);
    await (await configOf()).fetchItems({ ...progress(), logId: 913 } as SyncProgress, []);
    const { worldHistory } = await import('./places/worldMemory.js');
    expect(vi.mocked(worldHistory)).toHaveBeenCalledWith(4, 913);
    expect(mockedCollect.mock.calls[0][0].placeWorld).toEqual({ history });
    // The surroundings pool the run read (none in the spec) is kept as the run's own (#3095).
    expect(history.keepSurroundings).toHaveBeenCalledWith(null);
  });

  it('leaves a place the surroundings tier holds as it stands when that tier was not read (ADR-0175 decision 6)', async () => {
    // Hirano Shrine, held by the surroundings tier; the world rule names a refusal of it, and the surroundings step was off.
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    mockedCollect.mockResolvedValueOnce({
      items: [place()], fetched: 1200, diff: { moved: [], gained: [], lost: [], dropped: [] },
      filtered: [{ externalId: 'Q738971', name: 'Hirano Shrine', why: { code: 'below-world-bars', evidence: { editions: 9, readers: 4_000 } } }],
    });
    mockedAdmitted.mockImplementation(async (_source: number, _type?: string, tier?: string) =>
      new Set(tier === 'surroundings' ? ['Q738971'] : [COLOGNE]));
    const { surroundingsArrivals } = await import('./places/surroundingsTier.js');
    vi.mocked(surroundingsArrivals).mockResolvedValueOnce({ items: [], filtered: [], skipped: 'The surroundings tier is switched off' });
    const result = await (await configOf()).fetchItems(progress(), []);
    expect(result.filtered).toEqual([]);
    expect(result.spareTier).toBe('surroundings');
  });

  it('measures the works floor over what it read before writing, and answers with the verdict', async () => {
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: STORED });
    // One of the ten offered treasures placed again: run 42's shape.
    collected([place({ artworks: [{
      externalId: 'Q1000', name: 'Q1000', treasureType: 'reliquary', artists: [], made: null,
      imageUrl: null, sitelinksCount: 30,
    }] })]);

    const result = await (await configOf()).fetchItems(progress(), []);

    expect(result.withdrawalSkippedReason).toContain('1 of the 10 works');
    // The floor and the placement diff are measured against the same map, so
    // they cannot disagree about what the last run left.
    expect(mockedCollect.mock.calls[0][0].previousPlacements).toEqual(
      Object.fromEntries(STORED.map(({ work }) => [work, [COLOGNE]])),
    );
  });

  it('vouches for a run that placed the treasures again', async () => {
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: STORED });
    collected([place({ artworks: STORED.map(({ work }) => ({
      externalId: work, name: work, treasureType: 'reliquary', artists: [], made: null,
      imageUrl: null, sitelinksCount: 30,
    })) })]);

    const result = await (await configOf()).fetchItems(progress(), []);

    expect(result.withdrawalSkippedReason).toBeNull();
  });

  it('types a place by the classes that hold today, read once with what refuses the never built (#3255)', async () => {
    // Q2047700, the Lala Mustafa Pasha Mosque: the pipeline typed it by every class, its cathedral until 1571 among them.
    const { fetchStandingFacts, refuseNeverBuilt } = await import('./places/gone.js');
    const standing = new Map([['Q2047700', standingFactsOf({ P31: [
      { id: 'Q2047700$a', value: 'Q2977', qualifiers: { P582: [{ time: '+1571-00-00T00:00:00Z', precision: 9 }] } },
      { id: 'Q2047700$b', value: 'Q32815', qualifiers: { P580: [{ time: '+1571-00-00T00:00:00Z', precision: 9 }] } },
    ] } as unknown as Record<string, CompactStatement[]>)]]);
    vi.mocked(fetchStandingFacts).mockResolvedValueOnce(standing);
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    collected([place({ qid: 'Q2047700', label: 'Lala Mustafa Pasha Mosque', type: 'cathedral', classes: ['Q2977', 'Q32815'], artworks: [] })]);

    const result = await (await configOf()).fetchItems(progress(), []);

    expect(result.items.map((p) => p.type)).toEqual(['mosque']);
    expect(vi.mocked(fetchStandingFacts)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(refuseNeverBuilt).mock.calls[0][2]).toBe(standing);
  });

  it('keeps a templo of a Christian faith a church once another of its classes has ended (#3375)', async () => {
    const { fetchStandingFacts } = await import('./places/gone.js');
    vi.mocked(fetchStandingFacts).mockResolvedValueOnce(new Map([['Q9450501', standingFactsOf({ P31: [
      { id: 'Q9450501$a', value: 'Q44539' },
      { id: 'Q9450501$b', value: 'Q33506', qualifiers: { P582: [{ time: '+1990-00-00T00:00:00Z', precision: 9 }] } },
    ] } as unknown as Record<string, CompactStatement[]>)]]));
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    collected([place({ qid: 'Q9450501', label: 'Fixture Templo', type: 'church', classes: ['Q44539', 'Q33506'], artworks: [] })]);

    const result = await (await configOf()).fetchItems(progress(), []);

    expect(result.items.map((p) => p.type)).toEqual(['church']);
  });

  it('reads the place\'s name, which makes a church a cathedral (ADR-0318)', async () => {
    // Two bishop's seats of the past that are churches today, one of them still called a cathedral.
    const { fetchStandingFacts } = await import('./places/gone.js');
    const former = () => standingFactsOf({ P31: [
      { id: 'a', value: 'Q2977', qualifiers: { P582: [{ time: '+1858-00-00T00:00:00Z', precision: 9 }] } },
      { id: 'b', value: 'Q16970' },
    ] } as unknown as Record<string, CompactStatement[]>);
    vi.mocked(fetchStandingFacts).mockResolvedValueOnce(new Map([['Q9450502', former()], ['Q9450503', former()]]));
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: [] });
    const seat = (qid: string, label: string) => place({ qid, label, type: 'cathedral', classes: ['Q2977', 'Q16970'], artworks: [] });
    collected([seat('Q9450502', 'Peter and Paul Cathedral'), seat('Q9450503', 'Westminster Abbey')]);

    const result = await (await configOf()).fetchItems(progress(), []);

    expect(result.items.map((p) => p.type)).toEqual(['cathedral', 'church']);
    // What files a put-back place's type (`filePutBackTypes`): the kind's words, and never none.
    expect(result.typeVocabulary).toContain('cathedral');
    expect(result.typeVocabulary).not.toContain(null);
  });
});

describe('what the worship run writes', () => {
  it('writes the place with its type, its tags and the run notes about it', async () => {
    wrote();
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    await (await afterFetch()).processItem(place(), progress(), context);

    const params = mockedUpsert.mock.calls[0][0];
    expect(params).toMatchObject({
      sourceId: 4,
      externalId: COLOGNE,
      name: 'Cologne Cathedral',
      // A reader browses the kind and filters by the word (ADR-0045): the type
      // is the column, and the tag beside `worship` is the same word.
      type: 'cathedral',
      tags: ['worship', 'cathedral'],
      // The reason this membership exists, nameable: the treasure that admitted it.
      admittedFor: { qid: SHRINE, label: 'Shrine of the Three Kings' },
      tier: 'world',
      ruleReads: { wikidataClasses: ['Q2977', 'Q16970'], artworkCount: 1, totalArtworkSitelinks: 17 },
    });
    expect(params.metadata).toMatchObject({
      wikidataQid: COLOGNE,
      sitelinksCount: 96,
      website: 'https://www.koelner-dom.de/',
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Cologne_Cathedral',
    });
    // Which door admitted it is the run's own bookkeeping, and the item its
    // rule admitted it for already says whether a treasure opened one. A metadata key nothing reads
    // is a proposal a curator can be asked about.
    expect(params.metadata).not.toHaveProperty('door');
  });

  it('writes the article in another language the run chose for a place with no English one (#1964)', async () => {
    // The Karakol Dungan Mosque (Q12823048) has no English article; its Russian one is read most.
    const russian = 'https://ru.wikipedia.org/wiki/%D0%94%D1%83%D0%BD%D0%B3%D0%B0%D0%BD%D1%81%D0%BA%D0%B0%D1%8F_%D0%BC%D0%B5%D1%87%D0%B5%D1%82%D1%8C_(%D0%9A%D0%B0%D1%80%D0%B0%D0%BA%D0%BE%D0%BB)';
    const mosque = place({ qid: 'Q12823048', label: 'Karakol Dungan Mosque', articleUrl: null, type: 'mosque' });
    vi.mocked(withPlaceArticles).mockImplementationOnce(async (_run, places) => {
      for (const one of places) one.articleUrl = russian;
    });
    wrote();
    const config = await afterFetch([mosque]);
    // After the collection, which finds a place's holdings by its English article (ADR-0166).
    expect(vi.mocked(withPlaceArticles).mock.calls[0][1]).toEqual([mosque]);
    expect(vi.mocked(withPlaceArticles).mock.invocationCallOrder[0]).toBeGreaterThan(mockedCollect.mock.invocationCallOrder[0]);
    const context: SyncRunContext = { dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(mosque, progress(), context);
    expect(mockedUpsert.mock.calls[0][0].metadata).toMatchObject({ wikidataQid: 'Q12823048', wikipediaUrl: russian });
  });

  it('writes the readership door\'s question as its own kind\'s, for its membership', async () => {
    wrote();
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };
    const why = { code: 'held-work' as const, evidence: { item: 'Q100003', label: 'Mary, Untier of Knots', views: 120_000, burst: false } };

    await (await afterFetch()).processItem(place({ admissionWhy: why, arrivesHeld: true }), progress(), context);

    // On the run's membership (ADR-0153): a place Archaeology also holds keeps
    // Archaeology's question on Archaeology's (ADR-0056).
    const { admissionWhy, metadata } = mockedUpsert.mock.calls[0][0];
    expect(admissionWhy).toEqual(why);
    expect(metadata).not.toHaveProperty('worshipReadershipNote');
    // And it arrives for a person whatever the source's gate (ADR-0258).
    expect(mockedUpsert.mock.calls[0][1]).toMatchObject({ arrivesHeld: true });
  });

  it('tags a place its classes name no word for with the kind alone', async () => {
    wrote();
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    await (await afterFetch()).processItem(
      place({ type: null, admittedFor: undefined, door: 'place' }), progress(), context,
    );

    const params = mockedUpsert.mock.calls[0][0];
    expect(params.type).toBeNull();
    expect(params.tags).toEqual(['worship']);
    // Its type passes the gate, and so does none (ADR-0318).
    expect(params.typeVocabulary).toEqual(expect.arrayContaining(['church', 'mosque', null]));
    // A place through door one is admitted for its own fame, and no work names it.
    expect(params.admittedFor).toBeNull();
  });

  it('hands the treasures to the shared writer with this source and the run', async () => {
    wrote();
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(),
      withdrawalSkippedReason: 'this run placed 1 of the 10 works',
    };

    await (await afterFetch()).processItem(place(), progress(), context);

    // The reason and the id travel together: a writer told the id and not the
    // verdict would mark links on a run nothing vouched for (ADR-0044).
    //
    // And the line travels with them. The writer's default is the art museums'
    // 22/18 — a different catalogue's constants that happen to hold the same
    // numbers this source does today — so without this an admin who moved this
    // line to 30/25 would move the churches and leave the Shroud of Turin badged
    // at 22, the disagreement ADR-0023 decision 2 forbids (#883). One pair here,
    // so `contentsLine` answers with the places' own.
    expect(mockedWriter).toHaveBeenCalledWith(
      7301,
      [expect.objectContaining({ externalId: SHRINE })],
      expect.anything(),
      {
        syncLogId: 51, withdrawalSkippedReason: 'this run placed 1 of the 10 works', sourceId: 4,
        iconicLine: { enterSitelinks: 22, staySitelinks: 18 },
      },
      expect.anything(),
    );
  });

  it('badges the relics at the line the admin moved, not at the art constants', async () => {
    // The bug this closes, asked where it can be seen: a source row at 30/25
    // reaches the writer as 30/25, and the relic is judged by the same number as
    // the church around it.
    wrote();
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ api_config: { enterSitelinks: 30, staySitelinks: 25 } }] })
      .mockResolvedValueOnce({ rows: [] });
    collected([place()]);
    const config = await configOf();
    await config.fetchItems(progress(), []);

    await config.processItem(place(), progress(), {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    });

    expect(mockedWriter.mock.calls[0][3]).toMatchObject({
      iconicLine: { enterSitelinks: 30, staySitelinks: 25 },
    });
  });

  it('tells each place which treasures the run places elsewhere, from the proposal it read up front', async () => {
    // The Shrine stays at Cologne; Q1001 goes to the Basilica. At Cologne's turn
    // the Basilica may not have been written yet, so the writer is told from the
    // proposal rather than left to find the new link (ADR-0044 decision 5).
    const BASILICA = 'Q42887';
    mockedQuery.mockResolvedValueOnce(lineRow()).mockResolvedValueOnce({ rows: STORED });
    const cologne = place();
    const basilica = place({
      qid: BASILICA, label: 'Basilica of Saint-Denis', artworks: ['Q1001', 'Q1002'].map((work) => ({
        externalId: work, name: work, treasureType: 'tomb', artists: [], made: null,
        imageUrl: null, sitelinksCount: 25,
      })),
    });
    collected([cologne, basilica]);
    wrote();
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    const config = await configOf();
    await config.fetchItems(progress(), []);
    await config.processItem(cologne, progress(), context);

    const placedElsewhere = mockedWriter.mock.calls[0][4] as string[];
    expect([...placedElsewhere].sort()).toEqual(['Q1001', 'Q1002']);
  });

  it('writes no point and no treasures on a preview', async () => {
    mockedUpsert.mockResolvedValue({
      experienceId: 0,
      changeSet: {
        changeType: 'created', changedFields: [], significance: null,
        curatedConflicts: [], heldFields: [],
      },
      nameSnapshot: 'Cologne Cathedral',
      returnedFromMissing: false,
    });
    const context: SyncRunContext = {
      dryRun: true, syncLogId: 51, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    const result = await (await afterFetch()).processItem(place(), progress(), context);

    expect(mockedWriter).not.toHaveBeenCalled();
    expect(context.onLocationsChanged).not.toHaveBeenCalled();
    // Undefined rather than an empty delta: a preview never asked the question
    // (ADR-0026), and 0 is the upsert's stand-in for a row that does not exist.
    expect(result.contents).toEqual({ treasures: undefined });
    expect(result.experienceId).toBeNull();
  });
});

describe('what the worship run tells the orchestrator', () => {
  it('is a ranked source that recomputes its membership', async () => {
    const config = await configOf();

    expect(config.sourceId).toBe(4);
    expect(config.sourceCompleteness).toBe('ranked');
    expect(config.recomputesMembership).toBe(true);
    // Both doors are the world tier (ADR-0045 decision 5): a place clears the
    // source's own fame line, or holds a treasure that clears it.
    expect(config.getItemName(place())).toBe('Cologne Cathedral');
    expect(config.getItemId(place())).toBe(COLOGNE);
  });
});
