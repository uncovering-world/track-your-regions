import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The collection is the fixture's: what the pipeline would answer, handed in whole.
vi.mock('./pipeline.js', () => ({ collectTier1Museums: vi.fn() }));
vi.mock('../commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));

import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { CASA_AZUL, clearArticles, clearSubset, DUMP_DAY, FINCA, HOUSES, KLUSHINO, STATION, subsetOf } from '../../../testSupport/houseCopies.js';
import { renewOtherAddresses, writeHouseAddresses } from '../lifeHomes/houseAddresses.js';
import { museumSource } from '../museumSyncService.js';
import { ART_MUSEUMS_SOURCE_ID } from '../passes.js';
import { completionMessage } from '../runLog.js';
import type { CollectedMuseum, SyncProgress } from '../types.js';
import { collectTier1Museums } from './pipeline.js';

/**
 * What an Art Museums run writes of its museums' addresses (#1193, ADR-0312),
 * through the run's own fetch and writes against PostgreSQL, over a small copy
 * of Wikidata. The museums are the houses that copy holds.
 */

const ITEMS = HOUSES.map(({ item }) => item);
let log: number;
let readerBefore: string;

async function clearPlaces(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY ($1))', [ITEMS]);
}

const wikidataSays = (item: string, ...texts: string[]) => pool.query(
  "UPDATE wikidata_entities SET entity = jsonb_set(entity, '{claims,P6375}', $2::jsonb) WHERE id = $1",
  [item, JSON.stringify(texts.map((text, n) => ({ id: `${item}$${n + 6}`, value: { text, language: 'es' } })))],
);

const museum = (item: string): CollectedMuseum => {
  const { label, lat, lon } = HOUSES.find(house => house.item === item)!;
  return {
    qid: item, label, artworks: [],
    details: { museumQid: item, museumLabel: label, description: null, lat, lon, imageUrl: null, itemPictures: [], website: null, articleUrl: null },
  };
};

/** One run over `items`; answers what its closing line says of addresses. */
async function run(items: string[], dryRun = false): Promise<string> {
  vi.mocked(collectTier1Museums).mockResolvedValue({
    items: items.map(museum), fetched: items.length, filtered: [], refusedContents: [], unwritten: [], placedToday: [],
    diff: { moved: [], gained: [], lost: [], dropped: [] },
  });
  const progress = {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0, created: 0, updated: 0, unchanged: 0,
    missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0, currentItem: '', logId: log, dryRun,
  } as SyncProgress;
  const config = museumSource(null, {});
  const { items: fetched } = await config.fetchItems(progress, []);
  for (const item of fetched) {
    await config.processItem(item, progress, { dryRun, syncLogId: log, onLocationsChanged: () => {}, withdrawalSkippedReason: null, readAt: DUMP_DAY });
  }
  return /Addresses from [^.]*/.exec(completionMessage(progress, 'success', { withdrawal: null, admissionSweep: null }))?.[0] ?? '';
}

/** The addresses the item's records hold, by source, and the one its place shows. */
async function held(item: string): Promise<{ on: Record<number, string>; shown: string | null }> {
  const { rows } = await pool.query<{ source_id: number; text: string | null; address: string | null }>(
    `SELECT m.source_id, a.text, e.address FROM source_records m JOIN experiences e ON e.id = m.experience_id
       LEFT JOIN record_addresses a ON a.record_id = m.id AND a.origin = 'wikidata' WHERE m.external_id = $1`, [item],
  );
  return { on: Object.fromEntries(rows.flatMap(({ source_id, text }) => (text === null ? [] : [[source_id, text]]))), shown: rows[0]?.address ?? null };
}

const alsoAt = (item: string, sourceId: number, kindId: number, externalId: string) => pool.query(
  `INSERT INTO source_records (experience_id, source_id, kind_id, external_id, reported_location)
   SELECT experience_id, $2, $3, $4, reported_location FROM source_records WHERE external_id = $1 AND source_id = $5`,
  [item, sourceId, kindId, externalId, ART_MUSEUMS_SOURCE_ID],
);
const alsoAHouse = async (item: string) => {
  const { rows: [{ kind_id }] } = await pool.query<{ kind_id: number }>('SELECT kind_id FROM experience_sources WHERE id = $1', [LIFE_HOMES_SOURCE_ID]);
  await alsoAt(item, LIFE_HOMES_SOURCE_ID, kind_id, item);
};
const leavesTheKind = (item: string) => pool.query(
  "UPDATE source_records SET admission = 'refused' WHERE external_id = $1 AND source_id = $2", [item, ART_MUSEUMS_SOURCE_ID]);

beforeAll(async () => {
  readerBefore = (await pool.query<{ wikidata_reader: string }>('SELECT wikidata_reader FROM experience_sources WHERE id = $1', [ART_MUSEUMS_SOURCE_ID])).rows[0].wikidata_reader;
  log = (await pool.query<{ id: number }>(
    "INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id", [ART_MUSEUMS_SOURCE_ID],
  )).rows[0].id;
});

beforeEach(async () => {
  await pool.query("UPDATE experience_sources SET wikidata_reader = 'subset' WHERE id = $1", [ART_MUSEUMS_SOURCE_ID]);
  await clearPlaces();
  await subsetOf(HOUSES);
});

afterAll(async () => {
  await clearPlaces();
  await clearSubset();
  await clearArticles();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
  await pool.query('UPDATE experience_sources SET wikidata_reader = $2 WHERE id = $1', [ART_MUSEUMS_SOURCE_ID, readerBefore]);
  await pool.end();
});

describe('the address of an art museum (#1193, ADR-0312)', () => {
  it("is Wikidata's, none where it states none, and follows it until it is gone", async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247, 04100 Ciudad de México');
    expect(await run([CASA_AZUL, STATION], true)).toBe('Addresses from Wikidata: 1 new, 0 changed, 0 removed');
    expect((await held(CASA_AZUL)).on).toEqual({});
    expect(await run([CASA_AZUL, STATION])).toBe('Addresses from Wikidata: 1 new, 0 changed, 0 removed');
    expect(await held(CASA_AZUL)).toEqual({ on: { [ART_MUSEUMS_SOURCE_ID]: 'Londres 247' }, shown: 'Londres 247' });
    expect(await held(STATION)).toEqual({ on: {}, shown: null });
    expect(await run([CASA_AZUL, STATION])).toBe('');

    await wikidataSays(CASA_AZUL, 'Londres 249');
    expect(await run([CASA_AZUL], true)).toBe('Addresses from Wikidata: 0 new, 1 changed, 0 removed');
    expect((await held(CASA_AZUL)).shown).toBe('Londres 247');
    await run([CASA_AZUL]);
    expect((await held(CASA_AZUL)).shown).toBe('Londres 249');

    await wikidataSays(CASA_AZUL);
    expect(await run([CASA_AZUL])).toBe('Addresses from Wikidata: 0 new, 0 changed, 1 removed');
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it('stands where the copy does not hold the item, and where the run has no copy to read', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await wikidataSays(FINCA, 'Calle Vigía 1');
    await run([CASA_AZUL, FINCA]);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [CASA_AZUL]);
    await wikidataSays(FINCA);
    expect(await run([CASA_AZUL, FINCA])).toBe('Addresses from Wikidata: 0 new, 0 changed, 1 removed');
    expect((await held(CASA_AZUL)).shown).toBe('Londres 247');
    expect((await held(FINCA)).shown).toBeNull();

    // The live service: nothing is read of the copy, which holds no address of the Casa Azul any more.
    await subsetOf(HOUSES);
    await pool.query("UPDATE experience_sources SET wikidata_reader = 'live' WHERE id = $1", [ART_MUSEUMS_SOURCE_ID]);
    expect(await run([CASA_AZUL])).toBe('');
    expect((await held(CASA_AZUL)).shown).toBe('Londres 247');
  });

  it("is on both records of a museum that is a famous person's house too, whichever run writes it", async () => {
    await run([CASA_AZUL]);
    await alsoAHouse(CASA_AZUL);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await run([CASA_AZUL]);
    expect((await held(CASA_AZUL)).on).toEqual({ [ART_MUSEUMS_SOURCE_ID]: 'Londres 247', [LIFE_HOMES_SOURCE_ID]: 'Londres 247' });
    const said = new Map([[CASA_AZUL, { text: 'Londres 249', textEn: null, readFrom: CASA_AZUL, readAt: DUMP_DAY }]]);
    await writeHouseAddresses(CASA_AZUL, { wikidata: said, osm: new Map() });
    expect((await held(CASA_AZUL)).on).toEqual({ [ART_MUSEUMS_SOURCE_ID]: 'Londres 249', [LIFE_HOMES_SOURCE_ID]: 'Londres 249' });
  });

  it('is none at a World Heritage site, and is taken away once the museum is one', async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await run([CASA_AZUL]);
    await alsoAt(CASA_AZUL, 1, 1, '990033491');
    expect(await run([CASA_AZUL])).toBe('Addresses from Wikidata: 0 new, 0 changed, 1 removed');
    expect(await held(CASA_AZUL)).toEqual({ on: {}, shown: null });
  });

  it("is renewed by the museums' run once the museum left the kind, and never by the houses'", async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await run([CASA_AZUL, KLUSHINO]);
    await alsoAHouse(CASA_AZUL);
    await run([CASA_AZUL, KLUSHINO]);
    await leavesTheKind(CASA_AZUL);
    await wikidataSays(CASA_AZUL, 'Londres 249');

    await renewOtherAddresses([], DUMP_DAY);
    expect((await held(CASA_AZUL)).on).toEqual({ [ART_MUSEUMS_SOURCE_ID]: 'Londres 247', [LIFE_HOMES_SOURCE_ID]: 'Londres 247' });
    await run([KLUSHINO], true);
    expect((await held(CASA_AZUL)).on[ART_MUSEUMS_SOURCE_ID]).toBe('Londres 247');
    await run([KLUSHINO]);
    expect((await held(CASA_AZUL)).on).toEqual({ [ART_MUSEUMS_SOURCE_ID]: 'Londres 249', [LIFE_HOMES_SOURCE_ID]: 'Londres 249' });
    await wikidataSays(CASA_AZUL);
    await run([KLUSHINO]);
    expect((await held(CASA_AZUL)).on).toEqual({});
  });

  it("is the houses' run's to renew where the museum's record holds none", async () => {
    await run([CASA_AZUL]);
    await alsoAHouse(CASA_AZUL);
    await leavesTheKind(CASA_AZUL);
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await pool.query(
      `INSERT INTO record_addresses (record_id, text, origin, read_from, read_at)
       SELECT id, 'Londres 1', 'wikidata', $1::varchar, $2 FROM source_records WHERE external_id = $1 AND source_id = $3`, [CASA_AZUL, DUMP_DAY, LIFE_HOMES_SOURCE_ID]);
    await renewOtherAddresses([], DUMP_DAY);
    expect((await held(CASA_AZUL)).on[LIFE_HOMES_SOURCE_ID]).toBe('Londres 247');
  });

  it("leaves a curator's own as it is", async () => {
    await wikidataSays(CASA_AZUL, 'Londres 247');
    await run([CASA_AZUL]);
    await pool.query(
      `UPDATE experiences SET address = 'Calle Londres 247', address_en = NULL, address_origin = NULL, address_read_from = NULL, curated_fields = array_append(curated_fields, 'address')
        WHERE id = (SELECT experience_id FROM source_records WHERE external_id = $1)`, [CASA_AZUL]);
    await wikidataSays(CASA_AZUL, 'Londres 249');
    await run([CASA_AZUL]);
    expect(await held(CASA_AZUL)).toEqual({ on: { [ART_MUSEUMS_SOURCE_ID]: 'Londres 249' }, shown: 'Calle Londres 247' });
  });
});
