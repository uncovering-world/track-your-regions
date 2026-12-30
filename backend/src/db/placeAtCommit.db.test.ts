/**
 * A write places what it moved, once, at its commit (#3351, ADR-0283 decision
 * 2.3; `db/init/19-derived-at-commit.sql`). No writer calls placement, so an
 * outline or a coordinate and the regions it gives are committed together or
 * not at all: a part of a serial site whose outline went, and whose placement
 * failed, was left in the regions of that outline (#2807).
 *
 * Ids in a range of their own, as every spec of this lane, two world views
 * deep, since a place is placed in every view with geometry.
 */

import type { PoolClient } from 'pg';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { VIEW_TREE_LOCK } from './locks.js';
import { writeRecordViews } from './recordGeometryWriter.js';

const VIEWS = [98701, 98702];
const WEST = [98711, 98713];
const EAST = [98712, 98714];
const PLACE = 98721;
const OTHER = 98722;

const point = (lon: number) => `ST_SetSRID(ST_MakePoint(${lon}, 50.0), 4326)`;
const box = (west: number, east: number) => `ST_Multi(ST_MakeEnvelope(${west}, 49.8, ${east}, 50.2, 4326))`;

const regionsOf = async (id: number): Promise<number[]> => (await pool.query<{ region_id: number }>(
  `SELECT er.region_id FROM experience_regions er JOIN regions r ON r.id = er.region_id AND r.world_view_id = ANY($2)
    WHERE er.experience_id = $1 ORDER BY 1`, [id, VIEWS],
)).rows.map(row => row.region_id);

const marksLeft = async (): Promise<number> => (await pool.query<{ n: number }>(
  'SELECT count(*)::int AS n FROM place_ground_marks',
)).rows[0].n;

/** A World Heritage record of the place, whose view an outline is. */
async function giveRecord(): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, '98721', 'auto', NOW(), ${point(10.0)} FROM experience_sources s WHERE s.id = 1`, [PLACE],
  );
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[PLACE, OTHER]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1)', [VIEWS]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1)', [VIEWS]);
}

beforeEach(async () => {
  await clear();
  for (const [n, view] of VIEWS.entries()) {
    await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, $2, false)`, [view, `Commit fixture ${n}`]);
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name, is_leaf, geom) VALUES
         ($1, $3, 'West', true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326))),
         ($2, $3, 'East', true, ST_Multi(ST_MakeEnvelope(10.5, 49.5, 11.5, 50.5, 4326)))`, [WEST[n], EAST[n], view],
    );
  }
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'A place (commit fixture)', ${point(10.0)}),
                                                         ($2, 'Another (commit fixture)', ${point(10.1)})`, [PLACE, OTHER],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a write places what it moved at its commit (#3351)', () => {
  it('places a new place, and one that moves, in every world view, and leaves no mark', async () => {
    expect(await regionsOf(PLACE)).toEqual([WEST[0], WEST[1]]);

    await pool.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = $1`, [PLACE]);
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);
    expect(await regionsOf(OTHER)).toEqual([WEST[0], WEST[1]]);
    expect(await marksLeft()).toBe(0);
  });

  it('takes a place out of the regions of an outline in the write that takes the outline away', async () => {
    // A World Heritage site, whose outline its record reports: the park of a site across the border.
    await giveRecord();
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, $1, 'outline', ${box(9.8, 11.2)}, '{way/98700001}', 'local', now()
         FROM source_records r WHERE r.experience_id = $1 AND r.source_id = 1`, [PLACE],
    );
    expect(await regionsOf(PLACE)).toEqual([WEST[0], EAST[0], WEST[1], EAST[1]]);

    await pool.query('DELETE FROM record_geometries WHERE experience_id = $1', [PLACE]);
    expect(await regionsOf(PLACE)).toEqual([WEST[0], WEST[1]]);
  });

  it('derives nothing for a write that moves nothing', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE experiences SET name = 'Renamed (commit fixture)', location = location WHERE id = $1`, [PLACE]);
      expect((await client.query('SELECT settle_place_ground() AS settled')).rows).toEqual([{ settled: 0 }]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('settles each place once however often the transaction moved it, and early where a writer asks', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = ANY($1)`, [[PLACE, OTHER]]);
      await client.query(`UPDATE experiences SET location = ${point(11.1)} WHERE id = $1`, [PLACE]);
      expect((await client.query('SELECT settle_place_ground() AS settled')).rows).toEqual([{ settled: 2 }]);
      const inside = await client.query('SELECT region_id FROM experience_regions WHERE experience_id = $1 ORDER BY 1', [PLACE]);
      expect(inside.rows.map(row => row.region_id)).toEqual(expect.arrayContaining([EAST[0], EAST[1]]));
      expect((await client.query('SELECT settle_place_ground() AS settled')).rows).toEqual([{ settled: 0 }]);
      await client.query('COMMIT');
    } finally {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);
  });

  it('keeps the old coordinate with the old regions when the placement fails (#2807)', async () => {
    // A place's region row cannot be written: another writer's constraint, a full disk, a defect.
    await pool.query('ALTER TABLE experience_regions ADD CONSTRAINT commit_fixture_refuses CHECK (region_id <> 98712) NOT VALID');
    try {
      await expect(pool.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = $1`, [PLACE]))
        .rejects.toThrow(/commit_fixture_refuses/);
    } finally {
      await pool.query('ALTER TABLE experience_regions DROP CONSTRAINT commit_fixture_refuses');
    }
    const held = await pool.query('SELECT ST_X(location) AS lon FROM experiences WHERE id = $1', [PLACE]);
    expect(held.rows).toEqual([{ lon: 10 }]);
    expect(await regionsOf(PLACE)).toEqual([WEST[0], WEST[1]]);
    expect(await marksLeft()).toBe(0);
  });

  it('meets no deadlock with a region edit that holds the view and asks for the same place', async () => {
    const writing = await pool.connect();
    const editing = await pool.connect();
    try {
      // The writer takes the place's key first, as a part relation's refresh does in its statement.
      await writing.query('BEGIN');
      await writing.query('SELECT lock_place_regions(ARRAY[$1::int])', [PLACE]);

      await editing.query('BEGIN');
      const edit = editing.query('SELECT pg_advisory_xact_lock($1, $2)', [VIEW_TREE_LOCK, VIEWS[0]])
        .then(() => editing.query('SELECT refresh_place_regions(ARRAY[$1::int])', [PLACE]))
        .then(() => editing.query('COMMIT'));
      await new Promise(resolve => setTimeout(resolve, 200));

      await writing.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = $1`, [PLACE]);
      await writing.query('COMMIT');
      await edit;
    } finally {
      await writing.query('ROLLBACK').catch(() => {});
      await editing.query('ROLLBACK').catch(() => {});
      writing.release();
      editing.release();
    }
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);
  });

  // Both lock the place's row before they reach the trees, and an edit's new rows ask for a key share of it.
  it.each<[string, (client: PoolClient) => Promise<unknown>]>([
    ['the copies of the views a place shows', client => client.query('SELECT place_ground_views($1)', [PLACE])],
    ['the writer of its views', client => writeRecordViews(client, {
      role: 'outline',
      viewsSql: `SELECT r.id AS record_id, ${box(9.8, 11.2)} AS geom, ARRAY['way/98700001'] AS object_refs, NULL::text AS tag_read, NULL::text[] AS object_names
                   FROM source_records r WHERE r.experience_id = $1`,
      ownedSql: 'SELECT r.id FROM source_records r WHERE r.experience_id = $1',
      params: [PLACE], door: 'local', readAt: new Date(),
    })],
  ])('lets a region edit write the place\'s rows while %s waits for the tree', async (_, write) => {
    await giveRecord();
    const writing = await pool.connect();
    const editing = await pool.connect();
    let commit: Promise<unknown> = Promise.resolve();
    try {
      await editing.query('BEGIN');
      await editing.query('SELECT pg_advisory_xact_lock($1, $2)', [VIEW_TREE_LOCK, VIEWS[0]]);
      await writing.query('BEGIN');
      await write(writing);
      await writing.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = $1`, [PLACE]);
      commit = writing.query('COMMIT');
      commit.catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 200));

      await editing.query('DELETE FROM experience_shape_regions WHERE experience_id = $1 AND region_id = $2', [PLACE, WEST[0]]);
      await editing.query('SELECT refresh_place_shape_regions(ARRAY[$1::int], $2)', [PLACE, VIEWS[0]]);
      await editing.query('COMMIT');
      await commit;
    } finally {
      await editing.query('ROLLBACK').catch(() => {});
      await commit.catch(() => {});
      await writing.query('ROLLBACK').catch(() => {});
      writing.release();
      editing.release();
    }
    expect(await regionsOf(PLACE)).toEqual(expect.arrayContaining([EAST[0], EAST[1]]));
  });

  it('waits for a place\'s region key without holding the key of the crowding recount', async () => {
    // A write of a part holds its place's region key and recounts at its commit: a move that held the
    // recount's key while it waited for the place's would meet it in a cycle.
    const part = await pool.connect();
    let move: Promise<unknown> = Promise.resolve();
    const locks = async (granted: boolean, classid: number) => (await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks
        WHERE locktype = 'advisory' AND classid = $1 AND granted = $2
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [classid, granted],
    )).rows[0].n;
    try {
      await part.query('BEGIN');
      await part.query('SELECT lock_place_regions(ARRAY[$1::int])', [PLACE]);
      move = pool.query(`UPDATE experiences SET location = ${point(11.0)} WHERE id = $1`, [PLACE]);
      await expect.poll(() => locks(false, 1197)).toBe(1);
      expect(await locks(true, 2201)).toBe(0);
      await part.query('COMMIT');
      await move;
    } finally {
      await part.query('ROLLBACK').catch(() => {});
      part.release();
      await move.catch(() => {});
    }
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);
  });
});

/**
 * A record of shape none holds no pin and stands in the regions of the points
 * its kind records report (`place_record_regions()`), as Wudang's site does in
 * Hubei. A curator pinned the shape here, so no record gives it a coordinate.
 */
describe('a place without a pin follows the points its kind records report (#3351)', () => {
  const RECORD = '98731';
  const none = (id: number) => pool.query(
    `UPDATE experiences SET shape = 'none', shape_pinned_at = now() WHERE id = $1`, [id]);
  const report = (id: number, lon: number) => pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), ${point(lon)} FROM experience_sources s WHERE s.id = 1`, [id, RECORD]);
  const change = (set: string) => pool.query(`UPDATE source_records SET ${set} WHERE external_id = $1 AND source_id = 1`, [RECORD]);
  /** How many places the write marks, in a transaction taken back. */
  const settledBy = async (sql: string): Promise<number> => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      return (await client.query<{ n: number }>('SELECT settle_place_ground() AS n')).rows[0].n;
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  };

  it('stands where a record it gains reports it, and nowhere once the record is gone', async () => {
    await none(PLACE);
    expect(await regionsOf(PLACE)).toEqual([]);
    await report(PLACE, 10.0);
    expect(await regionsOf(PLACE)).toEqual([WEST[0], WEST[1]]);

    await pool.query('DELETE FROM source_records WHERE external_id = $1 AND source_id = 1', [RECORD]);
    expect(await regionsOf(PLACE)).toEqual([]);
  });

  it('follows the point its record reports, and leaves it when the kind refuses the record', async () => {
    await none(PLACE);
    await report(PLACE, 10.0);
    await change(`reported_location = ${point(11.0)}`);
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);

    await change(`admission = 'refused'`);
    expect(await regionsOf(PLACE)).toEqual([]);
    await change(`admission = 'admitted'`);
    expect(await regionsOf(PLACE)).toEqual([EAST[0], EAST[1]]);
    await change('reported_location = NULL');
    expect(await regionsOf(PLACE)).toEqual([]);
  });

  it('gives the regions up to the place its record goes to, and with the kind it leaves', async () => {
    await none(PLACE);
    await none(OTHER);
    await report(PLACE, 11.0);
    await change(`experience_id = ${OTHER}`);
    expect(await regionsOf(PLACE)).toEqual([]);
    expect(await regionsOf(OTHER)).toEqual([EAST[0], EAST[1]]);

    await change(`kind_id = NULL, whole_id = ${PLACE}`);
    expect(await regionsOf(OTHER)).toEqual([]);
  });

  it('marks nothing for a place with a pin, nor for a write that moves no point', async () => {
    await report(PLACE, 10.0);
    const moved = `UPDATE source_records SET reported_location = ${point(11.0)} WHERE external_id = '${RECORD}' AND source_id = 1`;
    expect(await settledBy(moved)).toBe(0);
    await none(PLACE);
    expect(await settledBy(moved)).toBe(1);
    expect(await settledBy(
      `UPDATE source_records SET reported_name = 'Read again', reported_location = reported_location, last_seen_at = now()
        WHERE external_id = '${RECORD}' AND source_id = 1`,
    )).toBe(0);
    expect(await settledBy(`DELETE FROM experiences WHERE id = ${PLACE}`)).toBe(0);
  });
});

/** Only a point is asked which side of a border it is on (`place_border_leaves_expected()`, #2999). */
it('reads the leaves near a place again when it becomes a point where it stood (#3351)', async () => {
  // The oldest base-layer view is the one asked, so this fixture's stands in for it in the transaction.
  const client = await pool.connect();
  const near = async () => (await client.query<{ region_id: number }>(
    'SELECT region_id FROM experience_border_leaves WHERE experience_id = $1 ORDER BY 1', [PLACE])).rows.map(r => r.region_id);
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE world_views SET source_type = 'manual' WHERE source_type IN ('base_layer', 'base_layer_done')`);
    await client.query(`UPDATE world_views SET source_type = 'base_layer' WHERE id = $1`, [VIEWS[0]]);
    await client.query(
      `UPDATE experiences SET location = ${point(10.4995)}, shape = 'area', shape_pinned_at = now() WHERE id = $1`, [PLACE]);
    await client.query('SELECT settle_place_ground()');
    expect(await near()).toEqual([]);

    await client.query(`UPDATE experiences SET shape = 'point' WHERE id = $1`, [PLACE]);
    await client.query('SELECT settle_place_ground()');
    expect(await near()).toEqual([WEST[0], EAST[0]]);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
