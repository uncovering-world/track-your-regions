/**
 * Which records the run counts readers for (#3759), against PostgreSQL: every
 * one with an item, whatever its kind. Ids are the fixture's own, deleted
 * before and after.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { COMPONENT_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { measuredMemberships } from './crowding.js';

const HERITAGE = 939700;
const NO_ITEM = 939701;
const ART = 939702;
const PARTS = [939703, 939704];
const PLACES = [HERITAGE, NO_ITEM, ART, ...PARTS];
const OWN = 'crowding-3814-';

const clear = async () => {
  await pool.query('DELETE FROM whole_leaves WHERE whole_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM wikidata_claims WHERE starts_with(statement_id, $1)', [OWN]);
};

/** A place under its source's kind; answers the record and whether that kind has a crowding rule. */
async function record(id: number, source: string, externalId: string, items: string[] | null) {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.49, 41.89), 4326))',
    [id, `Place ${id}`]);
  const { rows } = await pool.query<{ id: number; ruled: boolean }>(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, $4, 'auto', NOW() FROM experience_sources s WHERE s.name = $2
     RETURNING id, (SELECT k.crowding_limit IS NOT NULL FROM ${KINDS} k WHERE k.id = kind_id) AS ruled`,
    [id, source, externalId, items]);
  return rows[0];
}

const itemsOf = async (id: number) => (await measuredMemberships(true)).find(member => member.id === id)?.qids;

beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the records whose readers are counted', () => {
  it('takes a World Heritage site by the items it names, though its kind has no crowding rule', async () => {
    const site = await record(HERITAGE, 'UNESCO World Heritage Sites', '999091', ['Q939700001', 'Q939700002']);
    expect(site.ruled).toBe(false);
    expect(await itemsOf(site.id)).toEqual(['Q939700001', 'Q939700002']);
  });

  it('lets a World Heritage Site wait where the copy of Wikidata its known places are found in is not there', async () => {
    const site = await record(HERITAGE, 'UNESCO World Heritage Sites', '999091', ['Q939700001']);
    const work = await record(ART, 'Public art', 'Q939702001', null);
    const waits = new Map((await measuredMemberships(false)).map(member => [member.id, member.waits]));
    expect([waits.get(site.id), waits.get(work.id)]).toEqual([true, false]);
  });

  it('counts a part that names no item by the one Wikidata ties to its site there, and lets it wait with the site', async () => {
    await record(HERITAGE, 'UNESCO World Heritage Sites', '999091', ['Q939700001']);
    const parts: number[] = [];
    // Two parts, a degree apart: the item stands at the first.
    for (const [east, id] of PARTS.entries()) {
      await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Part', ST_SetSRID(ST_MakePoint(-20 + $2::int, 50), 4326))", [id, east]);
      const { rows } = await pool.query<{ id: number }>(
        `INSERT INTO ${MEMBERSHIPS} (experience_id, source_id, external_id, whole_id, curation_state, published_at)
         VALUES ($1, ${COMPONENT_SOURCE_ID}, $2, $3, 'auto', NOW()) RETURNING id`, [id, `999091-${id}`, HERITAGE]);
      parts.push(rows[0].id);
      await pool.query('INSERT INTO whole_leaves (whole_id, leaf_id, offered) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [HERITAGE, id]);
    }
    const claim = (property: string, subject: string, item: string | null, value: object | string) => pool.query(
      'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, $2, $3, 0, $4, $5)',
      [subject, property, `${OWN}${property}`, item, JSON.stringify(value)]);
    await claim('P527', 'Q939700001', 'Q939703001', 'Q939703001');
    await claim('P625', 'Q939703001', null, { latitude: 50, longitude: -20, globe: 'http://www.wikidata.org/entity/Q2' });

    expect(await itemsOf(parts[0])).toEqual(['Q939703001']);
    expect(await itemsOf(parts[1])).toBeUndefined();
    const waits = new Map((await measuredMemberships(false)).map(member => [member.id, member.waits]));
    expect(parts.map(id => waits.get(id))).toEqual([true, true]);
  });

  it('leaves out a record that names no item', async () => {
    const site = await record(NO_ITEM, 'UNESCO World Heritage Sites', '999092', null);
    expect(await itemsOf(site.id)).toBeUndefined();
  });

  it('takes a record its source knows by an item by that item alone', async () => {
    const work = await record(ART, 'Public art', 'Q939702001', null);
    expect(await itemsOf(work.id)).toEqual(['Q939702001']);
  });
});
