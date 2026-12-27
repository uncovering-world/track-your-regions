import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { commonsFilePage } from '@tyr/shared/pictures';
import { pool } from './index.js';
import { recordIds, setListed } from '../testSupport/listings.js';
import { correctPlace as writeCorrection, lockExperience } from './experienceWriter.js';
import { madeOfSql } from './placeWholes.js';
import { getExperienceLocations, getRegionExperienceLocations } from '../controllers/experience/experienceLocationController.js';
import { correctPlace } from '../controllers/experience/placeCorrectionController.js';
import { addPart } from '../controllers/experience/partRecordController.js';
import { markPlacesVisited, unmarkPlacesVisited } from '../controllers/experience/placesVisitController.js';
import { getVisitedIds, markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { catalogueAssertions } from '../controllers/admin/dataAssertions/catalogueAssertions.js';
import { getExperience, getExperiencesByRegion, searchExperiences } from '../controllers/experience/experienceQueryController.js';
import { queryComponentItems } from '../controllers/experience/reviewQueueComponentItems.js';
import { getWorldPoints } from '../controllers/experience/worldPointsController.js';
import { assignExperiencesToRegions } from '../services/sync/regionAssignmentService.js';
import {
  experienceLocationsQuerySchema, experienceSearchQuerySchema, experiencesByRegionQuerySchema, regionLocationsQuerySchema,
  worldPointsQuerySchema,
} from '../types/index.js';

/**
 * A whole is made of its places (ADR-0100, `placeWholes.ts`), against
 * PostgreSQL: Ancient Thebes holds the Temple of Karnak as a part place, by
 * its record in the site. The curator's card and region placement read the
 * part; a reader is told where the site is by its places' pins (ADR-0232
 * decision 3, `placePins.db.test.ts`), so a serial site, which holds no
 * coordinate, is shown by the Temple of Karnak. The part has no membership of
 * its own, so nothing offers it as a place of its own.
 */

const SITE = 9890;
const KARNAK = 9891;
/** Karnak's Wikidata item, the fixture's own (Q, the place's id and three digits). */
const KARNAK_ITEM = 'Q9891001';
/** Another site with a part of its own, so a read that confuses whose parts are whose counts too many. */
const OTHER_SITE = 9892;
const OTHER_PART = 9893;
/** A place of a kind of its own a curator's word makes a part of the site, as the Giralda of Seville's. */
const TOWER = 9894;
/** The Luxor Temple as a component place of the site, for the frame its places give it. */
const LUXOR = 9895;
const TRAVELLER = '00000000-0000-4000-8000-000000009890';
const ADMIN = '00000000-0000-4000-8000-000000009891';
/** A world view of its own holding Karnak's region, so the site reaches it only through its part. */
const KARNAK_WORLD_VIEW = 9890;
const KARNAK_REGION = 9890;

let regionId = 0;
let userId = 0;
let adminId = 0;
let membershipId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, KARNAK, OTHER_SITE, OTHER_PART, TOWER, LUXOR]]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, ADMIN]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [KARNAK_WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [KARNAK_WORLD_VIEW]);
}

async function place(id: number, name: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, lat],
  );
}

/** The site's list line `ref` on `part`: its record in the site, with the list's view of the line. */
async function line(part: number, whole: number, ref: string, name: string, lon: number, lat: number, ordinal: number): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 listing_ordinal, curation_state, published_at, admission)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7, 'auto', NOW(), 'admitted')`,
    [part, whole, ref, name, lon, lat, ordinal],
  );
}

/**
 * The place stands in `region`, as placement writes it of its ground
 * (ADR-0232 decision 5), without a geometry for the fixture's regions to hold:
 * the region's row of the place and of every whole above it follow.
 */
async function standsIn(placeId: number, region: number): Promise<void> {
  await pool.query(
    `INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'point') ON CONFLICT DO NOTHING`,
    [placeId, region],
  );
  await pool.query('SELECT refresh_place_regions(ARRAY[$1::int])', [placeId]);
}

beforeEach(async () => {
  await clear();
  regionId = (await pool.query<{ id: number }>('SELECT id FROM regions ORDER BY id LIMIT 1')).rows[0].id;
  await pool.query(
    `INSERT INTO world_views (id, name, is_default, tile_version) VALUES ($1, 'Parts fixture', false, 0)`,
    [KARNAK_WORLD_VIEW],
  );
  // Karnak's leaf holds the temple's coordinate and not the Luxor Temple's, 2 km south.
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, is_leaf, geom)
     VALUES ($1, $2, 'Karnak (parts fixture)', true, ST_Multi(ST_MakeEnvelope(32.65, 25.71, 32.665, 25.725, 4326)))`,
    [KARNAK_REGION, KARNAK_WORLD_VIEW],
  );
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;

  await place(SITE, 'Ancient Thebes with its Necropolis (parts fixture)', 32.6396, 25.7188);
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [SITE, `${SITE}`],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`,
    [SITE, regionId],
  );

  await place(KARNAK, 'Temple of Karnak (parts fixture)', 32.6573, 25.7188);
  await line(KARNAK, SITE, '87-001', 'Temple of Karnak', 32.6573, 25.7188, 1);
  await standsIn(KARNAK, regionId);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
/** The record of World Heritage components that places `part` in the site. */
const recordInSite = async (part: number) => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE experience_id = $1 AND whole_id = $2 AND source_id = 10', [part, SITE],
)).rows[0].id;
/** The places the traveller holds a visit to. */
const HELD = 'SELECT experience_id FROM user_visits WHERE user_id = $1 ORDER BY experience_id';

/**
 * A pin of the region's batch with its credit's file page back where the batch
 * left it out, as the web puts it back (`withFilePage`): the batch leaves out
 * the Commons page of the picture beside it, and only that (#657).
 */
function withFilePage<P extends { image_url?: string | null; image_credit?: unknown } | undefined>(pin: P): P {
  const credit = pin?.image_credit as Record<string, unknown> | null | undefined;
  if (!pin || !credit || 'detailsUrl' in credit) return pin;
  return { ...pin, image_credit: { ...credit, detailsUrl: commonsFilePage(pin.image_url) } };
}

describe('a whole is read through its parts (ADR-0100)', () => {
  it('draws the part on the map under the site, and the part alone nowhere', async () => {
    const { locationsByExperience } = await getRegionExperienceLocations({
      params: { regionId }, query: regionLocationsQuerySchema.parse({}),
    });
    expect(locationsByExperience[SITE]?.map(l => l.id)).toEqual([KARNAK]);
    expect(locationsByExperience[KARNAK]).toBeUndefined();

    const world = await getWorldPoints({ query: worldPointsQuerySchema.parse({ detail: 'markers' }) });
    const shown = (world.placeId ?? []).flatMap((id, i) => (id === SITE || id === KARNAK ? [[id, world.experienceId?.[i]]] : []));
    expect(shown).toEqual([[KARNAK, SITE]]);
  });

  it("lists the site and not its part in the region's list, and asks about the part by its record on the curator's card", async () => {
    const list = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(list.experiences.find(e => e.id === SITE)?.location_count).toBe(1);
    expect(list.experiences.find(e => e.id === KARNAK)).toBeUndefined();

    const karnakRecord = await recordInSite(KARNAK);
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
       VALUES ($1, '${KARNAK_ITEM}', 'Karnak Temple Complex', 125, 0.62, false, 'near')`,
      [karnakRecord],
    );
    const card = (await queryComponentItems([SITE])).rows[0];
    expect(card.component_items.map((c: { recordId: number; placeId: number }) => [c.recordId, c.placeId]))
      .toEqual([[karnakRecord, KARNAK]]);
    expect(card.offered_locations).toBe(1);
    expect(card.site_points.map((p: { placeId: number }) => p.placeId)).toEqual([KARNAK]);
  });

  it("counts a visit to the part in the site's progress, once", async () => {
    // Recorded on the part, as a place visit (ADR-0100 decision 5).
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);

    const visited = await getVisitedIds({ query: {}, caller: traveller() });
    expect(visited.wholeProgress.filter(row => row.experienceId === SITE)).toEqual([{ experienceId: SITE, visited: 1, total: 1 }]);
  });

  it('places the site wherever one of its parts stands', async () => {
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [SITE, KARNAK_REGION])).rowCount).toBe(1);
  });

  it('places a part that holds a kind of its own, beside its site', async () => {
    // A part with a kind of its own has a list row, read through its own
    // regions: the Temple of Karnak as a place of worship.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '${KARNAK_ITEM}', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
      [KARNAK],
    );
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [KARNAK, KARNAK_REGION])).rowCount).toBe(1);
  });

  it("clears a part's stale placement when the site's source is placed again", async () => {
    // Karnak's coordinate left the region its placement still names, for Aswan,
    // too far for the nearest leaf to take it back; the part has no World
    // Heritage membership, so the source reaches it through the site.
    await pool.query(
      'UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(32.8998, 24.0889), 4326) WHERE id = $1', [KARNAK],
    );
    await standsIn(KARNAK, KARNAK_REGION);
    await assignExperiencesToRegions(KARNAK_WORLD_VIEW, 1);
    expect((await pool.query('SELECT 1 FROM experience_shape_regions WHERE experience_id = $1 AND region_id = $2',
      [KARNAK, KARNAK_REGION])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [SITE, KARNAK_REGION])).rowCount).toBe(0);
  });

  it("keeps the site in its region's list on its part's ground alone (#1428)", async () => {
    await pool.query(`UPDATE experience_regions SET assignment_type = 'auto', listed_region_ids = NULL WHERE experience_id = $1`, [SITE]);
    await pool.query('DELETE FROM experience_shape_regions WHERE experience_id = $1', [SITE]);
    // The site's row is written again from the part's ground alone (ADR-0197).
    await pool.query('SELECT refresh_place_regions(ARRAY[$1::int])', [SITE]);
    const list = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(list.experiences.map(e => e.id)).toContain(SITE);
  });

  it("ticks a serial site where its record puts it, and once (#2120, ADR-0210)", async () => {
    // A serial site holds no coordinate of its own (ADR-0210): a tick on it stands where its record puts it.
    await pool.query(
      'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint(32.6396, 25.7188), 4326) WHERE experience_id = $1 AND kind_id IS NOT NULL',
      [SITE],
    );
    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked)
      .toEqual([expect.objectContaining({ visitOf: { of: 'place', id: SITE }, longitude: 32.6396, latitude: 25.7188 })]);
    // A tick again, as from a stale tab, renews the visit and gives the place no visit it did not have.
    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked).toEqual([]);
    await unmarkVisited({ params: { experienceId: SITE }, caller: traveller() });
    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked)
      .toEqual([expect.objectContaining({ visitOf: { of: 'place', id: SITE }, longitude: 32.6396, latitude: 25.7188 })]);
  });

  it('keeps a tick on a serial site that stands nowhere yet, and offers no date for it (ADR-0210)', async () => {
    // Wudang before a curator reads one of its parts: no record point, no place it shows.
    await setListed(await recordIds('r.whole_id = $1 AND r.experience_id <> $1', [SITE]), 'former');
    await pool.query('UPDATE source_records SET reported_location = NULL WHERE experience_id = $1', [SITE]);

    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked).toEqual([]);
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: SITE }]);
  });

  it('is nothing the catalogue checks report (#1428)', async () => {
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);
    for (const id of [
      'place-without-membership', 'visits-on-places-no-reader-is-shown', 'listed-with-nowhere-to-go',
    ]) {
      const check = catalogueAssertions.find(a => a.id === id);
      expect(check, id).toBeDefined();
      const rows = (await pool.query(check!.sql)).rows;
      expect(JSON.stringify(rows), id).not.toMatch(/parts fixture|Temple of Karnak/);
    }
  });

  it("counts a site's own places only, whatever alias the outer read names the site by (#1430)", async () => {
    // The finder names the site by the parts table's own alias.
    const counted = async () => (await pool.query<{ count: number }>(
      `SELECT (SELECT count(DISTINCT made) FROM unnest(${madeOfSql('ARRAY[prt.whole_id]')}) made)::int AS count
         FROM experience_parts prt WHERE prt.whole_id = $1`, [SITE],
    )).rows;
    const before = await counted();
    expect(before.length).toBeGreaterThan(0);
    await place(OTHER_SITE, 'Another serial site (parts fixture)', 10, 50);
    await place(OTHER_PART, 'Another part (parts fixture)', 10.01, 50.01);
    // A curator's word makes it the other site's part.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-9892-1', 'admitted', 'verified', NOW())`,
      [OTHER_PART, OTHER_SITE],
    );
    // Another site's part is none of this site's places.
    expect(await counted()).toEqual(before);
  });

  it('gives the site no coordinate when a curator moves it, since it is shown by its parts (ADR-0210)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, SITE);
      expect(await writeCorrection(client, locked!.lock, { move: { lon: 32.66, lat: 25.72 } })).toBe(false);
      expect((await client.query('SELECT location FROM experiences WHERE id = $1', [SITE])).rows[0].location).toBeNull();
    } finally {
      // Rolled back on every exit, a failed expectation's included; a client whose rollback fails is discarded.
      await client.query('ROLLBACK').then(() => client.release(), (err: Error) => client.release(err));
    }
  });

  it('lists no part with no kind of its own in a region, though it holds its rows: its site is the one listed (#1424)', async () => {
    // A part is placed like any place (ADR-0197); no list offers it as one.
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [KARNAK, KARNAK_REGION])).rowCount).toBe(1);
    const list = await getExperiencesByRegion({
      params: { regionId: KARNAK_REGION }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }),
      caller: undefined,
    });
    expect(list.experiences.map(e => e.id)).toEqual([SITE]);
  });
});

describe('a part that holds a kind of its own names itself (#1924)', () => {
  it("is named on the curator's card by its place", async () => {
    // Etchmiadzin Cathedral's shape: a place of worship, holding its kind of its
    // own, which became the site's part 1011-001 when the two were found to be
    // one place. A part that holds a kind names itself (`followTheirRecords`
    // skips it).
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 4`,
      [KARNAK, KARNAK_ITEM],
    );

    // The card asks about the component by its record and names it by its
    // place, which a curator corrects (#2652); the part holds a kind of its
    // own, so the part answers for it, not the site.
    const karnakRecord = await recordInSite(KARNAK);
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
       VALUES ($1, '${KARNAK_ITEM}', 'Karnak Temple Complex', 125, 0.62, false, 'near')`,
      [karnakRecord],
    );
    expect((await queryComponentItems([SITE])).rows).toEqual([]);
    const card = (await queryComponentItems([KARNAK])).rows[0];
    expect(card.component_items.find((c: { recordId: number }) => c.recordId === karnakRecord)?.pointName)
      .toBe('Temple of Karnak (parts fixture)');
  });

  it("renames the part, the record keeping the list's name", async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 4`,
      [KARNAK, KARNAK_ITEM],
    );
    await correctPlace({
      params: { id: KARNAK },
      body: { name: 'Great Temple of Amun' },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);

    const named = await pool.query<{ line: string; part: string; part_claims: string[] | null }>(
      `SELECT rec.reported_name AS line, e.name AS part, e.curated_fields AS part_claims
         FROM experiences e JOIN source_records rec ON rec.experience_id = e.id AND rec.source_id = 10 AND rec.whole_id = $2
        WHERE e.id = $1`,
      [KARNAK, SITE],
    );
    expect(named.rows[0]).toMatchObject({ line: 'Temple of Karnak', part: 'Great Temple of Amun' });
    expect(named.rows[0].part_claims).toContain('name');
  });
});

describe("a part a curator's word made (#2531)", () => {
  const TOWER_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Tower%20fixture.jpg';
  const TOWER_CREDIT = { author: 'E.4', license: 'CC0', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Tower_fixture.jpg' };
  const TOWER_ARTICLE = 'https://en.wikipedia.org/wiki/Tower_fixture';

  /**
   * The Giralda's shape: a tower Towers holds, which a curator puts into the
   * site by a word on its card. `state` is its Towers record's.
   */
  async function curatorsPart(state: 'verified' | 'pending'): Promise<void> {
    await pool.query(
      `INSERT INTO experiences (id, name, location, image_url, metadata)
       VALUES ($1, 'Tower of the site (parts fixture)', ST_SetSRID(ST_MakePoint(32.6580, 25.7190), 4326), $2,
               jsonb_build_object('imageCredit', $3::jsonb, 'wikipediaUrl', $4::text))`,
      [TOWER, TOWER_PICTURE, JSON.stringify(TOWER_CREDIT), TOWER_ARTICLE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9894001', $2::text, CASE WHEN $2::text = 'verified' THEN NOW() END
         FROM experience_sources s WHERE s.id = 7`,
      [TOWER, state],
    );
    await standsIn(TOWER, regionId);
    await addPart({
      params: { id: SITE }, body: { partId: TOWER }, caller: { id: adminId, role: 'admin' } as Express.User,
    });
    const relation = await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [SITE, TOWER]);
    expect(relation.rows).toEqual([{ reason: 'curator' }]);
  }

  /** The site's pins as its own read lists them, by place: name, picture, credit, article, and whether a part's. */
  async function siteRead(caller?: Express.User): Promise<Map<number, unknown>> {
    const own = await getExperienceLocations({
      params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller,
    });
    return new Map(own.locations.map(l => [l.id, {
      name: l.name, image_url: l.image_url, image_credit: l.image_credit, wikipedia_url: l.wikipedia_url, is_part: l.is_part,
    }]));
  }

  it("lists it among the site's places by its name, with its picture and article, on every reader's read", async () => {
    await curatorsPart('verified');

    const own = await siteRead();
    expect(own.get(TOWER)).toEqual({
      name: 'Tower of the site (parts fixture)', image_url: TOWER_PICTURE, image_credit: TOWER_CREDIT,
      wikipedia_url: TOWER_ARTICLE, is_part: true,
    });
    // UNESCO's component reads as it did, and the site, of shape none, shows no pin of its own.
    expect(own.get(KARNAK)).toEqual({
      name: 'Temple of Karnak (parts fixture)', image_url: null, image_credit: null, wikipedia_url: null, is_part: true,
    });
    expect([...own.keys()].sort()).toEqual([KARNAK, TOWER]);

    for (const query of [{}, { includeChildren: 'false' }]) {
      const { locationsByExperience } = await getRegionExperienceLocations({
        params: { regionId }, query: regionLocationsQuerySchema.parse(query),
      });
      expect(withFilePage(locationsByExperience[SITE]?.find(l => l.id === TOWER))).toMatchObject({
        name: 'Tower of the site (parts fixture)', image_url: TOWER_PICTURE, image_credit: TOWER_CREDIT,
      });
    }
    const world = await getWorldPoints({ query: worldPointsQuerySchema.parse({ detail: 'markers' }) });
    expect(world.name?.[(world.placeId ?? []).indexOf(TOWER)]).toBe('Tower of the site (parts fixture)');
  });

  it('calls it by its own name while its kind waits for a curator, never by the site with a reference', async () => {
    await curatorsPart('pending');
    // With no article to be named for, as most such places are.
    await pool.query("UPDATE experiences SET metadata = metadata - 'wikipediaUrl' WHERE id = $1", [TOWER]);

    // An arrival nobody has passed waits, whatever a curator's word made it (#2652): the curator is shown it.
    expect((await siteRead()).get(TOWER)).toBeUndefined();
    expect((await siteRead({ id: adminId, role: 'admin' } as Express.User)).get(TOWER)).toMatchObject({
      name: 'Tower of the site (parts fixture)', image_url: TOWER_PICTURE, is_part: true,
    });
  });
});

describe("a part's picture (#1946)", () => {
  const CHURCH = 'http://commons.wikimedia.org/wiki/Special:FilePath/Karnak%20fixture.jpg';
  const CHURCH_CREDIT = { author: 'E.3', license: 'CC0', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Karnak_fixture.jpg' };
  const MONTAGE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Thebes%20fixture.png';

  /** The pin's picture and credit on the object's own read and on both shapes of the region batch. */
  async function picturesOf(placeId: number): Promise<unknown[]> {
    const own = await getExperienceLocations({
      params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    const reads: Array<{ image_url?: string | null; image_credit?: unknown } | undefined> = [own.locations.find(l => l.id === placeId)];
    for (const query of [{}, { includeChildren: 'false' }]) {
      const { locationsByExperience } = await getRegionExperienceLocations({
        params: { regionId }, query: regionLocationsQuerySchema.parse(query),
      });
      reads.push(withFilePage(locationsByExperience[SITE]?.find(l => l.id === placeId)));
    }
    return reads.map(l => ({ image_url: l?.image_url, image_credit: l?.image_credit }));
  }

  it("shows the part place's picture with its credit, and the site's own on no pin of it", async () => {
    // The Church of the Intercession on the Nerl's shape: a place of worship
    // holding its picture on the place, which a merge made the site's part.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 4`,
      [KARNAK, KARNAK_ITEM],
    );
    await pool.query(
      `UPDATE experiences SET image_url = $2, metadata = jsonb_build_object('imageCredit', $3::jsonb) WHERE id = $1`,
      [KARNAK, CHURCH, JSON.stringify(CHURCH_CREDIT)],
    );
    // The site's own picture is no pin's: the web says it is the whole site's.
    await pool.query('UPDATE experiences SET image_url = $2 WHERE id = $1', [SITE, MONTAGE]);

    expect(await picturesOf(KARNAK)).toEqual(Array(3).fill({ image_url: CHURCH, image_credit: CHURCH_CREDIT }));
    expect(JSON.stringify(await picturesOf(KARNAK))).not.toContain(MONTAGE);
  });

  it("reads a part's picture off its row (ADR-0156)", async () => {
    await pool.query(
      `UPDATE experiences SET image_url = $2, metadata = jsonb_build_object('imageCredit', $3::jsonb) WHERE id = $1`,
      [KARNAK, CHURCH, JSON.stringify(CHURCH_CREDIT)],
    );

    expect(await picturesOf(KARNAK)).toEqual(Array(3).fill({ image_url: CHURCH, image_credit: CHURCH_CREDIT }));
  });
});

describe("a part's own article (#1963)", () => {
  const PLACE_ARTICLE = 'https://en.wikipedia.org/wiki/Karnak_place_fixture';

  /** The pin's article on the object's own read, with a region asked about and without. */
  async function articlesOf(placeId: number): Promise<unknown[]> {
    const reads = [];
    for (const query of [{}, { regionId }]) {
      const own = await getExperienceLocations({
        params: { id: SITE }, query: experienceLocationsQuerySchema.parse(query), caller: undefined,
      });
      reads.push(own.locations.find(l => l.id === placeId)?.wikipedia_url);
    }
    return reads;
  }

  it("reads a part's article off its row, and never the site's (ADR-0156)", async () => {
    // The site's own article is the whole's, and no part shows it.
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('wikipediaUrl', 'https://en.wikipedia.org/wiki/Thebes') WHERE id = $1`, [SITE]);
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('wikipediaUrl', $2::text) WHERE id = $1`, [KARNAK, PLACE_ARTICLE]);
    expect(await articlesOf(KARNAK)).toEqual(Array(2).fill(PLACE_ARTICLE));
    // The region batch draws the pin and leaves the article to the card's own read (#657).
    for (const query of [{}, { includeChildren: 'false' }]) {
      const { locationsByExperience } = await getRegionExperienceLocations({
        params: { regionId }, query: regionLocationsQuerySchema.parse(query),
      });
      expect(locationsByExperience[SITE]?.find(l => l.id === KARNAK)).not.toHaveProperty('wikipedia_url');
    }
  });
});

describe("a part's own website (#3650)", () => {
  it("reads it off the part's row, and never the site's", async () => {
    const websiteOf = async (id: number) => (await getExperienceLocations({
      params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    })).locations.find(l => l.id === id)?.website;
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"website": "https://thebes.example/"}' WHERE id = $1`, [SITE]);
    expect(await websiteOf(KARNAK)).toBeNull();
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"website": "https://karnak.example/"}' WHERE id = $1`, [KARNAK]);
    expect(await websiteOf(KARNAK)).toBe('https://karnak.example/');
  });
});

describe('a part reads as a place (ADR-0100, #1425)', () => {
  it("opens the part's own card, under its site's kind, naming the site", async () => {
    const card = await getExperience({ params: { id: KARNAK }, caller: undefined });
    expect(card).toMatchObject({
      id: KARNAK, name: 'Temple of Karnak (parts fixture)', kind_id: 1, kinds: [],
      part_of: { id: SITE, name: 'Ancient Thebes with its Necropolis (parts fixture)' },
    });
    // The site's card opens at the part by the part's own id (`p/<part>`).
    expect((await getExperience({ params: { id: SITE }, caller: undefined })).part_of).toBeNull();
    // The visitor's "Part of … · N places" counts the parts a reader is shown (#2118).
    expect(card.part_of?.places).toBe(1);
    const own = await getExperienceLocations({ params: { id: KARNAK }, query: experienceLocationsQuerySchema.parse({}), caller: undefined });
    expect(own.locations.map(l => [l.id, l.own_pin])).toEqual([[KARNAK, true]]);
  });

  it("closes the part's card where its site is closed, or where its source no longer lists it", async () => {
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE id = $1", [membershipId]);
    await expect(getExperience({ params: { id: KARNAK }, caller: undefined })).rejects.toThrow(/not found/i);
    await pool.query("UPDATE source_records SET admission = 'admitted' WHERE id = $1", [membershipId]);
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [KARNAK, SITE]), 'former');
    await expect(getExperience({ params: { id: KARNAK }, caller: undefined })).rejects.toThrow(/not found/i);
    await expect(markVisited({ params: { experienceId: KARNAK }, body: {}, caller: traveller() })).rejects.toThrow(/not found/i);
  });

  it('records a visit to the part by its id on the part, which the site reads, and takes it back', async () => {
    await markVisited({ params: { experienceId: KARNAK }, body: {}, caller: traveller() });
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: KARNAK }]);
    const states = await getVisitedIds({ query: {}, caller: traveller() });
    expect(states.visitedIds.filter(id => id === SITE || id === KARNAK).sort()).toEqual([SITE, KARNAK].sort());

    await unmarkVisited({ params: { experienceId: KARNAK }, caller: traveller() });
    expect((await pool.query(HELD, [userId])).rows).toEqual([]);
  });

  it('keeps the site visited while it is ticked itself', async () => {
    await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() });
    await markVisited({ params: { experienceId: KARNAK }, body: {}, caller: traveller() });
    await unmarkVisited({ params: { experienceId: KARNAK }, caller: traveller() });
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: SITE }]);
  });

  it("marks all of the site's places on the places, and unmarks them and the site's own tick", async () => {
    // The site, ticked as a whole before, and its card's Mark all.
    await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() });
    const marked = await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(marked.placesMarked).toBe(1);
    // The part at its pin.
    expect(marked.ticked).toEqual([
      {
        visitOf: { of: 'place', id: KARNAK }, venueId: null, name: 'Temple of Karnak (parts fixture)',
        longitude: 32.6573, latitude: 25.7188, stood: null,
      },
    ]);
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: SITE }, { experience_id: KARNAK }]);
    // Marking them again gives no place a visit it did not have: no date to offer.
    expect((await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() })).ticked).toEqual([]);

    const unmarked = await unmarkPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(unmarked.placesUnmarked).toBe(2);
    expect((await pool.query(HELD, [userId])).rows).toEqual([]);
  });

  it("watches a part's visit once the list no longer gives it", async () => {
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [KARNAK, SITE]), 'former');
    const check = catalogueAssertions.find(a => a.id === 'visits-on-places-no-reader-is-shown');
    const rows = (await pool.query(check!.sql)).rows.filter(row => row.experience_id === KARNAK);
    expect(rows).toEqual([expect.objectContaining({ experience_name: 'Temple of Karnak (parts fixture)', ticks: '1' })]);
  });

  it('marks all of a part by its id on the part alone, which the site reads, and unmarks it', async () => {
    await markPlacesVisited({ params: { experienceId: KARNAK }, query: {}, caller: traveller() });
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: KARNAK }]);

    await unmarkPlacesVisited({ params: { experienceId: KARNAK }, query: {}, caller: traveller() });
    expect((await pool.query(HELD, [userId])).rows).toEqual([]);
  });
});

describe('a whole is framed by its places, and stands at none of them (#2122)', () => {
  beforeEach(async () => {
    // The Luxor Temple as the site's second component, a place of its own.
    await place(LUXOR, 'Luxor Temple (parts fixture)', 32.6390, 25.6995);
    await line(LUXOR, SITE, '87-002', 'Luxor Temple', 32.6390, 25.6995, 2);
    await standsIn(LUXOR, regionId);
  });

  /**
   * The site as the reads that position a place answer it: its own card and
   * the search, and the region's list where `withList` asks for it. The list
   * is asked only while the site's places stand where its region row put it.
   */
  async function readsOfSite(withList = false) {
    const card = await getExperience({ params: { id: SITE }, caller: undefined });
    const search = await searchExperiences({
      query: experienceSearchQuerySchema.parse({ q: 'Ancient Thebes with its Necropolis (parts fixture)' }),
    });
    const reads = [card, search.results.find(r => r.id === SITE)];
    if (!withList) return reads;
    const list = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    return [...reads, list.experiences.find(e => e.id === SITE)];
  }

  it('answers the site with no coordinate and the frame of the Luxor Temple and the Temple of Karnak', async () => {
    const reads = await readsOfSite(true);
    expect(reads).toHaveLength(3);
    for (const read of reads) {
      expect(read).toMatchObject({ longitude: null, latitude: null });
      expect(read?.focus?.bbox).toEqual([32.639, 25.6995, 32.6573, 25.7188]);
      expect(read?.focus?.anchorPoint[0]).toBeCloseTo(32.64815, 6);
      expect(read?.focus?.anchorPoint[1]).toBeCloseTo(25.70915, 6);
    }
  });

  it('frames a site whose places lie either side of the antimeridian as a window across it, through its anchor', async () => {
    // Two places of Fiji either side of the 180th meridian: 0.9 degrees apart across it, not 359 across Greenwich.
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(179.5, -16.8), 4326) WHERE id = $1', [LUXOR]);
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(-179.6, -16.5), 4326) WHERE id = $1', [KARNAK]);
    for (const read of await readsOfSite()) {
      expect(read?.focus?.bbox).toEqual([179.5, -16.8, -179.6, -16.5]);
      expect(read?.focus?.anchorPoint).toEqual([179.95, -16.65]);
    }
  });

  it('frames the site by the places a reader is shown of it, and by none when it shows none', async () => {
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [KARNAK, SITE]), 'former');
    const [row] = await readsOfSite();
    expect(row?.focus?.bbox).toEqual([32.639, 25.6995, 32.639, 25.6995]);
    await setListed(await recordIds('r.experience_id = $1 AND r.whole_id = $2', [LUXOR, SITE]), 'former');
    const [none] = await readsOfSite();
    expect(none).toMatchObject({ longitude: null, latitude: null });
    expect(none).not.toHaveProperty('focus');
  });

  it('sends a place of its own to its own point, with no frame', async () => {
    // The Temple of Karnak as a place of worship of its own, listed in the region beside its site.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
      [KARNAK, KARNAK_ITEM],
    );
    const list = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    const karnak = list.experiences.find(e => e.id === KARNAK);
    expect(karnak).toMatchObject({ longitude: 32.6573, latitude: 25.7188 });
    expect(karnak).not.toHaveProperty('focus');
  });
});
