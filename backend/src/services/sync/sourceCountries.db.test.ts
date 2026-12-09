import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { resolveCountries } from './sourceCountries.js';
import { transformRecord } from './unescoSyncService.js';
import { statesPartiesOf } from './unescoHeritage.js';
import type { UnescoApiRecord } from './types.js';

/**
 * The countries a source names, kept on its record of the place as rows of
 * the registry of countries (`source_records.reported_countries`, #2135),
 * against PostgreSQL. The UNESCO run's states parties: Victoria Falls in
 * Zambia and Zimbabwe, Kluane / Wrangell-St. Elias in Canada and the United
 * States, the Armenian Monastic Ensembles of Iran in Iran alone, each as the
 * list names them (read off the development catalogue on 2026-12-09). A
 * Wikidata kind's `P17`: Trajan's Bridge in Romania (Q218) and Serbia (Q403),
 * and Kosovo (Q1246), an entry ISO does not list. The ids the fixture's
 * records carry are its own, deleted before and after.
 */

const UNESCO = 1;
const IDS = { victoriaFalls: '99509', kluane: '99072', armenianMonasteries: '99262', trajansBridge: 'Q9849786' };

const unescoRecord = (id_no: string, name_en: string, iso_codes: string, lat: number, lon: number): UnescoApiRecord => ({
  id_no, name_en, category: 'Natural', iso_codes, geo_point_2d: { lat, lon },
});

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($1::text[]))',
    [Object.values(IDS)],
  );
}

/** The registry's keys of the countries a record names, in the order it keeps them. */
async function countriesOf(externalId: string): Promise<string[] | null> {
  return (await pool.query<{ countries: string[] | null }>(
    `SELECT (SELECT array_agg(c.key::text ORDER BY k.n) FROM unnest(m.reported_countries) WITH ORDINALITY k(id, n)
                JOIN countries c ON c.id = k.id) AS countries
       FROM source_records m WHERE m.external_id = $1`, [externalId],
  )).rows[0].countries;
}

/** What the UNESCO run writes of one record of the list: its states parties read through the registry. */
async function unescoRun(record: UnescoApiRecord): Promise<void> {
  const site = transformRecord(record);
  if (!site) throw new Error(`no site from ${record.id_no}`);
  const countries = await resolveCountries(new Map([[site.externalId, { keys: statesPartiesOf(record) }]]), '[spec]');
  await upsertExperienceRecord({ ...site, reportedCountries: countries.get(site.externalId) });
}

const trajansBridge = (sourceId: number, reportedCountries?: readonly number[] | null): ExperienceUpsertParams => ({
  sourceId, externalId: IDS.trajansBridge, name: "Trajan's Bridge", nameLocal: { en: "Trajan's Bridge" },
  subtitle: null, description: null, type: null, tags: [], lon: 22.6667, lat: 44.6236, imageUrl: null,
  metadata: { wikidataQid: IDS.trajansBridge }, ...(reportedCountries !== undefined ? { reportedCountries } : {}),
});

beforeEach(clear);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the states parties the UNESCO run keeps on its record (#2135)', () => {
  it('are every country a site crosses, as rows of the registry', async () => {
    await unescoRun(unescoRecord(IDS.victoriaFalls, 'Mosi-oa-Tunya / Victoria Falls', 'zm,zw', -17.9243, 25.8572));
    await unescoRun(unescoRecord(IDS.kluane, 'Kluane / Wrangell-St. Elias / Glacier Bay / Tatshenshini-Alsek', 'ca,us', 60.7500, -139.5000));
    await unescoRun(unescoRecord(IDS.armenianMonasteries, 'Armenian Monastic Ensembles of Iran', 'ir', 39.0897, 44.5425));
    expect(await countriesOf(IDS.victoriaFalls)).toEqual(['ZM', 'ZW']);
    expect(await countriesOf(IDS.kluane)).toEqual(['CA', 'US']);
    // Across the Aras from Armenia, and in Iran alone.
    expect(await countriesOf(IDS.armenianMonasteries)).toEqual(['IR']);
  });

  it('is a list of registry rows, or nothing', async () => {
    await unescoRun(unescoRecord(IDS.armenianMonasteries, 'Armenian Monastic Ensembles of Iran', 'ir', 39.0897, 44.5425));
    for (const refused of [[], [null]]) {
      await expect(pool.query(
        'UPDATE source_records SET reported_countries = $2::smallint[] WHERE external_id = $1 AND source_id = $3',
        [IDS.armenianMonasteries, refused, UNESCO],
      )).rejects.toThrow(/source_records_reported_countries_check/);
    }
  });
});

describe('the countries a Wikidata kind keeps on its record (#2135)', () => {
  it('are kept as read, kept where the run read nothing, and cleared where the item names none', async () => {
    const source = (await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Bridges & engineering marvels'`)).rows[0].id;
    const read = await resolveCountries(new Map([[IDS.trajansBridge, { items: ['Q403', 'Q218'] }], ['kosovo', { items: ['Q1246'] }]]), '[spec]');
    expect((await pool.query('SELECT key FROM countries WHERE id = ANY ($1::smallint[])', [read.get('kosovo')])).rows).toEqual([{ key: 'XK' }]);
    await upsertExperienceRecord(trajansBridge(source, read.get(IDS.trajansBridge)));
    expect(await countriesOf(IDS.trajansBridge)).toEqual(['RO', 'RS']);
    // A run whose door did not answer for the item.
    await upsertExperienceRecord(trajansBridge(source));
    expect(await countriesOf(IDS.trajansBridge)).toEqual(['RO', 'RS']);
    // An item that names no country today.
    await upsertExperienceRecord(trajansBridge(source, null));
    expect(await countriesOf(IDS.trajansBridge)).toBeNull();
  });
});

describe('a change of the countries a record names (#2135, ADR-0251)', () => {
  it('moves what the place is placed by, so the run places it again, and a run that read none moves nothing', async () => {
    const source = (await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Bridges & engineering marvels'`)).rows[0].id;
    const id = new Map((await pool.query<{ key: string; id: number }>(
      `SELECT key, id FROM countries WHERE key IN ('RO', 'RS')`,
    )).rows.map(row => [row.key, row.id]));
    const [romania, serbia] = [id.get('RO')!, id.get('RS')!];
    await upsertExperienceRecord(trajansBridge(source, [romania, serbia]));
    expect((await upsertExperienceRecord(trajansBridge(source, [serbia, romania]))).groundMoved).toBe(false);
    // A run whose door did not answer for the item leaves the record's countries, and the place, where they were.
    expect((await upsertExperienceRecord(trajansBridge(source))).groundMoved).toBe(false);
    expect((await upsertExperienceRecord(trajansBridge(source, [romania]))).groundMoved).toBe(true);
    expect((await upsertExperienceRecord(trajansBridge(source, null))).groundMoved).toBe(true);
    expect((await upsertExperienceRecord(trajansBridge(source, null))).groundMoved).toBe(false);
  });
});
