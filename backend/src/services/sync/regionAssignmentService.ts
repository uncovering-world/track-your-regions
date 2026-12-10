/**
 * Region Assignment Service
 *
 * Places every place in the regions its ground lies in, and writes from there
 * the regions it is in (ADR-0197, ADR-0232 decision 5).
 *
 * Two statements of the database, in one transaction. `refresh_place_shape_regions()`
 * writes where each place's ground lies (`experience_shape_regions`): the
 * regions holding its coordinate, the leaves its own outline and its own line
 * lie in, the nearest leaf of each country its sources agree on that its
 * ground is not in (ADR-0251), the leaf nearest a coordinate no region holds,
 * and for a record of shape none the leaves of its kind records' points
 * (ADR-0207), each leaf with the regions above it. `refresh_place_regions()` then writes each place's rows,
 * its parts' included, from those, reading no geometry: the one statement of
 * which regions a place is in and whether a reader finds it there
 * (`db/init/09-placement.sql`). A curator's countries stand over the sources'
 * there (ADR-0251 decision 6), and what placement leaves to a curator about a
 * place's country is asked last (`borderQuestions.ts`, #2135).
 */

import { Operation } from '../operationProgress.js';
import type { PoolClient } from 'pg';
import type { AssignmentStatus, PlacementCounts } from '../../api/responses/admin.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { MEMBERSHIPS, placeHoldsKindSql } from '../../db/membership.js';
import { madeOfSql } from '../../db/placeWholes.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { askPlaceCountries } from './borderQuestions.js';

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
  /** The step the run is on, of the two, and how long it has run (#1356). */
  operation: Operation;
}

const LOG_PREFIX = '[Region Assignment]';

/** The rebuild's steps, as its progress counts them (#1356). */
const STEP = { ground: 1, places: 2 } as const;

// Track running assignment operations
export const runningAssignments = new Map<number, AssignmentProgress>();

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

/** The places a run or a curator has just moved, and their parts; the refresh adds the wholes they are parts of. */
const THESE_PLACED = madeOfSql('$2::int[]');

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
  // What the placement just written leaves to a curator about a place's
  // country (#2135): asked from where it put the places, in the same transaction.
  await askPlaceCountries(client, places, sourceId ? [worldViewId, sourceId] : [worldViewId]);
  progress.operation.advance(progress.placeRows);
}

/**
 * The rebuild's steps, on the transaction the caller opened: where each
 * place's ground lies, each place's regions from there, and the world view's
 * stamp. Answers false when a cancel stopped it between two steps, for the
 * caller to roll back.
 */
async function rebuild(
  client: PoolClient,
  worldViewId: number,
  sourceId: number | undefined,
  progress: AssignmentProgress,
): Promise<boolean> {
  // Every view's tree before the places' keys, as a hand placement takes them:
  // the run writes rows naming regions of this view and, placing every place,
  // of every other, so a region edit waits for it before it locks a region
  // rather than in a cycle with it, and reads what it committed (db/locks.ts, #2833).
  await shareViewTrees(client);
  await placeGround(client, worldViewId, sourceId, progress);
  if (checkCancelled(progress)) return false;

  await writePlaceRegions(client, worldViewId, sourceId, progress);
  // A press during the last step is honoured too: the rebuild is one
  // transaction, so stopping before the commit costs nothing.
  if (checkCancelled(progress)) return false;

  await client.query(
    'UPDATE world_views SET last_assignment_at = NOW() WHERE id = $1',
    [worldViewId]
  );
  return true;
}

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
 */
export async function assignExperiencesToRegions(
  worldViewId: number,
  sourceId?: number
): Promise<AssignmentProgress> {
  // Check if already running for this world view
  const existing = runningAssignments.get(worldViewId);
  if (existing && !['complete', 'failed', 'cancelled'].includes(existing.status)) {
    throw new Error('Assignment already in progress for this world view');
  }

  const progress: AssignmentProgress = {
    cancel: false,
    status: 'assigning',
    statusMessage: 'Starting...',
    groundRows: 0,
    placeRows: 0,
    errors: 0,
    operation: new Operation(`${LOG_PREFIX} World view ${worldViewId}:`, Object.keys(STEP).length),
  };
  runningAssignments.set(worldViewId, progress);

  let client: PoolClient | undefined;
  let unusable: Error | undefined;
  try {
    const sourceSuffix = sourceId ? ` (source ${sourceId})` : '';
    progress.operation.note(`Starting${sourceSuffix}`);

    client = await pool.connect();
    await client.query('BEGIN');
    if (!await rebuild(client, worldViewId, sourceId, progress)) {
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
  if (progress && !['complete', 'failed', 'cancelled'].includes(progress.status)) {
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

// =============================================================================
// Incremental Assignment
// =============================================================================

/**
 * Place a handful of places whose ground just moved: a run's moved places, a
 * curator's published coordinate.
 *
 * The full rebuild above answers "every place has moved" — the case where
 * region *geometry* changed. After a sync almost nothing has moved, and doing
 * the full rebuild would re-test every place of the world view for the sake of
 * a few and hold every automatic row of it for seconds rather than
 * milliseconds. The places given and their parts are placed again, and
 * `refresh_place_regions()` rewrites their rows with the wholes they are
 * parts of, in one transaction, so the brief absence between clearing and
 * reinserting is never observable. Answers how many place rows the refresh
 * wrote or removed.
 */
export async function assignRegionsForExperiences(
  experienceIds: number[],
  worldViewId: number,
): Promise<number> {
  if (experienceIds.length === 0) return 0;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Every view's tree first, as the full run takes it (`rebuild`, #2833).
    await shareViewTrees(client);
    const params = [worldViewId, experienceIds];
    await client.query(`SELECT refresh_place_shape_regions(${THESE_PLACED}, $1)`, params);
    const refreshed = await client.query<{ written: number }>(
      `SELECT refresh_place_regions(${THESE_PLACED}, $1) AS written`, params,
    );
    await askPlaceCountries(client, THESE_PLACED, params);
    await client.query('COMMIT');
    return refreshed.rows[0]?.written ?? 0;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** World views assignment can actually place anything in. */
export async function worldViewsWithGeometry(): Promise<number[]> {
  // Wikivoyage has no geometry, so running assignment there would clear rows
  // and rebuild nothing. Asking the data rather than naming ids keeps that
  // true as world views come and go.
  const result = await pool.query(
    `SELECT DISTINCT world_view_id FROM regions WHERE geom IS NOT NULL ORDER BY 1`);
  return result.rows.map(r => r.world_view_id as number);
}
