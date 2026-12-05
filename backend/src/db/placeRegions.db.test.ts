import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import {
  rejectExperience, removeExperienceFromRegion, unassignExperienceFromRegion, unrejectExperience,
} from '../controllers/experience/curationRegionController.js';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { assignExperiencesToRegions, assignRegionsForExperiences } from '../services/sync/regionAssignmentService.js';
import { getExperienceRegionCounts, getExperiencesByRegion } from '../controllers/experience/experienceQueryController.js';
import { getRegionExperienceLocations } from '../controllers/experience/experienceLocationController.js';
import { unplacedAssertions } from '../controllers/admin/dataAssertions/unplacedAssertions.js';
import {
  experienceRegionCountsQuerySchema, experiencesByRegionQuerySchema, regionLocationsQuerySchema,
} from '../types/index.js';

/**
 * A place's regions are one row per region, its parts' included, and each
 * row says whether a reader finds the place there (ADR-0197), against
 * PostgreSQL: the rows `refresh_place_regions()` writes after placement has
 * placed each place by its ground (its coordinate, outline or line, ADR-0232
 * decision 5), and the ones the triggers on a whole's leaves and a part
 * relation rewrite. A point row still says whether a reader is shown a part
 * (`whole_leaves.offered`); it never says where a place is.
 *
 * The fixture is a world view of its own: a root (9641) over two one-degree
 * leaves side by side, A (9642) and B (9643). A museum (9645) stands in A. A
 * serial site (9646) is made of two parts with no kind of their own, one in A
 * (9647) and one in B (9648) whose point is still unread, as a gated run left
 * a seventh temple of Malta's Megalithic Temples in Ċentrali. A frontier
 * (9649) is there to hold the site as a part of its own. The places a
 * scenario of their geometry adds (9650–9653) are named there (ADR-0207).
 * Everything is deleted before and after; the dependants cascade.
 */

const WORLD_VIEW = 9640;
const ROOT = 9641;
const LEAF_A = 9642;
const LEAF_B = 9643;
const MUSEUM = 9645;
const SITE = 9646;
const PART_A = 9647;
const PART_B = 9648;
const FRONTIER = 9649;
const ISLAND = 9650;
const BRIDGE = 9651;
const OUTLINED = 9652;
const ALTAR = 9653;
const TWICE = 9654;
const WORK = 9655;
const CAST_A = 9656;
const CAST_B = 9657;
const PLACES = [MUSEUM, SITE, PART_A, PART_B, FRONTIER, ISLAND, BRIDGE, OUTLINED, ALTAR, TWICE, WORK, CAST_A, CAST_B];
const CURATOR = '00000000-0000-4000-8000-000000009640';

const points: Record<number, number> = {};

const REFUSING_TRIGGER = 'fixture_9640_refuse_museum_row';

async function clear(): Promise<void> {
  await pool.query(`DROP TRIGGER IF EXISTS ${REFUSING_TRIGGER} ON experience_regions`);
  await pool.query(`DROP TRIGGER IF EXISTS ${REFUSING_TRIGGER} ON experience_curation_log`);
  await pool.query(`DROP FUNCTION IF EXISTS ${REFUSING_TRIGGER}()`);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

async function place(id: number, name: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326)
       FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`, name, lon, lat],
  );
}

/** A membership a reader is shown, so the place is in a region's list where its rows say so. */
async function offeredMembership(id: number): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`],
  );
}

async function point(placeId: number, lon: number, lat: number, state: 'auto' | 'pending'): Promise<void> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, ordinal, location, curation_state)
     VALUES ($1, 'fixture point', 1, ST_SetSRID(ST_MakePoint($2, $3), 4326), $4) RETURNING id`,
    [placeId, lon, lat, state],
  );
  points[placeId] = row.rows[0].id;
}

/** A place's rows in the fixture's world view: region and listing, in region order. */
async function rows(placeId: number): Promise<Array<[number, string, string]>> {
  const result = await pool.query<{ region_id: number; listing: string; assignment_type: string }>(
    `SELECT er.region_id, er.listing, er.assignment_type FROM experience_regions er
       JOIN regions r ON r.id = er.region_id AND r.world_view_id = $2
      WHERE er.experience_id = $1 ORDER BY er.region_id`,
    [placeId, WORLD_VIEW],
  );
  return result.rows.map(row => [row.region_id, row.listing, row.assignment_type]);
}

const offered = (...regions: number[]) => regions.map(region => [region, 'offered', 'auto']);

/** The ids a region's own list offers a reader. */
async function listed(regionId: number): Promise<number[]> {
  const response = await getExperiencesByRegion({
    params: { regionId },
    query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }),
    caller: undefined,
  });
  return response.experiences.map(row => row.id).filter(id => PLACES.includes(id)).sort();
}

const setPoint = (placeId: number, assignment: string) =>
  pool.query(`UPDATE experience_locations SET ${assignment} WHERE id = $1`, [points[placeId]]);

/** A place's coordinate moved, as a run or a curator moves it; its point row stays where it was. */
const moveTo = (placeId: number, lon: number, lat: number) =>
  pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326) WHERE id = $1', [placeId, lon, lat]);

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Place regions fixture', false)`, [WORLD_VIEW],
  );
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
       ($1, $4, 'Root', NULL, false, NULL),
       ($2, $4, 'Leaf A', $1, true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326))),
       ($3, $4, 'Leaf B', $1, true, ST_Multi(ST_MakeEnvelope(10.5, 49.5, 11.5, 50.5, 4326)))`,
    [ROOT, LEAF_A, LEAF_B, WORLD_VIEW],
  );
  await place(MUSEUM, 'A museum (place regions fixture)', 10.1, 50.0);
  await offeredMembership(MUSEUM);
  await point(MUSEUM, 10.1, 50.0, 'auto');

  await place(SITE, 'A serial site (place regions fixture)', 10.2, 50.1);
  await offeredMembership(SITE);
  await place(PART_A, 'A temple in A (place regions fixture)', 10.2, 50.1);
  await point(PART_A, 10.2, 50.1, 'auto');
  await place(PART_B, 'A temple in B (place regions fixture)', 11.0, 50.0);
  await point(PART_B, 11.0, 50.0, 'pending');
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator'), ($1, $3, 'curator')`,
    [SITE, PART_A, PART_B],
  );

  await assignRegionsForExperiences([MUSEUM, SITE], WORLD_VIEW);

  // The step's own check, so a scenario that starts wrong says so here.
  expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_A));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a place's regions (ADR-0197)", () => {
  it('puts a place in the leaf that holds its coordinate and in every region above it', async () => {
    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_A));
    expect(await listed(LEAF_A)).toContain(MUSEUM);
  });

  it('gives a part with no kind its own rows, and offers it in no list or map: its site is the one shown', async () => {
    expect(await rows(PART_A)).toEqual(offered(ROOT, LEAF_A));

    expect(await listed(LEAF_A)).toEqual([MUSEUM, SITE]);
    const { locationsByExperience } = await getRegionExperienceLocations({
      params: { regionId: LEAF_A }, query: regionLocationsQuerySchema.parse({ includeChildren: 'false' }),
    });
    // A pin is its place's: the site shows the part's.
    expect(locationsByExperience[SITE]?.map(l => l.id)).toEqual([PART_A]);
    expect(locationsByExperience[PART_A]).toBeUndefined();
  });

  it('lists a site where its read part is, and holds the region of its unread part for curators only', async () => {
    // Ċentrali: the site is placed there by the unread temple, and no reader's list holds it yet.
    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
    expect(await rows(PART_B)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);
    expect(await listed(LEAF_B)).toEqual([]);
  });

  it("turns the site's row offered when a curator publishes the part, through the point's trigger alone", async () => {
    await setPoint(PART_B, "curation_state = 'verified'");

    expect(await rows(SITE)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
    expect(await rows(PART_B)).toEqual(offered(ROOT, LEAF_B));
    expect(await listed(LEAF_B)).toEqual([SITE]);
  });

  it('holds a site none of whose parts a reader may see as fallback, listed for nobody, where its parts stand', async () => {
    // The read temple's point goes, so no reader is shown it; its coordinate
    // still says where it stands, for curators.
    await pool.query('DELETE FROM experience_locations WHERE id = $1', [points[PART_A]]);

    expect(await rows(PART_A)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_A, 'fallback', 'auto']]);
    expect(await rows(SITE)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_A, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);
    expect(await listed(LEAF_A)).toEqual([MUSEUM]);
    expect(await listed(LEAF_B)).toEqual([]);
  });

  it("lists a part for curators only once its point is turned down, withdrawn or gone, and keeps it where its coordinate is", async () => {
    // A point row says whether a reader is shown the part; where the part is
    // is its own coordinate's, which none of these moves (ADR-0232 decision 5).
    await setPoint(PART_B, 'refused_at = NOW()');
    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
    expect(await rows(PART_B)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);

    await setPoint(PART_A, 'missing_since = NOW()');
    // No part is shown, so the site falls back to where its parts stand.
    expect(await rows(SITE)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_A, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);
    expect(await listed(LEAF_A)).toEqual([MUSEUM]);

    await setPoint(PART_A, "missing_since = NULL, existence = 'lost'");
    expect(await rows(PART_A)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_A, 'fallback', 'auto']]);
  });

  it("places a whole by its own and its leaves' points, as its region list and map show it (ADR-0211)", async () => {
    // A frontier whose one part is the site: the site has no point of its
    // own, and its temples are the frontier's leaves. The frontier is placed
    // where they are, as the site is, the unread temple's region for curators.
    await place(FRONTIER, 'A frontier (place regions fixture)', 10.2, 50.1);
    // Shown by its parts, it holds no pin of its own (ADR-0218).
    await pool.query(`UPDATE experiences SET shape = 'none', location = NULL WHERE id = $1`, [FRONTIER]);
    await offeredMembership(FRONTIER);
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [FRONTIER, SITE]);

    const shownIn = async (regionId: number) => {
      const list = await getExperiencesByRegion({
        params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
      });
      const { locationsByExperience } = await getRegionExperienceLocations({
        params: { regionId }, query: regionLocationsQuerySchema.parse({ includeChildren: 'false' }),
      });
      return {
        count: list.experiences.find(row => row.id === FRONTIER)?.location_count ?? null,
        points: (locationsByExperience[FRONTIER] ?? []).map(l => l.id),
      };
    };
    expect(await rows(FRONTIER)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
    expect(await shownIn(LEAF_A)).toEqual({ count: 1, points: [PART_A] });

    // A point of the site's own is the site's to show, not the frontier's,
    // whose count counts the temples alone.
    await point(SITE, 10.3, 50.2, 'auto');
    await assignRegionsForExperiences([SITE], WORLD_VIEW);
    expect(await shownIn(LEAF_A)).toEqual({ count: 1, points: [PART_A] });

    await pool.query('DELETE FROM experience_parts WHERE whole_id = $1', [FRONTIER]);
    expect(await rows(FRONTIER)).toEqual([]);
  });

  it('refreshes the whole a part relation committed while a placement of its part waited for the key', async () => {
    await place(FRONTIER, 'A frontier (place regions fixture)', 10.1, 50.0);
    // The museum's coordinate has moved into B and is not placed there yet: a
    // moved coordinate refreshes nothing until placement places it.
    await moveTo(MUSEUM, 11.0, 50.0);
    const relating = await pool.connect();
    const placing = await pool.connect();
    try {
      // The museum becomes a part of the frontier, and the frontier takes its
      // rows from the museum's point as placement left it: in A.
      await relating.query('BEGIN');
      await relating.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`,
        [FRONTIER, MUSEUM]);
      expect(await rows(FRONTIER)).toEqual([]);

      // Meanwhile the museum is placed in B. Its placement reaches the museum
      // alone, since the relation is not committed, and waits for the key.
      await placing.query('BEGIN');
      let placed = false;
      const placement = placing.query('SELECT refresh_place_shape_regions(ARRAY[$1::int], $2)', [MUSEUM, WORLD_VIEW])
        .then(() => placing.query('SELECT refresh_place_regions(ARRAY[$1::int])', [MUSEUM]))
        .then(() => { placed = true; });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(placed).toBe(false);

      // Once the relation commits, the refresh reads its reach again and
      // rewrites the frontier from the museum's new placement too.
      await relating.query('COMMIT');
      await placement;
      await placing.query('COMMIT');
    } finally {
      await relating.query('ROLLBACK').catch(() => {});
      await placing.query('ROLLBACK').catch(() => {});
      relating.release();
      placing.release();
    }

    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_B));
    expect(await rows(FRONTIER)).toEqual(offered(ROOT, LEAF_B));
  });

  it('follows a place whose coordinate moves, and the whole it is a part of, once placement places it', async () => {
    // The read temple is found to stand in B, as a run or a curator would move
    // it: its point stays where it was, so on a placement that read points the
    // site and the temple would stay in A.
    await moveTo(PART_A, 10.9, 50.1);
    await moveTo(MUSEUM, 11.1, 50.1);
    await assignRegionsForExperiences([PART_A, MUSEUM], WORLD_VIEW);

    expect(await rows(PART_A)).toEqual(offered(ROOT, LEAF_B));
    expect(await rows(SITE)).toEqual(offered(ROOT, LEAF_B));
    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_B));
    expect(await listed(LEAF_A)).toEqual([]);
    expect(await listed(LEAF_B)).toEqual([MUSEUM, SITE]);
  });

  it("never rewrites a curator's manual row, and a refresh with nothing to change writes nothing", async () => {
    await pool.query(
      `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`,
      [MUSEUM, LEAF_B],
    );
    const refreshed = await pool.query<{ written: number }>(
      'SELECT refresh_place_regions($1::int[]) AS written', [[MUSEUM, SITE]],
    );

    expect(refreshed.rows[0].written).toBe(0);
    expect(await rows(MUSEUM)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'offered', 'manual']]);
  });

  // A delete of places cascades to their points, their parts and their rows.
  // The triggers those cascades queue fire only once every cascade of the
  // statement has run (a foreign key's action defers the AFTER triggers it
  // causes to the end of the outer statement), so a refresh never reaches a
  // deleted place's points through a relation not yet taken away, and never
  // writes a row for a place the statement deleted.
  it('deletes a whole with its own point and its parts in one statement, and writes no row for any of them', async () => {
    await point(SITE, 10.3, 50.2, 'auto');
    await assignRegionsForExperiences([SITE], WORLD_VIEW);
    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);

    await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SITE, PART_A, PART_B]]);

    for (const gone of [SITE, PART_A, PART_B]) expect(await rows(gone)).toEqual([]);
    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_A));
  });

  it("drops a deleted part's regions from its whole, and keeps a deleted whole's parts in theirs", async () => {
    await pool.query('DELETE FROM experiences WHERE id = $1', [PART_B]);
    expect(await rows(SITE)).toEqual(offered(ROOT, LEAF_A));

    await point(SITE, 10.3, 50.2, 'auto');
    await assignRegionsForExperiences([SITE], WORLD_VIEW);
    await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
    expect(await rows(SITE)).toEqual([]);
    // The part stays where its coordinate is, for a curator: it holds no kind of
    // its own, so with its whole gone no reader is shown it anywhere.
    expect(await rows(PART_A)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_A, 'fallback', 'auto']]);
  });

  it("places a place a merge folded into another nowhere, and its whole without it", async () => {
    // What a merge does to the place (ADR-0086): folded into the survivor.
    await pool.query('UPDATE experiences SET merged_into_id = $1 WHERE id = $2', [MUSEUM, PART_A]);
    await assignRegionsForExperiences([PART_A], WORLD_VIEW);

    expect(await rows(PART_A)).toEqual([]);
    expect(await rows(SITE)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);

    // And its undo.
    await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = $1', [PART_A]);
    await assignRegionsForExperiences([PART_A], WORLD_VIEW);
    expect(await rows(PART_A)).toEqual(offered(ROOT, LEAF_A));
    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
  });

  it('serializes two placements of two parts of a whole that holds no rows yet', async () => {
    // The site holds no rows: its parts are not placed yet.
    await pool.query('DELETE FROM experience_shape_regions WHERE experience_id = ANY($1::int[])', [[PART_A, PART_B]]);
    await pool.query('SELECT refresh_place_regions($1::int[])', [[SITE, PART_A, PART_B]]);
    expect(await rows(SITE)).toEqual([]);

    const placeIn = (client: PoolClient, placeId: number) => client.query(
      'SELECT refresh_place_shape_regions(ARRAY[$1::int], $2)', [placeId, WORLD_VIEW],
    );
    const first = await pool.connect();
    const second = await pool.connect();
    try {
      // The read temple, placed and refreshed in one transaction left open.
      await first.query('BEGIN');
      await placeIn(first, PART_A);
      await first.query('SELECT refresh_place_regions(ARRAY[$1::int])', [PART_A]);

      // The unread temple, in another: its placement takes the site's key,
      // so its refresh of the site waits for the first, or it would compute
      // the site without the read temple and write the root back as fallback.
      await second.query('BEGIN');
      let secondDone = false;
      const secondRefresh = placeIn(second, PART_B)
        .then(() => second.query('SELECT refresh_place_regions(ARRAY[$1::int])', [PART_B]))
        .then(() => { secondDone = true; });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(secondDone).toBe(false);

      await first.query('COMMIT');
      await secondRefresh;
      await second.query('COMMIT');
    } finally {
      await first.query('ROLLBACK').catch(() => {});
      await second.query('ROLLBACK').catch(() => {});
      first.release();
      second.release();
    }

    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
  });

  it('refreshes both wholes when a part moves from one to the other', async () => {
    await place(FRONTIER, 'A frontier (place regions fixture)', 10.2, 50.1);
    await pool.query('UPDATE experience_parts SET whole_id = $1 WHERE whole_id = $2 AND part_id = $3',
      [FRONTIER, SITE, PART_A]);

    expect(await rows(FRONTIER)).toEqual(offered(ROOT, LEAF_A));
    expect(await rows(SITE)).toEqual([[ROOT, 'fallback', 'auto'], [LEAF_B, 'fallback', 'auto']]);
  });

  it("gives a place back the row its coordinate gives when a curator withdraws their own row there", async () => {
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
    );
    await pool.query(
      `UPDATE experience_regions SET assignment_type = 'manual' WHERE experience_id = $1 AND region_id = $2`,
      [MUSEUM, LEAF_A],
    );
    await unassignExperienceFromRegion({
      params: { id: MUSEUM, regionId: LEAF_A }, query: {}, caller: { id: curator.rows[0].id, role: 'admin' } as Express.User,
    });

    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_A));
  });

  it('keeps the curator\'s row, and logs nothing, when the refresh after the withdrawal fails', async () => {
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
    );
    await pool.query(
      `UPDATE experience_regions SET assignment_type = 'manual' WHERE experience_id = $1 AND region_id = $2`,
      [MUSEUM, LEAF_A],
    );
    // Refuses the automatic row the refresh writes back, after the delete has run.
    await pool.query(
      `CREATE FUNCTION ${REFUSING_TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'fixture refuses the museum''s row'; END $$`,
    );
    await pool.query(
      `CREATE TRIGGER ${REFUSING_TRIGGER} BEFORE INSERT ON experience_regions
       FOR EACH ROW WHEN (NEW.experience_id = ${MUSEUM} AND NEW.assignment_type = 'auto')
       EXECUTE FUNCTION ${REFUSING_TRIGGER}()`,
    );
    try {
      await expect(unassignExperienceFromRegion({
        params: { id: MUSEUM, regionId: LEAF_A }, query: {}, caller: { id: curator.rows[0].id, role: 'admin' } as Express.User,
      })).rejects.toThrow(/fixture refuses/);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS ${REFUSING_TRIGGER} ON experience_regions`);
      await pool.query(`DROP FUNCTION IF EXISTS ${REFUSING_TRIGGER}()`);
    }

    expect(await rows(MUSEUM)).toEqual([[ROOT, 'offered', 'auto'], [LEAF_A, 'offered', 'manual']]);
    const logged = await pool.query(
      `SELECT 1 FROM experience_curation_log WHERE experience_id = $1 AND action = 'removed_from_region'`, [MUSEUM],
    );
    expect(logged.rowCount).toBe(0);
  });

  /** Runs `act` while the curation log refuses `action` about the museum, as a failed insert would. */
  async function withLogRefusing(action: string, act: () => Promise<unknown>): Promise<void> {
    await pool.query(
      `CREATE FUNCTION ${REFUSING_TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION 'fixture refuses the log row'; END $$`,
    );
    await pool.query(
      `CREATE TRIGGER ${REFUSING_TRIGGER} BEFORE INSERT ON experience_curation_log
       FOR EACH ROW WHEN (NEW.experience_id = ${MUSEUM} AND NEW.action = '${action}')
       EXECUTE FUNCTION ${REFUSING_TRIGGER}()`,
    );
    try {
      await expect(act()).rejects.toThrow(/fixture refuses the log row/);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS ${REFUSING_TRIGGER} ON experience_curation_log`);
      await pool.query(`DROP FUNCTION IF EXISTS ${REFUSING_TRIGGER}()`);
    }
  }

  it('keeps the place in the region when the log of its removal fails (#2465)', async () => {
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
    );
    const before = await rows(MUSEUM);

    await withLogRefusing('removed_from_region', () => removeExperienceFromRegion({
      params: { id: MUSEUM, regionId: LEAF_A }, query: { reasonCode: 'wrong-place' },
      caller: { id: curator.rows[0].id, role: 'admin' } as Express.User,
    }));

    expect(await rows(MUSEUM)).toEqual(before);
    expect(before.map(([region]) => region)).toContain(LEAF_A);
  });

  it('refuses no place from a region, and keeps a refusal, when the log of either fails (#2465)', async () => {
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
    );
    const caller = { id: curator.rows[0].id, role: 'admin' } as Express.User;
    const refusals = async () => (await pool.query(
      'SELECT region_id FROM experience_rejections WHERE experience_id = $1', [MUSEUM],
    )).rows.map(row => row.region_id);

    const body = { regionId: LEAF_A, reasonCode: 'wrong-place' } as const;
    await withLogRefusing('rejected', () => rejectExperience({ params: { id: MUSEUM }, body, caller }));
    expect(await refusals()).toEqual([]);

    await rejectExperience({ params: { id: MUSEUM }, body, caller });
    await withLogRefusing('unrejected', () => unrejectExperience({ params: { id: MUSEUM }, body: { regionId: LEAF_A }, caller }));
    expect(await refusals()).toEqual([LEAF_A]);
    await pool.query('DELETE FROM experience_rejections WHERE experience_id = $1', [MUSEUM]);
  });

  it("waits for a refresh holding the place's key before withdrawing a curator's row, so the two never deadlock", async () => {
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
    );
    await pool.query(
      `UPDATE experience_regions SET assignment_type = 'manual' WHERE experience_id = $1 AND region_id = $2`,
      [MUSEUM, LEAF_A],
    );
    const refreshing = await pool.connect();
    try {
      // A placement or a publish of the museum's coordinate, holding its key.
      await refreshing.query('BEGIN');
      await refreshing.query('SELECT lock_place_regions(ARRAY[$1::int])', [MUSEUM]);

      let withdrawn = false;
      const withdrawal = unassignExperienceFromRegion({
        params: { id: MUSEUM, regionId: LEAF_A }, query: {}, caller: { id: curator.rows[0].id, role: 'admin' } as Express.User,
      }).then(() => { withdrawn = true; });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(withdrawn).toBe(false);

      // The refresh writes the museum's row in A. Had the withdrawal deleted
      // that row before waiting for the key, this write would wait for the
      // withdrawal while it waits for the key: a cycle Postgres breaks by
      // aborting one of the two.
      await refreshing.query('SELECT refresh_place_regions(ARRAY[$1::int])', [MUSEUM]);
      await refreshing.query('COMMIT');
      await withdrawal;
    } finally {
      await refreshing.query('ROLLBACK').catch(() => {});
      refreshing.release();
    }

    expect(await rows(MUSEUM)).toEqual(offered(ROOT, LEAF_A));
    const logged = await pool.query(
      `SELECT 1 FROM experience_curation_log WHERE experience_id = $1 AND action = 'removed_from_region'`, [MUSEUM],
    );
    expect(logged.rowCount).toBe(1);
  });

  it("places a world view whole to the same rows as each place's own placement", async () => {
    const before = await Promise.all(PLACES.map(rows));
    const progress = await assignExperiencesToRegions(WORLD_VIEW);

    expect(progress.status).toBe('complete');
    expect(await Promise.all(PLACES.map(rows))).toEqual(before);
  });

  it('is nothing the out-of-step check reports, until a row is changed by hand', async () => {
    const check = unplacedAssertions.find(a => a.id === 'place-regions-out-of-step');
    expect(check).toBeDefined();
    const fixtureRows = async () => (await pool.query(check!.sql)).rows
      .filter(row => PLACES.includes(Number(row.experience_id)));

    expect(await fixtureRows()).toEqual([]);

    await pool.query(
      `UPDATE experience_regions SET listing = 'scope' WHERE experience_id = $1 AND region_id = $2`, [MUSEUM, LEAF_A],
    );
    expect(await fixtureRows()).toEqual([expect.objectContaining({
      experience_id: MUSEUM, region_name: 'Leaf A', expected_listing: 'offered', held_listing: 'scope',
    })]);
  });
});

describe("a place's regions from its own geometry (ADR-0207)", () => {
  /** A place a reader is shown, with one point. */
  async function shownPlace(id: number, name: string, lon: number, lat: number): Promise<void> {
    await place(id, name, lon, lat);
    await offeredMembership(id);
    await point(id, lon, lat, 'auto');
  }

  /** The outline of the place's record, as a run writes it (ADR-0232 decision 2); the place's copy follows. */
  const outline = (id: number, west: number, south: number, east: number, north: number) => pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope($2, $3, $4, $5, 4326)), '{way/1}', 'local', NOW()
       FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [id, west, south, east, north],
  );

  it('puts a point no region holds in its nearest leaf, as the Island of Gorée is in Dakar', async () => {
    // 3.6 km off A's western edge; B is 75 km away.
    await shownPlace(ISLAND, 'An island off A (place regions fixture)', 9.45, 50.0);
    await assignRegionsForExperiences([ISLAND], WORLD_VIEW);

    expect(await rows(ISLAND)).toEqual(offered(ROOT, LEAF_A));
    expect(await listed(LEAF_A)).toContain(ISLAND);
  });

  it('leaves a point nearly as near two leaves in neither, as the Øresund Bridge waits for its line', async () => {
    // 2.2 km north of the corner A and B share.
    await shownPlace(BRIDGE, 'A bridge between A and B (place regions fixture)', 10.5, 50.52);
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);

    expect(await rows(BRIDGE)).toEqual([]);
  });

  it('puts a place in every leaf holding a share of its outline, as the Theban Necropolis is in Luxor and Qina', async () => {
    await shownPlace(OUTLINED, 'A necropolis across A and B (place regions fixture)', 10.4, 50.0);
    await outline(OUTLINED, 10.3, 49.9, 10.7, 50.1);
    await assignRegionsForExperiences([OUTLINED], WORLD_VIEW);

    expect(await rows(OUTLINED)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
  });

  it("places nothing by an outline away from the place's point, as the Pergamon Altar's in Izmir", async () => {
    await shownPlace(ALTAR, 'An altar in A (place regions fixture)', 9.8, 50.0);
    await outline(ALTAR, 10.8, 49.9, 10.9, 50.1);
    await assignRegionsForExperiences([ALTAR], WORLD_VIEW);

    expect(await rows(ALTAR)).toEqual(offered(ROOT, LEAF_A));
  });

  it("offers a site none of whose parts a reader may see in the leaf of its record's point, as Wudang", async () => {
    await pool.query(
      `UPDATE ${MEMBERSHIPS} SET reported_location = ST_SetSRID(ST_MakePoint(10.0, 50.0), 4326) WHERE experience_id = $1`,
      [SITE],
    );
    await pool.query('DELETE FROM experience_locations WHERE id = $1', [points[PART_A]]);
    await assignRegionsForExperiences([SITE], WORLD_VIEW);

    // The unread temple's region stays the curators'.
    expect(await rows(SITE)).toEqual([...offered(ROOT, LEAF_A), [LEAF_B, 'scope', 'auto']]);
    expect(await listed(LEAF_A)).toContain(SITE);

    // Once a part is read, it places the site, and the record's point no
    // longer does; the temple no reader is shown is the curators'.
    await setPoint(PART_B, "curation_state = 'verified'");
    expect(await rows(SITE)).toEqual([[ROOT, 'offered', 'auto'], [LEAF_A, 'scope', 'auto'], [LEAF_B, 'offered', 'auto']]);
  });

  it('puts a line in every leaf holding a share of it, as the Øresund Bridge is in Hovedstaden and Skåne', async () => {
    // The coordinate stands in no leaf, nearly as near both; its line crosses into each.
    await shownPlace(BRIDGE, 'A bridge between A and B (place regions fixture)', 10.5, 50.52);
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, r.experience_id, 'line',
              ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint(10.2, 50.45), ST_MakePoint(10.8, 50.45)), 4326)),
              '{way/2}', 'local', NOW()
         FROM ${MEMBERSHIPS} r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
      [BRIDGE],
    );
    await assignRegionsForExperiences([BRIDGE], WORLD_VIEW);

    expect(await rows(BRIDGE)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
  });

  it('places a place whose own outline stands for its coordinate by that outline, as Museum Island and Naqsh-e Jahan', async () => {
    await shownPlace(OUTLINED, 'A square in B (place regions fixture)', 10.95, 50.0);
    await outline(OUTLINED, 10.9, 49.95, 11.0, 50.05);
    const ground = await pool.query<{ shape: string; located: boolean; pinned: boolean }>(
      'SELECT shape, location IS NOT NULL AS located, pin IS NOT NULL AS pinned FROM experiences WHERE id = $1', [OUTLINED],
    );
    // An outline of a hectare or more is the place's own: it holds no coordinate, and its pin is on the outline.
    expect(ground.rows[0]).toEqual({ shape: 'area', located: false, pinned: true });
    await assignRegionsForExperiences([OUTLINED], WORLD_VIEW);

    expect(await rows(OUTLINED)).toEqual(offered(ROOT, LEAF_B));
  });

  it("places a place by its own coordinate alone, never by a second source's point, as Virunga", async () => {
    // Two sources' points 70 km apart; the place holds the one in A (#1246),
    // and the other is its record's view, which places nothing.
    await shownPlace(TWICE, 'A park two sources place apart (place regions fixture)', 10.0, 50.0);
    await pool.query(
      `INSERT INTO experience_locations (experience_id, name, ordinal, location, curation_state)
       VALUES ($1, 'the other source''s point', 2, ST_SetSRID(ST_MakePoint(11.0, 50.0), 4326), 'auto')`, [TWICE],
    );
    await assignRegionsForExperiences([TWICE], WORLD_VIEW);

    expect(await rows(TWICE)).toEqual(offered(ROOT, LEAF_A));
  });

  it('puts each cast of a work in its own leaf, and the work in every leaf a cast stands in, as Maman', async () => {
    await place(WORK, 'A work cast twice (place regions fixture)', 10.1, 50.1);
    await offeredMembership(WORK);
    await shownPlace(CAST_A, 'The cast in A (place regions fixture)', 10.1, 50.1);
    await shownPlace(CAST_B, 'The cast in B (place regions fixture)', 11.1, 50.1);
    await pool.query(
      `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator'), ($1, $3, 'curator')`,
      [WORK, CAST_A, CAST_B],
    );
    await assignRegionsForExperiences([WORK], WORLD_VIEW);

    expect(await rows(CAST_A)).toEqual(offered(ROOT, LEAF_A));
    expect(await rows(CAST_B)).toEqual(offered(ROOT, LEAF_B));
    expect(await rows(WORK)).toEqual(offered(ROOT, LEAF_A, LEAF_B));
  });

  it("lists a whole in a region's list and counts it in the region's count from the same rows, as Haghpat and Sanahin", async () => {
    // Map mode's list and Discover's tree count read one table (ADR-0232
    // decision 5): a published part puts its site in both, or in neither.
    await setPoint(PART_B, "curation_state = 'verified'");
    const counted = async (regionId: number) => {
      const counts = await getExperienceRegionCounts({
        query: experienceRegionCountsQuerySchema.parse({ worldViewId: String(WORLD_VIEW), parentRegionId: String(ROOT) }),
      });
      const region = counts.find(row => row.region_id === regionId);
      return Object.values(region?.kind_counts ?? {}).reduce((sum, n) => sum + n, 0);
    };

    expect(await listed(LEAF_B)).toEqual([SITE]);
    expect(await counted(LEAF_B)).toBe(1);
    expect(await listed(LEAF_A)).toEqual([MUSEUM, SITE]);
    expect(await counted(LEAF_A)).toBe(2);
  });
});

