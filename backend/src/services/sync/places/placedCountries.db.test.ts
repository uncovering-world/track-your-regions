import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { placedCountriesOf } from './placedCountries.js';

/**
 * The country of an item the catalogue has not placed yet, read from its own
 * coordinate against PostgreSQL (#2977): the leaf the point lies in, and the
 * country that leaf is attributed to under the neutral point of view. The
 * fixture's base layer is two squares drawn over Zhytomyr and Lublin, so the
 * real monastery of St Anastasia (Q4180734, 50.2661, 28.6181) lies in the first.
 * The rows are the fixture's own, and all are deleted before and after.
 */

const VIEW = 'Placed countries fixture (base layer)';
const ST_ANASTASIA = 'Q4180734';
const MID_ATLANTIC = 'Q979000001';
const NO_POINT = 'Q979000002';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
}

/** A leaf of the fixture's view, a square of one degree about a point, with its country under GADM's point of view. */
async function leaf(view: number, name: string, lon: number, lat: number, country: string): Promise<void> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom)
     VALUES ($1, $2, ST_Multi(ST_MakeEnvelope($3::float8 - 0.5, $4::float8 - 0.5, $3::float8 + 0.5, $4::float8 + 0.5, 4326))) RETURNING id`,
    [view, name, lon, lat],
  );
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = $2`, [rows[0].id, country],
  );
}

beforeAll(async () => {
  await clear();
  const view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  await leaf(view, 'Zhytomyr', 28.65, 50.25, 'UA');
  await leaf(view, 'Lubelskie', 22.55, 51.25, 'PL');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the country of an item not placed yet', () => {
  it('is the one its own point lies in; a point in no leaf, or no point, gives none', async () => {
    const countries = await placedCountriesOf([ST_ANASTASIA, MID_ATLANTIC, NO_POINT], new Map([
      [ST_ANASTASIA, { lat: 50.2661, lon: 28.6181 }],
      [MID_ATLANTIC, { lat: 40, lon: -30 }],
    ]));
    const ukraine = (await pool.query<{ item: string }>("SELECT item FROM countries WHERE key = 'UA'")).rows[0].item;
    expect(countries).toEqual(new Map([[ST_ANASTASIA, [ukraine]]]));
  });
});
