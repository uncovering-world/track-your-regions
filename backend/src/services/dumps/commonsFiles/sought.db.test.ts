import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What the copy of Wikimedia Commons is looked through for (ADR-0332 decision
 * 3), against PostgreSQL, with the markers of the OpenStreetMap layer stood in.
 */

/** No picture; a picture; refused by its only kind. */
const [AJANTA, COLOGNE, REFUSED] = [9980, 9981, 9982];
const PLACES = [AJANTA, COLOGNE, REFUSED];
const ITEMS = PLACES.map(id => `Q${id}001`);

let markers: { ref: string; lon: number; lat: number; inscription: string | null }[] = [];
vi.mock('../../sync/lifeMarkers/candidates.js', () => ({ readLifeMarkers: async () => markers }));

const { pool } = await import('../../../db/index.js');
const { whatIsSought } = await import('./sought.js');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [ITEMS]);
}

beforeEach(async () => {
  await clear();
  markers = [
    { ref: 'node/1', lon: 13.34, lat: 52.49, inscription: null },
    { ref: 'node/2', lon: 13.35, lat: 52.49, inscription: 'Hier wohnte Albert Einstein' },
  ];
  const { rows: [source] } = await pool.query<{ id: number; kind_id: number }>("SELECT id, kind_id FROM experience_sources WHERE name = 'Places of worship'");
  for (const [i, id] of PLACES.entries()) {
    await pool.query('INSERT INTO experiences (id, name) VALUES ($1, $2)', [id, `Place ${id}`]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at, admission, accepted_location, accepted_image_url)
       VALUES ($1, $2, $3, $4::text, ARRAY[$4::text], 'auto', NOW(), $5, ST_SetSRID(ST_MakePoint($6, 20.55), 4326), $7)`,
      [
        id, source.kind_id, source.id, ITEMS[i], id === REFUSED ? 'refused' : 'admitted', 75.7 + i,
        id === COLOGNE ? 'https://commons.wikimedia.org/wiki/Special:FilePath/Cologne.jpg' : null,
      ],
    );
  }
  await pool.query(
    `INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'commonswiki', 'Category:Ajanta_Caves'), ($1, 'enwiki', 'Category:Ajanta'),
       ($2, 'commonswiki', 'Cologne Cathedral'), ($3, 'commonswiki', 'Category:Refused')`, ITEMS,
  );
});
afterAll(async () => {
  await clear();
  await pool.end();
});

/** What is looked for of this spec's own places and markers: the database may hold others. */
async function ownSought() {
  const { items, categories, points } = await whatIsSought();
  const refs = [...PLACES.map(id => `place/${id}`), 'node/1', 'node/2'];
  return {
    items: items.filter(item => ITEMS.includes(item)).sort(),
    categories: categories.filter(name => ['Ajanta Caves', 'Ajanta', 'Cologne Cathedral', 'Refused'].includes(name)),
    points: points.filter(({ ref }) => refs.includes(ref)),
  };
}

describe('whatIsSought', () => {
  it('names the items and Commons categories of the places some kind admits, and the points a picture is wanted beside', async () => {
    expect(await ownSought()).toEqual({
      items: [ITEMS[0], ITEMS[1]],
      categories: ['Ajanta Caves'],
      points: [{ ref: `place/${AJANTA}`, lon: 75.7, lat: 20.55 }, { ref: 'node/1', lon: 13.34, lat: 52.49 }],
    });
  });

  it('stops where a copy it reads is not there, rather than look for nothing', async () => {
    markers = [];
    await expect(whatIsSought()).rejects.toThrow('The OpenStreetMap layer holds no marker of a famous person');
    await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [ITEMS]);
    await expect(whatIsSought()).rejects.toThrow('The Wikidata copy names no Commons category of any place');
  });
});
