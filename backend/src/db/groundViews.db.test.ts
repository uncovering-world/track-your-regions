import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';

/**
 * Which source's outline and line a place shows (ADR-0232 decision 2), against
 * PostgreSQL: `place_ground_views()` copies the view a curator chose, else the
 * view of the source first in display order, and keeps the view it shows under
 * a curator's claim.
 *
 * The fixture is shaped on Mount Carmel's caves on the development catalogue:
 * the World Heritage list's outline is the inscribed caves, Archaeology's the
 * park around them. Ids are the fixture's own; everything is deleted before
 * and after, the dependants cascade.
 */

const PLACE = 9860;
const WORLD_HERITAGE = 1;
const ARCHAEOLOGY = 5;
const BRIDGES = 8;
const CAVES = 'POLYGON((34.96 32.665, 34.9675 32.665, 34.9675 32.6714, 34.96 32.6714, 34.96 32.665))';
const PARK = 'POLYGON((34.94 32.65, 34.98 32.65, 34.98 32.685, 34.94 32.685, 34.94 32.65))';
const CROSSING = 'LINESTRING(34.95 32.66, 34.97 32.67)';

/** The place's record of `source`. */
async function recordOf(source: number, ref: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2 RETURNING id`,
    [PLACE, source, ref],
  )).rows[0].id;
}

/** The view `wkt` of `role` on the record `record`; its id. */
async function view(record: number, role: 'outline' | 'line', wkt: string): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     VALUES ($1, $2, $3, ST_Multi(ST_GeomFromText($4, 4326)), '{way/1}', 'local', now()) RETURNING id`,
    [record, PLACE, role, wkt],
  )).rows[0].id;
}

/** What the place shows: the views and whether the copies are theirs. */
async function shown(): Promise<{ outline: number | null; line: number | null; copied: boolean }> {
  return (await pool.query<{ outline: number | null; line: number | null; copied: boolean }>(
    `SELECT e.boundary_view_id AS outline, e.path_view_id AS line,
            coalesce(ST_Equals(e.boundary, o.geom), e.boundary IS NULL AND o.id IS NULL)
            AND coalesce(ST_Equals(e.path, l.geom), e.path IS NULL AND l.id IS NULL)
            AND (e.area_km2 IS NULL) = (o.id IS NULL) AS copied
       FROM experiences e
       LEFT JOIN record_geometries o ON o.id = e.boundary_view_id
       LEFT JOIN record_geometries l ON l.id = e.path_view_id
      WHERE e.id = $1`,
    [PLACE],
  )).rows[0];
}

async function choose(record: number, field: 'outline' | 'line'): Promise<void> {
  await pool.query(
    `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
     VALUES ($1, $2, $3, '{}')
     ON CONFLICT (experience_id, field) DO UPDATE SET chosen_membership_id = EXCLUDED.chosen_membership_id`,
    [PLACE, field, record],
  );
}

let site = 0;
let dig = 0;

beforeEach(async () => {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, 1, 'ground-views-fixture', 'Mount Carmel caves (fixture)', ST_SetSRID(ST_MakePoint(34.9638, 32.668), 4326))`,
    [PLACE],
  );
  site = await recordOf(WORLD_HERITAGE, '9860');
  dig = await recordOf(ARCHAEOLOGY, 'Q986000');
});

afterAll(async () => {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.end();
});

describe('the outline a place shows (ADR-0232 decision 2)', () => {
  it("shows the source first in display order, whichever was written first, and copies it", async () => {
    const park = await view(dig, 'outline', PARK);
    expect(await shown()).toEqual({ outline: park, line: null, copied: true });
    const caves = await view(site, 'outline', CAVES);
    expect(await shown()).toEqual({ outline: caves, line: null, copied: true });
  });

  it("shows a curator's choice, and the next source's once the chosen view goes missing", async () => {
    const caves = await view(site, 'outline', CAVES);
    const park = await view(dig, 'outline', PARK);
    await choose(dig, 'outline');
    expect((await shown()).outline).toBe(park);
    await pool.query('UPDATE record_geometries SET missing_since = now() WHERE id = $1', [park]);
    expect(await shown()).toEqual({ outline: caves, line: null, copied: true });
  });

  it("keeps the view it shows under a curator's claim, though the order would show another", async () => {
    const park = await view(dig, 'outline', PARK);
    await pool.query(`UPDATE experiences SET curated_fields = '{boundary}' WHERE id = $1`, [PLACE]);
    await view(site, 'outline', CAVES);
    expect(await shown()).toEqual({ outline: park, line: null, copied: true });
  });

  it('shows the other source once an admin reorders the sources', async () => {
    const caves = await view(site, 'outline', CAVES);
    const park = await view(dig, 'outline', PARK);
    expect((await shown()).outline).toBe(caves);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE experience_sources s SET display_priority = o.display_priority
           FROM experience_sources o WHERE (s.id, o.id) IN (($1, $2), ($2, $1))`,
        [WORLD_HERITAGE, ARCHAEOLOGY],
      );
      const after = await client.query<{ outline: number; copied: boolean }>(
        `SELECT e.boundary_view_id AS outline, ST_Equals(e.boundary, g.geom) AS copied
           FROM experiences e JOIN record_geometries g ON g.id = e.boundary_view_id WHERE e.id = $1`,
        [PLACE],
      );
      expect(after.rows).toEqual([{ outline: park, copied: true }]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it("keeps a claimed outline when a reorder waited on the claim's commit", async () => {
    const caves = await view(site, 'outline', CAVES);
    await view(dig, 'outline', PARK);
    const curator = await pool.connect();
    const admin = await pool.connect();
    try {
      await curator.query('BEGIN');
      await curator.query(`UPDATE experiences SET curated_fields = '{boundary}' WHERE id = $1`, [PLACE]);
      await admin.query('BEGIN');
      const adminPid = (await admin.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const reorder = admin.query(
        `UPDATE experience_sources s SET display_priority = o.display_priority
           FROM experience_sources o WHERE (s.id, o.id) IN (($1, $2), ($2, $1))`,
        [WORLD_HERITAGE, ARCHAEOLOGY],
      );
      // The reorder reaches the place and waits on the claim's lock before the claim commits.
      for (let waited = 0; ; waited += 1) {
        const { rows } = await pool.query<{ waiting: boolean }>(
          `SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = $1`, [adminPid]);
        if (rows[0]?.waiting) break;
        if (waited > 200) throw new Error('the reorder never waited on the claim');
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      await curator.query('COMMIT');
      await reorder;
      const after = await admin.query<{ outline: number }>(
        'SELECT boundary_view_id AS outline FROM experiences WHERE id = $1', [PLACE]);
      expect(after.rows).toEqual([{ outline: caves }]);
    } finally {
      await admin.query('ROLLBACK');
      await curator.query('ROLLBACK');
      admin.release();
      curator.release();
    }
  });

  it('shows nothing once the last view goes, and copies nothing', async () => {
    const caves = await view(site, 'outline', CAVES);
    await pool.query('DELETE FROM record_geometries WHERE id = $1', [caves]);
    expect(await shown()).toEqual({ outline: null, line: null, copied: true });
  });
});

describe('the line a place shows', () => {
  it("copies its source's line beside the outline, each from its own record", async () => {
    const bridge = await recordOf(BRIDGES, 'Q986001');
    const caves = await view(site, 'outline', CAVES);
    const line = await view(bridge, 'line', CROSSING);
    expect(await shown()).toEqual({ outline: caves, line, copied: true });
  });
});

describe('a view names the objects it was read from', () => {
  it('is refused when one of them is no OpenStreetMap object, or none at all', async () => {
    for (const refs of ['{way/1,NULL}', '{W1}', '{}']) {
      await expect(pool.query(
        `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
         VALUES ($1, $2, 'outline', ST_Multi(ST_GeomFromText($3, 4326)), $4::text[], 'local', now())`,
        [site, PLACE, CAVES, refs],
      )).rejects.toThrow(/check constraint/);
    }
  });
});
