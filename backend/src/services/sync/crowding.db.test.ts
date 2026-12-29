/**
 * Which records the run counts readers for (#3759), against PostgreSQL: every
 * one with an item, whatever its kind. Ids are the fixture's own, deleted
 * before and after.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { measuredMemberships } from './crowding.js';

const HERITAGE = 939700;
const NO_ITEM = 939701;
const ART = 939702;
const PLACES = [HERITAGE, NO_ITEM, ART];

const clear = () => pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);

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

  it('leaves out a record that names no item', async () => {
    const site = await record(NO_ITEM, 'UNESCO World Heritage Sites', '999092', null);
    expect(await itemsOf(site.id)).toBeUndefined();
  });

  it('takes a record its source knows by an item by that item alone', async () => {
    const work = await record(ART, 'Public art', 'Q939702001', null);
    expect(await itemsOf(work.id)).toEqual(['Q939702001']);
  });
});
