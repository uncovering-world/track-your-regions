import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { readComponentAreas, recordComponentAreas } from './componentAreas.js';

/**
 * What a World Heritage run writes of its components' areas (#2811), against
 * PostgreSQL: the Rideau Canal (1221) with its canal and two of its forts as
 * the development catalogue and the Wikidata subset held them on 2026-12-22,
 * read from the subset's tables onto each component's record in the site.
 */

const RIDEAU = 9611;
const CANAL = 9612;
const FORT_HENRY = 9613;
const MURNEY_TOWER = 9614;
const PLACES = [RIDEAU, CANAL, FORT_HENRY, MURNEY_TOWER];
/** The fixture's own items, standing for Q651323 (the canal) and Q1185336 (Fort Henry). */
const CANAL_ITEM = 'Q96110001';
const FORT_ITEM = 'Q96110002';
/** An item naming the whole property, 1221. */
const PROPERTY_ITEM = 'Q96110003';
const ITEMS = [CANAL_ITEM, FORT_ITEM, PROPERTY_ITEM];

const hectares = (amount: number, part: string) => ({
  id: `x$${amount}`, value: { amount: `+${amount}`, unit: 'http://www.wikidata.org/entity/Q35852' }, qualifiers: { P518: [part] },
});

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1::text[])', [ITEMS]);
}

/** An item of the subset carrying the reference `ref`, with these `P2046` statements. */
async function item(id: string, ref: string, areas: object[]): Promise<void> {
  await pool.query('DELETE FROM wikidata_claims WHERE subject = $1', [id]);
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value) VALUES ($1, 'P757', $1 || '$1', 0, to_jsonb($2::text))`,
    [id, ref],
  );
  await pool.query(
    `INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 0, jsonb_build_object('id', $1::text, 'claims', jsonb_build_object('P2046', $2::jsonb)))
     ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity`,
    [id, JSON.stringify(areas)],
  );
}

async function component(id: number, ref: string, name: string): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-76.45, 44.23), 4326))', [id, name]);
  await pool.query(
    'INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name) VALUES ($1, $2, 10, $3, $4)',
    [id, RIDEAU, ref, name],
  );
}

/** Every component's figures, by its place. */
async function held(): Promise<Record<number, unknown>> {
  const { rows } = await pool.query<{ id: number; area: number | null; buffer: number | null; item: string | null; criteria: unknown }>(
    `SELECT rec.experience_id AS id, i.area_ha::float8 AS area, i.buffer_ha::float8 AS buffer, i.areas_item AS item, i.criteria
       FROM source_records rec JOIN record_heritage_inscriptions i ON i.record_id = rec.id WHERE rec.whole_id = $1`, [RIDEAU]);
  return Object.fromEntries(rows.map(({ id, ...figures }) => [id, figures]));
}

const report = { failedSites: 0 };
const run = async (refs = ['1221-001', '1221-002', '1221-006']) =>
  recordComponentAreas((await readComponentAreas())!, RIDEAU, refs, report);

const CANAL_FIGURES = { area: 21427.07, buffer: 2334.78, item: CANAL_ITEM, criteria: null };
const FORT_FIGURES = { area: 23.9, buffer: 11.88, item: FORT_ITEM, criteria: null };

beforeEach(async () => {
  await clear();
  report.failedSites = 0;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Rideau Canal', ST_SetSRID(ST_MakePoint(-75.77, 45.0), 4326))`, [RIDEAU]);
  await component(CANAL, '1221-001', 'Rideau Canal (Leeds and Grenville)');
  await component(FORT_HENRY, '1221-002', 'Fort Henry, Kingston');
  await component(MURNEY_TOWER, '1221-006', 'Murney Tower, Kingston');
  await item(CANAL_ITEM, '1221-001', [hectares(21427.07, 'Q9259'), hectares(2334.78, 'Q64364418')]);
  await item(FORT_ITEM, '1221-002', [hectares(23.9, 'Q9259'), hectares(11.88, 'Q64364418')]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a serial site's components", () => {
  it("are read by a component's number, never by the property's", async () => {
    await item(PROPERTY_ITEM, '1221', [hectares(21454.81, 'Q9259')]);
    expect([...(await readComponentAreas())!.keys()].filter((ref) => ref.startsWith('1221')).sort()).toEqual(['1221-001', '1221-002']);
  });

  it('hold the inscribed and the buffer area of their own item, with the item, and no criteria', async () => {
    await run();
    // No item carries Murney Tower's reference, so it holds no figure.
    expect(await held()).toEqual({ [CANAL]: CANAL_FIGURES, [FORT_HENRY]: FORT_FIGURES });
    expect(report.failedSites).toBe(0);
  });

  it('take a corrected figure, and lose one Wikidata no longer states', async () => {
    await run();
    await item(CANAL_ITEM, '1221-001', [hectares(21427.08, 'Q9259')]);
    await item(FORT_ITEM, '1221-002', []);
    await run();
    expect(await held()).toEqual({ [CANAL]: { ...CANAL_FIGURES, area: 21427.08, buffer: null } });
  });

  it("keep a curator's area whatever the run reads, a changed one and none", async () => {
    await run();
    await pool.query(`UPDATE source_records SET curated_fields = '{heritage.area}' WHERE experience_id = ANY($1::int[])`, [[CANAL, FORT_HENRY]]);
    await item(CANAL_ITEM, '1221-001', [hectares(1, 'Q9259')]);
    await item(FORT_ITEM, '1221-002', []);
    await run();
    expect(await held()).toEqual({ [CANAL]: CANAL_FIGURES, [FORT_HENRY]: FORT_FIGURES });
  });

  it('are left as they stand where the run wrote no line of them, and where the list gives them no more', async () => {
    await run();
    await item(CANAL_ITEM, '1221-001', []);
    await item(FORT_ITEM, '1221-002', []);
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1', [CANAL]);
    await run(['1221-001']);
    expect(await held()).toEqual({ [CANAL]: CANAL_FIGURES, [FORT_HENRY]: FORT_FIGURES });
  });

  it('hold none where the list gives their reference several times, as W-Arly-Pendjari in three countries', async () => {
    await run();
    await pool.query(`UPDATE source_records SET external_id = '1221-001' WHERE experience_id = $1`, [MURNEY_TOWER]);
    await run(['1221-001', '1221-001', '1221-002']);
    expect(await held()).toEqual({ [FORT_HENRY]: FORT_FIGURES });
  });

  it("count a site whose write failed and leave the run going", async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await recordComponentAreas(new Map([['1221-001', { areaHa: -1, bufferHa: null, item: CANAL_ITEM }]]), RIDEAU, ['1221-001'], report);
    expect(report.failedSites).toBe(1);
    expect(await held()).toEqual({});
    error.mockRestore();
  });
});
