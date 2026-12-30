import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { listingsOf, writeListings } from '../../db/listingWriter.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';
import { datePartsOfExtendedSites } from '../../services/sync/partYears/pass.js';
import { getRegionExperienceLocations } from './experienceLocationController.js';
import { readRegionList } from './experienceQueryController.js';

/**
 * What a site holds in a region's list as of a past year (#3775), against
 * PostgreSQL: Works of Antoni Gaudí, inscribed in 1984 and extended in 2005 by
 * the Church of Colònia Güell, which is a place of worship of its own, and by
 * the Nativity Façade and Crypt of the Sagrada Família, which a curator tells
 * apart into two. The church is also in a whole a statement puts it into, which
 * no list dates.
 */

const SITE = 9975;
const MODERNISME = 9976;
const [FACADE, CRYPT] = [9977, 9978];
const VIEW = 'Parts of a past year fixture (#3775)';
const PARK: ComponentLine = { name: 'Park Güell', ref: '320-001', lon: 2.15274, lat: 41.41424 };
const PALACE: ComponentLine = { name: 'Palacio Güell', ref: '320-002', lon: 2.17423, lat: 41.37883 };
const MILA: ComponentLine = { name: 'Casa Milà', ref: '320-003', lon: 2.16194, lat: 41.39528 };
const NATIVITY: ComponentLine = { name: 'Nativity Façade and Crypt', ref: '320bis-004', lon: 2.17451, lat: 41.40361 };
const CHURCH: ComponentLine = { name: 'Church of Colònia Güell', ref: '320bis-005', lon: 2.02785, lat: 41.3638 };
const LINES = [PARK, PALACE, MILA, NATIVITY, CHURCH];

let region = 0;
let heritage = 0;

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = ANY($1::int[]) OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $2)',
    [[SITE, MODERNISME, FACADE, CRYPT], SITE]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
}

const partNamed = async (line: ComponentLine): Promise<{ id: number; record: number }> => (await pool.query<{ id: number; record: number }>(
  'SELECT experience_id AS id, id AS record FROM source_records WHERE whole_id = $1 AND reported_name = $2', [SITE, line.name])).rows[0];

/** A record of the place in a source's kind, as a run writes it. */
async function inKind(place: number, source: string, externalId: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, $3, 'auto', NOW() FROM experience_sources WHERE name = $2 RETURNING id`, [place, source, externalId])).rows[0].id;
}

/** The line's start as nobody could tell it. */
async function forgetYearOf(line: ComponentLine): Promise<void> {
  const { record } = await partNamed(line);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, SITE);
    const [held] = await listingsOf(client, record);
    await writeListings(client, locked!.lock, record, [{ ...held, from: null }]);
  });
}

/** The region's list as of `year`, or today's: its total, and what each row says of its places and its wholes. */
async function read(year?: number) {
  const { list, notYet } = await readRegionList({ regionId: region, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year });
  const rowOf = (id: number) => list.experiences.find(row => row.id === id);
  return { total: list.total, ids: list.experiences.map(row => row.id), rowOf, notYet };
}

/** The pins a map draws under the site: the region's batch without the places the row says joined it later. */
async function pinsUnderSite(later: readonly number[] = []): Promise<number[]> {
  const { locationsByExperience } = await getRegionExperienceLocations({ params: { regionId: region } });
  return locationsByExperience[SITE].map(pin => pin.id).filter(id => !later.includes(id));
}

let church = 0;

beforeEach(async () => {
  await clear();
  const worldView = (await pool.query<{ id: number }>('INSERT INTO world_views (name) VALUES ($1) RETURNING id', [VIEW])).rows[0].id;
  region = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Cataluña fixture', ST_Multi(ST_MakeEnvelope(1.5, 41, 2.5, 42, 4326))) RETURNING id`,
    [worldView])).rows[0].id;
  heritage = (await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`)).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES
       ($1, 'Works of Antoni Gaudí (fixture)', ST_Point(2.153, 41.414, 4326)), ($2, 'Modernisme (fixture)', ST_Point(2.1, 41.4, 4326)),
       ($3, 'Nativity Façade (fixture)', ST_Point(2.1747, 41.4037, 4326)), ($4, 'Crypt (fixture)', ST_Point(2.1743, 41.4035, 4326))`,
    [SITE, MODERNISME, FACADE, CRYPT]);
  const record = await inKind(SITE, 'UNESCO World Heritage Sites', `${SITE}`);
  await inKind(MODERNISME, 'Monuments & memorials', `Q${MODERNISME}001`);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, SITE);
    await writeListings(client, locked!.lock, record, [{
      from: { year: 1984, month: null, day: null, span: null, circa: false, property: null, statement: null },
      ended: false, until: null, ending: null, sourceId: heritage, decidedBy: null,
    }]);
  });
  await writeComponentLines(SITE, LINES, { sourceId: heritage, syncLogId: null }, {});
  await datePartsOfExtendedSites(new Map([[`${SITE}`, { inscribed: 1984, later: [2005] }]]), { userAgent: 'spec' });
  church = (await partNamed(CHURCH)).id;
  await inKind(church, 'Places of worship', `Q${SITE}005`);
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $3, 'curator'), ($1, $4, 'curator'), ($2, $5, 'wikidata_part_of')`,
    [(await partNamed(NATIVITY)).id, MODERNISME, FACADE, CRYPT, church]);
  await pool.query('SELECT refresh_place_shape_regions(NULL, $1)', [worldView]);
  await pool.query('SELECT refresh_place_regions(NULL, $1)', [worldView]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a site's places in the list of a past year", () => {
  it('lists the church by itself in 1995, ten years before it joined, and counts it as one place', async () => {
    const in1995 = await read(1995);
    expect(in1995.rowOf(church)).toMatchObject({ location_count: 1, leaf_count: null, has_parts: false, part_of: [MODERNISME] });
    expect(in1995.total).toBe(in1995.ids.length);
    expect(in1995.ids).toEqual(expect.arrayContaining([SITE, church]));
  });

  it('leaves it out of the site in 1995: its numbers, the places the map draws under it and its frame', async () => {
    const site = (await read(1995)).rowOf(SITE)!;
    expect(site).toMatchObject({ leaf_count: 3, location_count: 3, has_parts: true });
    // With the two a curator made of a place that joined in 2005 itself.
    expect(site.later_parts).toEqual([FACADE, CRYPT, church].sort((a, b) => a - b));
    // The two are one place of the site's count, and the church is another.
    expect(site.later_counted).toEqual([(await partNamed(NATIVITY)).id, church].sort((a, b) => a - b));
    expect(await pinsUnderSite(site.later_parts)).toHaveLength(3);
    // The church stands outside Barcelona, at 2.03 east.
    expect(site.focus?.bbox[0]).toBeCloseTo(PARK.lon, 4);
  });

  it('counts one of two places that share a point, where the other joined later', async () => {
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [(await partNamed(PARK)).id, FACADE]);
    expect((await read()).rowOf(SITE)).toMatchObject({ leaf_count: 5, location_count: 5 });
    const site = (await read(1995)).rowOf(SITE)!;
    // The façade stays, held through the park; the place of 2005 it also stands for is not counted.
    expect(site).toMatchObject({ leaf_count: 3, location_count: 3 });
    expect(site.later_parts).toEqual([CRYPT, church].sort((a, b) => a - b));
    expect(site.later_counted).toEqual([(await partNamed(NATIVITY)).id, church].sort((a, b) => a - b));
  });

  it('holds it from the year it joined, as today', async () => {
    const today = await read();
    expect(today.rowOf(SITE)).toMatchObject({ leaf_count: 5, location_count: 6 });
    expect(today.rowOf(church)?.part_of).toEqual([SITE, MODERNISME]);
    expect(await pinsUnderSite()).toHaveLength(6);
    for (const year of [2005, 2010]) {
      const then = await read(year);
      for (const id of [SITE, church]) expect(then.rowOf(id)).toEqual(today.rowOf(id));
      expect(then.rowOf(SITE)).not.toHaveProperty('later_parts');
    }
    expect(today.rowOf(SITE)).not.toHaveProperty('later_parts');
  });

  it('keeps a place inside the site where nobody knows the year it joined', async () => {
    await forgetYearOf(CHURCH);
    const in1995 = await read(1995);
    expect(in1995.rowOf(church)?.part_of).toEqual([SITE, MODERNISME]);
    expect(in1995.rowOf(SITE)).toMatchObject({ leaf_count: 4, location_count: 4 });
    expect(in1995.rowOf(SITE)?.later_parts).not.toContain(church);
  });

  it('shows the site whole under Not yet listed in 1980, and the church in the list', async () => {
    const in1980 = await read(1980);
    expect(in1980.ids).toContain(church);
    expect(in1980.rowOf(church)?.part_of).toEqual([MODERNISME]);
    const site = in1980.notYet.find(row => row.id === SITE);
    expect(site).toMatchObject({ leaf_count: 5, location_count: 6 });
    expect(site).not.toHaveProperty('later_parts');
  });
});
