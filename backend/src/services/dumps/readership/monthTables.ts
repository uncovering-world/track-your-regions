/**
 * Readership's months as tables of their own (#3322, ADR-0284).
 * `readership_months` is partitioned by month, and a month is one partition,
 * `readership_months_2026_09`. A build writes a month into a `_next` table
 * beside it, sorted by item and edition and indexed once it is full, and the
 * swap puts it in the old month's place. So folding a month deletes no row,
 * and leaves no dead row or index entry for the next month to work around.
 *
 * A statement that makes or drops a table takes no parameters, so the names
 * and the partition's value come from `partitionOf` and `monthLiteral`, which
 * take a month's first day and refuse anything else.
 */

import { escapeIdentifier, escapeLiteral, type PoolClient } from 'pg';
import { pool } from '../../../db/index.js';
import { inWorkbench, WORKBENCH_SCHEMA } from '../../../db/workbench.js';
import { cancellable, INDEX_SESSION, indexesOf } from '../wikidata/subsetTables.js';

const TABLE = 'readership_months';
const PARENT = inWorkbench(TABLE);

/** `month` where it is a month's first day, `YYYY-MM-01`; anything else is refused, since a table's name is made from it. */
function validMonth(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month)) throw new Error(`Not the first day of a month: ${JSON.stringify(month)}`);
  return month;
}

/** The name of the partition that holds `month`, `YYYY-MM-01`: `readership_months_2026_09`. */
export function partitionOf(month: string): string {
  return `${TABLE}_${validMonth(month).slice(0, 7).replace('-', '_')}`;
}

const monthLiteral = (month: string) => escapeLiteral(validMonth(month));
const tableOf = (name: string) => inWorkbench(escapeIdentifier(name));
const nextOf = (month: string) => `${partitionOf(month)}_next`;
const keyOf = (month: string) => `${partitionOf(month)}_pkey`;
const nextKeyOf = (month: string) => `${keyOf(month)}_next`;
/** The check that says which month a `_next` table holds, so attaching it reads none of its rows. */
const checkOf = (month: string) => `${partitionOf(month)}_is_its_month`;

/** An empty `_next` table for `month`, with the year's columns and checks and no index yet: it loads faster without. */
export async function createNextMonth(month: string): Promise<string> {
  const next = tableOf(nextOf(month));
  await pool.query(
    `CREATE UNLOGGED TABLE ${next} (LIKE ${PARENT} INCLUDING DEFAULTS INCLUDING CONSTRAINTS,
       CONSTRAINT ${escapeIdentifier(checkOf(month))} CHECK (month = ${monthLiteral(month)}))`,
  );
  return next;
}

/**
 * Give the `_next` table of `month` the year's key, and mark its pages
 * visible: a read of the key alone goes to the table for every row of a page
 * that is not. Frozen, since no row of a month ever changes once it is written.
 */
export async function finishNextMonth(month: string, signal: AbortSignal): Promise<void> {
  const next = tableOf(nextOf(month));
  const client = await pool.connect();
  const key = (await indexesOf(client, TABLE).finally(() => client.release())).find(index => index.constraint === 'p')!;
  await cancellable(signal, `ALTER TABLE ${next} ADD CONSTRAINT ${escapeIdentifier(nextKeyOf(month))} ${key.definition}`, [], undefined, INDEX_SESSION);
  await cancellable(signal, `VACUUM (FREEZE, ANALYZE) ${next}`);
}

/**
 * Drop every month's `_next` table: before a month is folded and after a fold
 * that failed. Builds of the dump run one at a time (`BuildAlreadyRunning`),
 * so one that stands belongs to a build that is not running.
 */
export async function dropNextMonths(): Promise<void> {
  const left = await pool.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables WHERE schemaname = $1 AND tablename ~ $2`,
    [WORKBENCH_SCHEMA, `^${TABLE}_\\d{4}_\\d{2}_next$`],
  );
  if (left.rows.length > 0) await pool.query(`DROP TABLE IF EXISTS ${left.rows.map(row => tableOf(row.name)).join(', ')}`);
}

/**
 * How long a swap waits for a reader of the year. Dropping a month locks the
 * whole table, and while a swap waits for that lock every later reader waits
 * behind it, so it gives up soon and the build tries again.
 */
const LOCK_TIMEOUT = '3s';

/** Whether `error` is a lock not taken in `LOCK_TIMEOUT`: a reader was reading the year. */
export const yearIsRead = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === '55P03';

/** Bound every lock this transaction waits for. */
export async function boundLocks(client: PoolClient): Promise<void> {
  await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
}

/** Put the `_next` table of `month` in the place of the month's partition, if any, inside the caller's transaction. */
export async function attachNextMonth(client: PoolClient, month: string): Promise<void> {
  const partition = partitionOf(month);
  await client.query(`DROP TABLE IF EXISTS ${tableOf(partition)}`);
  await client.query(`ALTER TABLE ${tableOf(nextOf(month))} RENAME TO ${escapeIdentifier(partition)}`);
  await client.query(`ALTER INDEX ${tableOf(nextKeyOf(month))} RENAME TO ${escapeIdentifier(keyOf(month))}`);
  await client.query(`ALTER TABLE ${PARENT} ATTACH PARTITION ${tableOf(partition)} FOR VALUES IN (${monthLiteral(month)})`);
  await client.query(`ALTER TABLE ${tableOf(partition)} DROP CONSTRAINT ${escapeIdentifier(checkOf(month))}`);
}

/** The months that have a partition, by their first day, oldest first. */
export async function partitionedMonths(client: Pick<PoolClient, 'query'> = pool): Promise<string[]> {
  const result = await client.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
      WHERE i.inhparent = $1::regclass ORDER BY c.relname`,
    [PARENT],
  );
  return result.rows.map(row => validMonth(`${row.name.slice(TABLE.length + 1).replace('_', '-')}-01`));
}

/** Drop the partitions of `months`, inside the caller's transaction. */
export async function dropPartitions(client: PoolClient, months: readonly string[]): Promise<void> {
  if (months.length > 0) await client.query(`DROP TABLE ${months.map(month => tableOf(partitionOf(month))).join(', ')}`);
}

/**
 * Settle the year once a build has changed it. Its statistics are taken, which
 * autovacuum does for each partition and never for the table they make up. A
 * month vacuumed while an older transaction was open kept its pages unmarked,
 * so they are marked here; the pages marked already are passed over.
 */
export async function settleYear(signal: AbortSignal): Promise<void> {
  await cancellable(signal, `VACUUM (FREEZE, ANALYZE) ${PARENT}`);
}
