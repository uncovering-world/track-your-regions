/**
 * The writes to `regions` that are not a geometry computation (ADR-0069
 * applied to regions, #1073): the World View Editor's, the import's and the
 * import review's.
 *
 * The table's writers are a closed list the backend lint names
 * (`REGION_WRITE_RULES`): this module; the geometry computations, each of
 * which writes the outline its own pipeline made, in a statement the pipeline's
 * guards read (`controllers/worldView/geometryCompute.ts`,
 * `geometryComputeSSE.ts`, `geometryComputeSingle.ts`,
 * `computeSingleMemberFastPath.ts`); the hull generator
 * (`services/hull/generator.ts`); and the seed. Every write here is a named
 * function: the statement and what it does live here, and whether to issue it
 * stays with the caller that decided it.
 *
 * **Every write runs in a transaction (#689).** Each takes a `RegionTx`, which
 * only `beginRegionTransaction` and `inRegionTransaction` produce, after
 * `BEGIN` has run on that connection. A handler's statements then commit
 * together or not at all: a reparent never lands without the invalidation of
 * both parents, and a delete never leaves the members it moved moved. Where a
 * handler decides on what it read of a region, it reads it with `lockRegion`,
 * in the same transaction. What a write changes on a tile is not the writer's
 * to track: the table bumps the world view's tile version at commit
 * (ADR-0075).
 */

import type { PoolClient } from 'pg';
import type { RegionChangeAct } from '@tyr/shared/regionChanges';
import { createError } from '../middleware/errorHandler.js';
import { pool, rollbackQuietly } from './index.js';
import { VIEW_TREE_LOCK } from './locks.js';
import { moveTicks, tickedRegions, tickHavens, type TickHaven, type TickMove } from './visitWriter.js';

declare const regionTransaction: unique symbol;

/**
 * A connection inside an open transaction, on which `regions` may be written.
 * Produced only here, after `BEGIN` has run on it.
 */
export type RegionTx = Pick<PoolClient, 'query'> & { readonly [regionTransaction]: true };

/** Open a transaction on a client the caller holds, for a writer that manages its own. */
export async function beginRegionTransaction(client: PoolClient): Promise<RegionTx> {
  await client.query('BEGIN');
  return client as unknown as RegionTx;
}

/**
 * Run `work` in one transaction on a client of its own: committed when it
 * returns, rolled back when it throws, and the client released either way —
 * as unusable when the rollback itself failed, so an open transaction never
 * goes back to the pool.
 */
export async function inRegionTransaction<T>(work: (tx: RegionTx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    const tx = await beginRegionTransaction(client);
    const result = await work(tx);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    unusable = await rollbackQuietly(client);
    throw err;
  } finally {
    client.release(unusable);
  }
}

/**
 * Hold the trees of the views `views` names (a query of `world_view_id`),
 * alone, for the transaction (`VIEW_TREE_LOCK`, `db/locks.ts`), before the
 * edit locks a region row of them: a hand placement in another view committed
 * before this answers in the edit's next read, and one still open waits for
 * the edit and reads the tree it commits.
 */
async function holdViewTree(tx: RegionTx, views: string, params: unknown[]): Promise<void> {
  await tx.query(
    `SELECT count(pg_advisory_xact_lock(${VIEW_TREE_LOCK}, v.world_view_id)) FROM (${views} ORDER BY 1) v`, params,
  );
}

/**
 * Share every world view's tree for the transaction, in id order, as every
 * writer of a hand placement does before any lock of its own: its regions,
 * its places, a place's region keys (`VIEW_TREE_LOCK`, `db/locks.ts`). It
 * lists the place in every other view by that view's tree, which a region edit
 * holds from before its first region lock to its commit (#2833).
 */
export async function shareViewTrees(client: Pick<PoolClient, 'query'>): Promise<void> {
  await client.query('SELECT share_view_trees()');
}

/** Hold the tree of world view `worldViewId` alone, before a region row of it is locked (`holdViewTree`). */
export async function holdWorldViewTree(tx: RegionTx, worldViewId: number): Promise<void> {
  await holdViewTree(tx, 'SELECT $1::int AS world_view_id', [worldViewId]);
}

/**
 * Lock a region for the rest of the transaction and read `columns` of it, so
 * what the handler decides on is what it will write over. Null where the row
 * is gone. `columns` is the caller's constant select list, never input.
 */
export async function lockRegion<Row extends Record<string, unknown>>(
  tx: RegionTx,
  regionId: number,
  columns: string,
): Promise<Row | null> {
  await holdViewTree(tx, 'SELECT world_view_id FROM regions WHERE id = $1', [regionId]);
  const result = await tx.query(`SELECT ${columns} FROM regions WHERE id = $1 FOR UPDATE`, [regionId]);
  return (result.rows[0] as Row | undefined) ?? null;
}

/** A region of a locked branch, and the root of `lockSubtree` it hangs under. */
export interface BranchRow { id: number; root: number }

/** How many times `lockSubtree` walks again before it gives up on a branch that keeps changing. */
const BRANCH_WALKS = 5;

/**
 * Lock the regions below `rootIds` — and the roots too, `withRoots` — for the
 * rest of the transaction, and answer them with the root each hangs under. A
 * caller that moves or deletes a branch reads it here and then acts on exactly
 * these ids: a branch read in one statement and deleted by walking it again in
 * another can lose a region moved out in between, its members deleted and the
 * region kept (#689).
 *
 * The walk that finds the rows runs before their locks are granted, so a
 * region moved out while a lock was awaited would be locked where it now is,
 * and one attached just before its new parent was locked would be missed. So
 * the branch is walked again once locked, until two walks agree. Locked, the
 * rows cannot be moved or deleted, and no region can be moved under one of
 * them, until the commit, so the last walk is the branch.
 */
export async function lockSubtree(tx: RegionTx, rootIds: readonly number[], withRoots: boolean): Promise<BranchRow[]> {
  const start = withRoots ? 'id' : 'parent_region_id';
  const walk = `
    WITH RECURSIVE subtree AS (
      SELECT id, ${start} AS root FROM regions WHERE ${start} = ANY($1)
      UNION ALL
      SELECT r.id, s.root FROM regions r JOIN subtree s ON r.parent_region_id = s.id
    )`;
  await holdViewTree(tx, 'SELECT DISTINCT world_view_id FROM regions WHERE id = ANY($1)', [rootIds]);
  for (let attempt = 0; attempt < BRANCH_WALKS; attempt++) {
    const locked = await tx.query<BranchRow>(`${walk}
      SELECT r.id, s.root FROM regions r JOIN subtree s ON s.id = r.id
      FOR UPDATE OF r
    `, [rootIds]);
    const again = await tx.query<BranchRow>(`${walk} SELECT id, root FROM subtree`, [rootIds]);
    const lockedIds = new Set(locked.rows.map((row) => row.id));
    if (again.rows.length === lockedIds.size && again.rows.every((row) => lockedIds.has(row.id))) return again.rows;
  }
  throw new Error(`The branch under ${rootIds.join(', ')} kept changing while it was being locked`);
}

/** A region as a caller creates it, with no outline of its own. */
export interface NewRegion {
  worldViewId: number;
  name: string;
  parentRegionId: number | null;
  /** Null takes none, as the import's regions do; the editor names one. */
  color: string | null;
  description?: string | null;
}

/**
 * Refuse, with 409 in words, an open region under the closed region
 * `parentId` (#2891): a closed region holds only closed ones, so nothing of
 * today is drawn or counted under it. "Artsakh is closed, so no open region
 * can be put under it."
 */
async function refuseClosedParent(tx: RegionTx, parentId: number | null | undefined): Promise<void> {
  if (parentId === null || parentId === undefined) return;
  const { rows: [parent] } = await tx.query<{ name: string }>('SELECT name FROM regions WHERE id = $1 AND ended', [parentId]);
  if (parent) throw createError(`${parent.name} is closed, so no open region can be put under it.`, 409);
}

/** Create a region with no outline. */
export async function insertRegion(tx: RegionTx, region: NewRegion): Promise<{ id: number; name: string }> {
  await refuseClosedParent(tx, region.parentRegionId);
  const result = await tx.query<{ id: number; name: string }>(
    `INSERT INTO regions (world_view_id, name, description, parent_region_id, color)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name`,
    [region.worldViewId, region.name, region.description ?? null, region.parentRegionId, region.color],
  );
  return result.rows[0];
}

/**
 * Create a region with a drawn outline, marked as a custom boundary so nothing
 * derived from members may replace it (#283).
 */
export async function insertDrawnRegion(
  tx: RegionTx,
  region: NewRegion & { geometryJson: string },
): Promise<{ id: number; hasGeom: boolean; geomPoints: number | null }> {
  await refuseClosedParent(tx, region.parentRegionId);
  const result = await tx.query<{ id: number; has_geom: boolean; geom_points: number | null }>(`
    INSERT INTO regions (world_view_id, name, description, parent_region_id, color, geom, is_custom_boundary)
    VALUES ($1, $2, $3, $4, $5, validate_multipolygon(ST_GeomFromGeoJSON($6)), true)
    RETURNING id, geom IS NOT NULL AS has_geom, ST_NPoints(geom) AS geom_points
  `, [region.worldViewId, region.name, region.description ?? null, region.parentRegionId, region.color, region.geometryJson]);
  const row = result.rows[0];
  return { id: row.id, hasGeom: row.has_geom, geomPoints: row.geom_points };
}

/**
 * Find or create the child of `parentRegionId` named `name`; a root (no parent)
 * is always created, since the index covers children only. Race-safe: the
 * partial unique index `idx_regions_unique_subregion_name` (migration 004)
 * makes concurrent callers either insert the row or surface the existing one.
 * `inserted` says which: `(xmax = 0)` holds for a freshly inserted row and not
 * for one returned by the conflict arm.
 *
 * The `DO UPDATE SET name = regions.name` is a no-op write whose only purpose
 * is to make Postgres return the conflicting row via `RETURNING`: `DO NOTHING`
 * would leave it empty on a conflict, and cost a round trip to fetch the id.
 * Writing a name to itself busts no tile (ADR-0075 compares). Refused under a
 * closed parent, as `insertRegion` is: adding a division as a subregion of
 * Artsakh, closed, creates nothing.
 */
export async function ensureChildRegion(
  tx: RegionTx,
  child: { worldViewId: number; parentRegionId: number | null; name: string; color: string | null },
): Promise<{ id: number; name: string; inserted: boolean }> {
  await refuseClosedParent(tx, child.parentRegionId);
  const result = await tx.query<{ id: number; name: string; inserted: boolean }>(
    `INSERT INTO regions (world_view_id, name, parent_region_id, color)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (world_view_id, parent_region_id, name) WHERE parent_region_id IS NOT NULL
     DO UPDATE SET name = regions.name
     RETURNING id, name, (xmax = 0) AS inserted`,
    [child.worldViewId, child.name, child.parentRegionId, child.color],
  );
  return result.rows[0];
}

/**
 * Put back regions an undo restores, under the ids and leaf flags they had. A
 * row already there is left alone. They come back with no outline, so the next
 * run computes them.
 *
 * A parent goes in before its child, since `parent_region_id` is checked per
 * statement. Not by id: the import review can move an older region under one
 * it added later, so a child may carry the lower id.
 */
export async function restoreRegions(
  tx: RegionTx,
  regions: ReadonlyArray<{ id: number; name: string; parent_region_id: number | null; is_leaf: boolean; world_view_id: number }>,
): Promise<void> {
  for (const region of parentsFirst(regions)) {
    await tx.query(
      `INSERT INTO regions (id, name, parent_region_id, is_leaf, world_view_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [region.id, region.name, region.parent_region_id, region.is_leaf, region.world_view_id],
    );
  }
}

/**
 * List again, once an undo has given `regionId` back its regions or its
 * members, the places whose listing in another view it changes (ADR-0219
 * decision 7, #2836): those placed by hand in it, in a region under it or one
 * above it, those another view's hand placement lists there, and those another
 * view's hand placement puts on its bricks or on `divisions` (the members it
 * held before the undo). A placement a curator is asked about keeps its own list
 * (`listed_region_ids`) until the answer, as after the edit (`hand_placement_listings()`).
 */
export async function relistAfterRestore(tx: RegionTx, regionId: number, divisions: readonly number[] = []): Promise<void> {
  const listed = await tx.query<{ places: number[] }>(`
    WITH RECURSIVE around (id) AS (
      SELECT $1::int
      UNION
      SELECT r.parent_region_id FROM regions r JOIN around a ON r.id = a.id WHERE r.parent_region_id IS NOT NULL),
    branch (id) AS (
      SELECT $1::int
      UNION
      SELECT r.id FROM regions r JOIN branch b ON r.parent_region_id = b.id),
    touched (id) AS (SELECT id FROM around UNION SELECT id FROM branch)
    SELECT ARRAY(
      SELECT er.experience_id FROM experience_regions er
       WHERE er.assignment_type = 'manual' AND er.region_id IN (SELECT id FROM touched)
      UNION
      SELECT esr.experience_id FROM experience_shape_regions esr
       WHERE esr.basis = 'named' AND esr.region_id IN (SELECT id FROM touched)
      UNION
      SELECT unnest(hand_placed_over(
        ARRAY(SELECT b.division_id FROM region_bricks(ARRAY[$1::int]) b) || $2::int[],
        (SELECT r.world_view_id FROM regions r WHERE r.id = $1)))
      ORDER BY 1) AS places
  `, [regionId, divisions]);
  const places = listed.rows[0]?.places ?? [];
  if (places.length > 0) await tx.query('SELECT refresh_place_named_regions($1::int[])', [places]);
}

/**
 * The rows in an order where each one's parent, when it is among them, comes
 * first. A parent outside the set is taken to exist already.
 */
function parentsFirst<Row extends { id: number; parent_region_id: number | null }>(rows: readonly Row[]): Row[] {
  const waiting = new Map(rows.map((row) => [row.id, row]));
  const ordered: Row[] = [];
  while (waiting.size > 0) {
    const ready = [...waiting.values()].filter((row) => row.parent_region_id === null || !waiting.has(row.parent_region_id));
    if (ready.length === 0) throw new Error(`Regions ${[...waiting.keys()].join(', ')} are each other's ancestors`);
    for (const row of ready) {
      ordered.push(row);
      waiting.delete(row.id);
    }
  }
  return ordered;
}

/** What the editor's form may change on a region, each a column of its own. */
export interface RegionFields {
  name?: string;
  description?: string | null;
  parentRegionId?: number | null;
  color?: string | null;
  usesHull?: boolean;
}

const FIELD_COLUMNS: ReadonlyArray<[keyof RegionFields, string]> = [
  ['name', 'name'],
  ['description', 'description'],
  ['parentRegionId', 'parent_region_id'],
  ['color', 'color'],
  ['usesHull', 'uses_hull'],
];

/**
 * Write the fields the form sent, and nothing else. False where the region is
 * gone; true, with no statement, where nothing was sent. A new parent is
 * written here and nothing follows it: the editor moves the members that go
 * with the region first, then lists the places again (`relistAfterReparent`).
 */
export async function updateRegionFields(tx: RegionTx, regionId: number, fields: RegionFields): Promise<boolean> {
  await refuseClosedParent(tx, fields.parentRegionId);
  const setClauses: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of FIELD_COLUMNS) {
    if (fields[key] === undefined) continue;
    values.push(fields[key]);
    setClauses.push(`${column} = $${values.length}`);
  }
  if (setClauses.length === 0) return true;
  values.push(regionId);
  const result = await tx.query(`
    UPDATE regions
    SET ${setClauses.join(', ')}
    WHERE id = $${values.length}
    RETURNING id
  `, values);
  return result.rows.length > 0;
}

/** Rename a region. */
export async function setRegionName(tx: RegionTx, regionId: number, name: string): Promise<void> {
  await tx.query('UPDATE regions SET name = $1 WHERE id = $2', [name, regionId]);
}

/**
 * Move a region under another parent. The region is read locked, so a second
 * move of it waits and lists the places again from the parent this one wrote.
 */
export async function setRegionParent(tx: RegionTx, regionId: number, parentRegionId: number | null): Promise<void> {
  await holdViewTree(tx, 'SELECT world_view_id FROM regions WHERE id = $1', [regionId]);
  const before = await tx.query<{ parent_region_id: number | null }>(
    'SELECT parent_region_id FROM regions WHERE id = $1 FOR UPDATE', [regionId],
  );
  await refuseClosedParent(tx, parentRegionId);
  await tx.query('UPDATE regions SET parent_region_id = $1 WHERE id = $2', [parentRegionId, regionId]);
  await relistAfterReparent(tx, regionId, [before.rows[0]?.parent_region_id ?? null, parentRegionId]);
}

/**
 * A region moved under another parent, with the divisions `movedDivisions`
 * that went from one parent to the other beside it: the regions above it on
 * one side only, before or after, now hold other bricks (those above both
 * keep theirs, unless divisions moved: a cut on the old parent arrives whole
 * on the new one, so those above both are read again too), so every place
 * another view's hand placement lists in them
 * or in the region's branch, every place placed by hand in them, and every
 * place another view's hand placement puts on the ground that moved, listed
 * there or not yet, is listed again (ADR-0219 decision 7). Called once the
 * edit has moved everything, in its transaction.
 */
export async function relistAfterReparent(
  tx: RegionTx, regionId: number, parents: Array<number | null>, movedDivisions: readonly number[] = [],
): Promise<void> {
  if (parents[0] === parents[1]) return;
  // Held already where the edit locked the region; taken here for an edit that moved it unlocked.
  await holdViewTree(tx, 'SELECT world_view_id FROM regions WHERE id = $1', [regionId]);
  const listed = await tx.query<{ places: number[] }>(`
    WITH RECURSIVE chain (side, id) AS (
      SELECT s.side, s.id FROM unnest($1::int[]) WITH ORDINALITY AS s(id, side) WHERE s.id IS NOT NULL
      UNION
      SELECT c.side, r.parent_region_id FROM regions r JOIN chain c ON r.id = c.id WHERE r.parent_region_id IS NOT NULL),
    changed (id) AS (
      SELECT id FROM chain GROUP BY id HAVING count(DISTINCT side) = 1 OR cardinality($3::int[]) > 0),
    branch (id) AS (
      SELECT $2::int
      UNION
      SELECT r.id FROM regions r JOIN branch b ON r.parent_region_id = b.id)
    SELECT ARRAY(
      SELECT esr.experience_id FROM experience_shape_regions esr
       WHERE esr.basis = 'named'
         AND (esr.region_id IN (SELECT id FROM changed) OR esr.region_id IN (SELECT id FROM branch))
      UNION
      SELECT er.experience_id FROM experience_regions er
       WHERE er.assignment_type = 'manual' AND er.region_id IN (SELECT id FROM changed)
      UNION
      SELECT unnest(hand_placed_over(
        ARRAY(SELECT b.division_id FROM region_bricks(ARRAY[$2::int]) b) || $3::int[],
        (SELECT r.world_view_id FROM regions r WHERE r.id = $2)))
      ORDER BY 1) AS places
  `, [parents, regionId, movedDivisions]);
  const places = listed.rows[0]?.places ?? [];
  if (places.length > 0) await tx.query('SELECT refresh_place_named_regions($1::int[])', [places]);
}

/**
 * Move every child of `fromParentId` under `toParentId` (null makes them
 * roots), and answer how many moved. With `worldViewId`, only the children in
 * that world view.
 */
export async function moveChildRegions(
  tx: RegionTx,
  fromParentId: number,
  toParentId: number | null,
  worldViewId?: number,
): Promise<number> {
  const result = worldViewId === undefined
    ? await tx.query('UPDATE regions SET parent_region_id = $1 WHERE parent_region_id = $2', [toParentId, fromParentId])
    : await tx.query(
      'UPDATE regions SET parent_region_id = $1 WHERE parent_region_id = $2 AND world_view_id = $3',
      [toParentId, fromParentId, worldViewId],
    );
  return result.rowCount ?? 0;
}

/** One end of a region's period as an admin gives it: a year, and a month and a day where known. */
export interface RegionPeriodEnd { year: number; month: number | null; day: number | null }

/** A region's period: when it began and when it ended, each null where none is said (#2891). */
export interface RegionPeriod { from: RegionPeriodEnd | null; until: RegionPeriodEnd | null }

/** What a period's write did: closed the region, opened it again, or only dated it. */
export type PeriodWritten = 'closed' | 'reopened' | 'dated';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** An end's date in a refusal, to its precision: "1 Jan 2027", "Jan 2027", "2027". */
function endWords(end: RegionPeriodEnd): string {
  if (end.month === null) return String(end.year);
  const month = `${SHORT_MONTHS[end.month - 1]} ${end.year}`;
  return end.day === null ? month : `${end.day} ${month}`;
}

/**
 * Give the region `regionId` its period, the one writer of its columns
 * (#2891, ADR-0219 decision 6, ADR-0225 decisions 36 and 41): South Sudan
 * from 9 July 2011, open; Artsakh until 1 January 2024. An end closes the
 * region as an entity, replaced by a change of country or power: it is kept
 * with its ticks, and none is moved to the region that holds its ground
 * today (`moveViewTicks`, `retireRegions`, `tick_havens()`). Closing records
 * the change (`region_changes`, replaced and closed, by `decidedBy`), places
 * again in the view the places it held by their ground, since a closed region
 * holds no derived placement, and asks a curator where each place put in it
 * by hand goes now, offering the open region of the view that holds its divisions
 * (ADR-0219 decision 7). An end emptied opens the region again: the places it
 * held are placed again, the question its closing asked about a hand
 * placement is withdrawn, and its change stays as the history of the closing. Refused with 409, in words, having written nothing: an end whose
 * day has not come (`regions_end_come`), an end before the beginning, a
 * closing of a region that still holds an open region, and an opening of one
 * under a closed region.
 */
export async function setRegionPeriod(
  tx: RegionTx, regionId: number, period: RegionPeriod, decidedBy: number | null,
): Promise<PeriodWritten> {
  const region = await lockRegion<{ name: string; world_view_id: number; parent_region_id: number | null; ended: boolean }>(
    tx, regionId, 'name, world_view_id, parent_region_id, ended',
  );
  if (!region) throw createError(`Region ${regionId} not found`, 404);
  const { from, until } = period;
  const { rows: [dates] } = await tx.query<{ from_first: number | null; until_first: number | null; until_last: number | null; today: number }>(`
    SELECT date_first($1::int, $2::smallint, $3::smallint, NULL) AS from_first,
           date_first($4::int, $5::smallint, $6::smallint, NULL) AS until_first,
           date_last($4::int, $5::smallint, $6::smallint, NULL) AS until_last,
           current_day_index() AS today
  `, [from?.year ?? null, from?.month ?? null, from?.day ?? null, until?.year ?? null, until?.month ?? null, until?.day ?? null]);
  if (until && dates.until_first! > dates.today) {
    throw createError(`An end can be entered once its day has come. ${region.name}'s end, ${endWords(until)}, is still ahead.`, 409);
  }
  if (dates.from_first !== null && dates.until_last !== null && dates.from_first > dates.until_last) {
    throw createError(`${region.name} cannot end before it begins.`, 409);
  }
  const closing = until !== null && !region.ended;
  if (closing) {
    const open = await tx.query<{ name: string }>(
      'SELECT c.name FROM regions c WHERE c.parent_region_id = $1 AND NOT c.ended ORDER BY c.name, c.id', [regionId],
    );
    if (open.rows.length > 0) {
      throw createError(
        `${region.name} holds regions that are still open: ${open.rows.slice(0, 5).map((row) => row.name).join(', ')}. `
        + 'Close them or move them out first.',
        409,
      );
    }
  }
  await tx.query(`
    UPDATE regions
       SET from_year = $2, from_month = $3, from_day = $4, from_span = NULL, from_circa = false,
           from_property = NULL, from_statement = NULL,
           ended = $5::int IS NOT NULL,
           until_year = $5, until_month = $6, until_day = $7, until_span = NULL, until_circa = false,
           until_property = NULL, until_statement = NULL
     WHERE id = $1
  `, [regionId, from?.year ?? null, from?.month ?? null, from?.day ?? null, until?.year ?? null, until?.month ?? null, until?.day ?? null]);
  if (closing) {
    await closeRegionPlacements(tx, regionId, region, decidedBy);
    return 'closed';
  }
  if (until === null && region.ended) {
    await refuseClosedParent(tx, region.parent_region_id);
    await placeAgainOnGround(tx, regionId, region.world_view_id);
    return 'reopened';
  }
  return 'dated';
}

/**
 * The placements of the region `regionId` as it closes (`setRegionPeriod`):
 * the change recorded with the divisions it held; each place put in it by
 * hand asked where it goes now (one an earlier edit asked keeps that
 * question, its name and change, and offers the closing's regions in place
 * of the closed one, which can hold it no more), kept on it meanwhile with the listings it
 * had in the other views, which follow nothing until the answer
 * (`refresh_place_named_regions()`), with the open region of the view that
 * holds all of its divisions offered (`covering_regions()`, Azerbaijan for
 * Artsakh), or, where none holds them, the regions above it
 * (`region_offers()`); and each place it held by its ground, or listed
 * through another view's hand placement, placed again, now that placement
 * and covers leave it out.
 */
async function closeRegionPlacements(
  tx: RegionTx, regionId: number, region: { name: string; world_view_id: number }, decidedBy: number | null,
): Promise<void> {
  const { rows: [change] } = await tx.query<{ id: number }>(`
    INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id, decided_by, decided_at, division_ids)
    SELECT r.world_view_id, r.id, r.name, 'replaced', 'closed', NULL, $2, clock_timestamp(),
           ARRAY(SELECT DISTINCT b.division_id FROM region_bricks(ARRAY[r.id]) b ORDER BY 1)
      FROM regions r WHERE r.id = $1
    RETURNING id
  `, [regionId, decidedBy]);
  const { rows: [held] } = await tx.query<{ placed: number[]; derived: number[] }>(`
    SELECT ARRAY(SELECT er.experience_id FROM experience_regions er
                  WHERE er.region_id = $1 AND er.assignment_type = 'manual' ORDER BY 1) AS placed,
           ARRAY(SELECT esr.experience_id FROM experience_shape_regions esr WHERE esr.region_id = $1
                 UNION SELECT er.experience_id FROM experience_regions er
                        WHERE er.region_id = $1 AND er.assignment_type <> 'manual'
                 ORDER BY 1) AS derived
  `, [regionId]);
  const places = [...new Set([...held.placed, ...held.derived])].sort((a, b) => a - b);
  if (places.length === 0) return;
  await tx.query('SELECT lock_place_regions($1::int[])', [places]);
  if (held.placed.length > 0) {
    await tx.query(`
      WITH holders AS (
        SELECT ARRAY(SELECT c.cover FROM covering_regions(ARRAY[$1::int], $2) c ORDER BY c.cover) AS ids),
      offers AS (
        SELECT CASE WHEN cardinality(h.ids) > 0 THEN h.ids ELSE region_offers($1, '{}') END AS ids FROM holders h)
      UPDATE experience_regions er
         SET former_region_name = CASE WHEN er.offered_region_ids IS NULL THEN $3 ELSE er.former_region_name END,
             former_change_id = CASE WHEN er.offered_region_ids IS NULL THEN $4 ELSE er.former_change_id END,
             offered_region_ids = CASE WHEN er.offered_region_ids IS NULL THEN offers.ids
               ELSE ARRAY(SELECT u.id FROM unnest(er.offered_region_ids || offers.ids) WITH ORDINALITY AS u(id, ord)
                           WHERE u.id <> $1 GROUP BY u.id ORDER BY min(u.ord)) END
        FROM offers
       WHERE er.region_id = $1 AND er.assignment_type = 'manual'
    `, [regionId, region.world_view_id, region.name, change.id]);
  }
  await tx.query('SELECT refresh_place_shape_regions($1::int[], $2)', [places, region.world_view_id]);
  await tx.query('SELECT refresh_place_regions($1::int[], $2)', [places, region.world_view_id]);
  await tx.query('SELECT refresh_place_named_regions($1::int[])', [places]);
}

/**
 * The places of the region `regionId`, opened again, placed again as they
 * would have been had it never closed: each place put in it by hand, whose
 * question its closing asked is withdrawn, so that its listings in the other
 * views follow its placement again; each place whose point, outline or line, or whose kind record's
 * point, meets its outline; and each place another view's hand placement puts
 * on its divisions (`hand_placed_over()`), which the closing placed again too.
 */
async function placeAgainOnGround(tx: RegionTx, regionId: number, worldViewId: number): Promise<void> {
  const { rows: [held] } = await tx.query<{ places: number[] }>(`
    SELECT ARRAY(
      SELECT er.experience_id FROM experience_regions er WHERE er.region_id = $1 AND er.assignment_type = 'manual'
      UNION
      SELECT e.id FROM experiences e JOIN regions r ON r.id = $1
       WHERE r.geom IS NOT NULL AND e.merged_into_id IS NULL
         AND (ST_Intersects(r.geom, e.location) OR ST_Intersects(r.geom, e.boundary) OR ST_Intersects(r.geom, e.path))
      UNION
      SELECT m.experience_id FROM source_records m JOIN regions r ON r.id = $1
       WHERE r.geom IS NOT NULL AND m.kind_id IS NOT NULL AND m.admission <> 'refused'
         AND ST_Intersects(r.geom, m.reported_location)
      UNION
      SELECT unnest(hand_placed_over(ARRAY(SELECT DISTINCT b.division_id FROM region_bricks(ARRAY[$1::int]) b), $2))
      ORDER BY 1) AS places
  `, [regionId, worldViewId]);
  if (held.places.length === 0) return;
  await tx.query('SELECT lock_place_regions($1::int[])', [held.places]);
  // Only the question a closing of this region asked: one an earlier edit
  // asked, kept through the closing, still waits for its answer.
  await tx.query(`
    UPDATE experience_regions er
       SET former_region_name = NULL, former_change_id = NULL, offered_region_ids = NULL
     WHERE er.region_id = $1 AND er.assignment_type = 'manual'
       AND er.former_change_id IN (SELECT c.id FROM region_changes c WHERE c.region_id = $1 AND c.act = 'closed')
  `, [regionId]);
  await tx.query('SELECT refresh_place_shape_regions($1::int[], $2)', [held.places, worldViewId]);
  await tx.query('SELECT refresh_place_regions($1::int[], $2)', [held.places, worldViewId]);
  await tx.query('SELECT refresh_place_named_regions($1::int[])', [held.places]);
}

/**
 * Why an edit that would move the ticks on closed regions was refused
 * (ADR-0219 decision 6, #2891): a closed region keeps its visits, and none is
 * carried to the region that holds its ground today. A region's delete (or a
 * merge, a flatten, a prune that deletes it): "Travellers marked Artsakh
 * visited, and it is closed. A closed region keeps its visits, so it cannot
 * be deleted." Its world view's deletion: "… Deleting this world view would
 * lose those visits, so it was not deleted."
 */
function closedKeepsItsVisits(names: readonly string[], deleting: 'region' | 'view'): string {
  const one = names.length === 1;
  const more = names.length > 5 ? ` and ${(names.length - 5).toLocaleString('en')} more` : '';
  const pronoun = one ? 'it' : 'they';
  const why = deleting === 'view'
    ? 'Deleting this world view would lose those visits, so it was not deleted.'
    : `A closed region keeps its visits, so ${pronoun} cannot be deleted.`;
  return `Travellers marked ${names.slice(0, 5).join(', ')}${more} visited, and ${one ? 'it is' : 'they are'} closed. ${why}`;
}

declare const retiringRegions: unique symbol;

/** The hand placements on one region an edit deletes, and the region S they go to. */
interface PlacementMove {
  regionId: number;
  regionName: string;
  /** The change recorded for the region, which an asked placement keeps (#2832). */
  changeId: number;
  successorId: number;
  /** S holds the same bricks as the region, so the placement still says what it said. */
  plain: boolean;
}

/** A region an edit deletes that travellers ticked, and the places its ticks may go (ADR-0219 decision 6). */
interface TickedRetiring {
  regionId: number;
  regionName: string;
  changeId: number;
  /** S, the nearest region above it that the edit keeps; null where there is none. */
  successorId: number | null;
  /** The land was handed to S, and S holds the same bricks as the region. */
  same: boolean;
  /** The region of another world view its ticks go to where S does not do (`tick_havens()`). */
  haven: TickHaven | null;
  /** The divisions it held, its ground, as the change records them. */
  divisions: readonly number[];
}

/**
 * The regions an edit is about to delete, read by `retireRegions` before the
 * edit moves a member or a child, and the only thing `deleteRegions` takes:
 * a delete with no record of the change, or with the hand placements or the
 * ticks on it left to the cascade, cannot be written.
 */
export interface RetiringRegions {
  readonly ids: readonly number[];
  readonly moves: readonly PlacementMove[];
  readonly ticks: readonly TickedRetiring[];
  readonly places: readonly number[];
  readonly [retiringRegions]: true;
}

/** What an edit inside a view does with the regions it deletes (ADR-0219 decision 6). */
export interface RegionChange {
  act: Extract<RegionChangeAct, 'deleted' | 'merged' | 'flattened' | 'pruned'>;
  /**
   * The edit hands each region's land to the nearest region above it that it
   * keeps (a merge's target, a flatten's parent, a delete that moves the
   * children and the members up). False where the land goes with the region
   * (a branch deleted): a placement there then never moves plainly.
   */
  landHanded: boolean;
  /**
   * Divisions the edit gives the region kept whole that the regions going did
   * not hold whole (a flatten that matches a division to a descendant that
   * had none, or absorbs a descendant's cut as the whole division): the
   * regions above them hold more. Naming one they held as well only reads
   * its places again.
   */
  gainedDivisions?: readonly number[];
  decidedBy: number | null;
}

/**
 * Read the regions an edit will delete, before it moves anything, and record
 * the change (ADR-0219 decisions 6 and 7). Each region goes to S, the nearest
 * region above it that the edit keeps; a `region_changes` row records it with
 * the divisions it held. A curator's hand placement on one of them moves to S
 * when `deleteRegions` runs: plainly where S holds the same bricks and the
 * land was handed to it (a single child merged into its parent), and
 * otherwise with the region's name and the regions offered in its place, for
 * a curator to answer in the review queue (Senegal merged into Senegambia).
 * A traveller's tick on one of them moves too (`deleteRegions`), and where
 * S may not say what it said, a region of another world view of the same
 * ground is read here, while the region still holds its members. Refused,
 * before any write of the edit, where a placement or a tick would have
 * nowhere to go: a placement on a root region no edit hands its land to, and
 * a tick on one that no other view holds either (`tick_havens()`); and where
 * a tick would leave a closed region, which keeps its visits (#2891).
 */
export async function retireRegions(
  tx: RegionTx,
  regionIds: readonly number[],
  change: RegionChange,
): Promise<RetiringRegions> {
  const ids = [...new Set(regionIds)];
  // The views' trees, then the regions, then the places' keys: the order a
  // curator's hand placement takes them in (`assignExperienceToRegion`), so
  // one that made a row manual after this read would be taken by the cascade,
  // unmoved, and neither waits for the other in a cycle (db/locks.ts).
  await holdViewTree(tx, 'SELECT DISTINCT world_view_id FROM regions WHERE id = ANY($1)', [ids]);
  await tx.query('SELECT id FROM regions WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids]);
  // The walk up ends at a bound, as `region_offers()` does: a parent link that
  // loops among the regions going (one stored as its own parent) leaves them
  // no S, and a hand placement there is refused below.
  const gone = await tx.query<{
    id: number; name: string; world_view_id: number; ended: boolean; successor: number | null; placed: number[]; listed: number[];
  }>(`
    WITH RECURSIVE up (id, ancestor, depth) AS (
      SELECT r.id, r.parent_region_id, 1 FROM regions r WHERE r.id = ANY($1) AND r.parent_region_id IS NOT NULL
      UNION ALL
      SELECT up.id, r.parent_region_id, up.depth + 1 FROM up JOIN regions r ON r.id = up.ancestor
       WHERE up.ancestor = ANY($1) AND r.parent_region_id IS NOT NULL AND up.depth < 32)
    SELECT r.id, r.name, r.world_view_id, r.ended,
           (SELECT up.ancestor FROM up WHERE up.id = r.id AND NOT up.ancestor = ANY($1)
             ORDER BY up.depth LIMIT 1) AS successor,
           ARRAY(SELECT er.experience_id FROM experience_regions er
                  WHERE er.region_id = r.id AND er.assignment_type = 'manual' ORDER BY 1) AS placed,
           ARRAY(SELECT esr.experience_id FROM experience_shape_regions esr
                  WHERE esr.region_id = r.id AND esr.basis = 'named' ORDER BY 1) AS listed
      FROM regions r WHERE r.id = ANY($1) ORDER BY r.id
  `, [ids]);

  const stranded = gone.rows.filter((row) => row.placed.length > 0 && row.successor === null);
  if (stranded.length > 0) {
    const names = stranded.map((row) => row.name).join(', ');
    throw createError(
      `Records are placed by hand in ${names}, and this change would leave no region to hold them. `
      + 'Place them elsewhere first.',
      409,
    );
  }

  // Whether each region S takes the land of holds the same bricks, read
  // before anything moves, for the hand placements and the ticks on it.
  const ticked = new Set(await tickedRegions(tx, ids));
  const closed = gone.rows.filter((row) => row.ended && ticked.has(row.id)).map((row) => row.name);
  if (closed.length > 0) throw createError(closedKeepsItsVisits(closed, 'region'), 409);
  const sameOf = new Map<number, boolean>();
  for (const row of gone.rows) {
    if ((row.placed.length === 0 && !ticked.has(row.id)) || row.successor === null || !change.landHanded) continue;
    sameOf.set(row.id, (await tx.query<{ same: boolean }>(
      'SELECT regions_hold_same_bricks($1, $2) AS same', [row.id, row.successor],
    )).rows[0].same);
  }
  const askedElsewhere = gone.rows.filter((row) => ticked.has(row.id) && !sameOf.get(row.id));
  const havens = await tickHavens(tx, askedElsewhere.map((row) => row.id), gone.rows[0]?.world_view_id ?? 0);
  const homeless = askedElsewhere.filter((row) => row.successor === null && !havens.has(row.id));
  if (homeless.length > 0) {
    throw createError(
      `Travellers marked ${homeless.map((row) => row.name).join(', ')} visited, and this change would leave no region `
      + 'to hold their visits. No other world view holds the same ground, so the change was not made.',
      409,
    );
  }

  // Dated by the clock, not by the transaction's start: a placement committed
  // after this edit began and before its lock is moved by it, and its card
  // dates the change after the placement.
  const recorded = await tx.query<{ id: number; region_id: number; division_ids: number[] }>(`
    INSERT INTO region_changes (world_view_id, region_id, region_name, kind, act, successor_region_id, decided_by, decided_at, division_ids)
    SELECT r.world_view_id, r.id, r.name, 'redrawn', $3, s.successor, $4, clock_timestamp(),
           ARRAY(SELECT DISTINCT b.division_id FROM region_bricks(ARRAY[r.id]) b ORDER BY 1)
      FROM unnest($1::int[], $2::int[]) AS s(id, successor)
      JOIN regions r ON r.id = s.id
    RETURNING id, region_id, division_ids
  `, [gone.rows.map((row) => row.id), gone.rows.map((row) => row.successor), change.act, change.decidedBy]);
  const changeOf = new Map(recorded.rows.map((row) => [row.region_id, row]));

  const moves: PlacementMove[] = [];
  const ticks: TickedRetiring[] = [];
  for (const row of gone.rows) {
    const recordedChange = changeOf.get(row.id)!;
    if (ticked.has(row.id)) {
      ticks.push({
        regionId: row.id, regionName: row.name, changeId: recordedChange.id, successorId: row.successor,
        same: sameOf.get(row.id) ?? false, haven: havens.get(row.id) ?? null, divisions: recordedChange.division_ids,
      });
    }
    if (row.placed.length === 0 || row.successor === null) continue;
    moves.push({
      regionId: row.id, regionName: row.name, changeId: recordedChange.id, successorId: row.successor,
      plain: sameOf.get(row.id) ?? false,
    });
  }
  // A place placed by hand in two regions that go to one S keeps one row
  // there, the first moved: the plain move first, so whether it is asked
  // about never hangs on the order the regions were read in (by id, above).
  moves.sort((a, b) => Number(b.plain) - Number(a.plain) || a.regionId - b.regionId);
  // The places moved, and those another view's hand placement lists in a
  // region deleted: the cascade takes that row, and the covering region of
  // this view is read again once the edit is done. Where the land goes with
  // the regions, the regions above them hold less: the places placed by hand
  // in those, and those another view's hand placement puts on the land that
  // goes, wherever this view lists them, are read again too; so where the
  // edit gives the regions kept divisions the regions going never held.
  const gained = change.gainedDivisions ?? [];
  const shrunk = change.landHanded && gained.length === 0 ? [] : (await tx.query<{ places: number[] }>(`
    WITH RECURSIVE up (id) AS (
      SELECT r.parent_region_id FROM regions r WHERE r.id = ANY($1) AND r.parent_region_id IS NOT NULL
      UNION
      SELECT r.parent_region_id FROM regions r JOIN up ON r.id = up.id WHERE r.parent_region_id IS NOT NULL)
    SELECT ARRAY(
      SELECT er.experience_id FROM experience_regions er
       WHERE er.assignment_type = 'manual' AND er.region_id IN (SELECT id FROM up) AND NOT er.region_id = ANY($1)
      UNION
      SELECT unnest(hand_placed_over(ARRAY(SELECT b.division_id FROM region_bricks($1::int[]) b) || $2::int[],
                                     (SELECT r.world_view_id FROM regions r WHERE r.id = ($1::int[])[1])))
      ORDER BY 1) AS places
  `, [ids, gained])).rows[0]?.places ?? [];
  const places = [...new Set([...gone.rows.flatMap((row) => [...row.placed, ...row.listed]), ...shrunk])].sort((a, b) => a - b);
  if (places.length > 0) await tx.query('SELECT lock_place_regions($1::int[])', [places]);
  return { ids, moves, ticks, places } as unknown as RetiringRegions;
}

/**
 * Delete the regions `retireRegions` read. Each hand placement on them moves
 * to its S first, in this transaction, so the cascade never takes it: a
 * place already placed by hand in S keeps that one row, which lists what both
 * did while it is asked about, and a row that is not
 * a plain move keeps the name of the region it was made on, the change that
 * moved it, and the regions
 * now offered in its place (`region_offers()`), read once the regions are
 * deleted, so a region above that held ground only through them is not
 * offered. A row already asked about stays asked on a plain move too, with
 * its offers read again from S, so S is never offered as a move into itself.
 * Their children, if any are left, become roots (ON DELETE SET NULL). The
 * places moved, and those another view's hand placement listed in a region
 * deleted, are listed again (`refresh_place_named_regions()`); a placement a
 * curator is asked about keeps its own list (`listed_region_ids`) until the answer.
 */
export async function deleteRegions(tx: RegionTx, retiring: RetiringRegions): Promise<void> {
  const ids = [...retiring.ids];
  await moveTicks(tx, await tickMovesOf(tx, retiring.ticks, ids), ids);
  const asked: number[] = [];
  for (const move of retiring.moves) {
    // One the curator is asked about in S answers for both, so it goes on
    // listing the place where the row that goes did.
    await tx.query(`
      WITH gone AS (
        DELETE FROM experience_regions old USING experience_regions er
         WHERE old.region_id = $1 AND old.assignment_type = 'manual'
           AND er.experience_id = old.experience_id AND er.region_id = $2 AND er.assignment_type = 'manual'
        RETURNING er.id AS kept, old.listed_region_ids AS listed)
      UPDATE experience_regions er
         SET listed_region_ids = ARRAY(SELECT DISTINCT r FROM unnest(er.listed_region_ids || gone.listed) AS r ORDER BY r)
        FROM gone WHERE er.id = gone.kept AND er.offered_region_ids IS NOT NULL
    `, [move.regionId, move.successorId]);
    await tx.query(`
      DELETE FROM experience_regions er
       USING experience_regions old
       WHERE old.region_id = $1 AND old.assignment_type = 'manual'
         AND er.experience_id = old.experience_id AND er.region_id = $2
    `, [move.regionId, move.successorId]);
    // A place a curator refused in S is asked about even on a plain move:
    // the two words disagree, and readers do not find it in S meanwhile.
    const moved = await tx.query<{ id: number; asked: boolean }>(`
      WITH moving AS (
        SELECT er.id, $3 AND NOT EXISTS (SELECT 1 FROM experience_rejections rej
                                          WHERE rej.experience_id = er.experience_id AND rej.region_id = $2) AS plain
          FROM experience_regions er
         WHERE er.region_id = $1 AND er.assignment_type = 'manual')
      UPDATE experience_regions er
         SET region_id = $2,
             former_region_name = CASE WHEN m.plain THEN er.former_region_name ELSE COALESCE(er.former_region_name, $4) END,
             former_change_id = CASE WHEN m.plain THEN er.former_change_id ELSE COALESCE(er.former_change_id, $5) END,
             offered_region_ids = CASE WHEN m.plain AND er.offered_region_ids IS NULL THEN NULL ELSE '{}'::int[] END
        FROM moving m
       WHERE er.id = m.id
      RETURNING er.id, er.offered_region_ids IS NOT NULL AS asked
    `, [move.regionId, move.successorId, move.plain, move.regionName, move.changeId]);
    asked.push(...moved.rows.filter((row) => row.asked).map((row) => row.id));
  }
  await tx.query('DELETE FROM regions WHERE id = ANY($1)', [ids]);
  // Offered once the regions are gone: a region above S that held ground only
  // through one of them is no longer placeable, and is not offered.
  if (asked.length > 0) {
    await tx.query(
      "UPDATE experience_regions SET offered_region_ids = region_offers(region_id, '{}') WHERE id = ANY($1::int[])", [asked],
    );
  }
  if (retiring.places.length > 0) {
    await tx.query('SELECT refresh_place_named_regions($1::int[])', [[...retiring.places]]);
  }
}

/**
 * Where the ticks on each region an edit deletes go (ADR-0219 decision 6),
 * read once the edit has moved its children and members, before the
 * regions are deleted. To S plainly where it still counts the tick: S holds
 * the same bricks and was handed the land (a single child merged into its
 * parent), or S is a leaf once the edit is done (a flatten, Tuscany and
 * Umbria merged into one leaf). Otherwise to the region of another world view
 * of the same bricks, plainly (the Administrative Toscana when the Wikivoyage
 * Tuscany goes). Otherwise to S, a lighter tick that asks (Tuscany divided
 * in three under Central Italy). Where there is no S, to the region of
 * another view that holds its ground (`retireRegions` refused the edit where
 * there is none). A region with no bricks never moves plainly: no bricks say
 * that S is the same ground.
 */
async function tickMovesOf(tx: RegionTx, ticked: readonly TickedRetiring[], ids: number[]): Promise<TickMove[]> {
  const moves: TickMove[] = [];
  for (const tick of ticked) {
    const known = { from: tick.regionId, formerName: tick.regionName, changeId: tick.changeId, divisions: tick.divisions };
    const grounded = tick.divisions.length > 0;
    if (tick.successorId === null) {
      const haven = tick.haven!;
      moves.push({ ...known, to: haven.haven, plain: grounded && (haven.same || haven.counted), counted: haven.counted });
      continue;
    }
    const counted = (await tx.query<{ leaf: boolean }>(
      'SELECT NOT EXISTS (SELECT 1 FROM regions c WHERE c.parent_region_id = $1 AND NOT c.id = ANY($2::int[])) AS leaf',
      [tick.successorId, ids],
    )).rows[0].leaf;
    if (grounded && (tick.same || counted)) {
      moves.push({ ...known, to: tick.successorId, plain: true, counted });
    } else if (tick.haven?.same) {
      moves.push({ ...known, to: tick.haven.haven, plain: true, counted: tick.haven.counted });
    } else {
      moves.push({ ...known, to: tick.successorId, plain: false, counted });
    }
  }
  return moves;
}

/** A ticked region of a world view about to be deleted, and the region of another view its ticks go to. */
interface ViewTick { regionId: number; name: string; closed: boolean; haven: TickHaven | null }

/**
 * The regions of the world view `worldViewId` that travellers ticked, each
 * with the region of another public view its ticks go to when the view is
 * deleted (`tick_havens()`), none where no other view holds its ground. Read
 * by the delete's preview, which names the regions that would stop it, and
 * by the delete itself, which `hold`s the view's regions and their ticks, so
 * a tick made meanwhile waits and finds its region gone.
 */
export async function viewTickHavens(
  client: Pick<PoolClient, 'query'>, worldViewId: number, hold: boolean,
): Promise<ViewTick[]> {
  const regions = await client.query<{ id: number; name: string; ended: boolean }>(
    `SELECT r.id, r.name, r.ended FROM regions r WHERE r.world_view_id = $1 ORDER BY r.id${hold ? ' FOR UPDATE OF r' : ''}`,
    [worldViewId],
  );
  const ticked = new Set(await tickedRegions(client, regions.rows.map((row) => row.id), hold));
  const rows = regions.rows.filter((row) => ticked.has(row.id));
  const havens = await tickHavens(client, rows.map((row) => row.id), worldViewId);
  return rows.map((row) => ({ regionId: row.id, name: row.name, closed: row.ended, haven: havens.get(row.id) ?? null }));
}

/**
 * Before the world view `worldViewId` is deleted, in the delete's
 * transaction, its view tree held: move every tick on its regions to the
 * region of another public view that holds the same ground (ADR-0219
 * decisions 4 and 6, ADR-0247), plainly where it holds the same bricks or
 * is a leaf of its view, and otherwise as a lighter tick that keeps the
 * region's name and is offered the regions under its new one on that ground
 * (the view's own changes go with it). Refused with 409, having moved
 * nothing, where a ticked region has no such region: the Wikivoyage Caucasus,
 * which the Administrative view splits between Europe and Asia; and where a
 * ticked region is closed, whose tick is never carried to the region that
 * holds its ground today (#2891).
 */
export async function moveViewTicks(tx: RegionTx, worldViewId: number): Promise<void> {
  await holdWorldViewTree(tx, worldViewId);
  const ticks = await viewTickHavens(tx, worldViewId, true);
  const closed = ticks.filter((tick) => tick.closed).map((tick) => tick.name);
  if (closed.length > 0) {
    throw createError(closedKeepsItsVisits(closed, 'view'), 409);
  }
  const homeless = ticks.filter((tick) => tick.haven === null);
  if (homeless.length > 0) {
    const named = homeless.slice(0, 5).map((tick) => tick.name).join(', ');
    const rest = homeless.length > 5 ? ` and ${(homeless.length - 5).toLocaleString('en')} more` : '';
    throw createError(
      `Travellers marked ${named}${rest} visited, and no other world view holds the same ground. `
      + 'Deleting this world view would lose those visits, so it was not deleted.',
      409,
    );
  }
  if (ticks.length === 0) return;
  const bricks = await tx.query<{ region_id: number; divisions: number[] }>(`
    SELECT b.region_id, array_agg(DISTINCT b.division_id ORDER BY b.division_id) AS divisions
      FROM region_bricks($1::int[]) b GROUP BY b.region_id
  `, [ticks.map((tick) => tick.regionId)]);
  const groundOf = new Map(bricks.rows.map((row) => [row.region_id, row.divisions]));
  await moveTicks(tx, ticks.map((tick) => {
    const haven = tick.haven!;
    return {
      from: tick.regionId, to: haven.haven, plain: haven.same || haven.counted, counted: haven.counted,
      formerName: tick.name, changeId: null, divisions: groundOf.get(tick.regionId) ?? [],
    };
  }), []);
}

/**
 * Save an outline an admin drew, with the hull drawn beside it where one was.
 * `isCustomBoundary` says whether the shape is drawn rather than derived.
 *
 * A region that holds no division is its drawing alone, so no bricks say
 * whether the new outline is the same ground (ADR-0219 decisions 6 and 7):
 * every hand placement on it is asked about again, keeping its region and
 * offering the regions under and above it.
 */
export async function saveDrawnOutline(
  tx: RegionTx,
  regionId: number,
  outline: { geometryJson: string; isCustomBoundary: boolean; hullJson?: string },
): Promise<void> {
  // The region before its placements, as `retireRegions` takes it: a hand
  // placement committed meanwhile is read here and asked about.
  await lockRegion(tx, regionId, 'id');
  const placed = await tx.query<{ experience_id: number }>(`
    SELECT er.experience_id FROM experience_regions er
     WHERE er.region_id = $1 AND er.assignment_type = 'manual'
       AND NOT EXISTS (SELECT 1 FROM region_bricks(ARRAY[$1::int]))
  `, [regionId]);
  if (placed.rows.length > 0) {
    await tx.query('SELECT lock_place_regions($1::int[])', [placed.rows.map((row) => row.experience_id)]);
    await tx.query(`
      UPDATE experience_regions er
         SET former_region_name = COALESCE(er.former_region_name, r.name),
             offered_region_ids = region_offers(r.id, '{}')
        FROM regions r
       WHERE r.id = $1 AND er.region_id = r.id AND er.assignment_type = 'manual'
    `, [regionId]);
  }
  if (outline.hullJson) {
    await tx.query(`
      UPDATE regions
      SET geom = validate_multipolygon(ST_GeomFromGeoJSON($1)),
          is_custom_boundary = $2,
          hull_geom = validate_multipolygon(ST_GeomFromGeoJSON($3))
      WHERE id = $4
    `, [outline.geometryJson, outline.isCustomBoundary, outline.hullJson, regionId]);
    return;
  }
  await tx.query(`
    UPDATE regions
    SET geom = validate_multipolygon(ST_GeomFromGeoJSON($1)),
        is_custom_boundary = $2
    WHERE id = $3
  `, [outline.geometryJson, outline.isCustomBoundary, regionId]);
}

/**
 * Clear a region's own cached geometry, so the next world-view run recomputes
 * it — for a *structural* change, the one kind the database cannot see.
 *
 * A member edit needs no call: a write to region_members clears the regions
 * whose union it changed, in the same statement (ADR-0068). A region changing
 * parents, or a branch deleted, writes neither a member nor a geometry while
 * changing what a parent's union holds — one loses a child, another gains it —
 * so the writer names those parents itself: updateRegion and deleteRegion,
 * and the import review's reparent, merge, remove, dismiss, prune and smart
 * flatten. A parent's union holds a hand-drawn child too, since it collects
 * every child that has geometry, so relying on the moved region's own row to
 * reach its parent would fail for a drawn one.
 *
 * The walk upward is not here. Nulling geom is itself a write to regions.geom,
 * so trg_regions_geom_invalidates_parent carries it to the derived ancestors,
 * inside this statement (ADR-0035).
 *
 * Skips a hand-drawn boundary (is_custom_boundary): its shape is drawn, not
 * derived, and resetRegionToMembers is the explicit way to drop it (#283).
 *
 * It runs in the transaction of the change it answers for, so the clearing
 * commits or rolls back with it (#1026). A lock timeout or a deadlock is not
 * swallowed: it has aborted the transaction, and the change fails whole rather
 * than landing with a parent left outside the next run's closure (#689).
 */
export async function invalidateRegionGeometry(tx: RegionTx, regionId: number): Promise<void> {
  await tx.query(`
    UPDATE regions
    SET geom = NULL,
        geom_3857 = NULL,
        geom_simplified_low = NULL,
        geom_simplified_medium = NULL
    WHERE id = $1
      AND is_custom_boundary IS NOT TRUE
  `, [regionId]);
}
