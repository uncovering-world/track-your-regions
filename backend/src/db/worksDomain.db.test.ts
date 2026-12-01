import { afterAll, describe, expect, it } from 'vitest';
import { pool } from './index.js';

/**
 * The works domain file (`db/init/06-works.sql`, #2651) after the whole of
 * `db/init/` is loaded: it creates the works after the legacy schema and the
 * gate, so the keys other areas' tables hold into them are added by that file
 * again, and `place_shows_works`, created in `01-schema.sql` before the tables
 * it reads, is checked at its first call rather than at its creation.
 */

afterAll(async () => {
  await pool.end();
});

describe('the works domain file', () => {
  it('adds back the keys other areas hold into a work and its link', async () => {
    const keys = await pool.query<{ conname: string; owner: string; target: string; on_delete: string }>(
      `SELECT c.conname, c.conrelid::regclass::text AS owner, c.confrelid::regclass::text AS target,
              c.confdeltype::text AS on_delete
         FROM pg_constraint c
        WHERE c.contype = 'f'
          AND c.conname IN ('user_viewed_treasures_treasure_id_fkey', 'user_visit_trips_at_link_id_fkey',
                            'experience_held_decisions_treasure_id_fkey')
        ORDER BY c.conname`,
    );
    expect(keys.rows).toEqual([
      { conname: 'experience_held_decisions_treasure_id_fkey', owner: 'experience_held_decisions', target: 'treasures', on_delete: 'c' },
      { conname: 'user_viewed_treasures_treasure_id_fkey', owner: 'user_viewed_treasures', target: 'treasures', on_delete: 'c' },
      { conname: 'user_visit_trips_at_link_id_fkey', owner: 'user_visit_trips', target: 'experience_treasures', on_delete: 'a' },
    ]);
  });

  it('lets the crowding read call the function created before the tables it reads', async () => {
    const place = await pool.query<{ id: number }>('SELECT id FROM experiences ORDER BY id LIMIT 1');
    const id = place.rows[0]?.id ?? 0;
    await expect(pool.query('SELECT place_shows_works($1)', [id])).resolves.toBeDefined();
  });
});
