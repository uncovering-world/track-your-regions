import { Pool } from 'pg';
import type { PoolClient, PoolConfig } from 'pg';
import { isReadOnlyPreview } from '../config/previewMode.js';
import { inRequestRead, REQUEST_READ_LIMIT_MS } from './requestReads.js';

/**
 * The pool's settings from the environment. A read-only preview (#2966) opens
 * every connection with `default_transaction_read_only`, so the database
 * itself refuses a write the code attempts, whichever path sends it.
 */
export function poolConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  return {
    host: env.DB_HOST || 'localhost',
    port: parseInt(env.DB_PORT || '5432'),
    database: env.DB_NAME || 'track_regions',
    user: env.DB_USER || 'postgres',
    password: env.DB_PASSWORD || 'postgres',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    ...(isReadOnlyPreview(env) ? { options: '-c default_transaction_read_only=on' } : {}),
  };
}

/** What `connect` hands its connection to where it is called with a callback, as `pool.query` calls it. */
type Connected = (err: Error | undefined, client: PoolClient | undefined, release: (release?: Error | boolean) => void) => void;

/**
 * The pool every query goes through. A request's read is given a connection of
 * a second pool, whose statements PostgreSQL cancels at `REQUEST_READ_LIMIT_MS`
 * (ADR-0296); everything else, one of this pool's own. `query` asks `connect`
 * for its connection, and a connection goes back to the pool it came from, so
 * the choice is made here alone.
 */
export class RequestAwarePool extends Pool {
  readonly requestReads: Pool;

  constructor(config: PoolConfig) {
    super(config);
    this.requestReads = new Pool({ ...config, statement_timeout: REQUEST_READ_LIMIT_MS });
    // The server closes idle connections when it restarts. The pool drops each
    // one and says so by an `error` event, which ends the process unless heard.
    for (const connections of [this, this.requestReads]) {
      connections.on('error', error => console.error('An idle database connection was lost: %s', error.message));
    }
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: Connected): void;
  override connect(callback?: Connected): Promise<PoolClient> | void {
    if (inRequestRead()) return callback ? this.requestReads.connect(callback) : this.requestReads.connect();
    return callback ? super.connect(callback) : super.connect();
  }

  override async end(): Promise<void> {
    await Promise.all([super.end(), this.requestReads.end()]);
  }
}

const pool: Pool = new RequestAwarePool(poolConfig());

// ADR-0064: every query is raw parameterized SQL on this pool, typed by the
// generated rows in `schema.generated.ts`.
export { pool };

/**
 * Undo a transaction without letting the undo replace what went wrong.
 *
 * A ROLLBACK on a connection that has already failed rejects in its own right,
 * and an unguarded `await` in a catch block throws that instead of the error
 * the caller needs to see. Lives here because more than one controller runs a
 * transaction and every one of them has this hazard.
 *
 * Returns the rollback's own failure, if any, for the caller to hand to
 * `client.release()`. That is not optional bookkeeping: `pg-pool` keeps a
 * released client unless the argument is truthy or the connection has already
 * gone unqueryable, so a client whose ROLLBACK failed while the socket still
 * works would go back to the idle pool carrying an open transaction.
 */
export async function rollbackQuietly(client: PoolClient): Promise<Error | undefined> {
  try {
    await client.query('ROLLBACK');
    return undefined;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Run `work` as one transaction on one client of its own
 * (`docs/tech/development-guide.md` § A transaction is pinned to one client,
 * always): committed when it returns, rolled back when it throws, its error
 * rethrown, and the client released either way — as unusable when the
 * rollback itself failed, so an open transaction never goes back to the pool.
 */
export async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** What a rehearsal found, thrown so its transaction is rolled back. */
class Rehearsed<T> { constructor(readonly found: T) {} }

/**
 * Run `work` as `inTransaction` does and keep nothing of it: what a write would
 * do is asked of the write itself, so no second rule foretells it. It waits two
 * seconds at most for a row somebody else is writing.
 */
export async function inRehearsal<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  try {
    return await inTransaction<never>(async (client) => {
      await client.query("SET LOCAL lock_timeout = '2s'");
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- not a failure: the way out that rolls back
      throw new Rehearsed(await work(client));
    });
  } catch (outcome) {
    if (outcome instanceof Rehearsed) return outcome.found as T;
    throw outcome;
  }
}
