/**
 * A read-only preview's pool cannot write (#2966), against PostgreSQL: a read
 * is answered, and a write is refused by the database itself, the boot's own
 * `import_runs` statement included, whichever path sends it.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { poolConfig } from './index.js';

const readOnly = new Pool(poolConfig({ ...process.env, PREVIEW_READ_ONLY: '1' }));

afterAll(async () => {
  await readOnly.end();
});

describe("a read-only preview's pool", () => {
  it('answers a read', async () => {
    const result = await readOnly.query<{ one: number }>('SELECT 1 AS one');
    expect(result.rows[0].one).toBe(1);
  });

  it('is refused a write, even one that would change no row', async () => {
    await expect(readOnly.query(`UPDATE import_runs SET status = status WHERE false`))
      .rejects.toMatchObject({ code: '25006' });
    await expect(readOnly.query('CREATE TEMP TABLE preview_probe (id int)'))
      .rejects.toMatchObject({ code: '25006' });
  });

  it('is refused a write inside a transaction it opens', async () => {
    const client = await readOnly.connect();
    try {
      await client.query('BEGIN');
      await expect(client.query(`DELETE FROM import_runs WHERE false`)).rejects.toMatchObject({ code: '25006' });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('is an ordinary pool outside a preview', () => {
    expect(poolConfig({ DB_NAME: 'track_regions' }).options).toBeUndefined();
  });
});
