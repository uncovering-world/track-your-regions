/**
 * What a build cut from a search index has read so far (ADR-0300, ADR-0332),
 * file by file, in staging tables. A file's rows count only once the file is
 * recorded as read, which is after it is verified, so a build the network cut
 * goes on after the files it had. The tables are unlogged: a crash of the
 * database empties the record of the files together with their rows.
 */

import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../../db/index.js';

export interface StagingTables {
  /** One row per file read, by `file_name`. */
  parts: string;
  /** What the files held, each row under its `file_name`. */
  rows: readonly string[];
  /** What the read began with, of no file: it goes only with everything else. */
  begun?: string;
}

export class StagedFiles {
  /** Those whose rows are of one file. */
  private readonly byFile: readonly string[];
  private readonly all: readonly string[];

  constructor({ parts, rows, begun }: StagingTables) {
    this.byFile = [parts, ...rows];
    this.all = begun ? [...this.byFile, begun] : this.byFile;
  }

  /** Drop what was staged of a file that was not read to its end, its record included: that may stand where only its answer was lost. */
  async drop(fileName: string): Promise<void> {
    await inTransaction(async (client: PoolClient) => {
      for (const table of this.byFile) await client.query(`DELETE FROM ${table} WHERE file_name = $1`, [fileName]);
    });
  }

  /**
   * Leave only what the files of `read` held: another run's files go, and the
   * rows of a file a stopped worker left half read. With no file read, all goes.
   */
  async leaveOnly(read: readonly string[]): Promise<void> {
    if (read.length === 0) return this.empty();
    for (const table of this.byFile) await pool.query(`DELETE FROM ${table} WHERE file_name <> ALL($1::text[])`, [read]);
  }

  async empty(client: Pick<PoolClient, 'query'> = pool): Promise<void> {
    await client.query(`TRUNCATE ${this.all.join(', ')}`);
  }

  /** What the staging tables take of the disk. */
  async sizeOnDisk(): Promise<number> {
    const { rows: [{ bytes }] } = await pool.query<{ bytes: string }>(
      'SELECT sum(pg_total_relation_size(name::regclass)) AS bytes FROM unnest($1::text[]) AS name', [this.all],
    );
    return Number(bytes);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The last run a copy kept from the run of `kept` serves for, where one serves for `days`. */
export const lastRunServed = (kept: string, days: number): string => new Date(Date.parse(kept) + days * DAY_MS).toISOString().slice(0, 10);
