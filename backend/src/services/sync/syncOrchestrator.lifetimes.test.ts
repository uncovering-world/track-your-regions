/**
 * What a run reads of each item's place once, before the first item is
 * written, through the source's own door, and hands to every item: its
 * lifetime (#1719) and the countries its item names (#2135). A door that does
 * not answer leaves every record's view as it stands.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The end of a run copies the Wikipedia editions from the subset (#2209): a
// statement on the real pool, which a unit spec must never reach.
vi.mock('./wikipediaEditions.js', () => ({ refreshWikipediaEditions: vi.fn().mockResolvedValue(null) }));
vi.mock('./findSiteProposals.js', () => ({ proposeFindSites: vi.fn().mockResolvedValue(null) }));
vi.mock('./timeProposals.js', () => ({ proposeOpeningTimes: vi.fn().mockResolvedValue(undefined) }));

// Mock sync log utilities — these hit the database
vi.mock('./syncUtils.js', () => ({
  createSyncLog: vi.fn().mockResolvedValue(42),
  updateSyncLog: vi.fn().mockResolvedValue(undefined),
  writeSyncLogProgress: vi.fn().mockResolvedValue(true),
  annotateClosedSyncLog: vi.fn().mockResolvedValue(undefined),
  readUnplacedExperiences: vi.fn().mockResolvedValue({ logIds: [], experienceIds: [] }),
  clearUnplacedExperiences: vi.fn().mockResolvedValue(0),
}));

vi.mock('./changeRecorder.js', () => ({
  recordSyncChanges: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./regionAssignmentService.js', () => ({
  assignRegionsForExperiences: vi.fn().mockResolvedValue(3),
  worldViewsWithGeometry: vi.fn().mockResolvedValue([5]),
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
vi.mock('./admission.js', () => ({
  admissionSweepSkipReason: vi.fn().mockReturnValue(null),
  countAdmitted: vi.fn().mockResolvedValue(0),
  markRefused: vi.fn().mockResolvedValue([]),
  filePutBackTypes: vi.fn().mockResolvedValue([]),
  restoreAdmission: vi.fn().mockResolvedValue([]),
  markNotAdmitted: vi.fn().mockResolvedValue([]),
}));

vi.mock('./missingDetection.js', () => ({
  missingDetectionSkipReason: vi.fn().mockReturnValue(null),
  flagMissingExperiences: vi.fn().mockResolvedValue([]),
  countActiveExperiences: vi.fn().mockResolvedValue(0),
  countSeenAmongActive: vi.fn().mockResolvedValue(0),
}));

// The door and the readers of lifetimes and countries: what each spec here asserts on.
vi.mock('./subset/runDoor.js', () => ({ wikidataRunDoor: vi.fn(async () => vi.fn()), wikidataReadDay: vi.fn(async () => '2026-11-30') }));
vi.mock('./places/lifetime.js', () => ({ readLifetimes: vi.fn() }));
// The registry of countries the run resolves through, as the spec's own ids: Romania and Serbia by
// their items, Zambia and Zimbabwe by their keys.
vi.mock('./sourceCountries.js', () => {
  const REGISTRY: Record<string, number> = { Q218: 190, Q403: 192, ZM: 251, ZW: 252 };
  const idsOf = (names: string[]) => names.flatMap((name) => REGISTRY[name] ?? []).sort((a, b) => a - b);
  return {
    fetchItemCountries: vi.fn(),
    resolveCountries: vi.fn(async (named: Map<string, { keys?: string[] | null; items?: string[] | null }>) => new Map(
      [...named].map(([record, { keys, items }]) => {
        const ids = idsOf([...(keys ?? []), ...(items ?? [])]);
        return [record, ids.length ? ids : null];
      }),
    )),
  };
});

import { orchestrateSync } from './syncOrchestrator.js';
import { readLifetimes } from './places/lifetime.js';
import { fetchItemCountries, resolveCountries } from './sourceCountries.js';
import { wikidataRunDoor } from './subset/runDoor.js';
import type { SyncRunContext } from './syncContract.js';
import { TEST_SOURCE_ID, makeConfig, processed, resetOrchestratorMocks, restoreOrchestratorTimers } from './syncOrchestrator.fixtures.js';

const BEGAN = { year: -9999, month: null, day: null, span: 'millennium' as const, circa: true, property: 'P571', statement: null };
const STOOD = { place: { stood: [{ from: BEGAN, ended: false, until: null, ending: null, what: null }] } };

describe('the places\' lifetimes a run reads (#1719)', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('reads them once, by each item\'s item, and hands every item the map', async () => {
    vi.mocked(readLifetimes).mockResolvedValue(new Map([['1', STOOD]]));
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    const reading = { membership: { houses: ['Q33506'] } };
    await orchestrateSync(makeConfig({
      processItem, lifetimeItem: (item) => (item.id === '1' ? 'Q214944' : null), lifetimeReading: reading,
    }), 1);
    expect(wikidataRunDoor).toHaveBeenCalledTimes(1);
    expect(vi.mocked(wikidataRunDoor).mock.calls[0][0]).toBe(TEST_SOURCE_ID);
    expect(readLifetimes).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readLifetimes).mock.calls[0].slice(1)).toEqual([[{ key: '1', qid: 'Q214944' }], reading]);
    const contexts = processItem.mock.calls.map((call) => call[2] as SyncRunContext);
    expect(contexts.map((context) => context.lifetimes?.get('1'))).toEqual([STOOD, STOOD]);
  });

  it('empties the view of an item the source found no one item for, and leaves one it read nothing about', async () => {
    // Göbekli Tepe's one item; a serial site of several items; a site Wikidata did not answer for.
    const ITEMS = new Map<string, string | null | undefined>([['1', 'Q214944'], ['2', null], ['3', undefined]]);
    vi.mocked(readLifetimes).mockResolvedValue(new Map([['1', STOOD]]));
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    const fetchItems = vi.fn().mockResolvedValue({
      items: [{ id: '1', name: 'Göbekli Tepe' }, { id: '2', name: 'a serial site' }, { id: '3', name: 'unanswered' }], fetchedCount: 3,
    });
    await orchestrateSync(makeConfig({
      fetchItems, processItem, lifetimeItem: (item) => ITEMS.get(item.id),
    }), 1);
    expect(vi.mocked(readLifetimes).mock.calls[0][1]).toEqual([{ key: '1', qid: 'Q214944' }]);
    const lifetimes = (processItem.mock.calls[0][2] as SyncRunContext).lifetimes;
    expect([lifetimes?.get('1'), lifetimes?.get('2'), lifetimes?.has('3')]).toEqual([STOOD, { place: {} }, false]);
  });

  it('reads none for a source that names no item', async () => {
    await orchestrateSync(makeConfig(), 1);
    expect(readLifetimes).not.toHaveBeenCalled();
  });

  it('goes on with no lifetimes where the door does not answer', async () => {
    vi.mocked(readLifetimes).mockRejectedValue(new Error('query service unavailable'));
    const processItem = vi.fn().mockResolvedValue(processed('unchanged'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await orchestrateSync(makeConfig({ processItem, lifetimeItem: () => 'Q214944' }), 1);
    quiet.mockRestore();
    expect(processItem).toHaveBeenCalledTimes(2);
    expect((processItem.mock.calls[0][2] as SyncRunContext).lifetimes?.size).toBe(0);
  });
});

/** Trajan's Bridge, in Serbia and Romania. */
const TRAJANS_BRIDGE = 'Q849786';

describe('the countries a run reads (#2135)', () => {
  beforeEach(resetOrchestratorMocks);
  afterEach(restoreOrchestratorTimers);

  it('reads them once, by each item\'s item, and hands every item the registry\'s rows by the item\'s id', async () => {
    vi.mocked(fetchItemCountries).mockResolvedValue(new Map([[TRAJANS_BRIDGE, ['Q218', 'Q403']], ['Q900000051', null]]));
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    await orchestrateSync(makeConfig({
      processItem, countriesItem: (item) => (item.id === '1' ? TRAJANS_BRIDGE : 'Q900000051'),
    }), 1);
    expect(wikidataRunDoor).toHaveBeenCalledTimes(1);
    expect(fetchItemCountries).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchItemCountries).mock.calls[0][1]).toEqual([TRAJANS_BRIDGE, 'Q900000051']);
    const contexts = processItem.mock.calls.map((call) => call[2] as SyncRunContext);
    expect(contexts.map((context) => [context.countries?.get('1'), context.countries?.get('2')]))
      .toEqual([[[190, 192], null], [[190, 192], null]]);
    expect(resolveCountries).toHaveBeenCalledTimes(1);
  });

  it('reads the keys a source names itself through the registry, with no door', async () => {
    // Victoria Falls, whose states parties the list names in alpha-2.
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    await orchestrateSync(makeConfig({ processItem, countryKeys: (item) => (item.id === '1' ? ['ZW', 'ZM'] : undefined) }), 1);
    expect(fetchItemCountries).not.toHaveBeenCalled();
    const context = processItem.mock.calls[0][2] as SyncRunContext;
    expect([context.countries?.get('1'), context.countries?.has('2')]).toEqual([[251, 252], false]);
  });

  it('keeps a list that cannot be read to its own item, and reads the others', async () => {
    // A list cut short ('["FR"'), on which statesPartiesOf throws.
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await orchestrateSync(makeConfig({
      processItem,
      countryKeys: (item) => {
        if (item.id === '1') throw new SyntaxError('Unexpected end of JSON input');
        return ['ZM'];
      },
    }), 1);
    quiet.mockRestore();
    expect(processItem).toHaveBeenCalledTimes(2);
    const context = processItem.mock.calls[0][2] as SyncRunContext;
    expect([context.countries?.has('1'), context.countries?.get('2')]).toEqual([false, [251]]);
  });

  it('hands no entry for an item the door read nothing of, so its record keeps what it holds', async () => {
    vi.mocked(fetchItemCountries).mockResolvedValue(new Map([[TRAJANS_BRIDGE, ['Q218', 'Q403']]]));
    const processItem = vi.fn().mockResolvedValue(processed('updated'));
    await orchestrateSync(makeConfig({ processItem, countriesItem: (item) => (item.id === '1' ? TRAJANS_BRIDGE : 'Q900000052') }), 1);
    expect((processItem.mock.calls[0][2] as SyncRunContext).countries?.has('2')).toBe(false);
  });

  it('reads none for a source that names no item, or in a preview', async () => {
    await orchestrateSync(makeConfig(), 1);
    await orchestrateSync(makeConfig({ countriesItem: () => TRAJANS_BRIDGE }), 1, { dryRun: true });
    await orchestrateSync(makeConfig({ countryKeys: () => ['ZM'] }), 1, { dryRun: true });
    expect(fetchItemCountries).not.toHaveBeenCalled();
    expect(resolveCountries).not.toHaveBeenCalled();
  });

  it('goes on with no countries where the door does not answer', async () => {
    vi.mocked(fetchItemCountries).mockRejectedValue(new Error('query service unavailable'));
    const processItem = vi.fn().mockResolvedValue(processed('unchanged'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await orchestrateSync(makeConfig({ processItem, countriesItem: () => TRAJANS_BRIDGE }), 1);
    quiet.mockRestore();
    expect(processItem).toHaveBeenCalledTimes(2);
    expect((processItem.mock.calls[0][2] as SyncRunContext).countries?.size).toBe(0);
  });
});
