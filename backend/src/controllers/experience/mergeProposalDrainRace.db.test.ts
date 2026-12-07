import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { STATEMENT_SOURCE_ID } from '../../db/membership.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';

/**
 * The near-places drain and a curator's take-back of a *part of* Wikidata
 * gave, racing on two connections (#2842), against PostgreSQL. The drain's
 * batch takes the pairing key (`PAIRING_LOCK`) and the take-back takes it
 * shared, so the two never overlap: neither deadlocks the other, and a
 * take-back never leaves the part a batch wrote behind it.
 *
 * Each race is held at one step by a third connection (the gate) that holds a
 * row the first writer needs, until the second writer is waiting too; the
 * connections are told apart from any other client of the database by their
 * application name, and a deadlock is found in a tenth of a second.
 *
 * The fixture stands on an island nobody surveys (3 S, 172 W). A lighthouse
 * and the keeper's house beside it, which a curator answered two places; two
 * places far apart whose open pair the pass no longer finds; a town hall and
 * the statue beside it, whose item states P361 "part of" the hall's; and a
 * harbour the statue is a part of. Items and ids are the fixture's own,
 * deleted before and after.
 */

const APP = 'drain-race-spec';
pool.on('connect', (client: PoolClient) => {
  void client.query(`SET application_name = '${APP}'; SET deadlock_timeout = '100ms'`);
});

const ISLAND = { lat: -3.0, lon: -172.0 };
const P = {
  lighthouse: 928401, keeper: 928402, windmill: 928403, granary: 928404,
  hall: 928410, statue: 928411, harbour: 928412,
} as const;
const ALL = Object.values(P);
const item = (id: number) => `Q${id}003`;
const ADMIN = '00000000-0000-4000-8000-000000928400';
let admin: Express.User;

/** Metres east of the island's centre as degrees of longitude, near the equator. */
const east = (metres: number) => ISLAND.lon + metres / 111_320;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1)', [ALL.map(item)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** A published place whose record knows it by its item, so the item claims its identity. */
async function place(id: number, name: string, source: 'Places of worship' | 'Archaeology', metres: number): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [id, name, east(metres), ISLAND.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, item(id), source],
  );
}

/** The part's item states P361 "part of" the whole's. */
async function partOf(part: number, whole: number): Promise<void> {
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
     VALUES ($1, 'P361', $1 || '$c0ffee00-0000-4000-8000-000000000361', 0, $2)`,
    [item(part), item(whole)],
  );
}

const pairOf = async (a: number) => (await pool.query<{ id: number; answer: string | null; taken_back: boolean }>(
  'SELECT id, answer, taken_back_at IS NOT NULL AS taken_back FROM experience_merge_proposals WHERE place_a = $1', [a],
)).rows[0];

/** Whether the record of a Wikidata statement makes `part` a part of `whole`. */
const statementRecord = async (whole: number, part: number) => ((await pool.query(
  `SELECT 1 FROM source_records WHERE source_id = ${STATEMENT_SOURCE_ID} AND whole_id = $1 AND experience_id = $2`,
  [whole, part],
)).rowCount ?? 0) > 0;

const mark = (...ids: number[]) =>
  pool.query('INSERT INTO experience_pairing_due (experience_id) SELECT unnest($1::int[]) ON CONFLICT DO NOTHING', [ids]);

/** Resolves once `n` of this spec's connections wait for a lock. */
async function waiting(n: number): Promise<void> {
  for (let tries = 0; tries < 300; tries += 1) {
    const found = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'`, [APP],
    );
    if (found.rows[0].n >= n) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`${n} connections never waited for a lock`);
}

/**
 * Run `race` with a third connection holding a row, in a transaction of its
 * own, and let the row go (`open`) when the race says or, whatever the race
 * does, before the spec ends, with every writer it started settled, so a
 * failed expectation never leaves a lock to the next spec's clean-up.
 */
async function behindGate(
  sql: string, params: unknown[],
  race: (open: () => Promise<void>, started: Promise<unknown>[]) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  let held = false;
  const open = async () => {
    if (!held) return;
    held = false;
    await client.query('ROLLBACK');
  };
  const started: Promise<unknown>[] = [];
  try {
    await client.query('BEGIN');
    held = true;
    expect((await client.query(sql, params)).rowCount).toBe(1);
    await race(open, started);
  } finally {
    await open().catch(() => undefined);
    await Promise.allSettled(started);
    client.release();
  }
}

/** The take-back of the pair the place `a` anchors, as an admin, settled either way. */
const takeBack = async (a: number) => {
  const pair = await pairOf(a);
  return takeBackMergeProposalAnswer({ params: { id: a, proposalId: pair.id }, caller: admin }).then(
    answer => answer, (error: Error) => error,
  );
};

beforeAll(async () => {
  await clear();
  // Whatever the database holds marked is paired now, so each race's drain pairs this fixture alone.
  await drainPairing();
});

beforeEach(async () => {
  await clear();
  const user = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  );
  admin = { id: user.rows[0].id, role: 'admin' } as Express.User;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a take-back and the drain on two connections (#2842)', () => {
  it('never deadlock: a batch and the take-back take turns on the pairing key, and neither waits on the other', async () => {
    await place(P.lighthouse, 'Fixture Lighthouse', 'Archaeology', 0);
    await place(P.keeper, "Fixture Lighthouse Keeper's House", 'Places of worship', 150);
    await place(P.windmill, 'Fixture Windmill', 'Archaeology', 20000);
    await place(P.granary, 'Fixture Granary', 'Places of worship', 40000);
    // The pass proposes the lighthouse and the keeper's house, and a curator answers two places.
    await drainPairing();
    const answered = await pool.query(
      `UPDATE experience_merge_proposals SET answer = 'two', answered_by = $3, answered_at = NOW()
        WHERE place_a = $1 AND place_b = $2 AND answer IS NULL`,
      [P.lighthouse, P.keeper, admin.id],
    );
    expect(answered.rowCount).toBe(1);
    // An open pair the pass no longer finds, which the batch deletes: the gate holds it.
    const stale = await pool.query<{ id: number }>(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
       VALUES ($1, $2, 20000, 0.6, false, 300) RETURNING id`,
      [P.windmill, P.granary],
    );
    await mark(P.lighthouse, P.keeper, P.windmill);

    await behindGate('SELECT 1 FROM experience_merge_proposals WHERE id = $1 FOR UPDATE', [stale.rows[0].id], async (open, started) => {
      // The batch waits at the stale pair, before it writes the lighthouse's pair again.
      const drained = drainPairing();
      started.push(drained);
      await waiting(1);
      // The take-back opens the lighthouse's pair and marks both places, which the batch pairs.
      const taken = takeBack(P.lighthouse);
      started.push(taken);
      await waiting(2);
      await open();

      const [drain, back] = await Promise.all([drained, taken]);
      expect(back).toMatchObject({ answer: 'two', partId: null, catalogue: false });
      expect(drain).not.toBeNull();
    });
    expect(await pairOf(P.lighthouse)).toMatchObject({ answer: null, taken_back: true });
  });

  it('leaves no part behind a take-back that commits while a batch reads the pair', async () => {
    await place(P.hall, 'Fixture Town Hall', 'Archaeology', 60000);
    await place(P.statue, 'Fixture Town Hall Statue', 'Places of worship', 60200);
    await partOf(P.statue, P.hall);
    await place(P.harbour, 'Fixture Harbour', 'Archaeology', 90000);
    // The statue is a part of the harbour on a curator's word, so a batch that drains the harbour pairs the statue too.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-1', 'admitted', ARRAY['admission'], 'verified', NOW())`,
      [P.statue, P.harbour, admin.id],
    );
    // The pass answers the pair part of from Wikidata and writes the statue's record in the hall.
    await drainPairing();
    expect(await pairOf(P.hall)).toMatchObject({ answer: 'part_of' });
    expect(await statementRecord(P.hall, P.statue)).toBe(true);
    // A row of what lies within what the take-back's refresh deletes: the gate holds it.
    await pool.query(`INSERT INTO experience_lies_within (inner_id, outer_id, basis) VALUES ($1, $2, 'point')`, [P.statue, P.harbour]);
    await mark(P.harbour);

    await behindGate(
      'SELECT 1 FROM experience_lies_within WHERE inner_id = $1 AND outer_id = $2 FOR UPDATE', [P.statue, P.harbour],
      async (open, started) => {
        // The take-back withdraws the statement's record and waits at the gate, uncommitted.
        const taken = takeBack(P.hall);
        started.push(taken);
        await waiting(1);
        // The drain's batch takes the harbour, and the statue with it, and reads the hall's pair.
        const drained = drainPairing();
        started.push(drained);
        await waiting(2);
        await open();

        const [drain, back] = await Promise.all([drained, taken]);
        expect(back).toMatchObject({ answer: 'part_of', partId: P.statue, catalogue: true });
        expect(drain).not.toBeNull();
      },
    );
    expect(await statementRecord(P.hall, P.statue)).toBe(false);
    expect(await pairOf(P.hall)).toMatchObject({ answer: null, taken_back: true });
  });
});
