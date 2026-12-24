import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { inTransaction, pool } from './index.js';
import { lockExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import { pastPositionsOf, writePastPositions, writePlacePeriods, type SourcedDate, type SourcedPeriod } from './placePeriodsWriter.js';
import { readRegionCounts, readRegionList } from '../controllers/experience/experienceQueryController.js';
import { placeTimeOf, placeTimeSql } from '../controllers/experience/placeTime.js';

/**
 * A place that moved, read as of a past year (#2893, ADR-0217 decision 11),
 * against PostgreSQL, since where a past position lies is placed by the
 * database's own rule (`point_regions()`) at the time of asking. The Arch of
 * Neutrality in Ashgabat stood in the city's centre from 12 December 1998
 * until 2010, when it was taken down and set up again 7 km south. The fixture's
 * world view holds a city and its two parts, the centre and the south, each a
 * box around one of the two sites.
 */

const ARCH = 9893;
const CURATOR = '00000000-0000-4000-8000-000000009893';
const VIEW = 'Past positions fixture (#2893)';
const OLD_SITE = { lat: 37.9369, lon: 58.38 };
const TODAY = { lat: 37.8822, lon: 58.3333 };

let worldView = 0;
let city = 0;
let centre = 0;
let south = 0;
let curator = 0;

const box = (lon: number, lat: number) => `ST_Multi(ST_MakeEnvelope(${lon - 0.02}, ${lat - 0.02}, ${lon + 0.02}, ${lat + 0.02}, 4326))`;
const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const site = (from: SourcedDate | null, until: SourcedDate, at = OLD_SITE): SourcedPeriod =>
  ({ from, ended: true, until, ending: null, what: null, at });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [ARCH]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** Writes the place's past positions as a curator, and answers what is wrong with them, or null. */
async function writeSites(sites: SourcedPeriod[]): Promise<string | null> {
  return inTransaction(async (client) => {
    const locked = await lockExperience(client, ARCH);
    return writePastPositions(client, locked!.lock, sites, { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
}

/** The fixture's place in a region's list as of `year`, or today's, and the site its row draws it at. */
async function listed(regionId: number, year?: number, includeChildren = false) {
  const { list } = await readRegionList({ regionId, includeChildren, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year });
  const row = list.experiences.find((experience) => experience.id === ARCH);
  return { in: !!row, stoodAt: row?.stood_at ?? null, total: list.total };
}

/** How many places each part of the city counts as of `year`. */
async function counted(year?: number): Promise<Record<string, number>> {
  const counts = await readRegionCounts(worldView, city, year);
  const total = (id: number) => Object.values(counts.find((entry) => entry.region_id === id)?.kind_counts ?? {})
    .reduce((sum, count) => sum + count, 0);
  return { centre: total(centre), south: total(south) };
}

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  worldView = (await pool.query<{ id: number }>('INSERT INTO world_views (name) VALUES ($1) RETURNING id', [VIEW])).rows[0].id;
  city = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Ashgabat fixture', ST_Multi(ST_MakeEnvelope(58.2, 37.8, 58.5, 38.0, 4326))) RETURNING id`,
    [worldView],
  )).rows[0].id;
  const part = async (name: string, at: { lat: number; lon: number }) => (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, parent_region_id, name, geom) VALUES ($1, $2, $3, ${box(at.lon, at.lat)}) RETURNING id`,
    [worldView, city, name],
  )).rows[0].id;
  centre = await part('Centre fixture', OLD_SITE);
  south = await part('South fixture', TODAY);
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Arch of Neutrality (past positions fixture)', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [ARCH, TODAY.lon, TODAY.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9893001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Monuments & memorials'`,
    [ARCH],
  );
  // Its commit placed it at today's site, in its part and in the city above it.
  expect((await pool.query('SELECT region_id FROM experience_regions WHERE experience_id = $1 AND region_id = ANY($2) ORDER BY 1', [ARCH, [city, centre, south]]))
    .rows.map(row => row.region_id)).toEqual([city, south]);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, ARCH);
    await writePlacePeriods(client, locked!.lock, 'stood', [{ from: on(1998, 12, 12), ended: false, until: null, ending: null, what: null }],
      { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the Arch of Neutrality, moved 7 km south in 2010 (#2893)', () => {
  beforeEach(async () => {
    expect(await writeSites([site(on(1998, 12, 12), on(2010))])).toBeNull();
  });

  it('stands in the centre as of 2005, drawn at its old site, and not in the south', async () => {
    expect(await listed(centre, 2005)).toMatchObject({ in: true, stoodAt: { latitude: OLD_SITE.lat, longitude: OLD_SITE.lon } });
    expect((await listed(south, 2005)).in).toBe(false);
    expect(await counted(2005)).toEqual({ centre: 1, south: 0 });
  });

  it('is in the city as of 2005 once, read with its parts, at its old site', async () => {
    expect(await listed(city, 2005, true)).toMatchObject({ in: true, stoodAt: { latitude: OLD_SITE.lat, longitude: OLD_SITE.lon } });
    expect((await listed(city, 2005)).in).toBe(true);
  });

  it('stands in the south as of 2015 and today, at its site today, as if it had never moved', async () => {
    expect(await listed(south, 2015)).toMatchObject({ in: true, stoodAt: null });
    expect((await listed(centre, 2015)).in).toBe(false);
    expect(await counted(2015)).toEqual({ centre: 0, south: 1 });
    expect(await listed(south)).toMatchObject({ in: true, stoodAt: null });
    expect((await listed(centre)).in).toBe(false);
    expect(await counted()).toEqual({ centre: 0, south: 1 });
  });

  it('is in both parts as of 2010, the year it moved, drawn at its site today', async () => {
    expect(await listed(centre, 2010)).toMatchObject({ in: true, stoodAt: null });
    expect(await listed(south, 2010)).toMatchObject({ in: true, stoodAt: null });
  });

  it('keeps the position as the curator\'s, read back in time order with its point', async () => {
    const held = await pastPositionsOf(pool, ARCH);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ sourceId: CURATOR_SOURCE_ID, period: { at: OLD_SITE, until: { year: 2010 } } });
  });

  it('gives its card the old site and its days, which the card says under the dates line (#3044)', async () => {
    const { rows } = await pool.query<{ time: Parameters<typeof placeTimeOf>[0] }>(
      `SELECT ${placeTimeSql('e')} AS time FROM experiences e WHERE e.id = $1`, [ARCH]);
    expect(placeTimeOf(rows[0].time).sited).toEqual([{
      period: {
        from: { year: 1998, month: 12, day: 12, span: null, circa: false, opening: false }, ended: true,
        until: { year: 2010, month: null, day: null, span: null, circa: false }, ending: null,
      },
      at: { longitude: OLD_SITE.lon, latitude: OLD_SITE.lat },
    }]);
  });
});

describe('what a past position may not say (#2893)', () => {
  it('refuses one that overlaps another, and writes nothing', async () => {
    const fault = await writeSites([site(on(1998, 12, 12), on(2005)), site(on(2004), on(2010), { lat: 37.95, lon: 58.39 })]);
    expect(fault).toBe('two periods overlap');
    expect(await pastPositionsOf(pool, ARCH)).toEqual([]);
  });

  it('holds the positions in time order whatever order they are given in', async () => {
    const second = site(on(2005), on(2010), { lat: 37.95, lon: 58.39 });
    expect(await writeSites([second, site(on(1998, 12, 12), on(2005))])).toBeNull();
    expect((await pastPositionsOf(pool, ARCH)).map((one) => one.period.from?.year)).toEqual([1998, 2005]);
  });

  it('refuses one outside the time the place stood: the Arch did not stand in 1990', async () => {
    expect(await writeSites([site(on(1990), on(1995))])).toBe('it lies outside the time the place stood');
    expect(await pastPositionsOf(pool, ARCH)).toEqual([]);
  });

  it('refuses one that has not ended, through the writer before the table sees it', async () => {
    await expect(writeSites([{ ...site(on(1998, 12, 12), on(2010)), ended: false, until: null }])).resolves.toBe('a past position ends on a known date');
  });

  it('refuses a point off the planet, or none, through the writer', async () => {
    await expect(writeSites([site(on(1998, 12, 12), on(2010), { lat: 0, lon: 0 })])).rejects.toThrow(/holds a point on the planet/);
    await expect(writeSites([{ ...site(on(1998, 12, 12), on(2010)), at: null }])).rejects.toThrow(/holds a point on the planet/);
  });

  it('is refused by the table without a point, on Null Island, without an end, and a point on any other period', async () => {
    const insert = (says: string, location: string, ended = true, untilYear: number | null = 2010) => pool.query(
      `INSERT INTO place_periods (experience_id, says, ordinal, from_year, ended, until_year, location, source_id, decided_at)
       VALUES ($1, $2, 9, 1999, $3, $4, ${location}, $5, NOW())`,
      [ARCH, says, ended, untilYear, CURATOR_SOURCE_ID],
    );
    await expect(insert('sited', 'NULL')).rejects.toThrow(/place_periods_sited_holds_a_point/);
    await expect(insert('sited', 'ST_SetSRID(ST_MakePoint(0, 0), 4326)')).rejects.toThrow(/place_periods_location_off_null_island/);
    await expect(insert('sited', 'ST_SetSRID(ST_MakePoint(58.38, 37.9369), 4326)', false, null)).rejects.toThrow(/place_periods_sited_has_ended/);
    await expect(insert('stood', 'ST_SetSRID(ST_MakePoint(58.38, 37.9369), 4326)')).rejects.toThrow(/place_periods_sited_holds_a_point/);
  });
});
