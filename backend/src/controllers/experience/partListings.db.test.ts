import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { listingsOf, writeListings } from '../../db/listingWriter.js';
import { COMPONENT_SOURCE_ID, CURATOR_SOURCE_ID } from '../../db/membership.js';
import { readRegionCounts, readRegionList } from './experienceQueryController.js';
import { takeOutPart } from './partRecordController.js';
import { writeComponentLines, type ComponentLine, type LineArrival } from '../../services/sync/componentLineWriter.js';
import { datePartsOfExtendedSites } from '../../services/sync/partYears/pass.js';

/**
 * When a serial site's parts joined the List, as the World Heritage run writes
 * it, and the region lists of a past year read off it (#2662), against
 * PostgreSQL. Moravian Church Settlements was inscribed in 2015 with
 * Christiansfeld in Denmark and extended in 2024 by Gracehill in Northern
 * Ireland and Herrnhut in Germany; the fixture's view holds the three
 * countries under one Europe, each a box around its settlement.
 */

const SITE = 9958;
const CURATOR = '00000000-0000-4000-8000-000000009958';
const VIEW = 'Part listings fixture (#2662)';
const CHRISTIANSFELD: ComponentLine = { name: 'Christiansfeld', ref: '1468-001', lon: 9.484, lat: 55.356 };
const GRACEHILL: ComponentLine = { name: 'Gracehill', ref: '1468bis-002', lon: -6.319, lat: 54.853 };
const HERRNHUT: ComponentLine = { name: 'Herrnhut', ref: '1468bis-003', lon: 14.744, lat: 51.016 };

let run: { sourceId: number; syncLogId: number | null };
let worldView = 0;
let curator = 0;
const region = { europe: 0, denmark: 0, uk: 0, germany: 0 };

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** Write the site's list as a run does, dating its parts by their numbers where `later` names its later decisions, and place what it wrote. */
async function runList(lines: ComponentLine[], { later = [], ...arrival }: LineArrival & { later?: number[] } = {}): Promise<void> {
  await writeComponentLines(SITE, lines, run, arrival);
  await datePartsOfExtendedSites(new Map([[String(SITE), { inscribed: 2015, later }]]), { userAgent: 'spec' });
  await pool.query('SELECT refresh_place_shape_regions(NULL, $1)', [worldView]);
  await pool.query('SELECT refresh_place_regions(NULL, $1)', [worldView]);
}

/** Each part's stored start by its name: a year, `not-known`, or nothing where it is as its site. */
async function starts(): Promise<Record<string, number | string>> {
  const { rows } = await pool.query<{ name: string; from_year: number | null }>(
    `SELECT rec.reported_name AS name, l.from_year FROM source_records rec JOIN record_listings l ON l.record_id = rec.id
      WHERE rec.whole_id = $1 AND rec.source_id = $2 AND NOT l.ended`, [SITE, COMPONENT_SOURCE_ID]);
  return Object.fromEntries(rows.map(row => [row.name, row.from_year ?? 'not-known']));
}

const recordOf = async (name: string): Promise<number> => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE whole_id = $1 AND reported_name = $2', [SITE, name])).rows[0].id;

/** Where the site is in the region's answer as of `year`: its list, or the section of what is not yet listed, with its mark. */
async function read(regionId: number, year: number, includeChildren = false) {
  const { list, notYet } = await readRegionList({
    regionId, includeChildren, limit: WHOLE_REGION_LIMIT, offset: 0, caller: undefined, year,
  });
  const later = notYet.find(row => row.id === SITE)?.not_yet;
  return {
    listed: list.experiences.some(row => row.id === SITE), total: list.total,
    later: later ? { year: later.from.year, extension: later.extension } : null,
  };
}

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR])).rows[0].id;
  const source = (await pool.query<{ id: number; kind_id: number }>(
    `SELECT id, kind_id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`)).rows[0];
  run = { syncLogId: null, sourceId: source.id };
  worldView = (await pool.query<{ id: number }>('INSERT INTO world_views (name) VALUES ($1) RETURNING id', [VIEW])).rows[0].id;
  region.europe = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Europe fixture', ST_Multi(ST_MakeEnvelope(-10, 50, 16, 57, 4326))) RETURNING id`,
    [worldView])).rows[0].id;
  for (const [key, line] of [['denmark', CHRISTIANSFELD], ['uk', GRACEHILL], ['germany', HERRNHUT]] as const) {
    region[key] = (await pool.query<{ id: number }>(
      `INSERT INTO regions (world_view_id, parent_region_id, name, geom)
       VALUES ($1, $2, $3, ST_Multi(ST_MakeEnvelope($4::float8 - 1, $5::float8 - 1, $4::float8 + 1, $5::float8 + 1, 4326))) RETURNING id`,
      [worldView, region.europe, `${key} fixture`, line.lon, line.lat])).rows[0].id;
  }
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Moravian Church Settlements (listings fixture)', ST_SetSRID(ST_MakePoint(9.484, 55.356), 4326))`,
    [SITE]);
  const record = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9958', 'auto', NOW()) RETURNING id`, [SITE, source.kind_id, source.id])).rows[0].id;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, SITE);
    await writeListings(client, locked!.lock, record, [{
      from: { year: 2015, month: null, day: null, span: null, circa: false, property: null, statement: null },
      ended: false, until: null, ending: null, sourceId: source.id, decidedBy: null,
    }]);
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what a run writes of when each part joined', () => {
  it('dates the parts of an extended site by their numbers, and those of a site of one decision by the site', async () => {
    await runList([CHRISTIANSFELD, GRACEHILL, HERRNHUT]);
    expect(await starts()).toEqual({});
    await runList([CHRISTIANSFELD, GRACEHILL, HERRNHUT], { later: [2024] });
    expect(await starts()).toEqual({ Christiansfeld: 2015, Gracehill: 2024, Herrnhut: 2024 });
  });

  it('corrects its own date, and never a curator\'s', async () => {
    await runList([CHRISTIANSFELD, GRACEHILL, HERRNHUT], { later: [2023] });
    expect(await starts()).toEqual({ Christiansfeld: 2015, Gracehill: 2023, Herrnhut: 2023 });

    const herrnhut = await recordOf('Herrnhut');
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, SITE);
      const [held] = await listingsOf(client, herrnhut);
      await writeListings(client, locked!.lock, herrnhut, [
        { ...held, from: { ...held.from!, year: 2020 }, sourceId: CURATOR_SOURCE_ID, decidedBy: curator }]);
    });
    await runList([CHRISTIANSFELD, GRACEHILL, HERRNHUT], { later: [2024] });
    expect(await starts()).toEqual({ Christiansfeld: 2015, Gracehill: 2024, Herrnhut: 2020 });
  });

  it('dates a new line of a held list by a decision just taken, and a renumbering changes nothing', async () => {
    await runList([CHRISTIANSFELD], { extension: null });
    const extension = { year: 2024, recent: true };
    const second = [{ ...CHRISTIANSFELD, ref: '1468bis-002' }, { ...GRACEHILL, ref: '1468bis-001' }];
    await runList(second, { extension });
    expect(await starts()).toEqual({ Gracehill: 2024 });

    await runList(second.map(line => ({ ...line, ref: line.ref.replace('bis', 'ter') })), { extension: { year: 2027, recent: true } });
    expect(await starts()).toEqual({ Gracehill: 2024 });
  });

  it('says the start is not known where a first run meets a site already extended', async () => {
    await runList([{ ...CHRISTIANSFELD, ref: '1468bis-001' }, GRACEHILL], { extension: { year: 2024, recent: true } });
    expect(await starts()).toEqual({ Christiansfeld: 'not-known', Gracehill: 'not-known' });
  });
});

describe('a serial site in the lists of a past year', () => {
  beforeEach(() => runList([CHRISTIANSFELD, GRACEHILL, HERRNHUT], { later: [2024] }));

  it('is listed as of 2015 where its part was, and not yet in the countries it was extended to in 2024', async () => {
    for (const includeChildren of [false, true]) {
      expect(await read(region.denmark, 2015, includeChildren)).toMatchObject({ listed: true, total: 1, later: null });
      expect(await read(region.uk, 2015, includeChildren)).toMatchObject({ listed: false, total: 0, later: { year: 2024, extension: true } });
      expect(await read(region.europe, 2015, includeChildren)).toMatchObject({ listed: true, total: 1, later: null });
    }
    expect(await read(region.uk, 2024)).toMatchObject({ listed: true, total: 1, later: null });
    expect(await read(region.uk, 2014)).toMatchObject({ listed: false, later: { year: 2015, extension: false } });
  });

  it('is counted on the tree as each region lists it', async () => {
    const counted = async (year: number) => {
      const rows = await readRegionCounts(worldView, region.europe, year);
      return (id: number) => Object.values(rows.find(row => row.region_id === id)?.kind_counts ?? {}).reduce((sum, n) => sum + n, 0);
    };
    const [in2015, in2024] = [await counted(2015), await counted(2024)];
    expect([in2015(region.denmark), in2015(region.uk), in2015(region.germany)]).toEqual([1, 0, 0]);
    expect([in2024(region.denmark), in2024(region.uk), in2024(region.germany)]).toEqual([1, 1, 1]);
  });

  it('stays in every region as of a year none of its parts was listed yet, since no part says where it stood', async () => {
    await pool.query('UPDATE record_listings SET from_year = 2024 WHERE record_id = $1', [await recordOf('Christiansfeld')]);
    for (const id of [region.europe, region.denmark, region.uk]) {
      expect(await read(id, 2015)).toMatchObject({ listed: true, later: null });
    }
  });

  it('asks nothing of a part a curator took out of the site', async () => {
    const christiansfeld = (await pool.query<{ part: number }>(
      'SELECT experience_id AS part FROM source_records WHERE id = $1', [await recordOf('Christiansfeld')])).rows[0].part;
    const caller = { id: curator, uuid: CURATOR, role: 'admin' } as Express.User;
    await takeOutPart({ params: { id: SITE }, body: { partId: christiansfeld }, caller });
    expect(await read(region.uk, 2015)).toMatchObject({ listed: true, later: null });
  });
});
