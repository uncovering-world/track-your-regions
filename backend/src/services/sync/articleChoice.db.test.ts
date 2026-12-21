import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { heldArticles } from './articleChoice.js';

/**
 * What a place holds, read for the chooser's keep step (`heldArticles`,
 * #1964), against PostgreSQL: the article of the place an item identifies in
 * `place_identifiers`, kept current by its triggers from the memberships.
 *
 * The fixture is Bolzano's Waltherplatz (Q17505282) holding its Italian
 * article, a place of worship holding no article, and an item two places
 * claim, which identifies neither.
 */

const SQUARE = 96301;
const CHURCH = 96302;
const TWIN_A = 96303;
const TWIN_B = 96304;
const PLACES = [SQUARE, CHURCH, TWIN_A, TWIN_B];
const SQUARE_ITEM = 'Q17505282';
const CHURCH_ITEM = 'Q999630201';
const TWIN_ITEM = 'Q999630301';

let squares: { id: number; kind_id: number };
let worship: { id: number; kind_id: number };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

async function place(id: number, name: string, metadata: Record<string, unknown>): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(11.354, 46.498), 4326), $3)`,
    [id, name, metadata],
  );
}

async function membership(placeId: number, source: { id: number; kind_id: number }, externalId: string): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'auto', NOW())`,
    [placeId, source.kind_id, source.id, externalId],
  );
}

beforeEach(async () => {
  await clear();
  const source = async (name: string) => (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
  squares = await source('Squares & streets');
  worship = await source('Places of worship');
  await place(SQUARE, 'Waltherplatz', { wikipediaUrl: 'https://it.wikipedia.org/wiki/Piazza_Walther' });
  await membership(SQUARE, squares, SQUARE_ITEM);
  await place(CHURCH, 'A parish church', { wikipediaUrl: '' });
  await membership(CHURCH, worship, CHURCH_ITEM);
  await place(TWIN_A, 'One claimant', { wikipediaUrl: 'https://de.wikipedia.org/wiki/Erster' });
  await membership(TWIN_A, squares, TWIN_ITEM);
  await place(TWIN_B, 'The other claimant', { wikipediaUrl: 'https://de.wikipedia.org/wiki/Zweiter' });
  await membership(TWIN_B, worship, TWIN_ITEM);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('heldArticles', () => {
  it('reads the article of the place an item identifies, and none where it holds none or the item identifies no place', async () => {
    const held = await heldArticles([SQUARE_ITEM, CHURCH_ITEM, TWIN_ITEM, 'Q999630401']);
    expect([...held]).toEqual([[SQUARE_ITEM, 'https://it.wikipedia.org/wiki/Piazza_Walther']]);
  });
});
