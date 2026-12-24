/**
 * What the backend writes as it boots, and the timers that keep writing
 * (#2966): the closers of what a previous process left running, the mark
 * that the review queue's kept admin keys are stale (ADR-0262), the
 * near-places pairing's drain, the placement of the world views whose regions
 * changed (#494), the component search over a new Wikidata copy
 * (#3138), the admin promotion, the standing sweep, the token cleanup and the
 * erasure of the accounts whose 14 days have passed (#1176). A read-only preview of a branch starts none of them
 * (`isReadOnlyPreview`): against the dev stack's database, a second process
 * would close the runs, builds and computations the stack's own processes are
 * running, and drain the stack's pairing with the branch's code.
 *
 * With `BOOT_TIMERS=off` the boot writes once and starts no timer (#2780).
 * The test stack sets it (`docker-compose.test.yml`): the database specs run
 * beside its backend on one database, and a drain on a timer would pair a
 * spec's places again and delete the pairs the spec wrote by hand.
 */

import type { Pool } from 'pg';
import { isReadOnlyPreview } from './config/previewMode.js';
import { loggedError } from './middleware/loggedError.js';

/** How often the near-places pairing drains the marks no run or publish drained (#1950). */
const PAIRING_DRAIN_MS = 5 * 60 * 1000;

/** Start the boot's writers, or nothing in a read-only preview; `env` is the process's own outside a spec. */
export async function startBootWriters(pool: Pool, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (isReadOnlyPreview(env)) {
    console.log('👀 Read-only preview: no startup writes, no pairing drain, no sweeps');
    return;
  }
  // A run the previous process was in the middle of is closed with how far it
  // got (#1131).
  const { closeOrphanedSyncLogs } = await import('./services/sync/syncUtils.js');
  const orphaned = await closeOrphanedSyncLogs();
  if (orphaned.closed > 0) {
    console.log(`🧹 Marked ${orphaned.closed} stale sync log(s) as failed`);
  }

  // A dump build whose process stopped beating (ADR-0101): the dump worker
  // runs them (ADR-0106) and closes its own on start; this closes the rest.
  const { closeOrphanedBuilds } = await import('./services/dumps/ledger.js');
  const orphanedBuilds = await closeOrphanedBuilds();
  if (orphanedBuilds > 0) {
    console.log(`🧹 Marked ${orphanedBuilds} stale dump build(s) as failed`);
  }

  // The same for a world view's geometry computation, which the dump worker
  // runs too (ADR-0122).
  const { closeOrphanedComputations } = await import('./controllers/worldView/computationLedger.js');
  const orphanedComputations = await closeOrphanedComputations();
  if (orphanedComputations > 0) {
    console.log(`🧹 Marked ${orphanedComputations} stale geometry computation(s) as failed`);
  }

  // The review queue's kept admin keys follow the union this process serves,
  // which a deploy may have changed without writing a table (ADR-0262).
  const { markKeptKeysStale } = await import('./controllers/experience/reviewQueueKept.js');
  await markKeptKeysStale();

  // Mark any orphaned import_runs as failed (e.g., from a previous server crash)
  const staleImportResult = await pool.query(
    `UPDATE import_runs SET status = 'failed', completed_at = NOW()
     WHERE status IN ('running', 'matching')`,
  );
  if (staleImportResult.rowCount && staleImportResult.rowCount > 0) {
    console.log(`🧹 Marked ${staleImportResult.rowCount} stale import run(s) as failed`);
  }

  const repeat = (work: () => Promise<void>, everyMs: number) => {
    if (env.BOOT_TIMERS !== 'off') setInterval(() => { void work(); }, everyMs);
  };

  // The places whose names, points or standing changed since the last drain are
  // paired with near places again, at startup and every few minutes, so a change
  // no run or publish drained — a curator's edit, a merge, a separation, a
  // writer's transaction that held its mark through the last drain — waits
  // minutes, not a person (#1950). The first drain after a change of the pairing
  // rule pairs the whole catalogue. Not awaited: boot never waits on it, and a
  // failure is the drain's to log.
  const { drainPairing, pairingSentence } = await import('./services/sync/mergeProposalFinder.js');
  const drainAndSay = async () => {
    const drain = await drainPairing();
    if (drain === null || drain.places > 0 || drain.wholeCatalogue) console.log(`🔗 ${pairingSentence(drain)}`);
  };
  void drainAndSay();
  repeat(drainAndSay, PAIRING_DRAIN_MS);

  // The places of a world view whose regions changed are placed again once its
  // outlines stand (ADR-0323). Not awaited, and it logs its own failures.
  const { REGION_CHANGES_EVERY_MS, placeChangedWorldViews } = await import('./services/sync/regionChangePlacement.js');
  void placeChangedWorldViews();
  repeat(placeChangedWorldViews, REGION_CHANGES_EVERY_MS);

  // A new Wikidata copy the dump worker swapped in is searched for the
  // components still without an item, once a copy (#3138). Not awaited, and
  // the search logs its own failure.
  const { NEW_COPY_EVERY_MS, searchComponentsOfNewCopy } = await import('./controllers/admin/newCopySearch.js');
  void searchComponentsOfNewCopy();
  repeat(searchComponentsOfNewCopy, NEW_COPY_EVERY_MS);

  // Promote the ADMIN_EMAIL account to admin on startup if it already exists.
  // This is also the backstop for accounts that predate ADMIN_EMAIL or that only
  // log in via the existing-user OAuth path (intentionally not re-checked on every
  // login to keep the hot path cheap). Best-effort: never block boot on it.
  const adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail) {
    try {
      const { findUserByEmail } = await import('./services/authService.js');
      const { maybePromoteToAdmin } = await import('./services/adminBootstrap.js');
      const existing = await findUserByEmail(adminEmail);
      if (existing) {
        await maybePromoteToAdmin(existing.id, existing.email!, existing.emailVerified);
      }
    } catch (err) {
      console.error('Startup admin promotion failed (continuing):', loggedError(err));
    }
  }

  // A place whose opening day has come stands from that day (#1719): the sweep
  // re-derives its standing at boot and every hour. Not awaited: boot never
  // waits on it, and a failure is the sweep's to log.
  const { STANDING_SWEEP_MS, sweepStanding } = await import('./services/standingSweep.js');
  void sweepStanding();
  repeat(sweepStanding, STANDING_SWEEP_MS);

  // An account whose owner asked for it to be deleted 14 days ago is erased, at
  // boot and every hour (#1176). Not awaited, and it logs its own failures.
  const { ERASURE_EVERY_MS, eraseDueAccounts } = await import('./services/accountDeletion.js');
  void eraseDueAccounts();
  repeat(eraseDueAccounts, ERASURE_EVERY_MS);

  // The expired and revoked refresh tokens and the expired links of the letters,
  // at boot and every six hours: a sign-up's link holds the address of somebody
  // who has no account, so a server restarted often must not keep it longer
  // (ADR-0310).
  const { deleteExpiredSignUpLinks } = await import('./services/signUpLinks.js');
  const { deleteExpiredResetLinks } = await import('./services/accountPassword.js');
  const cleanUpTokens = async () => {
    try {
      await pool.query('SELECT cleanup_refresh_tokens()');
      await deleteExpiredSignUpLinks();
      await deleteExpiredResetLinks();
      // Log only in development
      if (env.NODE_ENV !== 'production') {
        console.log('🧹 Auth token cleanup completed');
      }
    } catch (err) {
      console.error('Auth token cleanup failed:', loggedError(err));
    }
  };
  void cleanUpTokens();
  repeat(cleanUpTokens, 6 * 60 * 60 * 1000);
}
