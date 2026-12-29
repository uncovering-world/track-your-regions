/**
 * How the landmark run wires the public-art collection to the orchestrator,
 * as a member of the place pass (`places/placePass.ts`).
 *
 * The collection is a pure pipeline with its own test and the orchestrator's
 * handling of refusals and the sweep has one too. What neither can see is the
 * join: that the run reads what the source already admits before asking,
 * hands the collection's refusals back as the run's `filtered`, declares that
 * it recomputes its membership and that belonging is the badge, keeps its
 * answers unless told to refresh, and writes what the rule read onto the row.
 *
 * Everything around the join is mocked: the pipeline, Wikidata, Commons, the
 * upserts, the admission read.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// The pass holds the copies it reads (#2415); the spec has no database to hold them in.
vi.mock('../dumps/swapGuard.js', () => ({ holdCopiesForReading: vi.fn(async () => async () => undefined) }));
vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));
vi.mock('./syncOrchestrator.js', () => ({
  orchestrateSync: vi.fn().mockResolvedValue(undefined),
  getSyncStatus: vi.fn(),
  cancelSync: vi.fn(),
}));
vi.mock('../../db/castWriter.js', () => ({ writeCasts: vi.fn() }));
vi.mock('./syncUtils.js', () => ({
  upsertExperienceRecord: vi.fn(),
}));
vi.mock('./wikidataCache.js', () => ({
  pruneExpired: vi.fn().mockResolvedValue(0),
  withCache: vi.fn((door: unknown) => door),
}));
vi.mock('./publicArt/pipeline.js', () => ({
  classifyPublicArt: vi.fn(),
  PUBLIC_ART_KIND: { name: 'public art' },
  streetArtCandidates: vi.fn(),
  monumentCategoryCandidates: vi.fn(() => []),
  noClassAdmits: vi.fn(() => true),
}));
// What the monuments categories' candidates are read for (#2171); its own spec is monumentCategories.test.ts.
vi.mock('./publicArt/monumentCategories.js', () => ({
  readMonumentCategories: vi.fn(async () => ({ categories: new Map(), classObjects: new Map(), roots: new Map() })),
  filedAsMonument: vi.fn(), categoryWhy: vi.fn(),
}));
// The surroundings tier is its own module's (`surroundingsTier.test.ts`); here it brings nothing.
const surroundingsArrivals = vi.hoisted(() => vi.fn(async () => ({ items: [], filtered: [] } as { items: never[]; filtered: never[]; skipped?: string })));
vi.mock('./places/surroundingsTier.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./places/surroundingsTier.js')>()),
  // What a kind measures beside its classes joins the pass's pool (#2171): nothing here.
  surroundingsReader: vi.fn(() => ({ arrivals: surroundingsArrivals, named: () => new Set(), venueClasses: () => new Set(), venueLine: () => () => false })),
}));
// What the source's world tier last read (ADR-0175 decision 6) is its own module's (`places/worldMemory.ts`).
const history = vi.hoisted(() => ({ memory: { bars: null, readers: new Map(), guided: new Map() }, keep: vi.fn(), keepSurroundings: vi.fn() }));
vi.mock('./places/worldMemory.js', () => ({ worldHistory: vi.fn(async () => history) }));
vi.mock('./places/surroundingsPool.js', () => ({ readSurroundingsPool: vi.fn(async () => ({ rows: new Map(), around: new Map(), seconds: 0 })) }));
// Whether a place still stands is its own module's (`places/gone.test.ts`, #2259); here nothing is gone.
vi.mock('./places/gone.js', () => ({ refuseNeverBuilt: vi.fn(async () => 0), workEnd: vi.fn(() => null), structureEnd: vi.fn(() => null) }));
// Whom or what a place commemorates is its own module's (`places/commemorates.test.ts`, #2144); here it names nobody.
/** A pass's readings, as `CommemorationReadings` holds them: these places' readings, and the ones it could not read. */
const readingsOf = vi.hoisted(() => (entries: Array<[string, unknown]> = [], unread: string[] = []) =>
  Object.assign(new Map(entries), { unread: new Set(unread) }));
const readCommemorates = vi.hoisted(() => vi.fn(async () => readingsOf()));
// The two models' reader: none, as where a deployment has no keys.
const leadDedicationReader = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
vi.mock('./places/leadDedication.js', async (importOriginal) => ({ ...(await importOriginal<object>()), leadDedicationReader, settleUnavailableMark: vi.fn(async () => {}) }));
// What Wikidata and the map say of the places' addresses is its own module's, against a real copy (`wikidataAddresses.db.test.ts`, #1193).
vi.mock('./wikidataAddresses.js', () => ({ placeAddressStep: vi.fn(() => ({ read: vi.fn(async () => {}), write: vi.fn(async () => {}) })) }));
vi.mock('./curatorLines.js', () => ({ settledLines: vi.fn(async () => new Set(['Q82425'])) }));
vi.mock('./places/commemorates.js', () => ({ readCommemorates, commemorationWiki: vi.fn(async () => ({})) }));
// The museum tree joins the pool's classes (ADR-0171); the spec asks Wikidata nothing.
vi.mock('./wikidataQueries.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('./wikidataQueries.js')>()), fetchClassTree: vi.fn(async () => new Set<string>()) }));
// What the street-art rule reads (#2035); its own spec is streetArtPlaces.test.ts.
vi.mock('./publicArt/streetArtPlaces.js', () => ({ readStreetArt: vi.fn() }));
/** What a street-art place holds (#2055): one reader and writer per run of Public art. */
const placeContents = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock('./publicArt/streetArtWorks.js', () => ({ streetArtContents: vi.fn(() => placeContents) }));
vi.mock('./worship/places.js', () => ({ WORSHIP_KIND: { name: 'places of worship' } }));
vi.mock('./places/gather.js', () => ({
  gatherPlaces: vi.fn(),
  walkTrees: vi.fn(async () => new Map()),
  shareOf: (gathered: { shares: Map<unknown, unknown> }, kind: unknown) => gathered.shares.get(kind),
}));
// The pass's third and fourth members, whose own specs are
// worshipSyncService.test.ts and archaeologySyncService.test.ts.
vi.mock('./worshipSyncService.js', () => ({
  WORSHIP_SOURCE_ID: 4,
  WORSHIP_SURROUNDINGS: {},
  worshipSource: vi.fn(() => ({ sourceId: 4 })),
}));
vi.mock('./archaeologySyncService.js', () => ({ archaeologySource: vi.fn(() => ({ sourceId: 5 })) }));
// The pass's last member, whose run is `museum/pipeline.test.ts`'s and `museumSyncService.*.test.ts`'.
vi.mock('./museumSyncService.js', () => ({ museumSource: vi.fn(() => ({ sourceId: 2 })) }));
vi.mock('./archaeology/sites.js', () => ({ ARCHAEOLOGY_SITE_KIND: { name: 'archaeological sites' } }));
// The pass's fifth to seventh members, whose rules and lines are
// towers/*.test.ts', bridges/*.test.ts' and squares/*.test.ts'.
vi.mock('./towers/kind.js', () => ({
  TOWERS_SOURCE_ID: 7,
  TOWERS_KIND: { name: 'towers' },
  TOWERS_CLASSIFIER: { classify: vi.fn(), types: ['bell-tower', 'tower'], tag: 'tower' },
}));
vi.mock('./bridges/kind.js', () => ({
  BRIDGES_SOURCE_ID: 8,
  BRIDGES_KIND: { name: 'bridges and engineering works' },
  BRIDGES_CLASSIFIER: { classify: vi.fn(), types: ['bridge', 'dam'], tag: 'engineering' },
}));
vi.mock('./squares/kind.js', () => ({
  SQUARES_KIND: { name: 'squares and streets' },
  SQUARES_CLASSIFIER: { classify: vi.fn(), types: ['square', 'street'], tag: 'square' },
}));
vi.mock('./skyscrapers/kind.js', () => ({
  SKYSCRAPERS_SOURCE_ID: 13,
  SKYSCRAPERS_KIND_ID: 10,
  SKYSCRAPERS_KIND: { name: 'skyscrapers' },
  SKYSCRAPERS_CLASSIFIER: { classify: vi.fn(), types: ['skyscraper'], tag: 'skyscraper' },
}));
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
vi.mock('./admission.js', () => ({ admittedExternalIds: vi.fn() }));
// The article a place with no English one stores is `articleChoice.test.ts`'s; here, that the writer stores it.
vi.mock('./articleChoice.js', () => ({ withPlaceArticles: vi.fn(async () => undefined) }));
vi.mock('./shownElsewhere.js', () => ({ placesOtherSourcesOffer: vi.fn().mockResolvedValue(new Set(['Q19675'])) }));
// The pass's shared steps are made in every test, with no key to keep them under (#2424).
vi.mock('./places/keptGather.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./places/keptGather.js')>()),
  passKeys: vi.fn().mockResolvedValue(null),
}));
vi.mock('./subset/reader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./subset/reader.js')>()),
  wikidataReaderOf: vi.fn().mockResolvedValue('live'),
}));
vi.mock('../dumps/wikidata/subsetTables.js', () => ({
  latestSubset: vi.fn().mockResolvedValue(null),
  entitiesAreHeld: vi.fn().mockResolvedValue(true),
}));
vi.mock('./wikidataUtils.js', () => ({
  delay: vi.fn(),
  WaitBudget: class WaitBudget {},
  SPARQL_DELAY_MS: 0,
  SPARQL_WAIT_BUDGET_MS: 0,
  waitMessage: vi.fn(),
  WIKIDATA_USER_AGENT: 'test',
  wikidataDoor: vi.fn(() => vi.fn()),
  // Read at load by the subset's readers, which the pass's gather of works imports (#1821).
  LABEL_LANGS: 'en',
}));
vi.mock('./commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));
vi.mock('./imageCredit.js', () => ({
  readStoredCredits: vi.fn().mockResolvedValue(new Map()),
  creditToWrite: vi.fn().mockReturnValue({}),
}));

import { pool } from '../../db/index.js';
import type { LineCheck } from './places/lineCheck.js';
import { orchestrateSync } from './syncOrchestrator.js';
import type { SyncServiceConfig, SyncRunContext } from './syncContract.js';
import { upsertExperienceRecord } from './syncUtils.js';
import { writeCasts } from '../../db/castWriter.js';
import { withCache } from './wikidataCache.js';
import { classifyPublicArt, monumentCategoryCandidates, PUBLIC_ART_KIND, streetArtCandidates } from './publicArt/pipeline.js';
import { readStreetArt } from './publicArt/streetArtPlaces.js';
import { readMonumentCategories } from './publicArt/monumentCategories.js';
import { WORSHIP_KIND } from './worship/places.js';
import { ARCHAEOLOGY_SITE_KIND } from './archaeology/sites.js';
import { gatherPlaces } from './places/gather.js';
import { admittedExternalIds } from './admission.js';
import { withPlaceArticles } from './articleChoice.js';
import { placesOtherSourcesOffer } from './shownElsewhere.js';
import { syncPlacePass } from './places/placePass.js';
import { publicArtSurroundings } from './landmarkSyncService.js';
import { MONUMENTS_RULE, PUBLIC_ART_RULE } from './publicArt/kindRules.js';
import type { PublicArtTrees } from './publicArt/classes.js';
import { surroundingsGroupKey, surroundingsGroups } from './places/surroundingsTier.js';
import { SURROUNDINGS_CUT } from './places/surroundingsCut.js';
import { TOWERS_CLASSIFIER, TOWERS_KIND } from './towers/kind.js';
import { BRIDGES_KIND } from './bridges/kind.js';
import { SQUARES_KIND } from './squares/kind.js';
import { SKYSCRAPERS_KIND } from './skyscrapers/kind.js';
import type { SyncProgress, WikidataLandmark } from './types.js';

const mockedOrchestrate = orchestrateSync as unknown as ReturnType<typeof vi.fn>;
const mockedGather = gatherPlaces as unknown as ReturnType<typeof vi.fn>;
const mockedCollect = classifyPublicArt as unknown as ReturnType<typeof vi.fn>;
/** A write that changed no point. */
/** Public art's share of the gather; the classification is what the tests say. */
const SHARE = { trees: {}, pool: new Map(), facts: new Map(), containers: new Map() };
const GATHERED = {
  shares: new Map<unknown, unknown>([
    [PUBLIC_ART_KIND, SHARE], [WORSHIP_KIND, SHARE], [ARCHAEOLOGY_SITE_KIND, SHARE], [TOWERS_KIND, SHARE], [BRIDGES_KIND, SHARE], [SQUARES_KIND, SHARE],
    [SKYSCRAPERS_KIND, SHARE],
  ]),
  pooled: 0, classes: new Set<string>() };
/** What the street-art rule read of its candidates: the Lennon Wall in Prague, with an Atlas Obscura entry. */
const STREET_ART_READ = {
  marks: new Map([['Q1630131', { atlasObscura: true, ended: false }]]), guided: new Set<string>(), readers: null,
  readersMark: 0, roots: new Map(),
};
const mockedAdmitted = admittedExternalIds as unknown as ReturnType<typeof vi.fn>;
const mockedWithCache = withCache as unknown as ReturnType<typeof vi.fn>;
const mockedUpsert = upsertExperienceRecord as unknown as ReturnType<typeof vi.fn>;

function landmark(over: Partial<WikidataLandmark> = {}): WikidataLandmark {
  return {
    qid: 'Q337179', label: 'Freedom Monument', description: 'monument in Riga', lat: 56.95, lon: 24.11,
    imageUrl: null, stated: {}, makers: [{ label: 'Kārlis Zāle', role: 'creator' }], sitelinks: 41,
    type: 'monument', classes: ['Q4989906'], artwork: false, articleUrl: null, website: null, ...over,
  };
}

const progress = () => ({ cancel: false, statusMessage: '' } as unknown as SyncProgress);

async function configOf(options: { dryRun?: boolean; refreshCache?: boolean } = {}, sourceId = 3) {
  await syncPlacePass(1, options);
  // The newest pass's run of this source: each pass makes its own gather, and
  // an earlier one's may have failed.
  return mockedOrchestrate.mock.calls.map((call) => call[0] as SyncServiceConfig<WikidataLandmark>)
    .filter((config) => config.sourceId === sourceId).at(-1)!;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedAdmitted.mockResolvedValue(new Set(['Q337179']));
  mockedGather.mockResolvedValue(GATHERED);
  mockedCollect.mockReturnValue({ items: [landmark()], fetched: 1, filtered: [] });
  vi.mocked(streetArtCandidates).mockReturnValue(['Q1630131']);
  vi.mocked(readStreetArt).mockResolvedValue(STREET_ART_READ);
  placeContents.read.mockResolvedValue({ withdrawalSkippedReason: null, imageUrls: [] });
  placeContents.write.mockResolvedValue(undefined);
  mockedUpsert.mockResolvedValue({
    experienceId: 7, changeSet: { changeType: 'unchanged' }, nameSnapshot: 'Freedom Monument', returnedFromMissing: false,
    groundMoved: false,
  });
  vi.mocked(writeCasts).mockResolvedValue({ standing: [], left: [] });
});

describe('public art in the place pass', () => {
  it('recomputes its membership every run', async () => {
    const config = await configOf();
    expect(config.sourceId).toBe(3);
    expect(config.sourceCompleteness).toBe('ranked');
    expect(config.recomputesMembership).toBe(true);
  });

  it('hands the collection what the source already admits, and its refusals back', async () => {
    const refusal = { externalId: 'Q1499912', name: 'Segovia Cathedral', why: { code: 'another-kind', evidence: {} } };
    mockedCollect.mockReturnValue({ items: [landmark()], fetched: 5, filtered: [refusal] });

    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);

    expect(mockedAdmitted).toHaveBeenCalledWith(3, undefined, 'world');
    // Every kind's admitted rows, the pass's other members' too, asked for by id.
    expect(mockedGather.mock.calls[0][1]).toEqual([
      { kind: PUBLIC_ART_KIND, admitted: new Set(['Q337179']) },
      { kind: WORSHIP_KIND, admitted: new Set(['Q337179']) },
      { kind: ARCHAEOLOGY_SITE_KIND, admitted: new Set(['Q337179']) },
      { kind: TOWERS_KIND, admitted: new Set(['Q337179']) },
      { kind: BRIDGES_KIND, admitted: new Set(['Q337179']) },
      { kind: SQUARES_KIND, admitted: new Set(['Q337179']) },
      { kind: SKYSCRAPERS_KIND, admitted: new Set(['Q337179']) },
    ]);
    // Archaeology's sites, not its museums: its museum door asks after its own.
    expect(mockedAdmitted).toHaveBeenCalledWith(5, 'site', 'world');
    expect(mockedCollect.mock.calls[0][0]).toBe(SHARE);
    expect(mockedCollect.mock.calls[0][1]).toBe(PUBLIC_ART_RULE);
    expect(mockedCollect.mock.calls[0][2]).toEqual(new Set(['Q337179']));
    // The gather's own door, for what the world bars read beside it (ADR-0175).
    expect(mockedCollect.mock.calls[0][3]).toEqual(expect.any(Function));
    // And the places another kind offers, so a work outdoors on a venue no
    // kind offers stays public art (#1444).
    expect(mockedCollect.mock.calls[0][4]).toEqual(new Set(['Q19675']));
    // And what the street-art rule reads of the candidates it decides (#2035),
    // asked through the gather's own door, with what the source last read for
    // a guide this run cannot (ADR-0175 decision 6, #2267).
    expect(vi.mocked(streetArtCandidates)).toHaveBeenCalledWith(SHARE, PUBLIC_ART_RULE);
    expect(vi.mocked(readStreetArt)).toHaveBeenCalledWith(expect.any(Function), ['Q1630131'], SHARE.facts, history.memory);
    expect(mockedCollect.mock.calls[0][5]).toEqual({ streetArt: STREET_ART_READ, monuments: null });
    expect(fetched.fetchedCount).toBe(5);
    expect(fetched.filtered).toEqual([refusal]);
    // And what it admits is asked whether it was ever built, through the gather's door (#2259); a work
    // that stood and went is not refused, its periods end, read as works are (#2280, #2649).
    const { refuseNeverBuilt, workEnd } = await import('./places/gone.js');
    expect((vi.mocked(refuseNeverBuilt).mock.calls[0][0] as WikidataLandmark[]).map((i) => i.qid)).toEqual(['Q337179']);
    expect(config.lifetimeReading).toEqual({ end: workEnd });
    expect(fetched.items.map((i) => i.qid)).toEqual(['Q337179']);
  });

  it('hands the classifier what the source\'s world tier last read, for what the run cannot read (ADR-0175 decision 6)', async () => {
    const config = await configOf();
    await config.fetchItems({ ...progress(), logId: 812 } as SyncProgress, []);
    const { worldHistory } = await import('./places/worldMemory.js');
    expect(vi.mocked(worldHistory)).toHaveBeenCalledWith(3, 812);
    expect(mockedCollect.mock.calls[0][6]).toEqual({ history });
    // The surroundings pool the run read (none, off the subset) is kept as the run's own (#3095).
    expect(history.keepSurroundings).toHaveBeenCalledTimes(1);
    expect(history.keepSurroundings).toHaveBeenCalledWith(null);
  });

  it('leaves a row the surroundings tier holds as it stands when that tier was not read, the world rule\'s refusal of it included', async () => {
    // A fountain the surroundings tier holds: the world classifier names a refusal of it, but the surroundings step
    // was switched off, so the tier that holds it said nothing, and nothing is written of it.
    const fountain = { externalId: 'Q9002253', name: 'A fountain the surroundings tier holds', why: { code: 'held-work', evidence: {} } };
    const segovia = { externalId: 'Q1499912', name: 'Segovia Cathedral', why: { code: 'another-kind', evidence: {} } };
    mockedCollect.mockReturnValue({ items: [landmark()], fetched: 3, filtered: [fountain, segovia] });
    mockedAdmitted.mockImplementation(async (_source: number, _type?: string, tier?: string) =>
      new Set(tier === 'surroundings' ? ['Q9002253'] : ['Q337179']));
    surroundingsArrivals.mockResolvedValueOnce({ items: [], filtered: [], skipped: 'The surroundings tier is switched off' });
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect(fetched.filtered).toEqual([segovia]);
    expect(fetched.spareTier).toBe('surroundings');
  });

  it('refuses a surroundings-tier row by the rule where the surroundings tier was read', async () => {
    const fountain = { externalId: 'Q9002253', name: 'A fountain the surroundings tier holds', why: { code: 'held-work', evidence: {} } };
    mockedCollect.mockReturnValue({ items: [landmark()], fetched: 2, filtered: [fountain] });
    mockedAdmitted.mockImplementation(async (_source: number, _type?: string, tier?: string) =>
      new Set(tier === 'surroundings' ? ['Q9002253'] : ['Q337179']));
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect(fetched.filtered).toEqual([fountain]);
    expect(fetched.spareTier).toBeUndefined();
  });

  it('runs Monuments & memorials beside Public art, each by its kind\'s rule, from one gather (#1807)', async () => {
    const art = await configOf();
    const monuments = await configOf({}, 6);
    vi.clearAllMocks();
    mockedAdmitted.mockResolvedValue(new Set());
    mockedCollect.mockReturnValue({ items: [], fetched: 0, filtered: [] });
    await monuments.fetchItems(progress(), []);
    expect(mockedAdmitted).toHaveBeenCalledWith(6, undefined, 'world');
    expect(mockedCollect.mock.calls[0][1]).toBe(MONUMENTS_RULE);
    // Monuments & memorials holds no street-art place (#2035), and decides what
    // the monuments categories alone name (#2171), read through the gather's door.
    expect(vi.mocked(readStreetArt)).not.toHaveBeenCalled();
    expect(vi.mocked(monumentCategoryCandidates)).toHaveBeenCalledWith(SHARE, MONUMENTS_RULE);
    expect(vi.mocked(readMonumentCategories)).toHaveBeenCalledWith(expect.any(Function), [], SHARE.facts);
    expect(mockedCollect.mock.calls[0][5]).toEqual({
      streetArt: null, monuments: { categories: new Map(), classObjects: new Map(), roots: new Map() },
    });
    // A place its sibling offers is not another kind's (#1444).
    expect(vi.mocked(placesOtherSourcesOffer)).toHaveBeenCalledWith([3, 6]);
    expect(art.sourceId).toBe(3);
  });

  it('runs Places of worship, Archaeology, Towers, Bridges, Squares, Skyscrapers and Art Museums after the public-art kinds, from the one gather they read (#1820, #1854, #1860, #1867, #1857, #1821)', async () => {
    await syncPlacePass(1, {});
    expect(mockedOrchestrate.mock.calls.map((call) => (call[0] as { sourceId: number }).sourceId)).toEqual([3, 6, 4, 5, 7, 8, 9, 13, 2]);

    const { worshipSource } = await import('./worshipSyncService.js');
    const gather = vi.mocked(worshipSource).mock.calls[0][0];
    await (mockedOrchestrate.mock.calls[0][0] as SyncServiceConfig<WikidataLandmark>).fetchItems(progress(), []);
    await gather(progress());
    expect(mockedGather).toHaveBeenCalledTimes(1);
  });

  it('decides Towers by its own classifier, over what its source admits (#1854)', async () => {
    const towers = await configOf({}, 7);
    vi.clearAllMocks();
    mockedAdmitted.mockResolvedValue(new Set(['Q91274']));
    vi.mocked(TOWERS_CLASSIFIER.classify).mockResolvedValue({
      items: [landmark({ qid: 'Q91274', label: 'Galata Tower', type: 'tower', classes: ['Q12518'] })], fetched: 1, filtered: [],
    });
    const fetched = await towers.fetchItems(progress(), []);
    // The world tier's rows alone: a surroundings-tier row is never held to the world line (#2178).
    expect(mockedAdmitted).toHaveBeenCalledWith(7, undefined, 'world');
    expect(vi.mocked(TOWERS_CLASSIFIER.classify).mock.calls[0][1]).toEqual(new Set(['Q91274']));
    expect(mockedCollect).not.toHaveBeenCalled();
    expect(fetched.items.map((i) => i.qid)).toEqual(['Q91274']);
  });

  it('reads no subjects for Towers and sends none, so its run leaves the lines the public-art kinds wrote (#2144)', async () => {
    const towers = await configOf({}, 7);
    vi.clearAllMocks();
    mockedAdmitted.mockResolvedValue(new Set(['Q91274']));
    vi.mocked(TOWERS_CLASSIFIER.classify).mockResolvedValue({
      items: [landmark({ qid: 'Q91274', label: 'Galata Tower', type: 'tower', classes: ['Q12518'] })], fetched: 1, filtered: [],
    });
    const fetched = await towers.fetchItems(progress(), []);
    expect(readCommemorates).not.toHaveBeenCalled();
    expect(fetched.items[0]).not.toHaveProperty('commemorates');
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await towers.processItem(fetched.items[0], progress(), context);
    expect(mockedUpsert.mock.calls[0][0].subjects).toBeUndefined();
  });

  it('keeps its answers by default and asks the source afresh when told to', async () => {
    const config = await configOf({ refreshCache: true });
    await config.fetchItems(progress(), []);
    expect(mockedWithCache.mock.calls[0][1]).toMatchObject({ sourceId: 3, enabled: false });

    vi.clearAllMocks();
    mockedAdmitted.mockResolvedValue(new Set());
    mockedCollect.mockReturnValue({ items: [], fetched: 0, filtered: [] });
    const plain = await configOf();
    await plain.fetchItems(progress(), []);
    expect(mockedWithCache.mock.calls[0][1]).toMatchObject({ sourceId: 3, enabled: true });
  });

  it('reads the local subset when the source is switched to it, through a door that asks the live service nothing (#1459)', async () => {
    const { wikidataReaderOf, readsSubset } = await import('./subset/reader.js');
    const { latestSubset } = await import('../dumps/wikidata/subsetTables.js');
    vi.mocked(wikidataReaderOf).mockResolvedValue('subset');
    vi.mocked(latestSubset).mockResolvedValue(null);
    await expect((await configOf()).fetchItems(progress(), [])).rejects.toThrow(/not built/);

    vi.mocked(latestSubset).mockResolvedValue({ dumpDate: '2026-10-05', swappedAt: new Date(), needs: 'nothing' });
    mockedCollect.mockReturnValue({ items: [], fetched: 0, filtered: [] });
    // A row whose item the subset does not keep: left as it is, and named (#1462).
    const unread = [{ externalId: 'Q130000001', name: 'A statue newer than the dump' }];
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: unread } as never);
    const result = await (await configOf()).fetchItems(progress(), []);
    expect(result.unread).toEqual(unread);
    const door = mockedGather.mock.calls.at(-1)![0].sparql;
    expect(readsSubset(door)).toBe(true);
    await expect(door('SELECT ?x WHERE {}', { kind: 'pool', label: 'a pool' })).rejects.toThrow(/asked the live service: a pool/);
    expect(mockedWithCache).not.toHaveBeenCalled();
    vi.mocked(wikidataReaderOf).mockResolvedValue('live');
  });

  it('writes what the rule read onto the row', async () => {
    const config = await configOf();
    await config.fetchItems(progress(), []);
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    await config.processItem(landmark({ classes: ['Q4989906', 'Q893745'], type: 'monument', artwork: false }), progress(), context);

    const params = mockedUpsert.mock.calls[0][0];
    expect(params.type).toBe('monument');
    // A work standing in one place ends any cast the source read of it before (ADR-0232 decision 4).
    expect(writeCasts).toHaveBeenCalledWith(7, [], { syncLogId: 9, sourceId: 3 });
    // Once, in the column: the key that duplicated it in metadata is gone (#814).
    expect(params.metadata).not.toHaveProperty('type');
    expect(params.tags).toEqual(['outdoor', 'monument']);
    expect(params.metadata).toMatchObject({
      wikidataQid: 'Q337179',
      sitelinksCount: 41,
    });
    // Who made it is the place's rows, sent beside its metadata (#2651).
    expect(params.metadata).not.toHaveProperty('creators');
    expect(params.makers).toEqual([{ label: 'Kārlis Zāle', role: 'creator' }]);
    // What the rule read, and the tier that admitted it, are the membership's (`ruleReads.ts`, #2650).
    expect(params.ruleReads).toEqual({ wikidataClasses: ['Q4989906', 'Q893745'], answeredArtwork: false });
    expect(params.tier).toBe('world');
    for (const key of ['wikidataClasses', 'wikidataArtwork', 'wikipediaCategories', 'tier']) {
      expect(params.metadata).not.toHaveProperty(key);
    }
    // A place the monuments categories named keeps them with its membership, for a run that cannot read them (#2171).
    await config.processItem(landmark({ qid: 'Q83497', wikipediaCategories: ['Monuments and memorials in South Dakota'] }), progress(), context);
    expect(mockedUpsert.mock.calls[1][0].ruleReads).toMatchObject({ wikipediaCategories: ['Monuments and memorials in South Dakota'] });
  });

  it('stores the article in another language the run chose for a place with no English one, once its lead was read (#1964)', async () => {
    // The Korkyt Ata Memorial (Q12575884) has no English article; its Kazakh one is read most.
    const kazakh = 'https://kk.wikipedia.org/wiki/%D2%9A%D0%BE%D1%80%D2%9B%D1%8B%D1%82_%D0%90%D1%82%D0%B0_%D0%B5%D1%81%D0%BA%D0%B5%D1%80%D1%82%D0%BA%D1%96%D1%88%D1%96';
    mockedCollect.mockReturnValue({ items: [landmark({ qid: 'Q12575884', label: 'Korkyt Ata Memorial' })], fetched: 1, filtered: [] });
    vi.mocked(withPlaceArticles).mockImplementationOnce(async (_run, places) => {
      for (const place of places) place.articleUrl = kazakh;
    });
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect(withPlaceArticles).toHaveBeenCalledWith(expect.anything(), fetched.items, expect.any(Function));
    // After the lead, which reads the English article alone (`enwikiTitleOf`).
    expect(vi.mocked(withPlaceArticles).mock.invocationCallOrder[0]).toBeGreaterThan(readCommemorates.mock.invocationCallOrder[0]);
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(fetched.items[0], progress(), context);
    expect(mockedUpsert.mock.calls[0][0].metadata).toMatchObject({ wikidataQid: 'Q12575884', wikipediaUrl: kazakh });
  });

  it('reads whom each admitted place commemorates through the gather\'s door, and sends it as the place\'s line (#2144)', async () => {
    const lincoln = { via: 'commemorates', subjects: [{ item: 'Q91', label: 'Abraham Lincoln', articleUrl: 'https://en.wikipedia.org/wiki/Abraham_Lincoln' }] };
    readCommemorates.mockResolvedValueOnce(readingsOf([['Q337179', { commemorates: lincoln, depicts: null }]]));
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect((readCommemorates.mock.calls[0] as unknown[])[0]).toEqual([expect.objectContaining({ qid: 'Q337179' })]);
    expect((readCommemorates.mock.calls[0] as unknown[])[1]).toEqual(expect.any(Function));
    expect(fetched.items[0].commemorates).toEqual(lincoln);
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(fetched.items[0], progress(), context);
    expect(mockedUpsert.mock.calls[0][0].subjects).toEqual({ commemorates: lincoln, depicts: null });
    expect(mockedUpsert.mock.calls[0][0].metadata).not.toHaveProperty('commemorates');
    // A place the reading names nobody for sends both lines as nobody, which takes off a line the runs wrote.
    await config.processItem(landmark({ qid: 'Q82425' }), progress(), context);
    expect(mockedUpsert.mock.calls[1][0].subjects).toEqual({ commemorates: null, depicts: null });
  });

  it('sends a line the pass could not read as unread, so the place keeps the one it holds', async () => {
    // A pass whose lead models could not be asked about the place: nothing new is known of whom it commemorates.
    readCommemorates.mockResolvedValueOnce(readingsOf([], ['Q337179']));
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(fetched.items[0], progress(), context);
    expect(mockedUpsert.mock.calls[0][0].subjects).toEqual({ commemorates: null, depicts: null, unread: ['commemorates'] });
  });

  it('sends what the check dropped of a line, and says on the run how many it checked (#3365)', async () => {
    leadDedicationReader.mockResolvedValueOnce({ models: [], store: {} });
    readCommemorates.mockImplementationOnce((async (...[, , , , check]: unknown[]) => {
      const { settled, dropped, checked } = check as LineCheck;
      expect([...settled]).toEqual(['Q82425']);
      dropped.set('Q337179', new Set(['Q2861981']));
      checked.add('Q337179');
      return readingsOf();
    }) as unknown as () => Promise<ReturnType<typeof readingsOf>>);
    const config = await configOf();
    const run = progress();
    const fetched = await config.fetchItems(run, []);
    expect(run.lineChecks).toEqual({ checked: 1, dropped: 1, unread: 0 });
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(fetched.items[0], run, context);
    expect(mockedUpsert.mock.calls[0][0].subjects).toEqual({ commemorates: null, depicts: null, dropped: ['Q2861981'], checked: true });
  });

  it('writes the holy figure a religious work depicts beside whom it commemorates, never as it (#2404)', async () => {
    // Christ the Redeemer (Q79961) is about Jesus Christ (Q302).
    const jesus = { via: 'main-subject', subjects: [{ item: 'Q302', label: 'Jesus Christ', articleUrl: 'https://en.wikipedia.org/wiki/Jesus' }] };
    readCommemorates.mockResolvedValueOnce(readingsOf([['Q337179', { commemorates: null, depicts: jesus }]]));
    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect(fetched.items[0]).not.toHaveProperty('commemorates');
    const context: SyncRunContext = { dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null };
    await config.processItem(fetched.items[0], progress(), context);
    expect(mockedUpsert.mock.calls[0][0].subjects).toEqual({ commemorates: null, depicts: jesus });
  });

  it('reads and writes what a street-art place holds in Public art alone, its pictures credited (#2055)', async () => {
    const vrubel = 'https://commons.wikimedia.org/wiki/Special:FilePath/Vrubel.jpg';
    placeContents.read.mockResolvedValue({ withdrawalSkippedReason: 'placed 0 of the 7 works', imageUrls: [vrubel] });
    const works = { added: [], withdrawn: [], returned: [], changed: [] };
    placeContents.write.mockResolvedValue(works);
    const { creditsForRun } = await import('./commonsCredits.js');
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };

    const config = await configOf();
    const fetched = await config.fetchItems(progress(), []);
    expect(placeContents.read).toHaveBeenCalledWith(fetched.items, expect.any(Function), expect.anything());
    expect(vi.mocked(creditsForRun).mock.calls[0][0]).toContain(vrubel);
    expect(fetched.withdrawalSkippedReason).toBe('placed 0 of the 7 works');
    const result = await config.processItem(landmark(), progress(), context);
    expect(placeContents.write).toHaveBeenCalledWith(7, 'Q337179', context, expect.any(Map));
    expect(result.contents).toEqual({ treasures: works });

    vi.clearAllMocks();
    const monuments = await configOf({}, 6);
    await monuments.fetchItems(progress(), []);
    await monuments.processItem(landmark(), progress(), context);
    expect(placeContents.read).not.toHaveBeenCalled();
    expect(placeContents.write).not.toHaveBeenCalled();
  });

  it('writes the readership door\'s question for Public art\'s membership, and none where the line admits (#2033)', async () => {
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };
    const why = { code: 'held-work' as const, evidence: { item: 'Q16988858', label: 'The Kelpies', views: 193_801, burst: false } };
    const kelpies = landmark({ qid: 'Q16988858', label: 'The Kelpies', sitelinks: 17, admissionWhy: why });

    await (await configOf()).processItem(kelpies, progress(), context);
    expect(mockedUpsert.mock.calls[0][0].admissionWhy).toEqual(why);
    // Null where the line admitted the work, so a question answered once does not linger.
    await (await configOf()).processItem(landmark(), progress(), context);
    expect(mockedUpsert.mock.calls[1][0].admissionWhy).toBeNull();
    // A Monuments & memorials item the line admits carries no door's question
    // (the third bar asks one only under the line, ADR-0175 decision 1); and what it
    // writes lands on its own membership, never on Public art's, so it could
    // not clear Public art's question either.
  });

  it('writes a work cast more than once as a whole of its casts, each a place at its own coordinate (ADR-0232 decision 4)', async () => {
    // Maman: the kept point is Minato's, the casts stand on three continents; London's cast left Wikidata's list.
    const casts = [
      { key: 'Q180887$ottawa', name: 'Ottawa', lat: 45.429333, lon: -75.697277 },
      { key: 'Q180887$bilbao', name: 'Bilbao', lat: 43.269189, lon: -2.932958 },
      { key: 'Q180887$minato', name: 'Minato', lat: 35.6610104, lon: 139.7296602 },
    ];
    vi.mocked(writeCasts).mockResolvedValue({
      // Ottawa's cast held a place already and stayed where it was; Bilbao's and Minato's are new.
      standing: casts.map((cast, i) => ({
        key: cast.key, name: cast.name, lat: cast.lat, lon: cast.lon, placeId: 70 + i, created: i > 0, moved: i > 0,
      })),
      left: [73],
    });
    const config = await configOf();
    await config.fetchItems(progress(), []);
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };
    const maman = landmark({
      qid: 'Q180887', label: 'Maman', description: 'sculpture by Louise Bourgeois', lat: 35.6610104, lon: 139.7296602, type: 'sculpture', casts,
    });

    const outcome = await config.processItem(maman, progress(), context);

    const params = mockedUpsert.mock.calls.at(-1)![0];
    // The work's record keeps the item's own point as its view, no anchor: the work holds no coordinate (none).
    expect(params.locationIsAnchor).toBeUndefined();
    expect([params.lat, params.lon]).toEqual([35.6610104, 139.7296602]);
    expect(writeCasts).toHaveBeenCalledWith(7, casts, { syncLogId: 9, sourceId: 3 });
    // The casts whose ground moved, for the read of their outlines: not
    // Ottawa's, nor the work, which stands where its casts do.
    expect(vi.mocked(context.onLocationsChanged).mock.calls.flat().sort()).toEqual([71, 72]);
    // No stored point is reported: a cast is a place at its coordinate.
    expect(outcome.contents).toBeUndefined();
    // The casts given a place this run, which the run counts as created (#2790).
    expect(outcome.castsCreated).toEqual([
      { experienceId: 71, externalId: 'Q180887$bilbao', name: 'Bilbao' },
      { experienceId: 72, externalId: 'Q180887$minato', name: 'Minato' },
    ]);
  });

  it('names no ground moved when a cast left the work and none moved', async () => {
    const cast = { key: 'Q1130434$zurich', name: 'Heimplatz', lat: 47.3700, lon: 8.5480 };
    vi.mocked(writeCasts).mockResolvedValue({ standing: [{ ...cast, placeId: 80, created: false, moved: false }], left: [81] });
    const config = await configOf();
    await config.fetchItems(progress(), []);
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };
    const outcome = await config.processItem(landmark({
      qid: 'Q1130434', label: 'The Gates of Hell', lat: 48.855, lon: 2.316, casts: [cast],
    }), progress(), context);

    expect(context.onLocationsChanged).not.toHaveBeenCalled();
    // Its place stood before this run: nothing created.
    expect(outcome.castsCreated).toBeUndefined();
  });

  it('names the ground of a work standing in one place only where it moved', async () => {
    const config = await configOf();
    await config.fetchItems(progress(), []);
    const context: SyncRunContext = {
      dryRun: false, syncLogId: 9, onLocationsChanged: vi.fn(), withdrawalSkippedReason: null,
    };
    await config.processItem(landmark(), progress(), context);
    expect(context.onLocationsChanged).not.toHaveBeenCalled();

    mockedUpsert.mockResolvedValueOnce({
      experienceId: 7, changeSet: { changeType: 'updated' }, nameSnapshot: 'Freedom Monument', returnedFromMissing: false,
      groundMoved: true,
    });
    await config.processItem(landmark(), progress(), context);
    expect(vi.mocked(context.onLocationsChanged).mock.calls.flat()).toEqual([7]);
  });
});

describe('Public art\'s and Monuments\' part in the surroundings tier (#2178)', () => {
  const SCULPTURE = 'Q860861';
  const FOUNTAIN = 'Q483453';
  const MONUMENT = 'Q4989906';
  const MEMORIAL = 'Q5003624';
  const CLOCK = 'Q5275';
  const trees = {
    sculptural: new Set([SCULPTURE]), fountain: new Set([FOUNTAIN]), artwork: new Set([SCULPTURE]),
    commemorative: new Set([MEMORIAL]), admitting: new Set([SCULPTURE, FOUNTAIN, MONUMENT, MEMORIAL]),
    museum: new Set<string>(), worship: new Set<string>(), lost: new Set<string>(),
  } as unknown as PublicArtTrees;

  it('reads Public art\'s own classes as candidates, not the heritage senses of monument its rule refuses', () => {
    const classes = publicArtSurroundings(PUBLIC_ART_RULE).classesOf(trees);
    expect(classes.has(SCULPTURE) && classes.has(FOUNTAIN) && classes.has(CLOCK)).toBe(true);
    expect(classes.has(MONUMENT) || classes.has(MEMORIAL)).toBe(false);
    // Monuments reads every admitting class: a statue raised to a person is a monument.
    expect(publicArtSurroundings(MONUMENTS_RULE).classesOf(trees)).toBe(trees.admitting);
  });

  it('types a place as the kind\'s rule files it, with the rule\'s precedence', () => {
    const typeOf = publicArtSurroundings(PUBLIC_ART_RULE).typeOf!;
    // The Trevi Fountain is typed a fountain and a sculpture, and visited as the fountain.
    expect(typeOf([SCULPTURE, FOUNTAIN], trees)).toBe('fountain');
    // A public clock is a clock before anything else it is.
    expect(typeOf([CLOCK, SCULPTURE], trees)).toBe('clock');
    expect(typeOf([SCULPTURE], trees)).toBe('sculpture');
  });

  it('measures in Monuments & memorials what the monuments categories alone name, and reads them for its rule (#2171)', async () => {
    vi.mocked(monumentCategoryCandidates).mockReturnValueOnce(['Q83497']);
    expect([...publicArtSurroundings(MONUMENTS_RULE).named!(SHARE as never)]).toEqual(['Q83497']);
    // Public art measures nothing beside its classes.
    expect(publicArtSurroundings(PUBLIC_ART_RULE).named).toBeUndefined();

    const rushmore = { qid: 'Q83497' } as never;
    const sparql = vi.fn();
    const context = await publicArtSurroundings(MONUMENTS_RULE).context!([rushmore], SHARE as never, sparql, new Set(['Q83497']));
    expect(vi.mocked(readMonumentCategories)).toHaveBeenCalledWith(sparql, ['Q83497'], SHARE.facts);
    expect([...context.filed.keys()]).toEqual(['Q83497']);
    expect(context.offered).toEqual(new Set(['Q19675']));
  });

  it('keeps each rule\'s kind neighbourhood under its own key, though both read one gather kind', () => {
    // The pass writes every group by its key, so a shared key would let
    // Monuments' classes overwrite Public art's.
    const cut = { ...SURROUNDINGS_CUT, enabled: true, neighbours: 'kind' as const };
    const [art] = surroundingsGroups(publicArtSurroundings(PUBLIC_ART_RULE), trees, cut);
    const [monuments] = surroundingsGroups(publicArtSurroundings(MONUMENTS_RULE), trees, cut);
    expect(art.key).not.toBe(monuments.key);
    expect(art.classes?.has(MONUMENT)).toBe(false);
    expect(monuments.classes).toBe(trees.admitting);
    expect(surroundingsGroupKey(publicArtSurroundings(PUBLIC_ART_RULE), trees, [SCULPTURE], cut)).toBe(art.key);
  });
});
