import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { closeListing, writeListings } from '../../db/listingWriter.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { writeComponentLines, type ComponentLine } from '../../services/sync/componentLineWriter.js';
import { datePartsOfExtendedSites } from '../../services/sync/partYears/pass.js';
import { getExperience } from './experienceQueryController.js';
import { correctPartListing } from './partListingController.js';
import { getExperienceLocations } from './experienceLocationController.js';
import { joinedListsOf } from './partListingDates.js';
import { addPart } from './partRecordController.js';

/**
 * When a part joined the World Heritage List, as its own card says it (#3560),
 * against PostgreSQL, on Moravian Church Settlements: inscribed in 2015 with
 * Christiansfeld, extended in 2024 by Gracehill.
 */

const SITE = 9928;
const TOWN = 9937;
const OTHER = 9939;
const UUID = '00000000-0000-4000-8000-000000009928';
const LINES: ComponentLine[] = [
  { name: 'Christiansfeld', ref: '1468-001', lon: 9.484, lat: 55.356 },
  { name: 'Gracehill', ref: '1468bis-002', lon: -6.319, lat: 54.853 },
];

let admin: Express.User;
let siteRecord: number;

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = ANY($1::int[]) OR id IN (SELECT part_id FROM experience_parts WHERE whole_id = $2)',
    [[SITE, TOWN, OTHER], SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [UUID]);
}

/** Write the site's list as a run does, its parts dated by their numbers. */
async function runList(lines: ComponentLine[]): Promise<void> {
  await writeComponentLines(SITE, lines, { sourceId: UNESCO_SOURCE_ID, syncLogId: null }, { extension: { year: 2024, recent: false } });
  await datePartsOfExtendedSites(new Map([['9928', { inscribed: 2015, later: [2024] }]]), { userAgent: 'spec' });
}

/** The place the site's list names `name`, and its record in the site. */
async function lineOf(name: string): Promise<{ id: number; record: number }> {
  const { rows } = await pool.query<{ id: number; record: number }>(
    `SELECT e.id, r.id AS record FROM source_records r JOIN experiences e ON e.id = r.experience_id
      WHERE r.whole_id = $1 AND e.name = $2`, [SITE, name]);
  return rows[0];
}

/** What the card of the part `name` says, as a visitor reads it. */
const cardSays = async (name: string) =>
  (await getExperience({ params: { id: (await lineOf(name)).id }, caller: undefined })).joined_list;

/** The rule itself, on the part `id` of the site. */
const joinedOf = async (id: number) => (await joinedListsOf(pool, SITE, id)).get(id) ?? null;

const end = (record: number) => inTransaction(async (client) => {
  const locked = await lockExperience(client, SITE);
  await closeListing(client, locked!.lock, record, null, admin.id);
});

/** Puts the object `id` on the World Heritage List in `year`, and answers its record. */
async function listSite(id: number, externalId: string, year: number): Promise<number> {
  const { rows: [{ id: record }] } = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, $3, 'auto', NOW() FROM experience_sources WHERE id = $2 RETURNING id`, [id, UNESCO_SOURCE_ID, externalId]);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writeListings(client, locked!.lock, record, [{
      from: { year, month: null, day: null, span: null, circa: false, property: null, statement: null },
      ended: false, until: null, ending: null, sourceId: UNESCO_SOURCE_ID, decidedBy: null,
    }]);
  });
  return record;
}

beforeEach(async () => {
  await clear();
  admin = (await pool.query<Express.User>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Joined', 'admin') RETURNING id, uuid, role`, [UUID])).rows[0];
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Moravian Church Settlements (card fixture)', ST_SetSRID(ST_MakePoint(9.484, 55.356), 4326)),
            ($2, 'Christiansfeld water tower (card fixture)', ST_SetSRID(ST_MakePoint(9.49, 55.357), 4326))`, [SITE, TOWN]);
  siteRecord = await listSite(SITE, '9928', 2015);
  await runList(LINES);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a part's card says when it joined the World Heritage List (#3560)", () => {
  it("says an extension's year on the part it brought, and the site's on one listed with it", async () => {
    expect(await cardSays('Gracehill')).toEqual({ year: 2024, with_site: false });
    expect(await cardSays('Christiansfeld')).toEqual({ year: 2015, with_site: true });
  });

  it("says what a curator corrected, a part they said joined with the site among them", async () => {
    const correct = async (joined: { year: number; month: null; day: null } | null, shown: number, withSite: boolean) => correctPartListing({
      params: { id: SITE }, caller: admin,
      body: {
        partId: (await lineOf('Gracehill')).id, reference: '1468bis-002', joined, reasonCode: 'source-page',
        expected: { joined: { year: shown, month: null, day: null, span: null, circa: false }, withSite, left: null },
      },
    });
    await correct({ year: 2023, month: null, day: null }, 2024, false);
    expect(await cardSays('Gracehill')).toEqual({ year: 2023, with_site: false });
    await correct(null, 2023, false);
    expect(await cardSays('Gracehill')).toEqual({ year: 2015, with_site: true });
  });

  it("sends a part's own dates with its site's places, and none on a part that holds none (#3737)", async () => {
    const { id } = await lineOf('Gracehill');
    await pool.query("INSERT INTO place_periods (experience_id, says, ordinal, from_year, source_id) VALUES ($1, 'stood', 1, 1765, $2)", [id, UNESCO_SOURCE_ID]);
    const { locations } = await getExperienceLocations({ params: { id: SITE }, query: {}, caller: undefined });
    const timeOf = (name: string) => locations.find(pin => pin.name === name)?.time;
    expect(timeOf('Gracehill')?.stood.map(period => period.from?.year)).toEqual([1765]);
    expect(timeOf('Gracehill')).toEqual((await getExperience({ params: { id }, caller: undefined })).time);
    expect(timeOf('Christiansfeld')).toBeUndefined();
    expect(locations.map(pin => pin.kind_ids).filter(Boolean)).toEqual([[]]);
  });

  it('says nothing where no source knows the year', async () => {
    await pool.query('UPDATE record_listings SET from_year = NULL, from_basis = NULL WHERE record_id = $1', [(await lineOf('Gracehill')).record]);
    expect(await cardSays('Gracehill')).toBeNull();
  });

  it("says nothing on a place a curator made a part, which holds no line of UNESCO's list", async () => {
    await addPart({ params: { id: SITE }, body: { partId: TOWN, makesWhole: true }, caller: admin });
    const card = await getExperience({ params: { id: TOWN }, caller: admin });
    expect(card.part_of?.id).toBe(SITE);
    expect(card.joined_list).toBeNull();
  });

  it("says nothing on a part a Wikidata statement makes, which holds no line of UNESCO's list", async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id)
       SELECT $1, $2, id, 'Q1$00000000-0000-4000-8000-000000009928' FROM experience_sources WHERE id_scheme = 'wikidata-statement' LIMIT 1`, [TOWN, SITE]);
    const { rows } = await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [SITE, TOWN]);
    expect(rows).toEqual([{ reason: 'wikidata_part_of' }]);
    expect((await getExperience({ params: { id: TOWN }, caller: admin })).joined_list).toBeNull();
  });

  it('says nothing on a part a curator judged former', async () => {
    const { id, record } = await lineOf('Gracehill');
    await end(record);
    expect(await joinedOf(id)).toBeNull();
  });

  it("says nothing on the parts of a site no longer listed, nor of one its kind refused", async () => {
    const { id } = await lineOf('Gracehill');
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE id = $1", [siteRecord]);
    expect(await joinedOf(id)).toBeNull();
    await pool.query("UPDATE source_records SET admission = 'admitted' WHERE id = $1", [siteRecord]);
    expect(await joinedOf(id)).toEqual({ year: 2024, with_site: false });
    await end(siteRecord);
    expect(await joinedOf(id)).toBeNull();
  });

  it("answers the same on each part's pin of the site's own read, which the part's card is drawn from", async () => {
    await addPart({ params: { id: SITE }, body: { partId: TOWN, makesWhole: true }, caller: admin });
    const { locations } = await getExperienceLocations({ params: { id: SITE }, query: {}, caller: admin });
    expect(Object.fromEntries(locations.map((pin) => [pin.name, pin.joined_list]))).toEqual({
      Christiansfeld: { year: 2015, with_site: true }, Gracehill: { year: 2024, with_site: false },
      'Christiansfeld water tower (card fixture)': null,
    });
  });

  it('reads the line in the site asked about, never one in another listed site', async () => {
    const { id, record } = await lineOf('Gracehill');
    await pool.query("INSERT INTO experiences (id, name, location) SELECT $1, 'Moravian mission (card fixture)', location FROM experiences WHERE id = $2", [OTHER, SITE]);
    await listSite(OTHER, '9939', 2010);
    await pool.query('UPDATE source_records SET whole_id = $1 WHERE id = $2', [OTHER, record]);
    expect((await joinedListsOf(pool, OTHER)).get(id)).toEqual({ year: 2024, with_site: false });
    expect((await joinedListsOf(pool, SITE)).has(id)).toBe(false);
  });

  it("leaves the site's card its own inscription, and reads its own list line as no part's", async () => {
    const site = await getExperience({ params: { id: SITE }, caller: undefined });
    expect(site).toMatchObject({ date_inscribed: '2015', joined_list: null });
    await pool.query("INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $1, 10, '1468-003')", [SITE]);
    expect(await joinedOf(SITE)).toBeNull();
  });
});
