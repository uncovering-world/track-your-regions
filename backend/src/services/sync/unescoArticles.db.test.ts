import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../dumps/wikidata/subsetTables.js', () => ({ heldSubset: vi.fn(async () => null) }));

import { pool } from '../../db/index.js';
import { withOtherArticles } from './unescoArticles.js';
import { factsForSite, indexWorldHeritageFacts } from './unescoWikidata.js';

/**
 * What a World Heritage site holds, read for the chooser's keep step
 * (`withOtherArticles`, #1964), against PostgreSQL: through the site's World
 * Heritage record, since a serial site's own item identifies no place. The
 * fixture site holds its own item's Turkish article, as Ephesus would, and its
 * record names no item, so `place_identifiers` holds nothing for it; with no
 * subset held the run keeps the article, unread.
 */

const PLACE = 9827;
const WHC = '99827';
const ITEM = 'Q9827001';
const TURKISH = 'https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata)
     VALUES ($1, 'Serial site (fixture)', ST_SetSRID(ST_MakePoint(27.34, 37.94), 4326), $2)`,
    [PLACE, { wikipediaUrl: TURKISH }],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', 'verified', NOW() FROM experience_sources s WHERE s.id = 1`,
    [PLACE, WHC],
  );
});

afterAll(clear);

describe('withOtherArticles', () => {
  it('reads a site\'s holding through its World Heritage record, where its item identifies no place', async () => {
    const index = indexWorldHeritageFacts([
      { item: { value: `http://www.wikidata.org/entity/${ITEM}` }, whc: { value: WHC }, label: { value: 'Serial site' } },
    ]);
    const held = await withOtherArticles(index, [{ site: WHC, name: 'Serial site' }]);
    expect(factsForSite(held, WHC, 'Serial site')).toMatchObject({ article: TURKISH, articleItem: ITEM });
  });

  it('keeps nothing for a site whose place holds no article', async () => {
    await pool.query(`UPDATE experiences SET metadata = '{}'::jsonb WHERE id = $1`, [PLACE]);
    const index = indexWorldHeritageFacts([
      { item: { value: `http://www.wikidata.org/entity/${ITEM}` }, whc: { value: WHC }, label: { value: 'Serial site' } },
    ]);
    expect(factsForSite(await withOtherArticles(index, [{ site: WHC, name: 'Serial site' }]), WHC, 'Serial site').article).toBeNull();
  });
});
