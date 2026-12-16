import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { adminKeysSql } from './reviewQueueKeys.js';
import { freshAdminKeys } from './reviewQueueKept.js';

/**
 * The review queue's kept keys (#2728, ADR-0262), against PostgreSQL: every
 * table the admin's union reads marks them stale, as the union's own plan
 * names the tables; a write marks them once per transaction; and a read
 * after a write builds them again from the union, row for row.
 */

/** The relations a plan reads, and the functions of our own its expressions call. */
function readOf(plan: unknown, relations: Set<string>, calls: Set<string>): void {
  if (Array.isArray(plan)) {
    for (const node of plan) readOf(node, relations, calls);
    return;
  }
  if (plan === null || typeof plan !== 'object') return;
  for (const [key, value] of Object.entries(plan)) {
    if (key === 'Relation Name' && typeof value === 'string') relations.add(value);
    if (typeof value === 'string') for (const match of value.matchAll(/\b([a-z_][a-z0-9_]*)\(/g)) calls.add(match[1]);
    readOf(value, relations, calls);
  }
}

/**
 * The tables the admin's union reads: in its plan, and in the bodies of the SQL
 * functions it calls that the planner did not inline, followed through every
 * function those call in turn.
 */
async function tablesTheUnionReads(): Promise<string[]> {
  const { sql, params } = adminKeysSql();
  const { rows } = await pool.query<{ 'QUERY PLAN': unknown }>(`EXPLAIN (VERBOSE, FORMAT JSON) ${sql}`, params);
  const relations = new Set<string>();
  const calls = new Set<string>();
  readOf(rows[0]['QUERY PLAN'], relations, calls);
  const tables = await pool.query<{ relname: string }>(
    "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')",
  );
  const read = new Set<string>();
  for (let unread = [...calls]; unread.length > 0;) {
    unread.forEach(name => read.add(name));
    const bodies = await pool.query<{ prosrc: string }>(
      `SELECT p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
        WHERE n.nspname = 'public' AND l.lanname IN ('sql', 'plpgsql') AND p.proname = ANY($1::text[])`,
      [unread],
    );
    const called = new Set<string>();
    for (const { prosrc } of bodies.rows) {
      for (const { relname } of tables.rows) {
        if (new RegExp(`\\b(from|join)\\s+${relname}\\b`, 'i').test(prosrc)) relations.add(relname);
      }
      for (const match of prosrc.matchAll(/\b([a-z_][a-z0-9_]*)\(/g)) called.add(match[1]);
    }
    unread = [...called].filter(name => !read.has(name));
  }
  return [...relations].sort();
}

async function marked(): Promise<string[]> {
  const { rows } = await pool.query<{ table: string }>(
    `SELECT c.relname AS table FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      WHERE t.tgname = 'trg_review_queue_dirty' AND NOT t.tgisinternal ORDER BY 1`,
  );
  return rows.map(row => row.table);
}

const marks = async () => Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM review_queue_dirty')).rows[0].n);

/** The union's rows and the kept ones, each in one order, for comparing whole. */
async function liveAndKept(): Promise<[unknown[], unknown[]]> {
  const order = 'ORDER BY kind, id, asked_at NULLS FIRST';
  const { sql, params } = adminKeysSql();
  const live = await pool.query(`SELECT * FROM (${sql}) k ${order}`, params);
  const kept = await pool.query(`SELECT kind, rank, id, name, source_ids, run_id, asked_at, subs FROM review_queue_admin_keys ${order}`);
  return [live.rows, kept.rows];
}

beforeEach(async () => {
  await pool.query("DELETE FROM experiences WHERE name = 'Kept keys fixture'");
});

afterAll(async () => {
  await pool.query("DELETE FROM experiences WHERE name = 'Kept keys fixture'");
  await pool.end();
});

describe('the review queue kept keys', () => {
  it('is marked stale by a write to every table the admin union reads, and by no other', async () => {
    expect(await marked()).toEqual(await tablesTheUnionReads());
  });

  it('marks once for a transaction of many writes, and a read builds the keys again from the union, row for row', async () => {
    await freshAdminKeys(adminKeysSql);
    expect(await marks()).toBe(0);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query<{ id: number }>(
        "INSERT INTO experiences (name, location) VALUES ('Kept keys fixture', ST_SetSRID(ST_MakePoint(10, 50), 4326)) RETURNING id",
      );
      await client.query("UPDATE experiences SET name = 'Kept keys fixture' WHERE id = $1", [inserted.rows[0].id]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await marks()).toBe(1);

    await freshAdminKeys(adminKeysSql);
    expect(await marks()).toBe(0);
    const [live, kept] = await liveAndKept();
    expect(kept).toEqual(live);
  });

  it('leaves the keys as they stand where no write marked them', async () => {
    await freshAdminKeys(adminKeysSql);
    await pool.query("INSERT INTO review_queue_admin_keys (kind, rank, id) VALUES ('sources', 2, -1)");
    await freshAdminKeys(adminKeysSql);
    const { rows } = await pool.query('SELECT 1 FROM review_queue_admin_keys WHERE id = -1');
    expect(rows).toHaveLength(1);
    await pool.query('INSERT INTO review_queue_dirty DEFAULT VALUES');
    await freshAdminKeys(adminKeysSql);
    expect((await pool.query('SELECT 1 FROM review_queue_admin_keys WHERE id = -1')).rows).toHaveLength(0);
  });

  it('keeps the mark of a write that commits while the keys are built', async () => {
    await freshAdminKeys(adminKeysSql);
    const writer = await pool.connect();
    try {
      await writer.query('BEGIN');
      await writer.query("INSERT INTO experiences (name, location) VALUES ('Kept keys fixture', ST_SetSRID(ST_MakePoint(10, 50), 4326))");
      // The rebuild's snapshot is taken before the write commits: the union it reads does not hold the write.
      let committed: Promise<unknown> = Promise.resolve();
      const build = () => {
        committed = writer.query('COMMIT');
        return adminKeysSql();
      };
      await pool.query('INSERT INTO review_queue_dirty DEFAULT VALUES');
      await freshAdminKeys(build);
      await committed;
    } finally {
      writer.release();
    }
    expect(await marks()).toBe(1);
  });
});
