/**
 * Region Assignment Service
 *
 * Places every place in the regions its ground lies in, and writes from there
 * the regions it is in (ADR-0197, ADR-0232 decision 5).
 *
 * Two statements of the database, in one transaction. `refresh_place_shape_regions()`
 * writes where each place's ground lies (`experience_shape_regions`): the
 * regions holding its coordinate, the leaves its own outline and its own line
 * lie in, the leaf nearest ground no leaf holds, and for a record of
 * shape none the leaves of its kind records' points (ADR-0207), each leaf with
 * the regions above it, and no country a source names (ADR-0252).
 * `refresh_place_regions()` then writes each place's rows,
 * its parts' included, from those, reading no geometry: the one statement of
 * which regions a place is in and whether a reader finds it there
 * (`db/init/09-placement.sql`).
 *
 * An admin starts it from the Region Assignment panel, and the backend itself
 * for a world view whose regions changed (`regionChangePlacement.ts`, #494).
 */

import { Operation } from '../operationProgress.js';
import type { PoolClient } from 'pg';
import type { AssignmentStatus, PlacementCounts } from '../../api/responses/admin.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { MEMBERSHIPS, placeHoldsKindSql } from '../../db/membership.js';
import { madeOfSql } from '../../db/placeWholes.js';
import { shareViewTrees } from '../../db/regionWriter.js';

/**
 * A rebuild narrowed to one source ($2) is narrowed to the places that source
 * has a membership on: a place belongs to no source (ADR-0084).
 */
const ONE_SOURCE_PLACES = `(SELECT experience_id FROM ${MEMBERSHIPS} WHERE source_id = $2)`;
/**
 * Those places and their parts (ADR-0100): a part carries no membership of its
 * whole's kind, so the World Heritage source's rebuild reaches the Temple of
 * Karnak through Ancient Thebes. The refresh adds the wholes they are parts of.
 */
const ONE_SOURCE_PLACED = madeOfSql(`ARRAY${ONE_SOURCE_PLACES}`);

export interface AssignmentProgress {
  cancel: boolean;
  /** The status endpoint answers this word, so its type is the answer's. */
  status: NonNullable<AssignmentStatus['status']>;
  statusMessage: string;
  /** Rows of where the places' ground lies, written or removed. */
  groundRows: number;
  /** Rows of the regions the places are in, written or removed. */
  placeRows: number;
  errors: number;
  /** An admin pressed while the backend's own run was under way: it places now, whatever it would have waited for. */
  pressed?: boolean;
  /** The step the run is on, of the two, and how long it has run (#1356). */
  operation: Operation;
}

const LOG_PREFIX = '[Region Assignment]';

/** The rebuild's steps, as its progress counts them (#1356). */
const STEP = { ground: 1, places: 2 } as const;

// Track running assignment operations
export const runningAssignments = new Map<number, AssignmentProgress>();

/** Whether this process is placing the places of the world view now, for an admin or after a change of its regions. */
export function isAssigning(worldViewId: number): boolean {
  const progress = runningAssignments.get(worldViewId);
  return progress !== undefined && !['complete', 'failed', 'cancelled'].includes(progress.status);
}

/**
 * An admin's press while the world view is being placed: true where a run is
 * under way, which then answers the press. The backend's own run may still be
 * asking whether to go on, and a press is asked to place now.
 */
export function joinAssignment(worldViewId: number): boolean {
  if (!isAssigning(worldViewId)) return false;
  runningAssignments.get(worldViewId)!.pressed = true;
  return true;
}

/** Mark progress as cancelled if its `cancel` flag is set; returns true when cancelled. */
function checkCancelled(progress: AssignmentProgress): boolean {
  if (!progress.cancel) return false;
  progress.status = 'cancelled';
  // The rebuild is one transaction, rolled back on a cancel.
  progress.statusMessage = 'Cancelled; the assignments from before stand.';
  return true;
}

/**
 * Where these points would be placed, in every public world view with
 * geometry: the regions placement would give each, by the database's one rule
 * (`point_regions()`, which places a place's coordinate), with each region's
 * and world view's name, the smallest region first — the one a reader names,
 * never the continent above a country that holds a point no leaf does.
 * Nothing is written: a review card asks it of a coordinate a source proposes
 * (#2203), and a world view nobody is shown is never asked, so it can neither
 * name itself nor its regions there.
 */
export async function regionsHoldingPoints(
  points: ReadonlyArray<{ id: number; lon: number; lat: number }>,
): Promise<Array<{ pointId: number; worldViewId: number; worldView: string; regionId: number; region: string }>> {
  if (points.length === 0) return [];
  const views = await pool.query<{ id: number; name: string }>(`
    SELECT w.id, w.name FROM world_views w
     WHERE w.is_public AND EXISTS (SELECT 1 FROM regions r WHERE r.world_view_id = w.id AND r.geom IS NOT NULL)
     ORDER BY w.id`);
  const answers = await Promise.all(views.rows.map(async (view) => {
    const placed = await pool.query<{ point_id: number; region_id: number; region: string }>(`
      SELECT h.point_id, r.id AS region_id, r.name AS region
        FROM point_regions(
               $2::int[],
               ARRAY(SELECT ST_SetSRID(ST_MakePoint(t.lon, t.lat), 4326)
                       FROM unnest($3::float8[], $4::float8[]) WITH ORDINALITY AS t(lon, lat, n) ORDER BY t.n),
               $1) h
        JOIN regions r ON r.id = h.region_id
       ORDER BY h.point_id, r.geom_area_km2 NULLS LAST, r.id
    `, [view.id, points.map(p => p.id), points.map(p => p.lon), points.map(p => p.lat)]);
    return placed.rows.map(row => ({
      pointId: row.point_id, worldViewId: view.id, worldView: view.name, regionId: row.region_id, region: row.region,
    }));
  }));
  return answers.flat();
}

/**
 * Step 1: where each place's ground lies in this world view
 * (`refresh_place_shape_regions()`), every place, else the source's places
 * and their parts. Each basis reads geometry, which is why only placement
 * writes these rows.
 */
async function placeGround(
  client: PoolClient,
  worldViewId: number,
  sourceId: number | undefined,
  progress: AssignmentProgress,
): Promise<void> {
  progress.statusMessage = 'Finding the regions each place\'s ground lies in...';
  progress.operation.step(STEP.ground, 'Finding the regions each place\'s ground lies in');
  const places = sourceId ? ONE_SOURCE_PLACED : 'NULL';
  const result = await client.query<{ written: number }>(
    `SELECT refresh_place_shape_regions(${places}, $1) AS written`,
    sourceId ? [worldViewId, sourceId] : [worldViewId],
  );
  progress.groundRows = result.rows[0]?.written ?? 0;
  // A placement of every place lists the hand-placed ones again in every other
  // world view (ADR-0219 decision 7): a member this view gained or lost moves
  // the region covering theirs.
  if (!sourceId) {
    const named = await client.query<{ written: number }>('SELECT refresh_place_named_regions(NULL) AS written');
    progress.groundRows += named.rows[0]?.written ?? 0;
  }
  progress.operation.advance(progress.groundRows);
}

/**
 * Step 2: each place's rows from where its ground and its parts' ground lie
 * (`refresh_place_regions()`, ADR-0197), with the wholes they are parts of.
 */
async function writePlaceRegions(
  client: PoolClient,
  worldViewId: number,
  sourceId: number | undefined,
  progress: AssignmentProgress,
): Promise<void> {
  progress.status = 'denormalizing';
  progress.statusMessage = 'Writing each place\'s regions from where it lies...';
  progress.operation.step(STEP.places, 'Writing each place\'s regions from where it lies');
  const places = sourceId ? ONE_SOURCE_PLACED : 'NULL';
  const result = await client.query<{ written: number }>(
    `SELECT refresh_place_regions(${places}, $1) AS written`,
    sourceId ? [worldViewId, sourceId] : [worldViewId],
  );
  progress.placeRows = result.rows[0]?.written ?? 0;
  progress.operation.advance(progress.placeRows);
}

/**
 * The rebuild's steps, on the transaction the caller opened: where each
 * place's ground lies, each place's regions from there, and the world view's
 * stamp. Answers `cancelled` when a cancel stopped it between two steps, and
 * `not-due` where `stillDue` says no, for the caller to roll back.
 */
async function rebuild(
  client: PoolClient,
  worldViewId: number,
  sourceId: number | undefined,
  progress: AssignmentProgress,
  stillDue?: StillDue,
): Promise<'placed' | 'cancelled' | 'not-due'> {
  // Every view's tree before the places' keys, as a hand placement takes them:
  // the run writes rows naming regions of this view and, placing every place,
  // of every other, so a region edit waits for it before it locks a region
  // rather than in a cycle with it, and reads what it committed (db/locks.ts, #2833).
  await shareViewTrees(client);
  // The changes of regions this rebuild reads: those committed by now, before
  // the first outline is read. They are named by their rows, so one committed
  // from here on keeps its mark, and a rollback keeps them all (ADR-0323). One
  // source's places are not the view's, so its rebuild answers no change.
  const read = sourceId ? [] : (await client.query<{ id: string }>(
    'SELECT id FROM region_change_marks WHERE world_view_id = $1', [worldViewId])).rows.map(mark => mark.id);
  // Asked with the trees held: an edit this rebuild waited for may have cleared an outline since the caller looked.
  // A press during the wait or the question is the answer to it.
  if (stillDue && !progress.pressed && !await stillDue(client) && !progress.pressed) return 'not-due';
  if (!sourceId) await client.query('DELETE FROM region_change_marks WHERE id = ANY($1::bigint[])', [read]);
  await placeGround(client, worldViewId, sourceId, progress);
  if (checkCancelled(progress)) return 'cancelled';

  await writePlaceRegions(client, worldViewId, sourceId, progress);
  // A press during the last step is honoured too: the rebuild is one
  // transaction, so stopping before the commit costs nothing.
  if (checkCancelled(progress)) return 'cancelled';

  await client.query(
    'UPDATE world_views SET last_assignment_at = NOW() WHERE id = $1',
    [worldViewId]
  );
  return 'placed';
}

/** Asked on the rebuild's own transaction, once no region's tree can change under it: whether to go on. */
export type StillDue = (client: PoolClient) => Promise<boolean>;

/**
 * Place every place of a world view (or one source's places) in the regions
 * its ground lies in, and write its rows from there (ADR-0197, ADR-0232
 * decision 5).
 *
 * One transaction (#1152). A reader goes on seeing the assignments from
 * before until the new ones commit, and a cancel, a failure or a restart
 * leaves them as they were: a world view is never left without the automatic
 * assignments it had, with nothing to say so.
 *
 * @param worldViewId - The world view to assign experiences within
 * @param sourceId - Optional: only assign experiences from this source
 * @param stillDue - Optional: a run nobody pressed for starts only where this says so; else it leaves
 *   everything, the status an earlier run left included, as it was
 */
export async function assignExperiencesToRegions(
  worldViewId: number,
  sourceId?: number,
  stillDue?: StillDue,
): Promise<AssignmentProgress> {
  // Check if already running for this world view
  if (isAssigning(worldViewId)) throw new Error('Assignment already in progress for this world view');

  const progress: AssignmentProgress = {
    cancel: false,
    status: 'assigning',
    statusMessage: 'Starting...',
    groundRows: 0,
    placeRows: 0,
    errors: 0,
    operation: new Operation(`${LOG_PREFIX} World view ${worldViewId}:`, Object.keys(STEP).length),
  };
  const earlier = runningAssignments.get(worldViewId);
  runningAssignments.set(worldViewId, progress);

  let client: PoolClient | undefined;
  let unusable: Error | undefined;
  try {
    const sourceSuffix = sourceId ? ` (source ${sourceId})` : '';
    progress.operation.note(`Starting${sourceSuffix}`);

    client = await pool.connect();
    await client.query('BEGIN');
    const came = await rebuild(client, worldViewId, sourceId, progress, stillDue);
    if (came === 'not-due') {
      // Before the rollback, so a press during it starts a run of its own.
      if (earlier) runningAssignments.set(worldViewId, earlier);
      else runningAssignments.delete(worldViewId);
      unusable = await rollbackQuietly(client);
      progress.operation.finish('its regions changed again meanwhile, so the next look takes it up');
      return progress;
    }
    if (came === 'cancelled') {
      unusable = await rollbackQuietly(client);
      progress.operation.finish('cancelled; rolled back, the assignments from before stand');
      return progress;
    }
    await client.query('COMMIT');

    progress.status = 'complete';
    progress.statusMessage = `Complete: ${progress.groundRows} ground rows and ${progress.placeRows} place rows written or removed`;

    progress.operation.finish(progress.statusMessage);

    return progress;

  } catch (err) {
    // A client whose ROLLBACK also failed is destroyed rather than pooled.
    if (client) unusable = await rollbackQuietly(client);
    progress.status = 'failed';
    progress.statusMessage = 'Region assignment failed, and the assignments from before stand; the server log has the cause.';
    progress.errors++;
    progress.operation.finish('failed; rolled back, the assignments from before stand');
    console.error('[Region Assignment] World view %d failed:', worldViewId, err);
    throw err;
  } finally {
    client?.release(unusable);
    // The finished run's progress stays until the next start replaces it: a
    // panel that followed the run finds its closing line however long its tab
    // was throttled, so a status of none can only mean the server does not
    // know of the run — it was restarted under it (#1152).
  }
}

/**
 * Get assignment status for a world view
 */
export function getAssignmentStatus(worldViewId: number): AssignmentProgress | null {
  return runningAssignments.get(worldViewId) || null;
}

/**
 * Cancel running assignment
 */
export function cancelAssignment(worldViewId: number): boolean {
  const progress = runningAssignments.get(worldViewId);
  if (progress && isAssigning(worldViewId)) {
    progress.cancel = true;
    progress.statusMessage = 'Cancelling...';
    progress.operation.cancel();
    return true;
  }
  return false;
}

/**
 * How many places each region of a world view holds: the places a list can
 * offer, with a kind of their own. A serial site's part holds rows too
 * (ADR-0197) and is counted through its site.
 */
export async function getExperienceCountsByRegion(
  worldViewId: number,
  sourceId?: number
): Promise<PlacementCounts> {
  const result = await pool.query(`
    SELECT
      r.id as region_id,
      r.name as region_name,
      COUNT(er.experience_id) as count
    FROM regions r
    LEFT JOIN experience_regions er ON r.id = er.region_id
      AND ${placeHoldsKindSql('er.experience_id')}
      ${sourceId ? `AND er.experience_id IN ${ONE_SOURCE_PLACES}` : ''}
    WHERE r.world_view_id = $1
    GROUP BY r.id, r.name
    HAVING COUNT(er.experience_id) > 0
    ORDER BY count DESC
  `, sourceId ? [worldViewId, sourceId] : [worldViewId]);

  return result.rows.map(row => ({
    regionId: row.region_id,
    regionName: row.region_name,
    count: parseInt(row.count),
  }));
}
