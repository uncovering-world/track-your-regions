/** Months for a spec that writes readership's rows itself, where a build would have made their partitions. */

import { inTransaction, pool } from '../../../db/index.js';
import { attachNextMonth, createNextMonth, dropNextMonths, dropPartitions, finishNextMonth, partitionedMonths } from './monthTables.js';

/** Drop every month and what a build left of one. No row of readership is the smoke fixture's. */
export async function dropEveryMonth(): Promise<void> {
  await dropNextMonths();
  await inTransaction(async client => dropPartitions(client, await partitionedMonths(client)));
  await pool.query('DELETE FROM readership_month_files');
}

/** An empty partition for each of `months`, each `YYYY-MM-01`. */
export async function openMonths(months: readonly string[]): Promise<void> {
  for (const month of months) {
    await createNextMonth(month);
    await finishNextMonth(month, new AbortController().signal);
    await inTransaction(client => attachNextMonth(client, month));
  }
}
