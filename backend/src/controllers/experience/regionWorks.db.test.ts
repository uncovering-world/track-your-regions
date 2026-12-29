import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { regionWorksQuerySchema } from '../../types/regionWorksSchema.js';
import { getRegionWorks, regionWorksTotal } from './regionWorksController.js';

/**
 * The works of a region, against PostgreSQL: two museums a reader may be sent
 * to in it and one still waiting for a curator. One print hangs in both, one
 * painting in the first alone; the others are held only by the unread museum,
 * by a link the source no longer makes, or are not yet passed themselves.
 */

const FIRST = 9571;
const SECOND = 9572;
const UNREAD = 9573;
const VENUES = [FIRST, SECOND, UNREAD];
const WORK = (name: string) => `Q9570-${name}`;

let regionId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [VENUES]);
  await pool.query(`DELETE FROM treasures WHERE external_id LIKE 'Q9570-%'`);
}

async function museum(id: number, state: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(16.36, 48.2), 4326))`,
    [id, `Museum ${id}`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', $3 FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`, state],
  );
  // By hand, so the region holds it whatever its outline says.
  await pool.query(`INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`, [id, regionId]);
}

async function work(name: string, title: string, maker: string, fame: number, venues: number[], { state = 'verified', gone = false, attributed = false } = {}) {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, artists, attributed_artists, sitelinks_count, curation_state)
     VALUES ($1, $2, 'painting', ARRAY[$3::varchar], CASE WHEN $6 THEN ARRAY[$3::varchar] ELSE '{}' END, $4, $5) RETURNING id`,
    [WORK(name), title, maker, fame, state, attributed],
  );
  for (const venue of venues) {
    await pool.query(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state, missing_since)
       VALUES ($1, $2, 'verified', CASE WHEN $3 THEN NOW() END)`,
      [venue, rows[0].id, gone],
    );
  }
}

const read = (query: Record<string, string> = {}) =>
  getRegionWorks({ params: { regionId }, query: regionWorksQuerySchema.parse(query) });
const titles = async (query?: Record<string, string>) => (await read(query)).works.map(each => each.name);

beforeEach(async () => {
  await clear();
  regionId = (await pool.query<{ id: number }>('SELECT id FROM regions WHERE is_leaf ORDER BY id LIMIT 1')).rows[0].id;
  await museum(FIRST, 'verified');
  await museum(SECOND, 'verified');
  await museum(UNREAD, 'pending');
  await work('kiss', 'The Kiss', 'Gustav Klimt', 50, [FIRST]);
  await work('wave', 'The Great Wave', 'Hokusai', 62, [FIRST, SECOND, UNREAD]);
  await work('unread-venue', 'Held by the unread museum', 'Nobody', 90, [UNREAD]);
  await work('unread', 'Not passed itself', 'Nobody', 90, [FIRST], { state: 'pending' });
  await work('moved', 'Placed there no more', 'Nobody', 90, [FIRST], { gone: true });
});

/** The first museum shows its own impression of the print (#1733), the second another one. */
async function printCopies(): Promise<void> {
  await pool.query(`UPDATE treasures SET image_url = 'shared.jpg' WHERE external_id = $1`, [WORK('wave')]);
  await pool.query(
    `UPDATE experience_treasures et SET holds_copy = true, copy_image_url = CASE WHEN et.experience_id = $2 THEN 'own.jpg' END
       FROM treasures t WHERE t.id = et.treasure_id AND t.external_id = $1`, [WORK('wave'), FIRST],
  );
}

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a region's works", () => {
  it('lists each work a reader can see once, with the places that show it', async () => {
    const answer = await read();
    expect(answer.works.map(each => [each.name, each.shown_at.map(venue => venue.id)])).toEqual([
      ['The Great Wave', [FIRST, SECOND]],
      ['The Kiss', [FIRST]],
    ]);
    expect(answer.total).toBe(2);
    expect(answer.venues.map(venue => [venue.id, venue.works])).toEqual([[FIRST, 2], [SECOND, 1]]);
  });

  it('puts the famous works first and says how many there are, of all and of those asked for', async () => {
    await work('find', 'A famous find few read of', 'Nobody', 3, [SECOND]);
    await pool.query('UPDATE treasures SET is_iconic = true WHERE external_id = $1', [WORK('find')]);
    const answer = await read();
    expect(answer.works.map(each => each.name)).toEqual(['A famous find few read of', 'The Great Wave', 'The Kiss']);
    expect([answer.total, answer.famous, await regionWorksTotal(regionId)]).toEqual([3, 1, 3]);
    expect((await read({ venueId: String(FIRST) })).famous).toBe(0);
  });

  it('keeps every place on offer while one of them is asked for', async () => {
    const answer = await read({ venueId: String(SECOND) });
    expect(answer.works.map(each => each.name)).toEqual(['The Great Wave']);
    expect(answer.venues).toHaveLength(2);
  });

  it('finds a work by its title or its maker, accents and case aside, and takes a wildcard as written', async () => {
    expect(await titles({ search: 'KLÍMT' })).toEqual(['The Kiss']);
    expect(await titles({ search: 'great wave' })).toEqual(['The Great Wave']);
    expect(await titles({ search: '%' })).toEqual([]);
  });

  it('says which makers are held by attribution (ADR-0320)', async () => {
    await work('doubt', 'The Colossus', 'Francisco Goya', 40, [FIRST], { attributed: true });
    const makers = (await read()).works.map(each => [each.name, each.attributed_artists]);
    expect(makers).toEqual([['The Great Wave', []], ['The Kiss', []], ['The Colossus', ['Francisco Goya']]]);
  });

  it('counts the whole answer beside a page of it', async () => {
    const answer = await read({ limit: '1', offset: '1' });
    expect([answer.works.map(each => each.name), answer.total]).toEqual([['The Kiss'], 2]);
  });

  it('shows a print by the copy of the one museum asked for, and by the shared picture where several show it', async () => {
    await printCopies();
    const wave = async (query?: Record<string, string>) => {
      const found = (await read(query)).works.find(each => each.name === 'The Great Wave');
      return [found?.image_url, found?.pictured_copy];
    };
    expect(await wave()).toEqual(['shared.jpg', undefined]);
    expect(await wave({ venueId: String(FIRST) })).toEqual(['own.jpg', 'own']);
    expect(await wave({ venueId: String(SECOND) })).toEqual(['shared.jpg', 'another']);
  });
});
