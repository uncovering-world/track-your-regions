import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';
import { refuseLiesWithinAnswer } from './liesWithinController.js';
import { holdPairingDrain, type PairingDrainHold } from '../../testSupport/pairingDrain.js';

/**
 * The World Heritage list answering *two places* to two of a site's
 * components a near pair joins (#3162, ADR-0272), executed against
 * PostgreSQL, and a curator taking the answer back.
 *
 * Barranc de l'Infern's shape on an island nobody surveys (3 S, 172 W): three
 * numbered rock shelters of one site, each under a reference of its own, at
 * the one rough point the list gives for all of them. Beside them, the pairs
 * the list leaves to a curator: two lines one Wikidata item carries, as
 * Q43128537 carries L'Arc and Cova de l'Arc; a bath whose item states P361
 * toward its külliye's; one line read twice under one reference; a shelter of
 * another site; and a kind's place of a shelter's name. Items and ids are the
 * fixture's own, never real ones; every row is deleted before and after.
 */

const POINT = { lat: -3.0, lon: -172.0 };
const P = {
  site: 931620, otherSite: 931621,
  abricI: 931622, abricII: 931623, abricIII: 931624,
  arc: 931625, covaArc: 931626, bath: 931627, kulliye: 931628, twiceA: 931629, twiceB: 931630,
  otherAbric: 931631, kindAbric: 931632,
} as const;
const ALL = Object.values(P);
const ITEM = {
  arc: 'Q931625003', bath: 'Q931627003', kulliye: 'Q931628003',
} as const;
const BUILD_DUMP = 'wikidata-fixture-931620';
const ADMIN = '00000000-0000-4000-8000-000000931620';
let adminId = 0;
let drainHold: PairingDrainHold;

/** Metres east of the point as degrees of longitude, near the equator. */
const east = (metres: number) => POINT.lon + metres / 111_320;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_parts WHERE whole_id = ANY($1) OR part_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1)', [Object.values(ITEM)]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1)', [Object.values(ITEM)]);
  await pool.query(
    'DELETE FROM wikidata_subset_builds WHERE build_id IN (SELECT id FROM dump_builds WHERE dump = $1)', [BUILD_DUMP],
  );
  await pool.query('DELETE FROM dump_builds WHERE dump = $1', [BUILD_DUMP]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** A World Heritage site offered in its kind, away from its components. */
async function site(id: number, name: string, lon: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, POINT.lat - 0.5],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [id, String(id)],
  );
}

/**
 * A line of a site's list as the World Heritage run writes it: a part with no
 * kind of its own, its record of World Heritage components under `ref`, at
 * the list's rough point where `rough`, its item where it has one.
 */
async function line(
  id: number, whole: number, name: string, ref: string, lon: number, { rough = false, item = null as string | null } = {},
): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, POINT.lat],
  );
  await pool.query(
    `INSERT INTO source_records
            (experience_id, whole_id, source_id, external_id, reported_name, reported_location, reported_location_rough, wikidata_items)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7, $8)`,
    [id, whole, ref, name, lon, POINT.lat, rough ? 'shared' : null, item === null ? null : [item]],
  );
}

type PairRow = {
  id: number; answer: string | null; answered_by: number | null; answered_by_catalogue: boolean;
  answer_statement: unknown; taken_back_at: Date | null;
};

const pairOf = async (a: number, b: number): Promise<PairRow | undefined> => (await pool.query<PairRow>(
  `SELECT id, answer, answered_by, answered_by_catalogue, answer_statement, taken_back_at
     FROM experience_merge_proposals WHERE place_a = $1 AND place_b = $2`,
  [Math.min(a, b), Math.max(a, b)],
)).rows[0];

const logOf = async (id: number) => (await pool.query<{ action: string; curator_id: number | null; actor: string; details: Record<string, unknown> }>(
  'SELECT action, curator_id, actor, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [id],
)).rows;

/** A subset build swapped in, as the record the build leaves beside the tables it fills. */
async function swapInBuild(): Promise<void> {
  const buildId = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, mode, status) VALUES ($1, 'local', 'success') RETURNING id`, [BUILD_DUMP],
  )).rows[0].id;
  await pool.query(`INSERT INTO wikidata_subset_builds (build_id, dump_date, counts) VALUES ($1, '2026-12-01', '{}')`, [buildId]);
}

/** Pair the fixture's places again, as any write to one of them would ask. */
async function drainAgain(): Promise<void> {
  await pool.query('INSERT INTO experience_pairing_due (experience_id) SELECT unnest($1::int[]) ON CONFLICT DO NOTHING', [ALL]);
  expect(await drainHold.ownDrain(() => drainPairing())).not.toBeNull();
}

const SHELTERS = [[P.abricI, P.abricII], [P.abricI, P.abricIII], [P.abricII, P.abricIII]] as const;
const LEFT_TO_A_CURATOR = [
  [P.arc, P.covaArc], [P.bath, P.kulliye], [P.twiceA, P.twiceB], [P.abricI, P.otherAbric], [P.abricI, P.kindAbric],
] as const;

beforeAll(async () => {
  drainHold = await holdPairingDrain();
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  await site(P.site, 'Fixture Rock Art of the Basin', east(0));
  await site(P.otherSite, 'Fixture Rock Art of the Valley', east(5000));
  await line(P.abricI, P.site, "Fixture Barranc de l'Infern, abrigo I", '931620-001', east(0), { rough: true });
  await line(P.abricII, P.site, "Fixture Barranc de l'Infern, abrigo II", '931620-002', east(0), { rough: true });
  await line(P.abricIII, P.site, "Fixture Barranc de l'Infern, abrigo III", '931620-003', east(0), { rough: true });
  await line(P.otherAbric, P.otherSite, "Fixture Barranc de l'Infern, abrigo IV", '931621-001', east(0), { rough: true });
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [P.kindAbric, "Fixture Barranc de l'Infern, abrigo I", east(0), POINT.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q931632001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Archaeology'`,
    [P.kindAbric],
  );
  await line(P.arc, P.site, 'Fixture Arc', '931620-004', east(2000), { item: ITEM.arc });
  await line(P.covaArc, P.site, 'Fixture Cova de Arc', '931620-005', east(2000), { item: ITEM.arc });
  await line(P.bath, P.site, 'Fixture Kulliye Bath', '931620-006', east(3000), { item: ITEM.bath });
  await line(P.kulliye, P.site, 'Fixture Kulliye', '931620-007', east(3050), { item: ITEM.kulliye });
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
     VALUES ($1, 'P361', $1 || '$c0ffee00-0000-4000-8000-000000931627', 0, $2)`,
    [ITEM.bath, ITEM.kulliye],
  );
  await line(P.twiceA, P.site, 'Fixture Abrigo del Pino', '931620-008', east(4000));
  await line(P.twiceB, P.site, 'Fixture Abrigo del Pino', '931620-008', east(4010));
});

afterAll(async () => {
  await clear();
  await drainHold.release();
  await pool.end();
});

describe('two components of one site a near pair joins (ADR-0272)', () => {
  it('stay open while the local Wikidata subset holds no build, since what holds a pair back is read there', async () => {
    expect((await pool.query('SELECT 1 FROM wikidata_subset_builds')).rowCount).toBe(0);
    await drainAgain();
    for (const [a, b] of [...SHELTERS, ...LEFT_TO_A_CURATOR]) {
      expect(await pairOf(a, b), `${a}-${b}`).toMatchObject({ answer: null, answered_by_catalogue: false });
    }
    expect(await logOf(P.abricI)).toEqual([]);
  });

  it('stay open while the build\'s unlogged tables are empty, as a database crash leaves them under its record', async () => {
    await swapInBuild();
    await drainAgain();
    for (const [a, b] of SHELTERS) {
      expect(await pairOf(a, b), `${a}-${b}`).toMatchObject({ answer: null, answered_by_catalogue: false });
    }
    expect(await logOf(P.abricI)).toEqual([]);
  });

  it('are answered two places by the list once a build is swapped in, with no place marked, naming no curator, '
    + 'with the site and both references in the history', async () => {
    await swapInBuild();
    await pool.query(
      `INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 0, '{}')`, [ITEM.kulliye],
    );
    // An earlier drain cleared every mark of the fixture's places; the build alone asks them again.
    expect((await pool.query('SELECT 1 FROM experience_pairing_due WHERE experience_id = ANY($1)', [ALL])).rowCount).toBe(0);
    expect(await drainHold.ownDrain(() => drainPairing())).not.toBeNull();

    for (const [a, b] of SHELTERS) {
      expect(await pairOf(a, b)).toMatchObject({
        answer: 'two', answered_by: null, answered_by_catalogue: true, answer_statement: null, taken_back_at: null,
      });
    }
    const pair = (await pairOf(P.abricI, P.abricII))!;
    const answered = (await logOf(P.abricI)).filter(row => row.details.proposalId === pair.id);
    expect(answered).toEqual([{
      action: 'merge_proposal_answered', curator_id: null, actor: 'catalogue',
      details: {
        proposalId: pair.id, otherId: P.abricII, otherName: "Fixture Barranc de l'Infern, abrigo II", answer: 'two',
        catalogue: 'world-heritage-list',
        basis: { siteId: P.site, siteName: 'Fixture Rock Art of the Basin', ref: '931620-001', otherRef: '931620-002' },
      },
    }]);
  });

  it('leave to a curator a shared item, a part statement, one reference read twice, two sites and a kind\'s place', async () => {
    for (const [a, b] of LEFT_TO_A_CURATOR) {
      expect(await pairOf(a, b), `${a}-${b}`).toMatchObject({ answer: null, answered_by_catalogue: false });
    }
    for (const id of [P.arc, P.bath, P.twiceA, P.kindAbric]) {
      expect((await logOf(id)).filter(row => row.action === 'merge_proposal_answered')).toEqual([]);
    }
  });

  it('are left to a curator who is answering one at that moment, and answered once the curator lets go', async () => {
    const pair = (await pairOf(P.abricII, P.abricIII))!;
    await pool.query(
      `UPDATE experience_merge_proposals SET answer = NULL, answered_at = NULL, answered_by_catalogue = false WHERE id = $1`,
      [pair.id],
    );
    const curator = await pool.connect();
    try {
      await curator.query('BEGIN');
      await curator.query(`SELECT pg_advisory_xact_lock(hashtext('merge_proposal:' || $1))`, [pair.id]);
      await drainAgain();
      expect(await pairOf(P.abricII, P.abricIII)).toMatchObject({ answer: null, answered_by_catalogue: false });
    } finally {
      await curator.query('ROLLBACK');
      curator.release();
    }
    await drainAgain();
    expect(await pairOf(P.abricII, P.abricIII)).toMatchObject({ answer: 'two', answered_by_catalogue: true });
  });

  it("become a curator's no to lying within, and a take-back of that no gives the list's answer back", async () => {
    // One shelter's ground in the other's outline, as refresh_lies_within() records it.
    await pool.query("INSERT INTO experience_lies_within (inner_id, outer_id, basis) VALUES ($1, $2, 'point')", [P.abricII, P.abricIII]);
    const caller = { id: adminId, role: 'admin' } as Express.User;
    const { proposalId } = await refuseLiesWithinAnswer({ params: { id: P.abricII, outerId: P.abricIII }, caller });
    expect(await pairOf(P.abricII, P.abricIII)).toMatchObject({
      id: proposalId, answer: 'two', answered_by: adminId, answered_by_catalogue: false,
    });

    expect(await takeBackMergeProposalAnswer({ params: { id: P.abricII, proposalId }, caller }))
      .toMatchObject({ proposalId, answer: 'two', catalogue: false });
    expect(await pairOf(P.abricII, P.abricIII)).toMatchObject({
      id: proposalId, answer: 'two', answered_by: null, answered_by_catalogue: true, taken_back_at: null,
    });

    // The answer given back is the list's, and is taken back from the history as the list's (#3206).
    expect(await takeBackMergeProposalAnswer({ params: { id: P.abricII, proposalId }, caller }))
      .toEqual({ proposalId, answer: 'two', partId: null, catalogue: true });
    expect((await logOf(P.abricII)).at(-1)).toEqual({
      action: 'merge_proposal_taken_back', curator_id: adminId, actor: 'curator',
      details: {
        proposalId, otherId: P.abricIII, otherName: "Fixture Barranc de l'Infern, abrigo III", answer: 'two',
        catalogue: 'world-heritage-list',
      },
    });
    await drainAgain();
    const open = (await pairOf(P.abricII, P.abricIII))!;
    expect(open).toMatchObject({ id: proposalId, answer: null, answered_by: null, answered_by_catalogue: false });
    expect(open.taken_back_at).not.toBeNull();
  });

  it('are taken back from the history, open again, and never answered by the list again', async () => {
    const pair = (await pairOf(P.abricI, P.abricII))!;
    const caller = { id: adminId, role: 'admin' } as Express.User;
    expect(await takeBackMergeProposalAnswer({ params: { id: P.abricI, proposalId: pair.id }, caller }))
      .toEqual({ proposalId: pair.id, answer: 'two', partId: null, catalogue: true });
    expect((await logOf(P.abricI)).at(-1)).toEqual({
      action: 'merge_proposal_taken_back', curator_id: adminId, actor: 'curator',
      details: {
        proposalId: pair.id, otherId: P.abricII, otherName: "Fixture Barranc de l'Infern, abrigo II", answer: 'two',
        catalogue: 'world-heritage-list',
      },
    });

    await drainAgain();

    const open = (await pairOf(P.abricI, P.abricII))!;
    expect(open).toMatchObject({ answer: null, answered_by: null, answered_by_catalogue: false });
    expect(open.taken_back_at).not.toBeNull();
    expect((await logOf(P.abricI)).filter(row => row.details.proposalId === pair.id).map(row => row.action))
      .toEqual(['merge_proposal_answered', 'merge_proposal_taken_back']);
  });

  it('are answered once one line lets go of the item they shared, the registry alone marking both (#3207)', async () => {
    expect(await pairOf(P.arc, P.covaArc)).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect((await pool.query('SELECT 1 FROM experience_pairing_due WHERE experience_id = ANY($1)', [ALL])).rowCount).toBe(0);

    // The item released from Cova de Arc's line, as the component-items card's release writes it.
    await pool.query(
      'UPDATE source_records SET wikidata_items = NULL WHERE experience_id = $1 AND whole_id = $2', [P.covaArc, P.site],
    );
    const marked = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM experience_pairing_due WHERE experience_id = ANY($1) ORDER BY 1', [ALL],
    );
    expect(marked.rows.map(row => row.experience_id)).toEqual([P.arc, P.covaArc]);
    expect(await drainHold.ownDrain(() => drainPairing())).not.toBeNull();

    expect(await pairOf(P.arc, P.covaArc)).toMatchObject({
      answer: 'two', answered_by: null, answered_by_catalogue: true, taken_back_at: null,
    });
  });
});
