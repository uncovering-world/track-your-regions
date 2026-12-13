import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { STATEMENT_SOURCE_ID } from '../../db/membership.js';

/**
 * The pass answering a near pair "part of" off Wikidata (#1991, ADR-0150),
 * executed against PostgreSQL, and a curator taking that answer back.
 *
 * The fixture is Matera's shape on an island nobody surveys (2 S, 171 W): a
 * World Heritage site and the district inside it, whose item states P361 "part
 * of" the site's item, as the Sassi di Matera's (Q2350404) states of the
 * site's (Q55739617). Beside it, three pairs the pass leaves to a curator: one
 * whose items are tied only by P276 "location", one whose items say nothing of
 * each other, and one whose items each claim to be part of the other. The
 * items are the fixture's own, never real ones; ids are the fixture's, and
 * every row is deleted before and after.
 */

const ISLAND = { lat: -2.0, lon: -171.0 };
const P = {
  site: 9750, district: 9751, square: 9752, squareTwin: 9753, abbey: 9754, abbeyTwin: 9755, fort: 9756, fortTwin: 9757,
  lighthouse: 928431, harbour: 928432, crane: 928433,
  frontiers: 928434, wall: 928435, sector: 928436, milecastle: 928437, gateway: 928438,
  frontiers2: 928439, wall2: 928440, milecastle42: 928441, gate42: 928442, pivot42: 928443,
  turret: 928444, turretStair: 928445,
  vallum: 928446, vallumFort: 928447, vallumMilecastle: 928448,
} as const;
const ALL = Object.values(P);
const ITEM: Record<number, string> = {
  [P.site]: 'Q9750003', [P.district]: 'Q9751003', [P.square]: 'Q9752003', [P.squareTwin]: 'Q9753003',
  [P.abbey]: 'Q9754003', [P.abbeyTwin]: 'Q9755003', [P.fort]: 'Q9756003', [P.fortTwin]: 'Q9757003',
  [P.lighthouse]: 'Q928431003', [P.harbour]: 'Q928432003', [P.crane]: 'Q928433003',
  [P.frontiers]: 'Q928434003', [P.wall]: 'Q928435003', [P.sector]: 'Q928436003', [P.milecastle]: 'Q928437003',
  [P.gateway]: 'Q928438003', [P.frontiers2]: 'Q928439003', [P.wall2]: 'Q928440003', [P.milecastle42]: 'Q928441003',
  [P.gate42]: 'Q928442003', [P.pivot42]: 'Q928443003', [P.turret]: 'Q928444003', [P.turretStair]: 'Q928445003',
  [P.vallum]: 'Q928446003', [P.vallumFort]: 'Q928447003', [P.vallumMilecastle]: 'Q928448003',
};
const ITEMS = Object.values(ITEM);
const ADMIN = '00000000-0000-4000-8000-000000009750';
let adminId = 0;

/** Metres east of the island's centre as degrees of longitude, near the equator. */
const east = (metres: number) => ISLAND.lon + metres / 111_320;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1)', [ITEMS]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** A published place whose membership knows it by its item, so the item claims its identity. */
async function place(id: number, name: string, source: 'Places of worship' | 'Archaeology', lon: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, ISLAND.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, ITEM[id], source],
  );
}

/** A statement of the subject's item, its id of Wikidata's shape, which a part's record is keyed by. */
async function statement(subject: number, property: string, value: number): Promise<void> {
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
     VALUES ($1, $2, $1 || '$' || md5($1 || $2 || $3), 0, $3)`,
    [ITEM[subject], property, ITEM[value]],
  );
}

interface PairRow {
  id: number;
  place_a: number;
  answer: string | null;
  part_id: number | null;
  answered_by: number | null;
  answered_by_catalogue: boolean;
  answer_statement: Record<string, string> | null;
  taken_back_at: Date | null;
}

const pairOf = async (a: number) => (await pool.query<PairRow>(
  `SELECT id, place_a, answer, part_id, answered_by, answered_by_catalogue, answer_statement, taken_back_at
     FROM experience_merge_proposals WHERE place_a = $1`,
  [a],
)).rows[0];

const logOf = async (id: number) => (await pool.query<{ action: string; curator_id: number | null; details: Record<string, unknown> }>(
  'SELECT action, curator_id, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [id],
)).rows;

beforeAll(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  await place(P.site, 'Fixture Sassi and Rock Churches', 'Archaeology', east(0));
  await place(P.district, 'Fixture Sassi', 'Places of worship', east(200));
  await statement(P.district, 'P361', P.site);
  await place(P.square, 'Fixture Square', 'Archaeology', east(10000));
  await place(P.squareTwin, 'Fixture Square', 'Places of worship', east(10020));
  await statement(P.squareTwin, 'P276', P.square);
  await place(P.abbey, 'Fixture Abbey', 'Archaeology', east(20000));
  await place(P.abbeyTwin, 'Fixture Abbey', 'Places of worship', east(20020));
  await place(P.fort, 'Fixture Fort', 'Archaeology', east(30000));
  await place(P.fortTwin, 'Fixture Fort', 'Places of worship', east(30020));
  await statement(P.fort, 'P361', P.fortTwin);
  await statement(P.fortTwin, 'P361', P.fort);
  await drainPairing();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a near pair Wikidata answers part of (#1991)', () => {
  it('is answered by the pass with the part the statement names, the statement and a history row naming no curator', async () => {
    const pair = await pairOf(P.site);
    expect(pair).toMatchObject({
      answer: 'part_of', part_id: P.district, answered_by: null, answered_by_catalogue: true,
      answer_statement: { property: 'P361', subject: ITEM[P.district], value: ITEM[P.site] },
    });
    expect(await logOf(P.site)).toEqual([{
      action: 'merge_proposal_answered', curator_id: null,
      details: {
        proposalId: pair.id, otherId: P.district, otherName: 'Fixture Sassi', answer: 'part_of', partId: P.district,
        catalogue: 'wikidata', statement: { property: 'P361', subject: ITEM[P.district], value: ITEM[P.site] },
      },
    }]);
  });

  it('is asked where the items are tied only by location, say nothing of each other, or each claim to be the part', async () => {
    for (const a of [P.square, P.abbey, P.fort]) {
      expect(await pairOf(a)).toMatchObject({ answer: null, answered_by_catalogue: false });
      expect(await logOf(a)).toEqual([]);
    }
  });

  it('leaves a curator\'s answer as the curator gave it', async () => {
    await statement(P.abbey, 'P527', P.abbeyTwin);
    await pool.query(
      `UPDATE experience_merge_proposals SET answer = 'two', answered_by = $2, answered_at = NOW() WHERE place_a = $1`,
      [P.abbey, adminId],
    );
    await pool.query('INSERT INTO experience_pairing_due (experience_id) VALUES ($1) ON CONFLICT DO NOTHING', [P.abbey]);
    await drainPairing();
    expect(await pairOf(P.abbey)).toMatchObject({ answer: 'two', answered_by: adminId, answered_by_catalogue: false });
  });
});

describe('a whole whose parts fall in different batches of the drain (#2842)', () => {
  it('gets each part Wikidata names, as one transaction over every place gave it', async () => {
    // The harbour holds the lighthouse and the crane, each item stating P361 "part of" the harbour's.
    // One place a batch, the lighthouse's batch comes first: had it written the harbour's part before the
    // crane's batch looked for its pairs, the harbour would have been out of pairing, and the crane no part.
    await place(P.lighthouse, 'Fixture Harbour Lighthouse', 'Places of worship', east(40000));
    await place(P.harbour, 'Fixture Harbour', 'Archaeology', east(40100));
    await place(P.crane, 'Fixture Harbour Crane', 'Places of worship', east(40200));
    // Statement ids of Wikidata's shape, which a part's record is keyed by (`source_id_fits_scheme`).
    for (const [part, n] of [[P.lighthouse, 1], [P.crane, 2]] as const) {
      await pool.query(
        `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
         VALUES ($1, 'P361', $1 || '$c0ffee00-0000-4000-8000-00000092843' || $3::int, 0, $2)`,
        [ITEM[part], ITEM[P.harbour], n],
      );
    }

    expect(await drainPairing(1)).not.toBeNull();

    // Both pairs answered part of, and each statement's record written in the harbour.
    const answers = await pool.query<{ place_a: number; place_b: number; answer: string | null }>(
      'SELECT place_a, place_b, answer FROM experience_merge_proposals WHERE place_b = $1 OR place_a = $1 ORDER BY place_a',
      [P.harbour],
    );
    expect(answers.rows).toEqual([
      { place_a: P.lighthouse, place_b: P.harbour, answer: 'part_of' },
      { place_a: P.harbour, place_b: P.crane, answer: 'part_of' },
    ]);
    const records = await pool.query<{ experience_id: number }>(
      `SELECT experience_id FROM source_records WHERE source_id = $1 AND whole_id = $2 ORDER BY experience_id`,
      [STATEMENT_SOURCE_ID, P.harbour],
    );
    expect(records.rows.map(row => row.experience_id)).toEqual([P.lighthouse, P.crane]);
  });
});

describe('a near pair whose part the chain rule refuses (#2126)', () => {
  /** Each place a part of the one after it, as the parts stand before the drain. */
  async function nest(chain: number[]): Promise<void> {
    for (let i = 0; i + 1 < chain.length; i++) {
      await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [chain[i], chain[i + 1]]);
    }
  }
  const pairBetween = async (a: number, b: number) => (await pool.query<PairRow>(
    `SELECT id, place_a, answer, part_id, answered_by, answered_by_catalogue, answer_statement, taken_back_at
       FROM experience_merge_proposals WHERE place_a = $1 AND place_b = $2`,
    [a, b],
  )).rows[0];
  const recordsIn = async (whole: number) =>
    (await pool.query('SELECT 1 FROM source_records WHERE whole_id = $1 AND source_id = $2', [whole, STATEMENT_SOURCE_ID])).rowCount;

  it('stays open for a curator, with no history row, where its part would nest a fifth place', async () => {
    // The Frontiers of the Roman Empire over Hadrian's Wall over its sector over Milecastle 39: four places,
    // each a part of the one before. The milecastle's north gate, 20 m off, states P361 "part of" the
    // milecastle's item; as the milecastle's part it would be the fifth.
    await place(P.frontiers, 'Fixture Frontiers of the Roman Empire', 'Archaeology', east(60000));
    await place(P.wall, "Fixture Hadrian's Wall", 'Archaeology', east(62000));
    await place(P.sector, 'Fixture Whin Sill Sector', 'Archaeology', east(64000));
    await place(P.milecastle, 'Fixture Milecastle 39', 'Archaeology', east(66000));
    await place(P.gateway, 'Fixture Milecastle 39 North Gate', 'Places of worship', east(66020));
    await nest([P.frontiers, P.wall, P.sector, P.milecastle]);
    await statement(P.gateway, 'P361', P.milecastle);

    await drainPairing();

    expect(await pairOf(P.milecastle)).toMatchObject({
      answer: null, part_id: null, answered_by_catalogue: false, answer_statement: null, taken_back_at: null,
    });
    expect(await recordsIn(P.milecastle)).toBe(0);
    expect(await logOf(P.milecastle)).toEqual([]);
    expect(await logOf(P.gateway)).toEqual([]);
  });

  it('opens a pair again where the parts its round wrote make it a fifth place, and the drain ends', async () => {
    // The frontiers over the wall over Milecastle 42 stand: three places. In one round the milecastle's
    // gate states P361 "part of" the milecastle and the gate's pivot stone "part of" the gate. Each passes
    // on the parts as they stand; whichever record is written first, the second would make five. Two
    // places of one kind are never a pair, so the gate stands in another kind than the other two.
    await place(P.frontiers2, 'Fixture Frontiers of the Roman Empire, again', 'Archaeology', east(70000));
    await place(P.wall2, "Fixture Hadrian's Wall, again", 'Archaeology', east(72000));
    await place(P.milecastle42, 'Fixture Milecastle 42', 'Archaeology', east(74000));
    await place(P.gate42, 'Fixture Milecastle 42 Gate', 'Places of worship', east(74020));
    await place(P.pivot42, 'Fixture Milecastle 42 Gate Pivot Stone', 'Archaeology', east(74030));
    await nest([P.frontiers2, P.wall2, P.milecastle42]);
    await statement(P.gate42, 'P361', P.milecastle42);
    await statement(P.pivot42, 'P361', P.gate42);

    expect(await drainPairing()).not.toBeNull();

    // One record stands, with its answer and its history row. The other pair is open again with no
    // part, or gone where its round made one of its places a whole, which the pass leaves out.
    const pairs = [
      { pair: await pairBetween(P.milecastle42, P.gate42), whole: P.milecastle42 },
      { pair: await pairBetween(P.gate42, P.pivot42), whole: P.gate42 },
    ];
    const standing = pairs.filter(one => one.pair?.answer === 'part_of');
    const refused = pairs.filter(one => one.pair?.answer !== 'part_of');
    expect(standing).toHaveLength(1);
    expect(await recordsIn(standing[0].whole)).toBe(1);
    expect(await recordsIn(refused[0].whole)).toBe(0);
    if (refused[0].pair) {
      expect(refused[0].pair).toMatchObject({
        answer: null, part_id: null, answered_by_catalogue: false, answer_statement: null, taken_back_at: null,
      });
    }
    const answered = (await Promise.all([P.milecastle42, P.gate42, P.pivot42].map(logOf))).flat()
      .filter(row => row.action === 'merge_proposal_answered');
    expect(answered.map(row => row.details.proposalId)).toEqual([standing[0].pair.id]);
  });

  it('answers no pair by a statement whose id cannot key the record, and leaves it to a curator', async () => {
    await place(P.turret, 'Fixture Turret 39a', 'Archaeology', east(80000));
    await place(P.turretStair, 'Fixture Turret 39a Stair', 'Places of worship', east(80015));
    await pool.query(
      `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
       VALUES ($1, 'P361', $1 || '$not-a-statement-id', 0, $2)`,
      [ITEM[P.turretStair], ITEM[P.turret]],
    );

    expect(await drainPairing()).not.toBeNull();

    expect(await pairBetween(P.turret, P.turretStair)).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await recordsIn(P.turret)).toBe(0);
    expect(await logOf(P.turret)).toEqual([]);

    // A pair the catalogue answered by that statement before the answer read only ids that fit stands
    // answered with no part; the next drain of its places opens it again.
    await pool.query(
      `UPDATE experience_merge_proposals
          SET answer = 'part_of', part_id = $3, answered_at = NOW(), answered_by_catalogue = true,
              answer_statement = jsonb_build_object('property', 'P361', 'subject', $4::text, 'value', $5::text)
        WHERE place_a = $1 AND place_b = $2`,
      [P.turret, P.turretStair, P.turretStair, ITEM[P.turretStair], ITEM[P.turret]],
    );

    expect(await drainPairing()).not.toBeNull();

    expect(await pairBetween(P.turret, P.turretStair)).toMatchObject({
      answer: null, part_id: null, answered_by_catalogue: false, answer_statement: null,
    });
    expect(await recordsIn(P.turret)).toBe(0);
  });
});

describe("a near pair whose part would make a kind's place shown by its parts (ADR-0255)", () => {
  it('stays open for a curator, the drain ends, and the place keeps its shape and its own point', async () => {
    // The Vallum, an earthwork a kind offers, holds a fort 900 m east as a curator's part. A milecastle
    // 200 m west states P361 "part of" the Vallum's item: with it the parts would lie 1.1 km apart and
    // make the Vallum shown by them, which no item finds. Its point is its own, no record's.
    await place(P.vallum, 'Fixture Vallum', 'Archaeology', east(90000));
    await place(P.vallumFort, 'Fixture Vallum Fort', 'Archaeology', east(90900));
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [P.vallum, P.vallumFort]);
    await place(P.vallumMilecastle, 'Fixture Vallum Milecastle', 'Places of worship', east(89800));
    await statement(P.vallumMilecastle, 'P361', P.vallum);
    const before = await pool.query<{ shape: string; location: string }>(
      'SELECT shape, ST_AsText(location) AS location FROM experiences WHERE id = $1', [P.vallum],
    );
    expect(before.rows[0].shape).toBe('area');

    expect(await drainPairing()).not.toBeNull();

    const pair = await pool.query<PairRow>(
      `SELECT id, place_a, answer, part_id, answered_by, answered_by_catalogue, answer_statement, taken_back_at
         FROM experience_merge_proposals WHERE place_a = $1 AND place_b = $2`,
      [P.vallum, P.vallumMilecastle],
    );
    expect(pair.rows[0]).toMatchObject({ answer: null, part_id: null, answered_by_catalogue: false, answer_statement: null });
    const records = await pool.query('SELECT 1 FROM source_records WHERE whole_id = $1 AND source_id = $2', [P.vallum, STATEMENT_SOURCE_ID]);
    expect(records.rowCount).toBe(0);
    const after = await pool.query<{ shape: string; location: string }>(
      'SELECT shape, ST_AsText(location) AS location FROM experiences WHERE id = $1', [P.vallum],
    );
    expect(after.rows[0]).toEqual(before.rows[0]);
    const due = await pool.query('SELECT 1 FROM experience_pairing_due WHERE experience_id = $1', [P.vallum]);
    expect(due.rowCount).toBe(0);
  });
});

describe('taking a part of back (#1991)', () => {
  it('opens the pair again, records the take-back, and the pass never answers it from Wikidata again', async () => {
    const pair = await pairOf(P.site);
    const caller = { id: adminId, role: 'admin' } as Express.User;
    expect(await takeBackMergeProposalAnswer({ params: { id: P.site, proposalId: pair.id }, caller }))
      .toEqual({ proposalId: pair.id, answer: 'part_of', partId: P.district, catalogue: true });

    const open = await pairOf(P.site);
    expect(open).toMatchObject({ answer: null, part_id: null, answered_by_catalogue: false, answer_statement: null });
    expect(open.taken_back_at).not.toBeNull();
    expect((await logOf(P.site)).at(-1)).toEqual({
      action: 'merge_proposal_taken_back', curator_id: adminId,
      details: { proposalId: pair.id, otherId: P.district, otherName: 'Fixture Sassi', answer: 'part_of', partId: P.district, catalogue: 'wikidata' },
    });

    await pool.query('INSERT INTO experience_pairing_due (experience_id) VALUES ($1) ON CONFLICT DO NOTHING', [P.site]);
    await drainPairing();
    expect(await pairOf(P.site)).toMatchObject({ answer: null, answered_by_catalogue: false });

    // Nothing left to take back: refused, and nothing written.
    await expect(takeBackMergeProposalAnswer({ params: { id: P.site, proposalId: pair.id }, caller }))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it('takes a curator\'s two places back the same way', async () => {
    const pair = await pairOf(P.abbey);
    const caller = { id: adminId, role: 'admin' } as Express.User;
    expect(await takeBackMergeProposalAnswer({ params: { id: P.abbey, proposalId: pair.id }, caller }))
      .toEqual({ proposalId: pair.id, answer: 'two', partId: null, catalogue: false });
    expect(await pairOf(P.abbey)).toMatchObject({ answer: null, answered_by: null });
  });
});
