import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines, writeLineItems } from './componentLineWriter.js';

/**
 * A World Heritage run records each component's Wikidata item on the record
 * of its line (#1269, ADR-0156 decision 2), against PostgreSQL, on three
 * components of Prehistoric Pile Dwellings around the Alps (1363), each a part
 * of the site as the run leaves a site of several lines: one resolves to its
 * item, one holds an item the run's index resolves its reference to no item
 * for and keeps it (#2708), and one a curator chose an item for keeps that.
 */

const PILES = 9820;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [PILES]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [PILES]);
}

/** The item a part's record holds, and a curator's claim on it, as the run would find it. */
async function recordItem(ref: string, item: string, claimed: boolean): Promise<void> {
  await pool.query(
    `UPDATE source_records SET wikidata_items = ARRAY[$3], curated_fields = $4::varchar[]
      WHERE source_id = 10 AND whole_id = $1 AND external_id = $2`,
    [PILES, ref, item, claimed ? ['wikidata_items'] : []],
  );
}

const items = async () => (await pool.query<{ external_ref: string; wikidata_item: string | null }>(
  `SELECT external_id AS external_ref, wikidata_items[1] AS wikidata_item
     FROM source_records WHERE source_id = 10 AND whole_id = $1 ORDER BY external_id`, [PILES],
)).rows;

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number }>(
    `SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Prehistoric Pile Dwellings around the Alps', ST_SetSRID(ST_MakePoint(9.0, 47.5), 4326))`,
    [PILES],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9820', 'auto', NOW() FROM experience_sources s WHERE s.id = $2`,
    [PILES, source.id],
  );
  await writeComponentLines(PILES, [
    { name: '1363-061', ref: '1363-061', lon: 9.0, lat: 47.5 },
    { name: '1363-070', ref: '1363-070', lon: 9.1, lat: 47.5 },
    { name: '1363-099', ref: '1363-099', lon: 9.2, lat: 47.5 },
  ], { sourceId: source.id, syncLogId: null });
  await recordItem('1363-070', 'Q31828921', false);
  await recordItem('1363-099', 'Q99999999', true);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a component's Wikidata item", () => {
  it('is recorded, kept where the run resolved the reference to none, and kept where a curator chose it', async () => {
    // 1363-070 resolved to no item this run, so the run passes nothing for it.
    const changed = await writeLineItems(PILES, [
      { ref: '1363-061', item: 'Q2108010' },
      { ref: '1363-099', item: 'Q2108011' },
    ]);

    expect(changed).toBe(1);
    expect(await items()).toEqual([
      { external_ref: '1363-061', wikidata_item: 'Q2108010' },
      { external_ref: '1363-070', wikidata_item: 'Q31828921' },
      { external_ref: '1363-099', wikidata_item: 'Q99999999' },
    ]);
    expect(await writeLineItems(PILES, [{ ref: '1363-061', item: 'Q2108010' }])).toBe(0);
  });
});
