import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { closeListing, listingsOf, writeListings } from '../../db/listingWriter.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';
import { datePartsOfExtendedSites } from '../../services/sync/partYears/pass.js';
import { correctPartListing } from './partListingController.js';
import { listPlaceParts } from './partRecordRead.js';

/**
 * A curator's correction of when a part joined the World Heritage List, and
 * the row it is made from (#2662), against PostgreSQL, on Moravian Church
 * Settlements: inscribed in 2015 with Christiansfeld, extended in 2024 by
 * Gracehill.
 */

const SITE = 9959;
const UUID = '00000000-0000-4000-8000-00000000995';
const LINES: ComponentLine[] = [
  { name: 'Christiansfeld', ref: '1468-001', lon: 9.484, lat: 55.356 },
  { name: 'Gracehill', ref: '1468bis-002', lon: -6.319, lat: 54.853 },
];
const day = (year: number) => ({ year, month: null, day: null });
const shown = (year: number) => ({ ...day(year), span: null, circa: false });

let admin: Express.User;
let elsewhere: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1 OR id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid::text LIKE $1', [`${UUID}%`]);
}

/** A run's list, and the year it reads off each part's number, `extended` being the decision after the inscription. */
const runList = async (extended = 2024) => {
  await writeComponentLines(SITE, LINES, { sourceId: UNESCO_SOURCE_ID, syncLogId: null }, {});
  await datePartsOfExtendedSites(new Map([[String(SITE), { inscribed: 2015, later: [extended] }]]), { userAgent: 'spec' });
};

async function rowOf(name: string) {
  const { parts } = await listPlaceParts({ params: { id: SITE }, caller: admin });
  const row = parts.find((part) => part.place.name === name)!;
  return { partId: row.place.id, reference: row.list!.reference, dates: row.list!.dates };
}

/** Correct the part `name` from the dates its row shows now. */
async function correct(name: string, change: { joined: ReturnType<typeof day> | null; left?: ReturnType<typeof day> | null }, caller = admin) {
  const { partId, reference, dates } = await rowOf(name);
  return correctPartListing({
    params: { id: SITE }, caller,
    body: { partId, reference, ...change, reasonCode: 'source-page', expected: { joined: dates.joined, withSite: dates.with_site, left: dates.left } },
  });
}

beforeEach(async () => {
  await clear();
  const user = async (n: number, role: string) => (await pool.query<Express.User>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Listings', $2) RETURNING id, uuid, role`, [`${UUID}${n}`, role])).rows[0];
  admin = await user(1, 'admin');
  elsewhere = await user(2, 'curator');
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Moravian Church Settlements (correction fixture)', ST_SetSRID(ST_MakePoint(9.484, 55.356), 4326))`, [SITE]);
  const record = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, '9959', 'auto', NOW() FROM experience_sources WHERE id = $2 RETURNING id`, [SITE, UNESCO_SOURCE_ID])).rows[0].id;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, SITE);
    await writeListings(client, locked!.lock, record, [{
      from: { ...shown(2015), property: null, statement: null }, ended: false, until: null, ending: null, sourceId: UNESCO_SOURCE_ID, decidedBy: null,
    }]);
  });
  await runList();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a part\'s dates on the List', () => {
  it('reads the site\'s day on a part listed with it, and a later part\'s own', async () => {
    expect((await rowOf('Christiansfeld')).dates).toMatchObject({ joined: { year: 2015 }, with_site: true, by_curator: false });
    expect((await rowOf('Gracehill')).dates).toMatchObject({ joined: { year: 2024 }, with_site: false, site_joined: { year: 2015 } });
  });

  it('keeps a curator\'s day over a later run, with a row in both places\' histories', async () => {
    const { partId } = await rowOf('Gracehill');
    await correct('Gracehill', { joined: day(2023) });
    await runList();
    expect((await rowOf('Gracehill')).dates).toMatchObject({ joined: { year: 2023 }, with_site: false, by_curator: true });
    const { rows } = await pool.query<{ experience_id: number; details: unknown; reason_code: string }>(
      `SELECT experience_id, details, reason_code FROM experience_curation_log WHERE experience_id = ANY($1::int[]) AND details ? 'partListing'`, [[SITE, partId]]);
    expect(rows.map((row) => row.experience_id).sort()).toEqual([SITE, partId].sort());
    expect(rows[0]).toMatchObject({
      reason_code: 'source-page',
      details: { partListing: { part: 'Gracehill', old: { joined: { year: 2024 }, withSite: false }, new: { joined: { year: 2023 }, withSite: false } } },
    });
  });

  it('leaves on a day a curator confirms nothing a run knew it by', async () => {
    const { partId } = await rowOf('Gracehill');
    const { rows: [line] } = await pool.query<{ id: number }>('SELECT id FROM source_records WHERE whole_id = $1 AND experience_id = $2', [SITE, partId]);
    await pool.query(
      `UPDATE record_listings SET from_basis = 'article', source_id = $2, decided_by = NULL, decided_at = NULL WHERE record_id = $1`, [line.id, UNESCO_SOURCE_ID]);
    await correct('Gracehill', { joined: day(2023) });
    expect((await pool.query('SELECT from_year, from_basis FROM record_listings WHERE record_id = $1', [line.id])).rows).toEqual([{ from_year: 2023, from_basis: null }]);
  });

  it('keeps a curator\'s word that a part joined with the site over a run that dates it later', async () => {
    await correct('Gracehill', { joined: null });
    await runList();
    expect((await rowOf('Gracehill')).dates).toMatchObject({ joined: { year: 2015 }, with_site: true, by_curator: true });
  });

  it('dates the day a former part left, and refuses one on a part still listed', async () => {
    await expect(correct('Gracehill', { joined: day(2024), left: day(2025) })).rejects.toMatchObject({ statusCode: 400 });
    const { partId } = await rowOf('Gracehill');
    const record = (await pool.query<{ id: number }>('SELECT id FROM source_records WHERE whole_id = $1 AND experience_id = $2', [SITE, partId])).rows[0].id;
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, SITE);
      await closeListing(client, locked!.lock, record, null, admin.id);
    });
    await correct('Gracehill', { joined: day(2024), left: day(2025) });
    expect(await listingsOf(pool, record)).toMatchObject([{ from: { year: 2024 }, ended: true, until: { year: 2025 }, ending: 'dropped', decidedBy: admin.id }]);
  });

  it('still says a part joined with the site once a curator judges it former', async () => {
    const { partId } = await rowOf('Christiansfeld');
    const record = (await pool.query<{ id: number }>('SELECT id FROM source_records WHERE whole_id = $1 AND experience_id = $2', [SITE, partId])).rows[0].id;
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, SITE);
      await closeListing(client, locked!.lock, record, null, admin.id);
    });
    expect((await rowOf('Christiansfeld')).dates).toMatchObject({ joined: { year: 2015 }, with_site: true, ended: true, left: null });
  });

  it('says a start no source knows is not known, which a run may leave', async () => {
    const { partId } = await rowOf('Gracehill');
    await pool.query(
      `UPDATE record_listings SET from_year = NULL, from_basis = NULL WHERE record_id = (SELECT id FROM source_records WHERE whole_id = $1 AND experience_id = $2)`, [SITE, partId]);
    expect((await rowOf('Gracehill')).dates).toMatchObject({ joined: null, with_site: false, by_curator: false });
  });

  it('keeps dates a curator confirmed as they stand over a run that dates the part otherwise, and once', async () => {
    await correct('Christiansfeld', { joined: null });
    await correct('Gracehill', { joined: day(2024) });
    await runList(2020);
    expect((await rowOf('Gracehill')).dates).toMatchObject({ joined: { year: 2024 }, joined_by: null, by_curator: true });
    expect((await rowOf('Christiansfeld')).dates).toMatchObject({ joined: { year: 2015 }, with_site: true, by_curator: true });
    await expect(correct('Christiansfeld', { joined: null })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses a day before the site\'s, one judged on an old row, and a curator of elsewhere', async () => {
    await expect(correct('Gracehill', { joined: day(2010) })).rejects.toMatchObject({ statusCode: 400 });
    const { partId, reference } = await rowOf('Gracehill');
    await expect(correctPartListing({
      params: { id: SITE }, caller: admin,
      body: { partId, reference, joined: day(2020), reasonCode: 'other', expected: { joined: shown(2022), withSite: false, left: null } },
    })).rejects.toMatchObject({ statusCode: 409 });
    await expect(correct('Gracehill', { joined: day(2020) }, elsewhere)).rejects.toMatchObject({ statusCode: 403 });
    expect((await rowOf('Gracehill')).dates.joined).toMatchObject({ year: 2024 });
  });
});
