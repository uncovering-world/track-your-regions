import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The collections are the fixture's: what each pipeline would answer, handed in whole.
vi.mock('./museum/pipeline.js', () => ({ collectTier1Museums: vi.fn() }));
vi.mock('./worship/pipeline.js', () => ({ collectPlacesOfWorship: vi.fn() }));
vi.mock('./archaeology/pipeline.js', () => ({ collectArchaeology: vi.fn() }));
vi.mock('./places/surroundingsTier.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./places/surroundingsTier.js')>()), surroundingsArrivals: vi.fn(async () => ({ items: [], filtered: [] })),
}));
// Each of these has a spec of its own, and none of them reads or writes an address.
vi.mock('./places/gone.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./places/gone.js')>()), refuseNeverBuilt: vi.fn(async () => 0), fetchStandingFacts: vi.fn(async () => new Map()),
}));
vi.mock('./places/heldInMuseum.js', () => ({ readAdmittedMuseums: vi.fn(async () => new Map()), refuseHeldInMuseums: vi.fn(async () => 0), statementsThrough: vi.fn() }));
vi.mock('./places/attachMakers.js', () => ({ attachMakers: vi.fn(), worksBeside: vi.fn() }));
vi.mock('./places/commemorates.js', () => ({ readCommemorates: vi.fn(async () => Object.assign(new Map(), { unread: new Set(), unreadLeads: new Set() })), commemorationWiki: vi.fn() }));
vi.mock('./places/leadDedication.js', async (importOriginal) => ({ ...(await importOriginal<object>()), leadDedicationReader: vi.fn(async () => null) }));
vi.mock('./articleChoice.js', () => ({ withPlaceArticles: vi.fn() }));
vi.mock('./commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));

import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { CASA_AZUL, clearArticles, clearSubset, DUMP_DAY, FINCA, HOUSES, KLUSHINO, STATION, subsetOf } from '../../testSupport/houseCopies.js';
import { collectArchaeology } from './archaeology/pipeline.js';
import { ARCHAEOLOGY_SITE_KIND } from './archaeology/sites.js';
import { archaeologySource } from './archaeologySyncService.js';
import { placeSource } from './landmarkSyncService.js';
import { renewOtherAddresses, writeHouseAddresses } from './lifeHomes/houseAddresses.js';
import { collectTier1Museums } from './museum/pipeline.js';
import { museumSource } from './museumSyncService.js';
import { ADDRESSED_SOURCES, ARCHAEOLOGY_SOURCE_ID, ART_MUSEUMS_SOURCE_ID } from './passes.js';
import type { PlaceGather } from './places/gather.js';
import { completionMessage } from './runLog.js';
import type { SyncServiceConfig } from './syncContract.js';
import type { SyncProgress, WikidataLandmark } from './types.js';
import { collectPlacesOfWorship } from './worship/pipeline.js';
import { WORSHIP_KIND } from './worship/places.js';
import { worshipSource } from './worshipSyncService.js';

/**
 * What the runs write of their places' addresses (#1193, ADR-0312), through
 * each run's own fetch and writes against PostgreSQL, over a small copy of
 * Wikidata. The places are the houses that copy holds, whatever the kind the
 * run fills: a run is told what it admits, and reads its address itself.
 */

const WORSHIP = 4;
const MONUMENTS = 6;
const TOWERS = 7;
const BRIDGES = 8;
const SQUARES = 9;
const RUNS = [...ADDRESSED_SOURCES, BRIDGES, SQUARES];
const ITEMS = HOUSES.map(({ item }) => item);
const SQUARE = 'Q990033495';
let log: number;
let readersBefore: Array<{ id: number; wikidata_reader: string }>;

async function clearPlaces(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY ($1))', [ITEMS]);
}

const stateOf = (item: string, property: string, claims: unknown[]) => pool.query(
  "UPDATE wikidata_entities SET entity = jsonb_set(entity, ARRAY['claims', $2::text], $3::jsonb) WHERE id = $1", [item, property, JSON.stringify(claims)]);
const wikidataSays = (item: string, ...texts: string[]) =>
  stateOf(item, 'P6375', texts.map((text, n) => ({ id: `${item}$${n + 6}`, value: { text, language: 'es' } })));
/** The item is on the Plaza Mayor, by a statement with no number. */
async function standsOnTheSquare(item: string): Promise<void> {
  await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 0, $2)',
    [SQUARE, JSON.stringify({ id: SQUARE, labels: { mul: 'Plaza Mayor' }, claims: { P31: [{ id: `${SQUARE}$1`, value: 'Q174782' }] }, sitelinks: {} })]);
  await stateOf(item, 'P669', [{ id: `${item}$9`, value: SQUARE }]);
}

/** What the kinds of the spec decided: how a run writes an item. */
interface Options { dryRun?: boolean; site?: boolean; casts?: WikidataLandmark['casts'] }

const door = Object.assign(vi.fn(async () => []), { reader: 'subset' });
const gather = async () => ({
  gathered: { shares: new Map<unknown, unknown>([[ARCHAEOLOGY_SITE_KIND, { facts: new Map() }], [WORSHIP_KIND, { facts: new Map(), trees: { types: new Map() } }]]), pooled: 0, classes: new Set() },
  sparql: door, run: vi.fn(), surroundings: async () => null,
}) as unknown as PlaceGather;

/** The source's run over `items`, as its kind's collection would answer them. */
function runOf(sourceId: number, items: readonly string[], { site, casts }: Options): SyncServiceConfig<unknown> {
  const places = items.map((item) => {
    const { label, lat, lon } = HOUSES.find(house => house.item === item)!;
    return { qid: item, label, description: null, lat, lon, imageUrl: null, stated: {}, sitelinks: 30, articleUrl: null, website: null, classes: [] };
  });
  const collected = { fetched: items.length, filtered: [], refusedContents: [], unwritten: [], placedToday: [], replaced: [], unplacedWorks: [], whyOut: new Map(), whyMuseumsOut: async () => new Map(), diff: { moved: [], gained: [], lost: [], dropped: [] } };
  if (sourceId === ART_MUSEUMS_SOURCE_ID) {
    vi.mocked(collectTier1Museums).mockResolvedValue({
      ...collected, items: places.map(place => ({ qid: place.qid, label: place.label, artworks: [], details: { ...place, museumQid: place.qid, museumLabel: place.label } })),
    });
    return museumSource(null, {}) as SyncServiceConfig<unknown>;
  }
  if (sourceId === WORSHIP) {
    vi.mocked(collectPlacesOfWorship).mockResolvedValue({ ...collected, items: places.map(place => ({ ...place, type: 'church' as const, artworks: [], door: 'place' as const })) });
    return worshipSource(gather, {}) as SyncServiceConfig<unknown>;
  }
  if (sourceId === ARCHAEOLOGY_SOURCE_ID) {
    vi.mocked(collectArchaeology).mockResolvedValue({
      ...collected, refusedOutlines: [], refusedFinds: new Set(),
      items: places.map(place => (site
        ? { ...place, type: 'site' as const, osm: { verdict: 'none' as const, object: null, tag: null, extentFrom: null, readAt: DUMP_DAY, door: 'local' as const }, extentWkt: null, extentTags: null, admissionWhy: null }
        : { ...place, type: 'museum' as const, categories: [], nature: 'archaeological' as const, natureWhy: 'fixture', admissionWhy: null, treasures: [] })),
    } as Awaited<ReturnType<typeof collectArchaeology>>);
    return archaeologySource(gather, {}) as SyncServiceConfig<unknown>;
  }
  const landmarks = places.map(place => ({ ...place, type: 'fixture', artwork: false, ...(casts ? { casts } : {}) }) as unknown as WikidataLandmark);
  return placeSource(sourceId, gather, { classify: async () => ({ items: landmarks, fetched: items.length, filtered: [] }), types: ['fixture'], tag: 'fixture' }) as SyncServiceConfig<unknown>;
}

/** One run of the source over `items`; answers what its closing line says of addresses. */
async function runs(sourceId: number, items: readonly string[], options: Options = {}): Promise<string> {
  const { dryRun = false } = options;
  const progress = {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0, created: 0, updated: 0, unchanged: 0,
    missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0, currentItem: '', logId: log, dryRun,
  } as SyncProgress;
  const config = runOf(sourceId, items, options);
  const { items: fetched } = await config.fetchItems(progress, []);
  for (const item of fetched) {
    await config.processItem(item, progress, { dryRun, syncLogId: log, onLocationsChanged: () => {}, withdrawalSkippedReason: null, readAt: DUMP_DAY });
  }
  return /Addresses from [^.]*/.exec(completionMessage(progress, 'success', { withdrawal: null, admissionSweep: null }))?.[0] ?? '';
}
const changes = (gained: number, changed: number, lost: number) => `Addresses from Wikidata: ${gained} new, ${changed} changed, ${lost} removed`;

/** The addresses the item's records hold, by source, and the one its place shows. */
async function held(item: string): Promise<{ on: Record<number, string>; shown: string | null }> {
  const { rows } = await pool.query<{ source_id: number; text: string | null; address: string | null }>(
    `SELECT m.source_id, a.text, e.address FROM source_records m JOIN experiences e ON e.id = m.experience_id
       LEFT JOIN record_addresses a ON a.record_id = m.id AND a.origin = 'wikidata' WHERE m.external_id = $1`, [item],
  );
  return { on: Object.fromEntries(rows.flatMap(({ source_id, text }) => (text === null ? [] : [[source_id, text]]))), shown: rows[0]?.address ?? null };
}
const shown = async (item: string) => (await held(item)).shown;

/** The item's place in another kind too, by the source's own record. */
const alsoIn = (item: string, sourceId: number, externalId = item) => pool.query(
  `INSERT INTO source_records (experience_id, source_id, kind_id, external_id, reported_location)
   SELECT r.experience_id, s.id, s.kind_id, $3, r.reported_location FROM source_records r, experience_sources s WHERE r.external_id = $1 AND s.id = $2 LIMIT 1`,
  [item, sourceId, externalId],
);
const leaves = (item: string, sourceId: number) => pool.query("UPDATE source_records SET admission = 'refused' WHERE external_id = $1 AND source_id = $2", [item, sourceId]);

beforeAll(async () => {
  readersBefore = (await pool.query<{ id: number; wikidata_reader: string }>('SELECT id, wikidata_reader FROM experience_sources WHERE id = ANY ($1)', [RUNS])).rows;
  log = (await pool.query<{ id: number }>(
    "INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id", [ART_MUSEUMS_SOURCE_ID],
  )).rows[0].id;
});

beforeEach(async () => {
  await pool.query("UPDATE experience_sources SET wikidata_reader = 'subset' WHERE id = ANY ($1)", [RUNS]);
  await clearPlaces();
  await subsetOf(HOUSES);
});

afterAll(async () => {
  await clearPlaces();
  await clearSubset();
  await clearArticles();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
  for (const { id, wikidata_reader } of readersBefore) await pool.query('UPDATE experience_sources SET wikidata_reader = $2 WHERE id = $1', [id, wikidata_reader]);
  await pool.end();
});

describe('the address of a place by its kind\'s run (#1193, ADR-0312)', () => {
  it.each(ADDRESSED_SOURCES)("is Wikidata's, none where it states none, and follows it until it is gone: source %i", async (source) => {
    await wikidataSays(CASA_AZUL, 'Londres 247, 04100 Ciudad de México');
    expect(await runs(source, [CASA_AZUL, STATION], { dryRun: true })).toBe(changes(1, 0, 0));
    expect((await held(CASA_AZUL)).on).toEqual({});
    expect(await runs(source, [CASA_AZUL, STATION])).toBe(changes(1, 0, 0));
    expect(await held(CASA_AZUL)).toEqual({ on: { [source]: 'Londres 247' }, shown: 'Londres 247' });
    expect(await held(STATION)).toEqual({ on: {}, shown: null });
    expect(await runs(source, [CASA_AZUL, STATION])).toBe('');

    await wikidataSays(CASA_AZUL, 'Londres 249');
    expect(await runs(source, [CASA_AZUL], { dryRun: true })).toBe(changes(0, 1, 0));
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    await runs(source, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Londres 249');

    await wikidataSays(CASA_AZUL);
    expect(await runs(source, [CASA_AZUL])).toBe(changes(0, 0, 1));
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it('is the line held while the item states it as equally good, for every run that reads the item, and another once it does not (ADR-0341)', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(WORSHIP, [CASA_AZUL]);
    await wikidataSays(CASA_AZUL, 'Allende 1', 'Londres 247');
    expect(await runs(WORSHIP, [CASA_AZUL])).toBe('');
    await alsoIn(CASA_AZUL, ART_MUSEUMS_SOURCE_ID);
    await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL]);
    expect(await held(CASA_AZUL)).toEqual({ on: { [WORSHIP]: 'Londres 247', [ART_MUSEUMS_SOURCE_ID]: 'Londres 247' }, shown: 'Londres 247' });
    await wikidataSays(CASA_AZUL, 'Allende 1');
    await runs(WORSHIP, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Allende 1');
  });

  it.each([[BRIDGES, {}], [SQUARES, {}], [ARCHAEOLOGY_SOURCE_ID, { site: true }]] as const)('is none in a kind found by the map: source %i', async (source, options) => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    expect(await runs(source, [CASA_AZUL], options)).toBe('');
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it('is on every record of an item in two kinds, whichever run writes it', async () => {
    await runs(WORSHIP, [CASA_AZUL]);
    await alsoIn(CASA_AZUL, LIFE_HOMES_SOURCE_ID);
    await alsoIn(CASA_AZUL, BRIDGES);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(WORSHIP, [CASA_AZUL]);
    expect((await held(CASA_AZUL)).on).toEqual({ [WORSHIP]: 'Londres 247', [LIFE_HOMES_SOURCE_ID]: 'Londres 247', [BRIDGES]: 'Londres 247' });
    const said = new Map([[CASA_AZUL, { text: 'Londres 249', textEn: null, readFrom: CASA_AZUL, readAt: DUMP_DAY }]]);
    await writeHouseAddresses(CASA_AZUL, { wikidata: said, osm: new Map() });
    expect((await held(CASA_AZUL)).on).toEqual({ [WORSHIP]: 'Londres 249', [LIFE_HOMES_SOURCE_ID]: 'Londres 249', [BRIDGES]: 'Londres 249' });
  });

  it('is a square alone for a monument, and for a church only while it is a monument too', async () => {
    await standsOnTheSquare(CASA_AZUL);
    expect(await runs(WORSHIP, [CASA_AZUL])).toBe('');
    expect(await runs(MONUMENTS, [CASA_AZUL])).toBe(changes(1, 0, 0));
    expect(await shown(CASA_AZUL)).toBe('Plaza Mayor');
    // Both runs say the same of one item, so neither takes away what the other wrote.
    expect(await runs(WORSHIP, [CASA_AZUL])).toBe('');
    expect((await held(CASA_AZUL)).on).toEqual({ [WORSHIP]: 'Plaza Mayor', [MONUMENTS]: 'Plaza Mayor' });
    await leaves(CASA_AZUL, MONUMENTS);
    expect(await runs(WORSHIP, [CASA_AZUL])).toBe(changes(0, 0, 1));
    expect(await shown(CASA_AZUL)).toBeNull();
  });

  it('is none for a work that stands in several places', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(MONUMENTS, [CASA_AZUL]);
    const casts = [{ key: `${CASA_AZUL}$a`, name: 'Bilbao', lat: 43.269189, lon: -2.932958 }, { key: `${CASA_AZUL}$b`, name: 'Ottawa', lat: 45.429333, lon: -75.697277 }];
    expect(await runs(MONUMENTS, [CASA_AZUL], { casts })).toBe(changes(0, 0, 1));
    expect((await held(CASA_AZUL)).on).toEqual({});
    await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY ($1))', [casts.map(({ key }) => key)]);
  });

  it.each([WORSHIP, ART_MUSEUMS_SOURCE_ID])('is none at a World Heritage site, and is taken away once the place is one: source %i', async (source) => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(source, [CASA_AZUL]);
    await alsoIn(CASA_AZUL, 1, '990033491');
    expect(await runs(source, [CASA_AZUL])).toBe(changes(0, 0, 1));
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it("leaves a curator's own as it is", async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(TOWERS, [CASA_AZUL]);
    await pool.query(
      `UPDATE experiences SET address = 'Calle Londres 247', address_en = NULL, address_origin = NULL, address_read_from = NULL, curated_fields = array_append(curated_fields, 'address')
        WHERE id = (SELECT experience_id FROM source_records WHERE external_id = $1)`, [CASA_AZUL]);
    await wikidataSays(CASA_AZUL, 'Londres 249');
    await runs(TOWERS, [CASA_AZUL]);
    expect(await held(CASA_AZUL)).toEqual({ on: { [TOWERS]: 'Londres 249' }, shown: 'Calle Londres 247' });
  });

  it('stands where the copy does not hold the item, and where the run has no copy to read', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await wikidataSays(FINCA, 'Calle Vigía 1');
    await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL, FINCA]);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [CASA_AZUL]);
    await wikidataSays(FINCA);
    expect(await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL, FINCA])).toBe(changes(0, 0, 1));
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    expect(await shown(FINCA)).toBeNull();

    // The live service: nothing is read of the copy, which holds no address of the Casa Azul any more.
    await subsetOf(HOUSES);
    await pool.query("UPDATE experience_sources SET wikidata_reader = 'live' WHERE id = $1", [ART_MUSEUMS_SOURCE_ID]);
    expect(await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL])).toBe('');
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
  });
});

/** The layer draws an object that names the item, `east` metres or so from the house's point. */
async function mapDraws(item: string, tags: Record<string, string>, east = 10): Promise<void> {
  const { lat, lon } = HOUSES.find(house => house.item === item)!;
  await pool.query('DELETE FROM osm_objects WHERE wikidata = $1', [item]);
  await pool.query(
    "INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ('W', $1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326))",
    [Number(item.slice(1)), JSON.stringify({ wikidata: item, ...tags }), item, lon + east / 105_000, lat]);
}
const onTheMap = async (item: string) => (await pool.query(
  `SELECT a.text, a.read_from, a.read_at::text FROM record_addresses a JOIN source_records r ON r.id = a.record_id
    WHERE r.external_id = $1 AND a.origin = 'osm'`, [item])).rows;
const mapChanges = (gained: number, changed: number, lost: number) => `Addresses from the map: ${gained} new, ${changed} changed, ${lost} removed`;

describe("the map's address of a place (#1193)", () => {
  it.each(ADDRESSED_SOURCES)("is shown where Wikidata gives none, comes after Wikidata's, and is gone with the map's: source %i", async (source) => {
    await mapDraws(CASA_AZUL, { 'addr:street': 'Londres', 'addr:housenumber': '247' });
    expect(await runs(source, [CASA_AZUL], { dryRun: true })).toBe(mapChanges(1, 0, 0));
    expect(await onTheMap(CASA_AZUL)).toEqual([]);
    await runs(source, [CASA_AZUL]);
    expect(await onTheMap(CASA_AZUL)).toEqual([{ text: 'Londres 247', read_from: `way/${CASA_AZUL.slice(1)}`, read_at: DUMP_DAY }]);
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    expect(await runs(source, [CASA_AZUL])).toBe('');

    await wikidataSays(CASA_AZUL, 'Allende 1');
    await runs(source, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Allende 1');
    await wikidataSays(CASA_AZUL);
    await mapDraws(CASA_AZUL, { building: 'yes' });
    await runs(source, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBeNull();
  });

  it('is none of an object far from the place, of a village with a number, nor at a World Heritage site', async () => {
    const address = { 'addr:street': 'Londres', 'addr:housenumber': '247' };
    await mapDraws(CASA_AZUL, address, 400);
    await mapDraws(FINCA, { 'addr:place': 'San Francisco de Paula', 'addr:housenumber': '7' });
    await runs(WORSHIP, [CASA_AZUL, FINCA]);
    expect([await shown(CASA_AZUL), await shown(FINCA)]).toEqual([null, null]);
    await mapDraws(CASA_AZUL, address);
    await runs(WORSHIP, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    await alsoIn(CASA_AZUL, 1, '990033491');
    await runs(WORSHIP, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBeNull();
  });

  it('is a square alone for a monument and not for a church', async () => {
    await mapDraws(CASA_AZUL, { 'addr:street': 'Plaza Mayor' });
    await runs(WORSHIP, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBeNull();
    await runs(MONUMENTS, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Plaza Mayor');
    await mapDraws(CASA_AZUL, { 'addr:street': 'Plaza Mayor', 'addr:housenumber': 's/n' });
    expect(await runs(MONUMENTS, [CASA_AZUL])).toBe('');
  });

  it('is written by a run that asks the live Wikidata, which reads no address of the copy', async () => {
    await wikidataSays(CASA_AZUL, 'Allende 1');
    await mapDraws(CASA_AZUL, { 'addr:street': 'Londres', 'addr:housenumber': '247' });
    await pool.query("UPDATE experience_sources SET wikidata_reader = 'live' WHERE id = $1", [ART_MUSEUMS_SOURCE_ID]);
    expect(await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL])).toBe(mapChanges(1, 0, 0));
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
  });

  it("is renewed by the kind's run once the place left it, and stands where no layer is held", async () => {
    await mapDraws(CASA_AZUL, { 'addr:street': 'Londres', 'addr:housenumber': '247' });
    await runs(TOWERS, [CASA_AZUL]);
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    await mapDraws(CASA_AZUL, { 'addr:street': 'Londres', 'addr:housenumber': '249' });
    await leaves(CASA_AZUL, TOWERS);
    await runs(TOWERS, [KLUSHINO]);
    expect((await onTheMap(CASA_AZUL))[0].text).toBe('Londres 249');
    await pool.query('TRUNCATE osm_layer_builds, osm_objects');
    await runs(TOWERS, [CASA_AZUL]);
    expect((await onTheMap(CASA_AZUL))[0].text).toBe('Londres 249');
  });
});

describe('the address of a place that left its kind', () => {
  it("is renewed by that kind's run, and never by the houses'", async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(MONUMENTS, [CASA_AZUL, KLUSHINO]);
    await alsoIn(CASA_AZUL, LIFE_HOMES_SOURCE_ID);
    await runs(MONUMENTS, [CASA_AZUL, KLUSHINO]);
    await leaves(CASA_AZUL, MONUMENTS);
    await wikidataSays(CASA_AZUL, 'Londres 249');

    await renewOtherAddresses([], DUMP_DAY);
    expect((await held(CASA_AZUL)).on).toEqual({ [MONUMENTS]: 'Londres 247', [LIFE_HOMES_SOURCE_ID]: 'Londres 247' });
    await runs(MONUMENTS, [KLUSHINO], { dryRun: true });
    expect((await held(CASA_AZUL)).on[MONUMENTS]).toBe('Londres 247');
    await runs(MONUMENTS, [KLUSHINO]);
    expect((await held(CASA_AZUL)).on).toEqual({ [MONUMENTS]: 'Londres 249', [LIFE_HOMES_SOURCE_ID]: 'Londres 249' });
    await wikidataSays(CASA_AZUL);
    await runs(MONUMENTS, [KLUSHINO]);
    expect((await held(CASA_AZUL)).on).toEqual({});
  });

  it('is taken away where only a kind found by the map admits it: a church that is a ruin now', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await runs(WORSHIP, [CASA_AZUL]);
    await runs(ARCHAEOLOGY_SOURCE_ID, [CASA_AZUL], { site: true });
    expect((await held(CASA_AZUL)).on).toEqual({ [WORSHIP]: 'Londres 247' });
    await runs(WORSHIP, [CASA_AZUL]);
    expect((await held(CASA_AZUL)).on).toEqual({ [WORSHIP]: 'Londres 247', [ARCHAEOLOGY_SOURCE_ID]: 'Londres 247' });
    // The church stands as one, so Archaeology's run leaves it its address.
    await runs(ARCHAEOLOGY_SOURCE_ID, [CASA_AZUL], { site: true });
    expect(await shown(CASA_AZUL)).toBe('Londres 247');
    await leaves(CASA_AZUL, WORSHIP);
    await runs(ARCHAEOLOGY_SOURCE_ID, [CASA_AZUL], { site: true });
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it("is the houses' run's to renew where no other run's record holds it", async () => {
    await runs(ART_MUSEUMS_SOURCE_ID, [CASA_AZUL]);
    await alsoIn(CASA_AZUL, LIFE_HOMES_SOURCE_ID);
    await leaves(CASA_AZUL, ART_MUSEUMS_SOURCE_ID);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await pool.query(
      `INSERT INTO record_addresses (record_id, text, origin, read_from, read_at)
       SELECT id, 'Londres 1', 'wikidata', $1::varchar, $2 FROM source_records WHERE external_id = $1 AND source_id = $3`, [CASA_AZUL, DUMP_DAY, LIFE_HOMES_SOURCE_ID]);
    await renewOtherAddresses([], DUMP_DAY);
    expect((await held(CASA_AZUL)).on[LIFE_HOMES_SOURCE_ID]).toBe('Londres 247');
  });
});
