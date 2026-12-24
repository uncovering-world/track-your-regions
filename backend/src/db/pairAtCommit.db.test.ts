import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { inTransaction, pool } from './index.js';

/**
 * What lies within what follows a curator's answer to a pair at the answer's
 * commit (#3351, `db/init/19-derived-at-commit.sql`), against PostgreSQL. No
 * writer of an answer derives the pair, and the drain, which derives what it
 * paired as its own last step, pays for no answer it gives itself.
 *
 * The Alexander Column stands on Palace Square, in Saint Petersburg.
 */

const SQUARE = 926501;
const COLUMN = 926502;
const CURATOR = '00000000-0000-4000-8000-000000926500';
let curator = 0;

const lies = async (client: Pick<PoolClient, 'query'> = pool) => (await client.query(
  'SELECT 1 FROM experience_lies_within WHERE inner_id = $1 AND outer_id = $2', [COLUMN, SQUARE],
)).rowCount === 1;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[SQUARE, COLUMN]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The pair as the pass or an answer leaves it, and no row of what lies within what, as before the drain. */
async function pair(answer: 'two' | 'part_of' | null, { foundBy = 'words', byCatalogue = false } = {}): Promise<void> {
  await pool.query(
    `INSERT INTO experience_merge_proposals
       (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, answer, part_id, answer_statement, answered_by,
        answered_by_catalogue, answered_at)
     VALUES ($1, $2, 10, 0.6, false, 300, $3, $4::varchar, CASE WHEN $4 = 'part_of' THEN $2::int END, CASE WHEN $4 = 'part_of' THEN '{}'::jsonb END,
             CASE WHEN $4 IS NOT NULL AND NOT $5 THEN $6::int END, $5, CASE WHEN $4 IS NOT NULL THEN now() END)`,
    [SQUARE, COLUMN, foundBy, answer, byCatalogue, curator],
  );
}

const change = (set: string, client: Pick<PoolClient, 'query'> = pool) =>
  client.query(`UPDATE experience_merge_proposals SET ${set} WHERE place_a = $1`, [SQUARE]);
const setPair = (standing: boolean) => pool.query(standing
  ? `INSERT INTO experience_lies_within (inner_id, outer_id, basis) VALUES (${COLUMN}, ${SQUARE}, 'point') ON CONFLICT DO NOTHING`
  : `DELETE FROM experience_lies_within WHERE inner_id = ${COLUMN}`);

const OPENED = 'answer = NULL, part_id = NULL, answer_statement = NULL, answered_by = NULL, answered_at = NULL, answered_by_catalogue = false';

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  for (const [id, name, source, type] of [
    [SQUARE, 'Palace Square', 'Squares & streets', 'square'], [COLUMN, 'Alexander Column', 'Monuments & memorials', null],
  ] as const) {
    await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, $3::geometry)', [
      id, name, id === COLUMN ? 'SRID=4326;POINT(30.3158 59.939)' : null,
    ]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
       SELECT $1::int, s.kind_id, s.id, 'Q' || $1::int, $3, 'auto', now() FROM experience_sources s WHERE s.name = $2`, [id, source, type],
    );
  }
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope(30.3138, 59.938, 30.3178, 59.940, 4326)), '{way/1}', 'local', now()
       FROM source_records r WHERE r.experience_id = $1`, [SQUARE],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a pair is derived at the commit of a curator's answer (#3351)", () => {
  it('puts the column on the square once a curator says they are two places, and not before the commit', async () => {
    await pair(null);
    await inTransaction(async client => {
      await change(`answer = 'two', answered_by = ${curator}, answered_at = now()`, client);
      expect(await lies(client)).toBe(false);
    });
    expect(await lies()).toBe(true);
  });

  it("takes the pair away with a curator's no to lying within, and gives it back with the no", async () => {
    await pair('two');
    expect(await lies()).toBe(true);
    await change(`found_by = 'within'`);
    expect(await lies()).toBe(false);
    await change(`found_by = 'words'`);
    expect(await lies()).toBe(true);

    await change(`found_by = 'within'`);
    await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = $1', [SQUARE]);
    expect(await lies()).toBe(true);
  });

  it("asks nothing of an open pair again: a curator's take-back, of their own answer or the catalogue's", async () => {
    await pair('two');
    expect(await lies()).toBe(true);
    await change(`${OPENED}, taken_back_at = now()`);
    expect(await lies()).toBe(false);

    await change(`answer = 'two', answered_at = now(), answered_by_catalogue = true`);
    await setPair(true);
    await change(`${OPENED}, taken_back_at = now() + interval '1 second'`);
    expect(await lies()).toBe(false);
  });

  it.each<[string, () => Promise<unknown>, string, boolean]>([
    ['its answer from the World Heritage list', () => pair(null), `answer = 'two', answered_at = now(), answered_by_catalogue = true`, false],
    ['its part of, opened again where the part may not stand', () => pair('part_of', { byCatalogue: true }), OPENED, true],
    ['the rule an open pair is found by', () => pair(null), `found_by = 'similar'`, true],
  ])("leaves to the drain's last step what the drain writes: %s", async (_, start, set, standing) => {
    await start();
    await setPair(standing);
    await change(set);
    expect(await lies()).toBe(standing);
  });

  it('derives nothing for an answer whose curator deleted the account', async () => {
    await pair('two');
    await setPair(false);
    await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
    expect(await lies()).toBe(false);
  });
});
