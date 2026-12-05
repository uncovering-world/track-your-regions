import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { anchorToItsPoint, lockExperience } from './experienceWriter.js';
import { setPointVerdict } from '../controllers/experience/experienceLocationWriter.js';
import { pointsShownSql } from './placePoints.js';
import { someoneVisitedPointSql } from './visits.js';
import { getExperienceLocations, getRegionExperienceLocations } from '../controllers/experience/experienceLocationController.js';
import { editLocation } from '../controllers/experience/locationEditController.js';
import { addPart } from '../controllers/experience/partRecordController.js';
import { markPlacesVisited, unmarkPlacesVisited } from '../controllers/experience/placesVisitController.js';
import { getVisitedIds, markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { getReviewQueue } from '../controllers/experience/reviewQueueController.js';
import { ReviewQueue } from '../api/responses/reviewQueue.js';
import { catalogueAssertions } from '../controllers/admin/dataAssertions/catalogueAssertions.js';
import { getExperience, getExperiencesByRegion, searchExperiences } from '../controllers/experience/experienceQueryController.js';
import { queryComponentItems } from '../controllers/experience/reviewQueueComponentItems.js';
import { getWorldPoints } from '../controllers/experience/worldPointsController.js';
import { assignExperiencesToRegions, assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import {
  experienceLocationsQuerySchema, experienceSearchQuerySchema, experiencesByRegionQuerySchema, regionLocationsQuerySchema,
  reviewQueueQuerySchema, worldPointsQuerySchema,
} from '../types/index.js';

/**
 * The points a place shows are its own and its parts' (ADR-0100), against
 * PostgreSQL: Ancient Thebes holds the Luxor Temple as a stored point of its
 * own and the Temple of Karnak as a part place. The curator's card and region
 * placement read both; a reader is told where the site is by its places' pins
 * (ADR-0232 decision 3, `placePins.db.test.ts`), so a serial site, which
 * holds no coordinate, is shown by the Temple of Karnak. The part has no
 * membership of its own, so nothing offers it as a place of its own.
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
let luxorPoint = 0;
let karnakPoint = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, KARNAK, OTHER_SITE, OTHER_PART, TOWER, LUXOR]]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, ADMIN]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [KARNAK_WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [KARNAK_WORLD_VIEW]);
}

async function place(id: number, name: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, 1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326))`,
    [id, `${id}`, name, lon, lat],
  );
}

async function point(placeId: number, name: string, ref: string, lon: number, lat: number, region: number): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, ordinal, location, curation_state)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), 'auto') RETURNING id`,
    [placeId, name, ref, ref.endsWith('1') ? 1 : 2, lon, lat],
  );
  await standsIn(placeId, region);
  return row.rows[0].id;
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
  luxorPoint = await point(SITE, 'Luxor Temple', '87-002', 32.6390, 25.6995, regionId);

  await place(KARNAK, 'Temple of Karnak (parts fixture)', 32.6573, 25.7188);
  karnakPoint = await point(KARNAK, 'Temple of Karnak', '87-001', 32.6573, 25.7188, regionId);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id)
     VALUES ($2, $1, 10, '87-001')`,
    [SITE, KARNAK],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
/** The places the traveller holds a visit to, and the points. */
const HELD = 'SELECT experience_id FROM user_visited_experiences WHERE user_id = $1 ORDER BY experience_id';

describe("a place's points are its own and its parts' (ADR-0100)", () => {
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

  it("lists the site and not its part in the region's list, and names both points on the curator's card", async () => {
    const list = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(list.experiences.find(e => e.id === SITE)?.location_count).toBe(1);
    expect(list.experiences.find(e => e.id === KARNAK)).toBeUndefined();

    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (location_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
       VALUES ($1, '${KARNAK_ITEM}', 'Karnak Temple Complex', 125, 0.62, false, 'near')`,
      [karnakPoint],
    );
    const card = (await queryComponentItems([SITE])).rows[0];
    expect(card.component_items.map((c: { locationId: number }) => c.locationId)).toEqual([karnakPoint]);
    expect(card.offered_locations).toBe(2);
    expect(card.site_points.map((p: { locationId: number }) => p.locationId)).toEqual([karnakPoint, luxorPoint]);
  });

  it("counts a visit to the part in the site's progress, once", async () => {
    // Recorded on the part, as a place visit (ADR-0100 decision 5).
    await pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);

    const visited = await getVisitedIds({ query: {}, caller: traveller() });
    expect(visited.wholeProgress.filter(row => row.experienceId === SITE)).toEqual([{ experienceId: SITE, visited: 1, total: 1 }]);
  });

  it('places the site wherever one of its parts stands', async () => {
    await assignRegionsForExperiences([SITE], KARNAK_WORLD_VIEW);
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [SITE, KARNAK_REGION])).rowCount).toBe(1);
  });

  it('places the part again too when the site is placed again', async () => {
    // A part with a kind of its own has a list row, read through its own
    // regions: the Temple of Karnak as a place of worship.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '${KARNAK_ITEM}', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
      [KARNAK],
    );
    await assignRegionsForExperiences([SITE], KARNAK_WORLD_VIEW);
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [KARNAK, KARNAK_REGION])).rowCount).toBe(1);
  });

  it('places the site again when only its part is placed again', async () => {
    await assignRegionsForExperiences([KARNAK], KARNAK_WORLD_VIEW);
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [SITE, KARNAK_REGION])).rowCount).toBe(1);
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
    await pool.query(`UPDATE experience_regions SET assignment_type = 'auto' WHERE experience_id = $1`, [SITE]);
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
      .toEqual([expect.objectContaining({ experienceId: SITE, longitude: 32.6396, latitude: 25.7188 })]);
    // A tick again, as from a stale tab, renews the visit and gives the place no visit it did not have.
    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked).toEqual([]);
    await unmarkVisited({ params: { experienceId: SITE }, caller: traveller() });
    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked)
      .toEqual([expect.objectContaining({ experienceId: SITE, longitude: 32.6396, latitude: 25.7188 })]);
  });

  it('keeps a tick on a serial site that stands nowhere yet, and offers no date for it (ADR-0210)', async () => {
    // Wudang before a curator reads one of its parts: no record point, no point it shows.
    await pool.query(
      `UPDATE experience_locations SET missing_since = NOW()
        WHERE experience_id = $1 OR experience_id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)`,
      [SITE],
    );
    await pool.query('UPDATE source_records SET reported_location = NULL WHERE experience_id = $1', [SITE]);

    expect((await markVisited({ params: { experienceId: SITE }, body: {}, caller: traveller() })).ticked).toEqual([]);
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: SITE }]);
  });

  it("raises the site's card for its part's unread point (#1428)", async () => {
    // A second point of the part, unread: the Hypostyle Hall as the source now lists it.
    await pool.query(
      `INSERT INTO experience_locations (experience_id, name, location, curation_state)
       VALUES ($1, 'Great Hypostyle Hall', ST_SetSRID(ST_MakePoint(32.6575, 25.7186), 4326), 'pending')`,
      [KARNAK],
    );
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: 'parts fixture' }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(queue.contents).toEqual([expect.objectContaining({ id: SITE, membership_id: membershipId })]);
  });

  it('is nothing the catalogue checks report (#1428)', async () => {
    await pool.query(
      'INSERT INTO experience_location_placements (location_id, membership_id) VALUES ($1, $2), ($3, $2)',
      [luxorPoint, membershipId, karnakPoint],
    );
    await pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);
    for (const id of [
      'place-without-membership', 'point-placed-by-another-places-membership',
      'visits-on-places-no-reader-is-shown', 'listed-with-nowhere-to-go',
    ]) {
      const check = catalogueAssertions.find(a => a.id === id);
      expect(check, id).toBeDefined();
      const rows = (await pool.query(check!.sql)).rows;
      expect(JSON.stringify(rows), id).not.toMatch(/parts fixture|Temple of Karnak/);
    }
  });

  it("counts a site's own parts only, whatever alias the outer read names the site by (#1430)", async () => {
    await place(OTHER_SITE, 'Another serial site (parts fixture)', 10, 50);
    await place(OTHER_PART, 'Another part (parts fixture)', 10.01, 50.01);
    await point(OTHER_PART, 'Another part', '99-001', 10.01, 50.01, regionId);
    await pool.query(
      `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [OTHER_SITE, OTHER_PART],
    );
    // The finder names the site by the parts table's own alias.
    const counted = await pool.query<{ count: number }>(
      `SELECT (SELECT count(*)::int FROM ${pointsShownSql('prt.whole_id', 's')}) AS count
         FROM experience_parts prt WHERE prt.whole_id = $1`, [SITE],
    );
    expect(counted.rows).toEqual([{ count: 2 }]);
  });

  it("keeps the site's anchor where it is when a curator corrects one of the two points it shows (#1430)", async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, SITE);
      expect(await anchorToItsPoint(client, locked!.lock, 32.64, 25.70, luxorPoint)).toBe(false);
    } finally {
      // Rolled back on every exit, a failed expectation's included; a client whose rollback fails is discarded.
      await client.query('ROLLBACK').then(() => client.release(), (err: Error) => client.release(err));
    }
  });

  it('gives the site no point when a curator corrects the one point it shows, since it is dispersed (ADR-0210)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Its own point withdrawn: the Temple of Karnak's is the one point the site shows.
      await client.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [luxorPoint]);
      const locked = await lockExperience(client, SITE);
      expect(await anchorToItsPoint(client, locked!.lock, 32.66, 25.72, karnakPoint)).toBe(false);
      expect((await client.query('SELECT location FROM experiences WHERE id = $1', [SITE])).rows[0].location).toBeNull();
    } finally {
      // Rolled back on every exit, a failed expectation's included; a client whose rollback fails is discarded.
      await client.query('ROLLBACK').then(() => client.release(), (err: Error) => client.release(err));
    }
  });

  it('lists no part with no kind of its own in a region, though it holds its rows: its site is the one listed (#1424)', async () => {
    await assignRegionsForExperiences([SITE], KARNAK_WORLD_VIEW);
    // A part is placed like any place (ADR-0197); no list offers it as one.
    expect((await pool.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 AND region_id = $2',
      [KARNAK, KARNAK_REGION])).rowCount).toBe(1);
    const list = await getExperiencesByRegion({
      params: { regionId: KARNAK_REGION }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }),
      caller: undefined,
    });
    expect(list.experiences.map(e => e.id)).toEqual([SITE]);
  });

  it("answers the review queue in its schema, a part's answered point on the site's card (#1424)", async () => {
    // A curator called Karnak's point gone: the answered list walks every
    // place, and the part would otherwise carry it on a card with no kind.
    await pool.query(`UPDATE experience_locations SET existence = 'lost', state_decided_at = NOW() WHERE id = $1`, [karnakPoint]);
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: 'parts fixture' }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(ReviewQueue.safeParse(queue).success).toBe(true);
    expect(queue.answeredWithdrawals.map(card => card.id)).toEqual([SITE]);
  });

  it('keeps a point a published move replaced off the answered withdrawals (#1448)', async () => {
    // The Luxor Temple's point published 24 m away: the publish answered its old spot.
    const moved = (await pool.query<{ id: number }>(
      `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
       VALUES ($1, 'Luxor Temple', '87-002', ST_SetSRID(ST_MakePoint(32.6392, 25.6996), 4326), 'verified') RETURNING id`,
      [SITE],
    )).rows[0].id;
    await pool.query(
      `UPDATE experience_locations
          SET missing_since = NOW(), source_membership = 'former', moved_to_location_id = $2, state_decided_at = NOW()
        WHERE id = $1`,
      [luxorPoint, moved],
    );
    const answered = async () => (await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: 'parts fixture' }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    })).answeredWithdrawals;
    expect(await answered()).toEqual([]);
    // The same answer by a curator, with no move behind it, is on the card.
    await pool.query('UPDATE experience_locations SET moved_to_location_id = NULL WHERE id = $1', [luxorPoint]);
    expect((await answered()).map(card => card.id)).toEqual([SITE]);
  });

  it("clears where a point moved when a curator answers it still listed (#1448)", async () => {
    const moved = (await pool.query<{ id: number }>(
      `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
       VALUES ($1, 'Luxor Temple', '87-002', ST_SetSRID(ST_MakePoint(32.6392, 25.6996), 4326), 'verified') RETURNING id`,
      [SITE],
    )).rows[0].id;
    await pool.query(
      `UPDATE experience_locations SET missing_since = NOW(), source_membership = 'former', moved_to_location_id = $2
        WHERE id = $1`,
      [luxorPoint, moved],
    );
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, SITE);
      await setPointVerdict(client, locked!.lock, luxorPoint, {
        sourceMembership: 'present', existence: 'extant', clearFlag: true, decidedBy: adminId, note: null,
      });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    const row = await pool.query('SELECT source_membership, moved_to_location_id FROM experience_locations WHERE id = $1', [luxorPoint]);
    expect(row.rows[0]).toEqual({ source_membership: 'present', moved_to_location_id: null });
  });
});

describe("a part's point with no name of its own (#1924)", () => {
  it("is left unnamed on the curator's card, which reads what the source wrote", async () => {
    // Etchmiadzin Cathedral's shape: a place of worship, holding its kind of its
    // own, which became the site's part 1011-001 when the two were found to be
    // one place; its point, which that kind placed, carries no name. A part
    // that holds a kind names itself (`followTheirPoints` skips it), so the
    // point's emptied name does not rename the part.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 4`,
      [KARNAK, KARNAK_ITEM],
    );
    await pool.query('UPDATE experience_locations SET name = NULL WHERE id = $1', [karnakPoint]);

    // The curator's card reads what the source wrote, which it corrects.
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (location_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
       VALUES ($1, '${KARNAK_ITEM}', 'Karnak Temple Complex', 125, 0.62, false, 'near')`,
      [karnakPoint],
    );
    const card = (await queryComponentItems([SITE])).rows[0];
    expect(card.component_items.find((c: { locationId: number }) => c.locationId === karnakPoint)?.pointName).toBeNull();
  });

  it("keeps a curator's name for the point on the point, and the part its own name", async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 4`,
      [KARNAK, KARNAK_ITEM],
    );
    await editLocation({
      params: { locationId: karnakPoint },
      body: { name: 'Great Temple of Amun' },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);

    const named = await pool.query<{ point: string; claims: string[]; part: string; part_claims: string[] | null }>(
      `SELECT el.name AS point, el.curated_fields AS claims, e.name AS part, e.curated_fields AS part_claims
         FROM experience_locations el JOIN experiences e ON e.id = el.experience_id WHERE el.id = $1`,
      [karnakPoint],
    );
    expect(named.rows[0]).toMatchObject({ point: 'Great Temple of Amun', part: 'Temple of Karnak (parts fixture)' });
    expect(named.rows[0].claims).toContain('name');
    expect(named.rows[0].part_claims ?? []).not.toContain('name');
  });
});

describe("a part a curator's word made (#2531)", () => {
  const TOWER_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Tower%20fixture.jpg';
  const TOWER_CREDIT = { author: 'E.4', license: 'CC0', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Tower_fixture.jpg' };
  const TOWER_ARTICLE = 'https://en.wikipedia.org/wiki/Tower_fixture';

  /**
   * The Giralda's shape: a tower Towers holds, its point placed by that kind
   * with no name of its own, which a curator puts into the site by a word on
   * its card. `state` is its Towers record's.
   */
  async function curatorsPart(state: 'verified' | 'pending'): Promise<void> {
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location, image_url, metadata)
       VALUES ($1, 7, 'Q9894001', 'Tower of the site (parts fixture)', ST_SetSRID(ST_MakePoint(32.6580, 25.7190), 4326), $2,
               jsonb_build_object('imageCredit', $3::jsonb, 'wikipediaUrl', $4::text))`,
      [TOWER, TOWER_PICTURE, JSON.stringify(TOWER_CREDIT), TOWER_ARTICLE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9894001', $2::text, CASE WHEN $2::text = 'verified' THEN NOW() END
         FROM experience_sources s WHERE s.id = 7`,
      [TOWER, state],
    );
    await pool.query(
      `INSERT INTO experience_locations (experience_id, name, external_ref, ordinal, location, curation_state)
       VALUES ($1, NULL, 'Q9894001', 3, ST_SetSRID(ST_MakePoint(32.6580, 25.7190), 4326), 'auto')`,
      [TOWER],
    );
    await standsIn(TOWER, regionId);
    await addPart({
      params: { id: SITE }, body: { partId: TOWER }, caller: { id: adminId, role: 'admin' } as Express.User,
    });
    const relation = await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [SITE, TOWER]);
    expect(relation.rows).toEqual([{ reason: 'curator' }]);
  }

  /** The site's pins as its own read lists them, by place: name, picture, credit, article, and whether a part's. */
  async function siteRead(): Promise<Map<number, unknown>> {
    const own = await getExperienceLocations({
      params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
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
      expect(locationsByExperience[SITE]?.find(l => l.id === TOWER)).toMatchObject({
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

    expect((await siteRead()).get(TOWER)).toMatchObject({
      name: 'Tower of the site (parts fixture)', image_url: TOWER_PICTURE, is_part: true,
    });
  });
});

describe("a part's point with no picture of its own (#1946)", () => {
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
      reads.push(locationsByExperience[SITE]?.find(l => l.id === placeId));
    }
    return reads.map(l => ({ image_url: l?.image_url, image_credit: l?.image_credit }));
  }

  it("shows the part place's picture with its credit, and the site's own on no pin of it", async () => {
    // The Church of the Intercession on the Nerl's shape: a place of worship
    // holding its picture on the place, which a merge made the site's part;
    // its point, which that kind placed, carries none, and the component's
    // point that carried one was folded into it.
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

  /** The pin's article on the object's own read and on both shapes of the region batch. */
  async function articlesOf(placeId: number): Promise<unknown[]> {
    const own = await getExperienceLocations({
      params: { id: SITE }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    const reads: Array<{ wikipedia_url?: string | null } | undefined> = [own.locations.find(l => l.id === placeId)];
    for (const query of [{}, { includeChildren: 'false' }]) {
      const { locationsByExperience } = await getRegionExperienceLocations({
        params: { regionId }, query: regionLocationsQuerySchema.parse(query),
      });
      reads.push(locationsByExperience[SITE]?.find(l => l.id === placeId));
    }
    return reads.map(l => l?.wikipedia_url);
  }

  it("reads a part's article off its row, and never the site's (ADR-0156)", async () => {
    // The site's own article is the whole's, and no part shows it.
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('wikipediaUrl', 'https://en.wikipedia.org/wiki/Thebes') WHERE id = $1`, [SITE]);
    await pool.query(`UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('wikipediaUrl', $2::text) WHERE id = $1`, [KARNAK, PLACE_ARTICLE]);
    expect(await articlesOf(KARNAK)).toEqual(Array(3).fill(PLACE_ARTICLE));
  });
});

describe('a part reads as a place (ADR-0100, #1425)', () => {
  it("opens the part's own card, under its site's kind, naming the site", async () => {
    const card = await getExperience({ params: { id: KARNAK }, caller: undefined });
    expect(card).toMatchObject({
      id: KARNAK, name: 'Temple of Karnak (parts fixture)', kind_id: 1, kinds: [],
      part_of: { id: SITE, name: 'Ancient Thebes with its Necropolis (parts fixture)' },
    });
    // The site's card opens at the part by the part's own id (`p/<part>`), and no point is named.
    expect(card.part_of).not.toHaveProperty('point_id');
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
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [karnakPoint]);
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
    // The part at its pin: no stored point of the site is a place.
    expect(marked.ticked).toEqual([
      { experienceId: KARNAK, name: 'Temple of Karnak (parts fixture)', longitude: 32.6573, latitude: 25.7188 },
    ]);
    expect((await pool.query(HELD, [userId])).rows).toEqual([{ experience_id: SITE }, { experience_id: KARNAK }]);
    // Marking them again gives no place a visit it did not have: no date to offer.
    expect((await markPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() })).ticked).toEqual([]);

    const unmarked = await unmarkPlacesVisited({ params: { experienceId: SITE }, query: {}, caller: traveller() });
    expect(unmarked.placesUnmarked).toBe(2);
    expect((await pool.query(HELD, [userId])).rows).toEqual([]);
  });

  it("tells a curator a point was visited when the visit is its own place's", async () => {
    const visited = `SELECT ${someoneVisitedPointSql('el')} AS visited FROM experience_locations el WHERE el.id = $1`;
    expect((await pool.query(visited, [karnakPoint])).rows).toEqual([{ visited: false }]);
    await pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);
    expect((await pool.query(visited, [karnakPoint])).rows).toEqual([{ visited: true }]);
    // A visit to the site is a visit to its own point, never to a part's.
    await pool.query('DELETE FROM user_visited_experiences WHERE user_id = $1', [userId]);
    await pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, SITE]);
    expect((await pool.query(visited, [luxorPoint])).rows).toEqual([{ visited: true }]);
    expect((await pool.query(visited, [karnakPoint])).rows).toEqual([{ visited: false }]);
  });

  it("watches a part's visit once its point leaves every map, as it watches a point's", async () => {
    await pool.query('INSERT INTO user_visited_experiences (user_id, experience_id) VALUES ($1, $2)', [userId, KARNAK]);
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [karnakPoint]);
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
  let luxorPartPoint = 0;

  beforeEach(async () => {
    // The Luxor Temple as the site's second component, a place of its own.
    await place(LUXOR, 'Luxor Temple (parts fixture)', 32.6390, 25.6995);
    luxorPartPoint = await point(LUXOR, 'Luxor Temple', '87-002', 32.6390, 25.6995, regionId);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($2, $1, 10, '87-002')`,
      [SITE, LUXOR],
    );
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
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [karnakPoint]);
    const [row] = await readsOfSite();
    expect(row?.focus?.bbox).toEqual([32.639, 25.6995, 32.639, 25.6995]);
    await pool.query('UPDATE experience_locations SET missing_since = NOW() WHERE id = $1', [luxorPartPoint]);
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
