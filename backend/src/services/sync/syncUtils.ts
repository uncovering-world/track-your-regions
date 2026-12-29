/**
 * Shared sync utilities
 *
 * Common database operations used by the UNESCO, museum, landmark and worship
 * sync services. The object upsert — the place, its membership and the hold —
 * lives in `experienceUpsert.ts` and is re-exported here, so every service keeps
 * one import for what a run writes.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import type { ComponentItems } from '../../api/responses/admin.js';
import type { ClosedSyncStatus } from '@tyr/shared/runStatuses';
import { pool } from '../../db/index.js';
import type { CheckValue, ExperienceSyncLogsRow } from '../../db/schema.generated.js';
import type { PaidQuestions } from '../ai/paidQuestions.js';
import type { LiveRequests } from '../liveRequests.js';
import {
  ORPHANED_RUN_MARKER,
  stoppedByRestartSql,
} from './syncLogMarkers.js';
import { openRunLog } from '../dumps/runInputs.js';

export {
  upsertExperienceRecord,
  type ExperienceUpsertParams,
  type UpsertOutcome,
} from './experienceUpsert.js';

// =============================================================================
// Sync Log Operations
// =============================================================================

/**
 * Create a new sync log entry with status 'running'.
 *
 * `passLogId` is the log of the first run of the pass this run is part of
 * (ADR-0132), or null for the first run and for a run that shares no gather.
 */
export async function createSyncLog(
  sourceId: number,
  triggeredBy: number | null,
  isDryRun: boolean = false,
  passLogId: number | null = null,
): Promise<number> {
  // Written holding the swap lock, with the dump dates of the copies the run
  // reads, so no copy is swapped in under a run that has started (#2415).
  return openRunLog(async client => {
    const result = await client.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, triggered_by, status, mode, pass_log_id)
       VALUES ($1, $2, 'running', $3, $4)
       RETURNING id`,
      [sourceId, triggeredBy, isDryRun ? 'preview' : 'live', passLogId]
    );
    return result.rows[0].id;
  });
}

/**
 * Where a running run stands, as its log row carries it (#1131): the phase,
 * the panel's line and object, how far through its items it is, and the
 * running counts, which go to the same total_* columns the close writes.
 */
export interface SyncLogProgress {
  phase: CheckValue<'experience_sync_logs', 'phase'>;
  statusMessage: string;
  currentItem: string;
  done: number;
  total: number;
  created: number;
  updated: number;
  unchanged: number;
  missing: number;
  curatedConflicts: number;
  held: number;
  filtered: number;
  errors: number;
}

/**
 * Write a running run's progress to its log row, and stamp `progress_at`.
 *
 * Only a running row: a write still in flight when the run closes its row
 * finds the status moved and touches nothing, so it can never put a running
 * count back over the figures the close wrote. `status` is not written here,
 * so the status-move guard never fires on it. Answers whether the row took it.
 */
export async function writeSyncLogProgress(logId: number, snapshot: SyncLogProgress): Promise<boolean> {
  const result = await pool.query(
    `UPDATE experience_sync_logs SET
      phase = $2,
      status_message = $3,
      current_item = $4,
      progress_done = $5,
      progress_total = $6,
      total_created = $7,
      total_updated = $8,
      total_unchanged = $9,
      total_missing = $10,
      total_curated_conflicts = $11,
      total_held = $12,
      total_filtered = $13,
      total_errors = $14,
      progress_at = NOW()
     WHERE id = $1 AND status = 'running'`,
    [logId, snapshot.phase, snapshot.statusMessage, snapshot.currentItem, snapshot.done,
     snapshot.total, snapshot.created, snapshot.updated, snapshot.unchanged, snapshot.missing,
     snapshot.curatedConflicts, snapshot.held, snapshot.filtered, snapshot.errors],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * Put the closing line of a completed run back on its closed row, once the
 * steps after the run have added what they did to it (`afterRun`). A run that
 * failed or was cancelled closed on a line of its progress, and keeps it.
 */
export async function writeClosingLine(logId: number, line: string): Promise<void> {
  await pool.query(
    "UPDATE experience_sync_logs SET status_message = $2 WHERE id = $1 AND status IN ('success', 'partial')",
    [logId, line],
  );
}

/**
 * Put what a run's paid questions cost on its closed row again, once the steps
 * after it have asked theirs (`afterRun`): `paid` is the run's and theirs together. A row no writer
 * could close stays without, as every run a restart stopped does.
 */
export async function writePaidQuestions(logId: number, paid: PaidQuestions): Promise<void> {
  await pool.query("UPDATE experience_sync_logs SET paid_questions = $2 WHERE id = $1 AND status <> 'running'", [logId, JSON.stringify(paid)]);
}

export interface SyncLogStats {
  fetched: number;
  created: number;
  updated: number;
  unchanged: number;
  missing: number;
  curatedConflicts: number;
  /** Rows holding a change the gate kept out, counted beside their own bucket, `unchanged` or `updated` (#523, #1719). */
  held: number;
  filtered: number;
  errors: number;
  detectionSkippedReason?: string | null;
  /**
   * Why the run marked none of the contents its objects stopped holding — the
   * works floor (ADR-0044). A run carrying one is `partial`, never `success`.
   */
  withdrawalSkippedReason?: string | null;
  /** Why the admission sweep delisted nothing this run's rule would have (ADR-0024, #751). */
  admissionSweepSkippedReason?: string | null;
  /** What the run asked outside services, by host (ADR-0303). */
  liveRequests?: LiveRequests;
  /** What its paid questions cost, by model. */
  paidQuestions?: PaidQuestions;
}

/**
 * Update a sync log entry with final status and stats. A source's last run is
 * its newest live, closed log (`lastLiveRunSql`), so nothing else is written.
 */
export async function updateSyncLog(
  logId: number,
  status: ClosedSyncStatus,
  stats: SyncLogStats,
  errorDetails?: unknown[],
): Promise<void> {
  await pool.query(
    `UPDATE experience_sync_logs SET
      completed_at = NOW(),
      status = $2,
      total_fetched = $3,
      total_created = $4,
      total_updated = $5,
      total_errors = $6,
      error_details = $7,
      total_unchanged = $8,
      total_missing = $9,
      total_curated_conflicts = $10,
      detection_skipped_reason = $11,
      total_filtered = $12,
      total_held = $13,
      withdrawal_skipped_reason = $14,
      admission_sweep_skipped_reason = $15,
      live_requests = $16,
      paid_questions = $17
     WHERE id = $1`,
    [logId, status, stats.fetched, stats.created, stats.updated, stats.errors,
     errorDetails ? JSON.stringify(errorDetails) : null,
     stats.unchanged, stats.missing, stats.curatedConflicts,
     stats.detectionSkippedReason ?? null, stats.filtered, stats.held,
     stats.withdrawalSkippedReason ?? null, stats.admissionSweepSkippedReason ?? null,
     stats.liveRequests ? JSON.stringify(stats.liveRequests) : null,
     stats.paidQuestions ? JSON.stringify(stats.paidQuestions) : null]
  );
}

/** A source's newest run as the status endpoint reads it (`readLatestSyncLog`). */
export type LatestSyncLogRow = Pick<ExperienceSyncLogsRow,
  'id' | 'status' | 'mode' | 'started_at' | 'completed_at' | 'phase' | 'status_message'
  | 'current_item' | 'progress_done' | 'progress_total' | 'progress_at' | 'total_fetched'
  | 'total_created' | 'total_updated' | 'total_unchanged' | 'total_missing'
  | 'total_curated_conflicts' | 'total_held' | 'total_filtered' | 'total_errors'> & {
  stopped_by_restart: boolean;
};

/**
 * The newest run of a source, previews included, or null for a source never
 * run: a run going on in another process, or the last one, whose row says how
 * far it got when a restart stopped it (#1131).
 */
export async function readLatestSyncLog(sourceId: number): Promise<LatestSyncLogRow | null> {
  const { rows } = await pool.query<LatestSyncLogRow>(
    `SELECT l.id, l.status, l.mode, l.started_at, l.completed_at, l.phase, l.status_message,
            l.current_item, l.progress_done, l.progress_total, l.progress_at, l.total_fetched,
            l.total_created, l.total_updated, l.total_unchanged, l.total_missing,
            l.total_curated_conflicts, l.total_held, l.total_filtered, l.total_errors,
            ${stoppedByRestartSql('l')} AS stopped_by_restart
       FROM experience_sync_logs l
      WHERE l.source_id = $1
      ORDER BY l.id DESC
      LIMIT 1`,
    [sourceId],
  );
  return rows[0] ?? null;
}

/**
 * The newest live, closed run of the source `source` is an alias of, as one
 * row of a `LEFT JOIN LATERAL ... ON true`: what the admin panel calls the
 * source's last run (`run_id`, `completed_at`, `status`; the id is named so it
 * never collides with the source's own). A preview synced nothing and is never
 * it, and a run still going is not one yet.
 */
export const lastLiveRunSql = (source: string): string => `(
  SELECT r.id AS run_id, r.completed_at, r.status FROM experience_sync_logs r
   WHERE r.source_id = ${source}.id AND r.mode = 'live' AND r.status <> 'running'
   ORDER BY r.id DESC LIMIT 1)`;

/**
 * Close the runs a dead process left `running`, at startup (#1131).
 *
 * Each is closed `failed` with the orphaned-run marker the review queue and
 * the run card read, and with how far it got: the counts and the phase its
 * progress writes left stand, and `total_fetched` becomes the items it had
 * been given, the figure a failed run closes with. A source's last run is read
 * from the log (`lastLiveRunSql`), so the card and the history agree.
 *
 * It closes every running row, which is right only while one backend process
 * runs the syncs: a second process starting would close the first's live runs.
 */
export async function closeOrphanedSyncLogs(): Promise<{ closed: number }> {
  const result = await pool.query(
    `UPDATE experience_sync_logs SET
       status = 'failed',
       completed_at = NOW(),
       error_details = jsonb_build_array($1::jsonb),
       total_fetched = COALESCE(progress_total, total_fetched)
     WHERE status = 'running'`,
    [JSON.stringify(ORPHANED_RUN_MARKER)],
  );
  return { closed: result.rowCount ?? 0 };
}

/** How a World Heritage run's components resolved to Wikidata items (#1269): the shape the run's details answer. */
export type ComponentItemsReport = ComponentItems;

/** Record the run's resolution of components on its own log row. */
export async function recordComponentItemsReport(logId: number, report: ComponentItemsReport): Promise<void> {
  await pool.query('UPDATE experience_sync_logs SET component_items = $2 WHERE id = $1', [logId, JSON.stringify(report)]);
}
