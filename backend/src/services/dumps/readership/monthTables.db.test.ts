import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { createNextMonth, partitionedMonths, settleYear } from './monthTables.js';
import { dropEveryMonth } from './monthTables.fixtures.js';
import { dropMonthsBefore, foldMonth, swapMonthIn, type MonthRead } from './readershipMonth.js';

/**
 * A month of readership folded into a table of its own and swapped in (#3322,
 * ADR-0284), against PostgreSQL: Cologne Cathedral read in English in August
 * and September 2026, and September folded again.
 */

const ITEM = 'Q99332201';
const AUGUST = '2026-08-01';
const SEPTEMBER = '2026-09-01';
const { signal } = new AbortController();
let buildId = 0;

const read = (month: string, more: Partial<MonthRead> = {}): MonthRead => ({
  buildId, month, fileName: `pageviews-${month.slice(0, 4)}${month.slice(5, 7)}-user.bz2`, lines: 1, editions: new Map([['enwiki', 900]]), windowEnd: null, ...more,
});

const stage = (views: number) => pool.query(
  `INSERT INTO readership_staging (build_id, site, title, views, mobile) VALUES ($1, 'enwiki', 'Cologne Cathedral', $2, 0)`, [buildId, views],
);

async function keep(month: string, views: number, more: Partial<MonthRead> = {}): Promise<void> {
  await stage(views);
  await swapMonthIn(read(month, more), await foldMonth(read(month, more), signal));
}

const views = async () => Object.fromEntries((await pool.query<{ month: string; views: number }>(
  `SELECT to_char(month, 'YYYY-MM') AS month, views FROM readership_months ORDER BY month`,
)).rows.map(row => [row.month, row.views]));

const recorded = async () => (await pool.query<{ month: string }>(
  `SELECT to_char(month, 'YYYY-MM') AS month FROM readership_month_files ORDER BY month`,
)).rows.map(row => row.month);

const tables = async () => (await pool.query<{ name: string }>(
  `SELECT tablename AS name FROM pg_tables WHERE tablename ~ '^readership_months_' ORDER BY tablename`,
)).rows.map(row => row.name);

/** The file a month's partition is stored in: another one once the month is written again. */
const storedIn = async (table: string) => (await pool.query<{ node: string }>(
  'SELECT pg_relation_filenode($1::regclass) AS node', [`workbench.${table}`],
)).rows[0].node;

async function clear(): Promise<void> {
  await dropEveryMonth();
  await pool.query('TRUNCATE readership_staging');
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = $1', [ITEM]);
}

beforeEach(async () => {
  await clear();
  await pool.query(`INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', 'Cologne Cathedral')`, [ITEM]);
  buildId = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, mode, status, request) VALUES ('pageviews-user', 'local', 'success', '{"kind":"keep"}') RETURNING id`,
  )).rows[0].id;
  await keep(AUGUST, 800);
  await keep(SEPTEMBER, 900);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a month of readership folded into a table of its own (#3322)', () => {
  it('replaces a month and leaves the others’ tables as they were', async () => {
    const august = await storedIn('readership_months_2026_08');
    const september = await storedIn('readership_months_2026_09');

    await keep(SEPTEMBER, 950);

    expect(await views()).toEqual({ '2026-08': 800, '2026-09': 950 });
    expect(await storedIn('readership_months_2026_08')).toBe(august);
    expect(await storedIn('readership_months_2026_09')).not.toBe(september);
    expect(await tables()).toEqual(['readership_months_2026_08', 'readership_months_2026_09']);
  });

  it('keeps each month unlogged, with the year’s key and every page visible, so a sum reads the key alone', async () => {
    const { rows } = await pool.query(
      `SELECT c.relpersistence AS persistence, c.relallvisible = c.relpages AND c.relpages > 0 AS visible, pg_get_constraintdef(k.oid) AS key, k.conname AS name
         FROM pg_class c JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'p'
        WHERE c.oid = 'workbench.readership_months_2026_09'::regclass`,
    );
    expect(rows).toEqual([{
      persistence: 'u', visible: true, key: 'PRIMARY KEY (item, site, month) INCLUDE (views, mobile)', name: 'readership_months_2026_09_pkey',
    }]);
  });

  it('marks the pages of a month folded beside an older transaction once the build ends', async () => {
    const visible = async () => (await pool.query<{ visible: boolean }>(
      `SELECT relallvisible = relpages AS visible FROM pg_class WHERE oid = 'workbench.readership_months_2026_09'::regclass`,
    )).rows[0].visible;
    const older = await pool.connect();
    try {
      await older.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await older.query('SELECT 1 FROM wikidata_sitelinks LIMIT 1');
      await keep(SEPTEMBER, 950);
      expect(await visible()).toBe(false);
    } finally {
      older.release(true);
    }
    await expect.poll(async () => { await settleYear(signal); return visible(); }).toBe(true);
  });

  it('shows no reader a month folded and not swapped in yet', async () => {
    await stage(950);
    const folded = await foldMonth(read(SEPTEMBER), signal);
    expect(folded.kept).toBe(1);
    expect(await tables()).toContain('readership_months_2026_09_next');
    expect(await views()).toEqual({ '2026-08': 800, '2026-09': 900 });
  });

  it('leaves the old month where the fold fails on its rows', async () => {
    // Two rows of one title that sum past what a month's views can hold.
    await stage(2_000_000_000);
    await stage(2_000_000_000);
    await expect(foldMonth(read(SEPTEMBER), signal)).rejects.toThrow(/integer out of range/);
    expect(await views()).toEqual({ '2026-08': 800, '2026-09': 900 });
  });

  it('leaves the old month where the swap fails once the new one is in its place', async () => {
    await stage(950);
    const folded = await foldMonth(read(SEPTEMBER), signal);
    // The record names a build that is not there: the last statement of the swap is refused.
    await expect(swapMonthIn(read(SEPTEMBER, { buildId: 2_000_000_000 }), folded)).rejects.toThrow(/foreign key/);
    expect(await views()).toEqual({ '2026-08': 800, '2026-09': 900 });
    expect(await recorded()).toEqual(['2026-08', '2026-09']);
  });

  it('drops what a killed fold left, of its own month or another', async () => {
    await createNextMonth(SEPTEMBER);
    await createNextMonth('2019-05-01');
    await keep(SEPTEMBER, 950);
    expect(await tables()).toEqual(['readership_months_2026_08', 'readership_months_2026_09']);
    expect(await views()).toEqual({ '2026-08': 800, '2026-09': 950 });
  });

  it('drops the months before the twelve with their tables, and none of an earlier year’s', async () => {
    await keep('2025-08-01', 700, { windowEnd: '2025-08-01' });
    await keep('2025-09-01', 600);
    expect(await dropMonthsBefore(SEPTEMBER)).toBe(2);
    expect(await partitionedMonths()).toEqual(['2025-08-01', SEPTEMBER]);
    expect(await views()).toEqual({ '2025-08': 700, '2026-09': 900 });
    expect(await recorded()).toEqual(['2025-08', '2026-09']);
  });
});
