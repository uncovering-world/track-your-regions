/**
 * What a run's status may say and the moves it may make (#794, #2634). In the repository this is
 * packages/shared/src/runStatuses.ts (@tyr/shared/runStatuses), under the model's table names: a source's run is
 * `runs` (today experience_sync_logs) and a world view's import is `import_runs`. scripts/db-fields.mjs emits both
 * status CHECKs and guard_run_status_move() from here, so the schema keeps no copy written by hand (ADR-0065).
 */

/** How a run ended: what closes its row. */
export const CLOSED_RUN_STATUSES = ['success', 'partial', 'failed', 'cancelled'] as const;
export type ClosedRunStatus = (typeof CLOSED_RUN_STATUSES)[number];

/** `runs.status`: a run in flight, then how it ended. */
export const RUN_STATUSES = ['running', ...CLOSED_RUN_STATUSES] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/**
 * `import_runs.status`: fetching the source, matching its regions, waiting on an admin's review, or failed, as the
 * startup sweep marks a run a restart interrupted.
 */
export const IMPORT_RUN_STATUSES = ['running', 'matching', 'reviewing', 'failed'] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

/** A move of a run's status from one value to another; staying put is no move. */
export type RunStatusMove<S extends string> = readonly [from: S, to: S];

/**
 * The moves a run's `status` may make, table by table; the database refuses every other (guard_run_status_move()).
 *
 * - A run is opened `running` and closed with how it ended, and never runs again: the startup sweep would take it for
 *   a run a restart interrupted. One closed verdict is corrected: a restart that stopped a run while it placed what it
 *   moved marks it `partial` over its `success` (closeStoppedPlacements). A run is its own record, with no mirror on
 *   its source to fall out of step with, so no other closed verdict is rewritten.
 * - An import is `running` while the source is fetched, `matching` once its regions are written, and `reviewing`
 *   when matching is done; the startup sweep closes one in either of the first two `failed`. Nothing moves an import
 *   out of `reviewing` or `failed`.
 */
export const RUN_STATUS_MOVES = {
  runs: [
    ...CLOSED_RUN_STATUSES.map((to): RunStatusMove<RunStatus> => ['running', to]),
    ['success', 'partial'],
  ] as const satisfies readonly RunStatusMove<RunStatus>[],
  import_runs: [
    ['running', 'matching'],
    ['matching', 'reviewing'],
    ['running', 'failed'],
    ['matching', 'failed'],
  ] as const satisfies readonly RunStatusMove<ImportRunStatus>[],
};
export type RunTable = keyof typeof RUN_STATUS_MOVES;
