import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../../db/index.js';
import { readCatalogue } from './catalogue.js';

/**
 * Which item names a place to the comparison (#3908), against PostgreSQL: a group of places with no ground of its own
 * claims no item, and is still known by the item of its own record in a kind.
 */

const GROUP = 924200;
const OWN_ITEM = `Q${GROUP}`;
const SITE_ITEM = `Q${GROUP + 1}`;

const clear = () => pool.query('DELETE FROM experiences WHERE id = $1', [GROUP]);

/** A group shown in a kind: its record is of one item, and it carries a second that only refers to it. */
async function group(): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, shape) VALUES ($1, 'Group fixture', 'none')`, [GROUP]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.kind_id IS NOT NULL AND s.id <> 1 ORDER BY s.id LIMIT 1`,
    [GROUP, OWN_ITEM]);
  await pool.query('DELETE FROM place_identifiers WHERE experience_id = $1', [GROUP]);
  await pool.query(
    `INSERT INTO place_identifiers (experience_id, scheme, value, identifies, claims_identity, basis)
     SELECT $1::int, 'wikidata', item, FALSE, FALSE, ARRAY['fixture'] FROM unnest($2::text[]) item`,
    [GROUP, [OWN_ITEM, SITE_ITEM]]);
}

/** The items of the group the comparison reads when a gold file names `item`. */
async function readBy(item: string): Promise<string[] | undefined> {
  const scope = { box: [0, 0, 0.001, 0.001] as [number, number, number, number], wikidata: [item], whc: [], osm: [] };
  const read = await inTransaction((client) => readCatalogue(client, scope, new Map()));
  return read.find((subject) => subject.sort === 'place' && subject.id === GROUP)?.ids.wikidata;
}

describe('readCatalogue', () => {
  beforeEach(async () => {
    await clear();
    await group();
  });
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  it('knows a group by the item of its own record, though the group claims none', async () => {
    expect(await readBy(OWN_ITEM)).toEqual([OWN_ITEM]);
  });

  it('does not know it by an item that only refers to it', async () => {
    expect(await readBy(SITE_ITEM)).toBeUndefined();
  });

  it('does not know it by its own record\'s item once a curator has said that it only refers to it', async () => {
    await pool.query("INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'refers')", [GROUP, OWN_ITEM]);
    expect(await readBy(OWN_ITEM)).toBeUndefined();
  });
});
