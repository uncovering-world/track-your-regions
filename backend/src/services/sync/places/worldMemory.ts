/**
 * ADR-0175 decision 6: what a place source's world tier keeps from one run to
 * the next, so a run that cannot read a signal admits by what was last read
 * rather than by nothing.
 *
 * - The bars a run admitted by are the run's own, with the pool they were
 *   measured on (`experience_sync_pools`, `experience_sync_bars`). A run that
 *   reads no readership year takes the readers' bars of the source's last live
 *   run that read one, and names that run. The surroundings pool the run's
 *   surroundings tier was measured in is kept beside them, its size and year
 *   alone, so a pool that grows with a kind's classes leaves a trace (#3095).
 * - Each membership's readers and guide's mark are the crowding step's
 *   (`membership_fame`, ADR-0172), which already keeps a signal whose source is
 *   not in place as last measured. Only a signal it dated as read
 *   (`readers_read_at`, `guides_read_at`) is taken: the zero a membership is
 *   ranked at before its first reading is no reading.
 *
 * - Whether a place last stood in the surroundings tier by the venue test is
 *   the code and evidence its membership records (`standsByVenues`,
 *   ADR-0192), so a run
 *   whose layer keeps no venue keeps those places and no other.
 *
 * Every membership of the source is read, refused ones included: a place the
 * kind refused last time is judged again on what was last read of it, and
 * named by the tier that last admitted it, so its refusal carries this run's
 * reason (`WorldMemory.refused`, #2650).
 */

import type { AdmissionCode, AdmissionEvidence } from '@tyr/shared/admission';
import { pool } from '../../../db/index.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import type { SourceRecordsRow, MembershipFameRow } from '../../../db/schema.generated.js';
import { WORLD_FRAME } from './admissionRegister.js';
import { standsByVenues } from './surroundingsCut.js';
import type { WorldBars, WorldMemory } from './worldBars.js';
import type { SurroundingsPool } from './surroundingsPool.js';

/** A source's world tier across runs: what it last read, and where this run's bars are written. */
export interface WorldHistory {
  memory: WorldMemory;
  /** Write the bars this run admits by, with their pool, as the run's own. */
  keep(bars: WorldBars): Promise<void>;
  /** Write the surroundings pool this run measured its surroundings tier in, as the run's own (`keepSurroundingsPool`). */
  keepSurroundings(read: SurroundingsPool | null): Promise<void>;
}

/** A readership year in words, its first and last month (`2025-10 to 2026-09`), as its first days. */
const YEAR_IN_WORDS = /^(\d{4}-\d{2}) to (\d{4}-\d{2})$/;

/** The first days of a readership year's first and last month, or nulls where it is none. */
export function yearMonths(year: string | undefined): [string, string] | [null, null] {
  const months = year === undefined ? null : YEAR_IN_WORDS.exec(year);
  return months ? [`${months[1]}-01`, `${months[2]}-01`] : [null, null];
}

/** The readership year of a pool in words, read where it is stored (`experience_sync_pools`). */
export const yearInWordsSql = (pool: string) =>
  `to_char(${pool}.readers_from, 'YYYY-MM') || ' to ' || to_char(${pool}.readers_until, 'YYYY-MM')`;

/**
 * What the source's last runs read: the readers' bars of its last live run
 * that read a year (a preview's are its own), named by the run that read
 * them, and each membership's readers and guide's mark as last read.
 */
export async function readWorldMemory(sourceId: number): Promise<WorldMemory> {
  const log = await pool.query<{ log_id: number; readers: number; guided_readers: number; year: string }>(
    `SELECT COALESCE(p.readers_kept_from_sync_log_id, p.sync_log_id) AS log_id,
            r.value AS readers, g.value AS guided_readers, ${yearInWordsSql('p')} AS year
       FROM experience_sync_pools p
       JOIN experience_sync_logs l ON l.id = p.sync_log_id
       JOIN experience_sync_bars r ON r.sync_log_id = p.sync_log_id AND r.tier = p.tier AND r.signal = 'readers'
       JOIN experience_sync_bars g ON g.sync_log_id = p.sync_log_id AND g.tier = p.tier AND g.signal = 'guided_readers'
      WHERE l.source_id = $1 AND l.mode = 'live' AND p.tier = 'world' AND p.readers_from IS NOT NULL
      ORDER BY p.sync_log_id DESC LIMIT 1`,
    [sourceId],
  );
  const kept = log.rows[0];
  const signals = await pool.query<
    Pick<SourceRecordsRow, 'external_id'> & Pick<MembershipFameRow, 'readers' | 'guide_editions'>
    & { readers_read: boolean; guides_read: boolean }
  >(
    `SELECT m.external_id, f.readers, f.guide_editions,
            f.readers_read_at IS NOT NULL AS readers_read, f.guides_read_at IS NOT NULL AS guides_read
       FROM ${MEMBERSHIPS} m
       JOIN membership_fame f ON f.membership_id = m.id
      WHERE m.source_id = $1 AND (f.readers_read_at IS NOT NULL OR f.guides_read_at IS NOT NULL)`,
    [sourceId],
  );
  const readers = new Map<string, number>();
  const guided = new Map<string, boolean>();
  for (const signal of signals.rows) {
    if (signal.readers_read) readers.set(signal.external_id, signal.readers);
    if (signal.guides_read) guided.set(signal.external_id, signal.guide_editions >= WORLD_FRAME.guideEditions);
  }
  // What admitted the membership is its code and evidence (`admission_code`, `admission_evidence`, #2650);
  // the statement narrows to the codes the surroundings tier writes, `standsByVenues` reads them.
  const reasons = await pool.query<Pick<SourceRecordsRow, 'external_id' | 'admission_evidence'> & { admission_code: string | null }>(
    `SELECT m.external_id, m.admission_code, m.admission_evidence FROM ${MEMBERSHIPS} m
      WHERE m.source_id = $1 AND m.admission = 'admitted' AND m.tier = 'surroundings'
        AND m.admission_code IN ('admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread')`,
    [sourceId],
  );
  const venued = new Set(reasons.rows
    .filter((r) => standsByVenues({ code: r.admission_code as AdmissionCode, evidence: r.admission_evidence as AdmissionEvidence }))
    .map((r) => r.external_id));
  // The places the source holds refused, by the tier that last admitted them (#2650).
  const held = await pool.query<Pick<SourceRecordsRow, 'external_id' | 'tier'>>(
    `SELECT m.external_id, m.tier FROM ${MEMBERSHIPS} m WHERE m.source_id = $1 AND m.admission = 'refused'`,
    [sourceId],
  );
  const refused = { world: new Set<string>(), surroundings: new Set<string>() };
  for (const row of held.rows) refused[row.tier === 'surroundings' ? 'surroundings' : 'world'].add(row.external_id);
  const bars = kept
    ? { readers: kept.readers, guidedReaders: kept.guided_readers, year: kept.year, logId: kept.log_id }
    : null;
  return { bars, readers, guided, venued, refused };
}

/**
 * Write the bars a run admits by, with the pool they were measured on, as its
 * own (`experience_sync_pools`, `experience_sync_bars`); a run with no log has
 * nowhere to keep them. Written whole: a bar the run no longer holds goes.
 */
export async function keepWorldBars(logId: number | null, bars: WorldBars): Promise<void> {
  if (logId === null) return;
  const [from, until] = yearMonths(bars.year);
  const signals = [['editions', bars.editions], ['readers', bars.readers], ['guided_readers', bars.guidedReaders]]
    .filter((signal): signal is [string, number] => signal[1] !== null);
  await pool.query(
    `WITH kept AS (
       INSERT INTO experience_sync_pools (sync_log_id, tier, pool_size, readers_from, readers_until, readers_kept_from_sync_log_id)
       VALUES ($1, 'world', $2, $3::date, $4::date, $5)
       ON CONFLICT (sync_log_id, tier) DO UPDATE SET
         pool_size = EXCLUDED.pool_size, readers_from = EXCLUDED.readers_from,
         readers_until = EXCLUDED.readers_until, readers_kept_from_sync_log_id = EXCLUDED.readers_kept_from_sync_log_id
       RETURNING sync_log_id, tier
     ), dropped AS (
       DELETE FROM experience_sync_bars b USING kept
        WHERE b.sync_log_id = kept.sync_log_id AND b.tier = kept.tier AND b.signal <> ALL($6::text[])
     )
     INSERT INTO experience_sync_bars (sync_log_id, tier, signal, value)
     SELECT kept.sync_log_id, kept.tier, s.signal, s.value
       FROM kept, unnest($6::text[], $7::real[]) AS s(signal, value)
     ON CONFLICT (sync_log_id, tier, signal) DO UPDATE SET value = EXCLUDED.value`,
    [logId, bars.pool, from, until, bars.keptFrom ?? null, signals.map(([signal]) => signal), signals.map(([, value]) => value)],
  );
}

/**
 * Write the surroundings pool a run measured its surroundings tier in as the
 * run's own pool of that tier (`experience_sync_pools`, #3095): how many items
 * it read, and the readership year their readers were read over. The pool is
 * the pass's, read once, so every source that read it keeps the same row. No
 * bar goes with it, since each place's lines are read off its own
 * neighbours and kept on its record. A run with no log, or no pool read (the
 * live service, the tier switched off, no year of readers), keeps none.
 */
export async function keepSurroundingsPool(logId: number | null, read: SurroundingsPool | null): Promise<void> {
  if (logId === null || !read || read.unread !== undefined) return;
  const [from, until] = yearMonths(read.year);
  await pool.query(
    `INSERT INTO experience_sync_pools (sync_log_id, tier, pool_size, readers_from, readers_until)
     VALUES ($1, 'surroundings', $2, $3::date, $4::date)
     ON CONFLICT (sync_log_id, tier) DO UPDATE SET
       pool_size = EXCLUDED.pool_size, readers_from = EXCLUDED.readers_from, readers_until = EXCLUDED.readers_until`,
    [logId, read.rows.size, from, until],
  );
}

/** The source's world tier across runs, for its run with sync log `logId`. */
export async function worldHistory(sourceId: number, logId: number | null): Promise<WorldHistory> {
  return {
    memory: await readWorldMemory(sourceId),
    keep: (bars) => keepWorldBars(logId, bars),
    keepSurroundings: (read) => keepSurroundingsPool(logId, read),
  };
}
