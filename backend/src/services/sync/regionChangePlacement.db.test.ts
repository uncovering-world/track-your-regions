/**
 * A world view whose regions changed is placed again by itself (#494,
 * ADR-0323), against PostgreSQL: what the triggers on `regions` mark
 * (`db/init/22-region-changes.sql`), and what the backend's look does with a
 * marked world view (`placeChangedWorldViews`).
 *
 * Two world views of an island of its own in the South Pacific, 160° W to
 * 156° W: each a sea over two leaves, West and East, split at 158° W, with a
 * stone in the west and a second one a person placed in the east by hand. Every
 * region holds a division, as an imported one does. The look places every
 * marked world view of the database, so each scenario starts with no mark.
 */

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { placeChangedWorldViews, placementWait } from './regionChangePlacement.js';
import { assignExperiencesToRegions, getAssignmentStatus, isAssigning } from './regionAssignmentService.js';

/** One world view of the fixture: its regions by what they are. */
const viewAt = (base: number) => ({ id: base, sea: base + 1, west: base + 2, east: base + 3, other: base + 4 });
const ONE = viewAt(97300);
const TWO = viewAt(97340);
const VIEWS = [ONE, TWO];
const [SEA_DIVISION, WEST_DIVISION, EAST_DIVISION, FAR_DIVISION, NEAR_DIVISION] = [97321, 97322, 97323, 97324, 97325];
const STONE = 97331;
const BY_HAND = 97332;
const REFUSES = 'fixture_97300_refuses';

const box = (west: number, east: number) => `ST_Multi(ST_MakeEnvelope(${west}, -41, ${east}, -39, 4326))`;

const regionsOf = async (place: number, view = ONE): Promise<number[]> => (await pool.query<{ region_id: number }>(
  `SELECT er.region_id FROM experience_regions er JOIN regions r ON r.id = er.region_id
    WHERE er.experience_id = $1 AND r.world_view_id = $2 ORDER BY 1`, [place, view.id],
)).rows.map(row => row.region_id);

const marksOf = async (view = ONE): Promise<number> => (await pool.query<{ n: number }>(
  'SELECT count(*)::int AS n FROM region_change_marks WHERE world_view_id = $1', [view.id],
)).rows[0].n;

/** The editor went home: every mark is older than the quiet the look waits for. */
const letItSettle = () => pool.query(`UPDATE region_change_marks SET marked_at = now() - interval '10 minutes'`);

const forgetMarks = () => pool.query('DELETE FROM region_change_marks');

const outline = (region: number, west: number, east: number) =>
  pool.query(`UPDATE regions SET geom = ${box(west, east)} WHERE id = $1`, [region]);

async function clear(): Promise<void> {
  await pool.query(`DROP TRIGGER IF EXISTS ${REFUSES} ON experience_shape_regions`);
  await pool.query(`DROP FUNCTION IF EXISTS ${REFUSES}()`);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[STONE, BY_HAND]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1)', [VIEWS.map(view => view.id)]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1)',
    [[NEAR_DIVISION, WEST_DIVISION, EAST_DIVISION, FAR_DIVISION, SEA_DIVISION]]);
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  await clear();
  await pool.query(
    `INSERT INTO administrative_divisions (id, name, parent_id, geom) VALUES
       ($1, 'Sea (region change fixture)', NULL, ${box(-160, -156)}),
       ($2, 'West (region change fixture)', $1, ${box(-160, -158)}),
       ($3, 'East (region change fixture)', $1, ${box(-158, -156)}),
       ($4, 'Far (region change fixture)', NULL, ${box(-150, -149)}),
       ($5, 'Near (region change fixture)', $2, ${box(-160, -158)})`,
    [SEA_DIVISION, WEST_DIVISION, EAST_DIVISION, FAR_DIVISION, NEAR_DIVISION],
  );
  for (const view of VIEWS) {
    await pool.query('INSERT INTO world_views (id, name, is_default) VALUES ($1, $2, false)', [view.id, `Region change fixture ${view.id}`]);
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES
         ($1, $4, 'Sea', NULL), ($2, $4, 'West', $1), ($3, $4, 'East', $1), ($5, $4, 'Other sea', NULL)`,
      [view.sea, view.west, view.east, view.id, view.other],
    );
    await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $4), ($2, $5), ($3, $6)',
      [view.sea, view.west, view.east, SEA_DIVISION, WEST_DIVISION, EAST_DIVISION]);
    await outline(view.west, -160, -158);
    await outline(view.east, -158, -156);
    await outline(view.sea, -160, -156);
  }
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES
       ($1, 'Stone (region change fixture)', ST_SetSRID(ST_MakePoint(-158.5, -40), 4326)),
       ($2, 'Stone by hand (region change fixture)', ST_SetSRID(ST_MakePoint(-159.5, -40), 4326))`, [STONE, BY_HAND],
  );
  for (const place of [STONE, BY_HAND]) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', now() FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [place, `Q${place}`],
    );
  }
  await pool.query(`INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`, [BY_HAND, ONE.east]);
  await forgetMarks();
  // The step's own check, so a scenario that starts wrong says so here.
  expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);
  expect(await placementWait(ONE.id)).toBeNull();
});

afterEach(() => { vi.restoreAllMocks(); });

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a change of regions marks its world view, one row a statement', () => {
  it('marks an outline redrawn or cleared, in its own world view alone', async () => {
    await outline(ONE.sea, -160, -155);
    expect([await marksOf(ONE), await marksOf(TWO)]).toEqual([1, 0]);

    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    expect(await marksOf()).toBe(2);
  });

  it('marks a region moved under another, made and deleted', async () => {
    await pool.query('UPDATE regions SET parent_region_id = $2 WHERE id = $1', [ONE.west, ONE.other]);
    const moved = await marksOf();
    expect(moved).toBeGreaterThan(0);

    await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'New'), ($3, $2, 'Newer')`, [ONE.id + 5, ONE.id, ONE.id + 6]);
    const made = await marksOf();
    expect(made).toBe(moved + 1);

    await pool.query('DELETE FROM regions WHERE id = ANY($1)', [[ONE.id + 5, ONE.id + 6]]);
    expect(await marksOf()).toBe(made + 1);
    expect(await marksOf(TWO)).toBe(0);
  });

  it('marks both world views of a region moved from one to the other', async () => {
    await pool.query('UPDATE regions SET world_view_id = $2 WHERE id = $1', [ONE.other, TWO.id]);
    expect([await marksOf(ONE), await marksOf(TWO)]).toEqual([1, 1]);
  });

  it('marks nothing for a write that leaves the outline and the tree as they were', async () => {
    await pool.query(
      `UPDATE regions SET name = name || ' renamed', color = '#112233', geom = geom, parent_region_id = parent_region_id,
              uses_hull = NOT uses_hull, geom_simplified_low = NULL WHERE world_view_id = $1`, [ONE.id]);
    // The same points written again, as a computation that changed nothing writes them.
    await outline(ONE.west, -160, -158);
    expect(await marksOf()).toBe(0);
  });

  it('tells a redraw of an outline too large for its row from a write that leaves it', async () => {
    // A coast of a few thousand points is stored outside the row, as every real region's is.
    const coast = (radius: number) => `ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(-159, -40), 4326), ${radius}, 1024))`;
    await pool.query(`UPDATE regions SET geom = ${coast(0.9)} WHERE id = $1`, [ONE.west]);
    const stored = await pool.query<{ outside: boolean }>(
      'SELECT pg_column_toast_chunk_id(geom) IS NOT NULL AS outside FROM regions WHERE id = $1', [ONE.west]);
    expect(stored.rows[0].outside).toBe(true);
    await forgetMarks();

    await pool.query(`UPDATE regions SET color = '#112233' WHERE id = $1`, [ONE.west]);
    // The same coast written anew is another stored value, and no change.
    await pool.query(`UPDATE regions SET geom = ${coast(0.9)} WHERE id = $1`, [ONE.west]);
    expect(await marksOf()).toBe(0);

    await pool.query(`UPDATE regions SET geom = ${coast(0.8)} WHERE id = $1`, [ONE.west]);
    expect(await marksOf()).toBeGreaterThan(0);
  });

  it('lets a world view go with its marks, and marks nothing for its regions going with it', async () => {
    await outline(TWO.west, -160, -157);
    expect(await marksOf(TWO)).toBeGreaterThan(0);
    await pool.query('DELETE FROM world_views WHERE id = $1', [TWO.id]);
    expect(await marksOf(TWO)).toBe(0);
  });

  it('keeps no writer of one region waiting for a writer of another', async () => {
    const [one, other] = [await pool.connect(), await pool.connect()];
    try {
      await one.query('BEGIN');
      await one.query(`UPDATE regions SET geom = ${box(-160, -155)} WHERE id = $1`, [ONE.sea]);
      await other.query(`SET lock_timeout = '2s'`);
      await other.query(`UPDATE regions SET geom = ${box(-170, -169)} WHERE id = $1`, [ONE.other]);
      await one.query('COMMIT');
    } finally {
      await one.query('ROLLBACK').catch(() => undefined);
      await other.query('RESET lock_timeout');
      one.release();
      other.release();
    }
    expect(await marksOf()).toBe(2);
  });
});

describe('the look places a world view whose regions changed', () => {
  it('puts a place in the region an outline redrawn now draws round it', async () => {
    // The border moves 1° west, past the stone at 158.5° W.
    await outline(ONE.west, -160, -159);
    await outline(ONE.east, -159, -156);
    await outline(ONE.sea, -160, -156);
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);

    await letItSettle();
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.east]);
    expect(await marksOf()).toBe(0);
  });

  it('gives a place the regions above its own after a move, and takes those above it before', async () => {
    await pool.query('UPDATE regions SET parent_region_id = $2 WHERE id = $1', [ONE.west, ONE.other]);
    await letItSettle();
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([ONE.west, ONE.other]);
  });

  it('takes a place out of the regions above one that was deleted', async () => {
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [ONE.sea]);
    await pool.query('DELETE FROM regions WHERE id = $1', [ONE.west]);
    // The region's own row went with it, and the sea's stands on nothing. East is 40 km off.
    expect(await regionsOf(STONE)).toEqual([ONE.sea]);

    await letItSettle();
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([]);
  });

  it('places the world view that changed, and no other', async () => {
    for (const view of VIEWS) {
      await pool.query('DELETE FROM experience_shape_regions WHERE experience_id = $1 AND region_id IN ($2, $3)', [STONE, view.sea, view.west]);
      await pool.query('DELETE FROM experience_regions WHERE experience_id = $1 AND region_id IN ($2, $3)', [STONE, view.sea, view.west]);
    }
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    await placeChangedWorldViews();
    expect(await regionsOf(STONE, ONE)).toEqual([ONE.sea, ONE.west]);
    expect(await regionsOf(STONE, TWO)).toEqual([]);
  });

  it('leaves a place where a person put it', async () => {
    await outline(ONE.west, -160, -159);
    await outline(ONE.sea, -160, -156);
    await letItSettle();
    await placeChangedWorldViews();
    const { rows } = await pool.query(
      `SELECT region_id, assignment_type FROM experience_regions WHERE experience_id = $1 AND region_id = ANY($2) ORDER BY 1`,
      [BY_HAND, [ONE.west, ONE.east]],
    );
    expect(rows).toEqual([
      { region_id: ONE.west, assignment_type: 'auto' }, { region_id: ONE.east, assignment_type: 'manual' },
    ]);
  });

  it('keeps the marks of a placement that failed, and places it at the next look', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    await outline(ONE.west, -160, -159);
    await outline(ONE.east, -159, -156);
    await outline(ONE.sea, -160, -156);
    const before = await marksOf();
    await letItSettle();
    await pool.query(`CREATE FUNCTION ${REFUSES}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture refuses'; END $$`);
    await pool.query(`CREATE TRIGGER ${REFUSES} BEFORE INSERT ON experience_shape_regions FOR EACH ROW EXECUTE FUNCTION ${REFUSES}()`);

    await placeChangedWorldViews();
    expect(await marksOf()).toBe(before);
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);
    expect(said).toHaveBeenCalledTimes(1);

    await pool.query(`DROP TRIGGER ${REFUSES} ON experience_shape_regions`);
    await placeChangedWorldViews();
    expect(await marksOf()).toBe(0);
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.east]);
  });

  it('leaves the mark of a change made while it was placing', async () => {
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    // An outline is written with no hold on the tree, so a computation may commit one at any moment
    // of the rebuild: here as the rebuild writes the stone's rows, over a connection of its own.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM experience_regions WHERE experience_id = $1 FOR UPDATE', [STONE]);
      await outline(ONE.west, -160, -159.9);
      await letItSettle();
      const placing = assignExperiencesToRegions(ONE.id);
      await vi.waitFor(async () => {
        const { rows } = await pool.query(
          `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'SELECT refresh_place%'`);
        expect(rows).toHaveLength(1);
      }, { timeout: 10_000 });
      await outline(ONE.other, -170, -169);
      await holder.query('ROLLBACK');
      await placing;
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
    expect(await marksOf()).toBe(1);
  });

  it('places nothing where an edit it waited for cleared an outline meanwhile', async () => {
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    const earlier = getAssignmentStatus(ONE.id);
    // The editor adds a division to West and has not committed as the look finds the world view due.
    const editor = await pool.connect();
    try {
      await editor.query('BEGIN');
      await editor.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [ONE.west, FAR_DIVISION]);
      const looking = placeChangedWorldViews();
      await vi.waitFor(async () => {
        const { rows } = await pool.query(
          `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%share_view_trees%'`);
        expect(rows).toHaveLength(1);
      }, { timeout: 10_000 });
      await editor.query('COMMIT');
      await looking;
    } finally {
      await editor.query('ROLLBACK').catch(() => undefined);
      editor.release();
    }
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['West'] });
    // Nothing ran as far as the panel is told: no run to follow, and no closing line in place of the last one's.
    expect(getAssignmentStatus(ONE.id)).toBe(earlier);
  });

  it('answers no change by a placement of one source', async () => {
    await outline(ONE.sea, -160, -155);
    const { rows } = await pool.query<{ id: number }>(`SELECT id FROM experience_sources WHERE name = 'Art Museums'`);
    await assignExperiencesToRegions(ONE.id, rows[0].id);
    expect(await marksOf()).toBe(1);
    await assignExperiencesToRegions(ONE.id);
    expect(await marksOf()).toBe(0);
  });

  it('leaves a world view an admin is placing to that run, with no error said', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    const pressed = assignExperiencesToRegions(ONE.id);
    expect(isAssigning(ONE.id)).toBe(true);
    await placeChangedWorldViews();
    await pressed;
    expect(said).not.toHaveBeenCalled();
    expect(await marksOf()).toBe(0);
  });
});

describe('a changed world view waits until its outlines stand', () => {
  it('keeps a place in its region while a member edit leaves the region without an outline', async () => {
    await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [ONE.west, FAR_DIVISION]);
    expect((await pool.query('SELECT id FROM regions WHERE world_view_id = $1 AND geom IS NULL ORDER BY id', [ONE.id])).rows)
      .toEqual([{ id: ONE.sea }, { id: ONE.west }, { id: ONE.other }]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toEqual({ reason: 'outlines', regionsWithoutOutline: 1, regionNames: ['West'] });
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);

    // Computed again, without the ground the stone stands on: only now does it leave.
    await outline(ONE.west, -160, -159.9);
    await letItSettle();
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).not.toContain(ONE.west);
  });

  it('waits for no region above that is assembled from those under it', async () => {
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'due' });
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);
  });

  it('waits for a region above that holds ground none under it does', async () => {
    // As North America holds Mexico itself, beside the regions of Canada.
    await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [ONE.sea, FAR_DIVISION]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toEqual({ reason: 'outlines', regionsWithoutOutline: 1, regionNames: ['Sea'] });

    // A region that closed holds no place, so its division is the sea's to hold.
    await pool.query('DELETE FROM region_members WHERE region_id = $1 AND division_id = $2', [ONE.sea, FAR_DIVISION]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'due' });
    await pool.query('UPDATE regions SET ended = true, until_year = 2020 WHERE id = $1', [ONE.east]);
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('counts ground that two regions under it hold once', async () => {
    // West holds its division and East, in place of its own, the one division within it: half the sea twice.
    await pool.query('UPDATE region_members SET division_id = $2 WHERE region_id = $1', [ONE.east, NEAR_DIVISION]);
    await outline(ONE.east, -158, -156);
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });

    // The same with a cut of West's own division.
    await pool.query(`UPDATE region_members SET division_id = $2, custom_geom = ${box(-160, -158)} WHERE region_id = $1`,
      [ONE.east, WEST_DIVISION]);
    await outline(ONE.east, -158, -156);
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('counts ground that two cuts of one division share once', async () => {
    // 60 % and 40 % of the sea, one within the other: 60 % of it held, not all.
    for (const [region, east] of [[ONE.west, -157.6], [ONE.east, -158.4]]) {
      await pool.query(`UPDATE region_members SET division_id = $2, custom_geom = ${box(-160, east)} WHERE region_id = $1`, [region, SEA_DIVISION]);
      await outline(region, -160, east);
    }
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('takes the ground of an open region further down, and of no closed one there', async () => {
    const under = ONE.id + 5;
    await pool.query('INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES ($1, $2, $3, $4)', [under, ONE.id, 'Under East', ONE.east]);
    await pool.query('UPDATE region_members SET region_id = $2 WHERE region_id = $1', [ONE.east, under]);
    await outline(under, -158, -156);
    await outline(ONE.east, -158, -156);
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'due' });

    await pool.query('UPDATE regions SET ended = true, until_year = 2020 WHERE id = $1', [under]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('takes no region drawn by hand for the ground of its divisions', async () => {
    await pool.query(`UPDATE regions SET is_custom_boundary = true, geom = ${box(-160, -159.9)} WHERE id = $1`, [ONE.west]);
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [ONE.sea]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('waits for a region above that holds a cut of a division, whatever those under it hold', async () => {
    await pool.query(`UPDATE region_members SET division_id = $2, custom_geom = ${box(-160, -158)} WHERE region_id = $1`,
      [ONE.sea, WEST_DIVISION]);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'outlines', regionNames: ['Sea'] });
  });

  it('waits for a computation queued or running, and not for one whose process died', async () => {
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    await pool.query(`INSERT INTO geometry_computations (world_view_id, status) VALUES ($1, 'queued')`, [ONE.id]);
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'computing' });
    await pool.query(`UPDATE geometry_computations SET status = 'running', heartbeat_at = now() WHERE world_view_id = $1`, [ONE.id]);
    await placeChangedWorldViews();
    expect(await marksOf()).toBe(1);
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'computing' });

    await pool.query(`UPDATE geometry_computations SET heartbeat_at = now() - interval '1 hour' WHERE world_view_id = $1`, [ONE.id]);
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'due' });
    await pool.query(`UPDATE geometry_computations SET status = 'success', heartbeat_at = now() WHERE world_view_id = $1`, [ONE.id]);
    await placeChangedWorldViews();
    expect(await marksOf()).toBe(0);
  });

  it('waits for an editor still at work: the last change decides', async () => {
    await outline(ONE.sea, -160, -155);
    await letItSettle();
    await outline(ONE.sea, -160, -154);
    expect(await placementWait(ONE.id)).toEqual({ reason: 'editing', regionsWithoutOutline: 0, regionNames: [] });
    await placeChangedWorldViews();
    expect(await marksOf()).toBe(2);
  });

  it('places no world view with no outline at all, and lets it hold back no other', async () => {
    await pool.query('DELETE FROM region_members WHERE region_id = ANY($1)', [[ONE.sea, ONE.west, ONE.east]]);
    await outline(TWO.sea, -160, -155);
    await letItSettle();
    expect(await placementWait(ONE.id)).toMatchObject({ reason: 'empty' });
    await placeChangedWorldViews();
    expect(await regionsOf(STONE)).toEqual([ONE.sea, ONE.west]);
    expect([await marksOf(ONE) > 0, await marksOf(TWO)]).toEqual([true, 0]);
  });

  it('counts every region that holds it back, and names the first five', async () => {
    await pool.query(
      `INSERT INTO regions (id, world_view_id, name) SELECT $1 + n, $2, 'Isle ' || n FROM generate_series(5, 11) n`, [ONE.id, ONE.id]);
    await pool.query('INSERT INTO region_members (region_id, division_id) SELECT $1 + n, $2 FROM generate_series(5, 11) n', [ONE.id, FAR_DIVISION]);
    // A region with no division is computed from nothing, and holds nothing back.
    expect(await placementWait(ONE.id)).toEqual({
      reason: 'outlines', regionsWithoutOutline: 7, regionNames: ['Isle 10', 'Isle 11', 'Isle 5', 'Isle 6', 'Isle 7'],
    });
  });
});
