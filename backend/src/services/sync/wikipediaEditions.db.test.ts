import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { refreshWikipediaEditions } from './wikipediaEditions.js';

/**
 * Every Wikipedia edition of the articles the catalogue links is kept in a
 * serving table (#2209), copied from the local Wikidata subset's sitelinks at
 * the end of a run, executed against PostgreSQL.
 *
 * The fixture is the Altes Museum (Q32659) as Wikidata links it, a work linking
 * an article with a percent-encoded title, Bruegel's Head of an Old Peasant
 * Woman (Q3985190), which has no English article and links its German one
 * (#2717), and an item no place links. Beside them, items with no English
 * article (#1964): the Petroglyphic Complexes of the Mongolian Altai (Q4361429),
 * whose Turkish article a place stores, and a site's and a part's items that
 * no stored article names. Its rows are deleted before and after.
 */

const PLACE = 96232;
const PART = 96233;
const WORK_ID = 'Q999000001';
const GERMAN_ONLY = 'Q3985190';
const TURKISH_ONLY = 'Q4361429';
const SITE_ITEM = 'Q999000004';
const PART_ITEM = 'Q999000005';
const ITEMS = ['Q32659', 'Q999000002', 'Q999000003', GERMAN_ONLY, TURKISH_ONLY, SITE_ITEM, PART_ITEM];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[PLACE, PART]]);
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [[WORK_ID, GERMAN_ONLY]]);
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [ITEMS]);
  await pool.query('DELETE FROM wikipedia_editions');
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata)
     VALUES ($1, 'Altes Museum', ST_SetSRID(ST_MakePoint(13.3986, 52.5195), 4326), $2)`,
    [PLACE, { wikipediaUrl: 'https://en.wikipedia.org/wiki/Altes_Museum' }],
  );
  await pool.query(
    `INSERT INTO treasures (external_id, name, treasure_type, wikipedia_url)
     VALUES ($1, 'Pergamon Altar', 'artifact', 'https://en.wikipedia.org/wiki/Pergamon_Altar_%28frieze%29')`,
    [WORK_ID],
  );
  await pool.query(
    `INSERT INTO treasures (external_id, name, treasure_type, wikipedia_url)
     VALUES ($1, 'Head of an Old Peasant Woman', 'painting', 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin')`,
    [GERMAN_ONLY],
  );
  await pool.query(
    `INSERT INTO wikidata_sitelinks (id, site, title) VALUES
       ('Q32659', 'enwiki', 'Altes Museum'), ('Q32659', 'ruwiki', 'Старый музей'),
       ('Q32659', 'dewiki', 'Altes Museum'), ('Q32659', 'commonswiki', 'Category:Altes Museum'),
       ('Q32659', 'enwikivoyage', 'Berlin/Mitte'),
       ('Q999000002', 'enwiki', 'Pergamon Altar (frieze)'), ('Q999000002', 'elwiki', 'Βωμός της Περγάμου'),
       ('Q999000003', 'enwiki', 'No place links this'), ('Q999000003', 'frwiki', 'Aucun lieu'),
       ('Q3985190', 'dewiki', 'Kopf einer alten Bäuerin'), ('Q3985190', 'frwiki', 'Tête de paysanne')`,
  );
});

/** The editions the table keeps of an item, by site. */
const editionsOf = async (item: string): Promise<string[]> => (await pool.query<{ wiki: string }>(
  'SELECT wiki FROM wikipedia_editions WHERE item = $1 ORDER BY wiki', [item],
)).rows.map((row) => row.wiki);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('refreshWikipediaEditions', () => {
  it('keeps every Wikipedia edition of the items whose article a place or a work links, in any edition, and nothing else', async () => {
    await pool.query(`INSERT INTO wikipedia_editions (item, wiki, title) VALUES ('Q1', 'enwiki', 'Left over')`);
    expect(await refreshWikipediaEditions()).toMatchObject({ items: 3, editions: 7 });

    const kept = await pool.query<{ item: string; wiki: string; title: string }>(
      'SELECT item, wiki, title FROM wikipedia_editions ORDER BY item, wiki',
    );
    expect(kept.rows).toEqual([
      { item: 'Q32659', wiki: 'dewiki', title: 'Altes Museum' },
      { item: 'Q32659', wiki: 'enwiki', title: 'Altes Museum' },
      { item: 'Q32659', wiki: 'ruwiki', title: 'Старый музей' },
      { item: 'Q3985190', wiki: 'dewiki', title: 'Kopf einer alten Bäuerin' },
      { item: 'Q3985190', wiki: 'frwiki', title: 'Tête de paysanne' },
      { item: 'Q999000002', wiki: 'elwiki', title: 'Βωμός της Περγάμου' },
      { item: 'Q999000002', wiki: 'enwiki', title: 'Pergamon Altar (frieze)' },
    ]);
  });

  it('keeps the editions of the item a kind knows a place by, where the place links no article of it (#2179)', async () => {
    // A curator reads the languages of a place on its admission card, one with no English article too.
    const archaeology = await pool.query<{ id: number; kind_id: number }>(`SELECT id, kind_id FROM experience_sources WHERE name = 'Archaeology'`);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission) VALUES ($1, $2, $3, 'Q999000003', 'refused')`,
      [PLACE, archaeology.rows[0].kind_id, archaeology.rows[0].id],
    );
    await refreshWikipediaEditions();
    const kept = await pool.query<{ wiki: string }>(`SELECT wiki FROM wikipedia_editions WHERE item = 'Q999000003' ORDER BY wiki`);
    expect(kept.rows.map((row) => row.wiki)).toEqual(['enwiki', 'frwiki']);
  });

  it('keeps the editions of an item whose article a place stores in another language than English (#1964)', async () => {
    await pool.query(
      `INSERT INTO wikidata_sitelinks (id, site, title) VALUES
         ($1, 'trwiki', 'Moğol Altayları Petroglif Kompleksi'), ($1, 'dewiki', 'Petroglyphen des mongolischen Altai')`,
      [TURKISH_ONLY],
    );
    await pool.query(
      `UPDATE experiences SET metadata = $2 WHERE id = $1`,
      [PLACE, { wikipediaUrl: 'https://tr.wikipedia.org/wiki/Mo%C4%9Fol_Altaylar%C4%B1_Petroglif_Kompleksi' }],
    );
    expect(await editionsOf(TURKISH_ONLY)).toEqual([]);
    await refreshWikipediaEditions();
    expect(await editionsOf(TURKISH_ONLY)).toEqual(['dewiki', 'trwiki']);
    // The English article the place no longer stores is no longer kept.
    expect(await editionsOf('Q32659')).toEqual([]);
  });

  it("keeps the editions of a site's and a part's items that no stored article names (#1964)", async () => {
    // Ephesus's site item links one article, in Turkish, and its place stores none.
    await pool.query(
      `INSERT INTO wikidata_sitelinks (id, site, title) VALUES
         ($1, 'trwiki', 'Efes (Dünya Mirası)'), ($1, 'commonswiki', 'Ephesus (World Heritage Site)'),
         ($2, 'dewiki', 'Teil'), ($2, 'frwiki', 'Partie')`,
      [SITE_ITEM, PART_ITEM],
    );
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'A part', ST_SetSRID(ST_MakePoint(13.4, 52.52), 4326))`,
      [PART],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, $3, 'auto', NOW() FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
      [PLACE, String(PLACE), [SITE_ITEM]],
    );
    expect(await editionsOf(SITE_ITEM)).toEqual([]);
    await refreshWikipediaEditions();
    expect(await editionsOf(SITE_ITEM)).toEqual(['trwiki']);

    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items)
       SELECT $1, $2, s.id, $3, $4 FROM experience_sources s WHERE s.name = 'World Heritage components'`,
      [PART, PLACE, `${PLACE}-001`, [PART_ITEM]],
    );
    await refreshWikipediaEditions();
    expect(await editionsOf(PART_ITEM)).toEqual(['dewiki', 'frwiki']);
  });
});
