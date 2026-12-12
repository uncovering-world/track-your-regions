/**
 * experience_parts holds no role column (#2871). A record's role in its whole is
 * source_records.part_role (ADR-0225 decision 24) and the relation's strongest claim is
 * experience_parts.reason; the column nothing wrote held 'part' on every row, the casts of a
 * work among them, whose reason is copy.
 */
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { repoFile } from '../testSupport/repoFile.js';

afterAll(async () => {
  await pool.end();
});

describe('experience_parts has no role', () => {
  it('carries neither the column nor its check', async () => {
    const column = await pool.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'experience_parts' AND column_name = 'role'`,
    );
    const check = await pool.query(`SELECT 1 FROM pg_constraint WHERE conname = 'experience_parts_role_check'`);
    expect(column.rowCount).toBe(0);
    expect(check.rowCount).toBe(0);
  });

  it('keeps the record\'s part_role, which is where a part\'s role is held', async () => {
    const column = await pool.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'source_records' AND column_name = 'part_role'`,
    );
    expect(column.rowCount).toBe(1);
  });

  it('is not added again by the schema file', () => {
    const schema = readFileSync(repoFile('db', 'init', '01-schema.sql'), 'utf8');
    expect(schema).not.toMatch(/ALTER TABLE experience_parts\b[^;]*\brole\b/);
  });
});
