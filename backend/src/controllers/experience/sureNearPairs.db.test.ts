import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const question = vi.hoisted(() => ({ version: 1 }));
vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: vi.fn(() => true),
}));
// The version the pass compares with the measured one, so a case can reword the question.
vi.mock('./mergeProposalSuggestions.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./mergeProposalSuggestions.js')>();
  return { ...actual, get PAIR_QUESTION_VERSION() { return question.version; } };
});

import { pool } from '../../db/index.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { nearPairAssertions } from '../admin/dataAssertions/nearPairAssertions.js';
import { SURE_READING } from './candidateReading.js';
import { refuseLiesWithinAnswer } from './liesWithinController.js';
import { askedPairSql } from './mergeProposalSuggestions.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';
import { answerSurePairs, CLEAR_OF_DRAWING_M, MEASURED_PAIR_QUESTION, surePairs } from './sureNearPairs.js';
import { SURE_OTHER_DISTANCE_M } from './sureReadings.js';

/**
 * The catalogue answers *two places* where Jev is sure and the two stand apart
 * (#3370, ADR-0291), against PostgreSQL: the rule's condition case by case, the
 * answer and its history, a curator taking it back, and the watch it is read
 * back on.
 *
 * Every case is a pair of two places on an island nobody surveys (4 S, 171 W):
 * a monument, and a square, a church or another monument beside it. The base
 * case is answered, and each other case changes one thing of it. Readings are
 * stored as the reading step stores them, for the pair as it stands. The ids
 * are the fixture's own, and every row is deleted before and after.
 */

const LAT = -4;
const LON = -171;
const A = 933700;
const B = 933701;
const C = 933702;
const D = 933703;
const ALL = [A, B, C, D];
const ADMIN = '00000000-0000-4000-8000-000000933700';
const MONUMENTS = 'Monuments & memorials';
const WORSHIP = 'Places of worship';
const SQUARES = 'Squares & streets';
const VIEW = 'Sure near pairs fixture (base layer)';
let adminId = 0;
const caller = () => ({ id: adminId, role: 'admin' } as Express.User);
const running = { isCancelled: () => false };

/** Metres east of the fixture's point, as a longitude: a degree there is about 111,050 m. */
const east = (metres: number) => LON + metres / 111_050;

/** The places gone, with their records, pairs and readings, so another case can be laid out in the same test. */
async function clearPlaces(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
}

async function clear(): Promise<void> {
  await clearPlaces();
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** What a place stands on beside its point: an outline from `west` to `east` metres, or a line between them. */
interface Drawn {
  outline?: [west: number, east: number];
  line?: [west: number, east: number];
}

/** A place in the kind `source` fills, its point `at` metres east, drawn as `drawn` says. */
async function place(id: number, name: string, source: string, at: number, drawn: Drawn = {}): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, east(at), LAT],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, 'Q' || $1::int, 'auto', NOW() FROM experience_sources s WHERE s.name = $2`,
    [id, source],
  );
  if (drawn.outline) await draw(id, 'outline', 'ST_Multi(ST_MakeEnvelope($2, $4, $3, $5, 4326))', drawn.outline, 0.0005);
  if (drawn.line) {
    await draw(id, 'line', 'ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint($2, $4), ST_MakePoint($3, $5)), 4326))', drawn.line, 0);
  }
}

/** An outline or a line on the place's record, as a run writes it; the place's copy follows by trigger. */
async function draw(id: number, role: string, geom: string, [west, to]: [number, number], half: number): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $6, ${geom}, '{way/1}', 'local', NOW() FROM source_records r WHERE r.experience_id = $1`,
    [id, east(west), east(to), LAT - half, LAT + half, role],
  );
}

/** How the pass found the pair, where a case asks for other than two alike names 200 m apart. */
interface Found { exact?: boolean; foundBy?: string }

/** The open pair of `a` and `b`, as the near-places pass proposes one. */
async function propose(a: number, b: number, found: Found = {}): Promise<number> {
  const by = found.foundBy ?? 'similar';
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_merge_proposals
            (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, shared_item, found_statement)
     SELECT a.id, b.id, round(ST_Distance(a.pin::geography, b.pin::geography)), 0.6, $3, 300, $4, $5, $6
       FROM experiences a, experiences b WHERE a.id = $1 AND b.id = $2 RETURNING id`,
    [a, b, found.exact ?? false, by,
      by === 'shared_item' ? 'Q933700001' : null, by === 'statement' ? JSON.stringify({ partId: a }) : null],
  )).rows[0].id;
}

/** The place `id` moved to `metres` east, and the pair paired again at the new pins. */
async function moved(pair: number, id: number, metres: number): Promise<void> {
  await moveOnly(id, metres);
  await pool.query(
    `UPDATE experience_merge_proposals p SET distance_m = round(ST_Distance(a.pin::geography, b.pin::geography))
       FROM experiences a, experiences b WHERE p.id = $1 AND a.id = p.place_a AND b.id = p.place_b`, [pair],
  );
}

/** The place `id` moved to `metres` east, its pairs left as they were found. */
const moveOnly = (id: number, metres: number) =>
  pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326) WHERE id = $1', [id, east(metres), LAT]);

/** The place `id` put in Kiribati: a base-layer region the neutral point of view gives that country. */
async function inKiribati(id: number): Promise<void> {
  const region = (await pool.query<{ id: number }>(
    `WITH v AS (INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id)
     INSERT INTO regions (world_view_id, name) SELECT v.id, 'Phoenix Islands' FROM v RETURNING id`, [VIEW],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = 'KI'`, [region],
  );
  await pool.query(`INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`, [id, region]);
}

/** Jev's reading of the pair, stored for the pair as it stands. */
async function reading(id: number, judgement: string | null = 'two', confidence = 0.95, model = 'jev-1.16.0'): Promise<void> {
  await pool.query(
    `INSERT INTO experience_merge_suggestions (place_a, place_b, proposal_id, asked, judgement, confidence, probabilities, model)
     SELECT p.place_a, p.place_b, p.id, ${askedPairSql('p', 'a', 'b')}, $2, $3, '{}'::jsonb, $4
       FROM experience_merge_proposals p JOIN experiences a ON a.id = p.place_a JOIN experiences b ON b.id = p.place_b
      WHERE p.id = $1`,
    [id, judgement, confidence, model],
  );
}

/** The base case: two monuments 200 m apart. */
async function twoMonuments(found: Found = {}): Promise<number> {
  await place(A, 'Fixture Obelisk of the North', MONUMENTS, 0);
  await place(B, 'Fixture Obelisk of the South', MONUMENTS, 200);
  return propose(A, B, found);
}

/** A square drawn from -40 to 40 m around its point, and a church `at` metres east of the point, Jev sure they are two. */
async function churchBySquare(at: number, church: Drawn = {}, square: Drawn = { outline: [-40, 40] }): Promise<number> {
  await place(A, 'Fixture Cathedral Square', SQUARES, 0, square);
  await place(B, 'Fixture Cathedral', WORSHIP, at, church);
  const id = await propose(A, B, { foundBy: 'words' });
  await reading(id);
  return id;
}

/** Whether the rule takes the pair. */
const taken = async (id: number) => (await surePairs(id)).length === 1;

const pairOf = async (id: number) => (await pool.query(
  'SELECT answer, answered_by, answered_by_catalogue, answer_statement, taken_back_at FROM experience_merge_proposals WHERE id = $1', [id],
)).rows[0];

const logOf = async (id: number) => (await pool.query<{ action: string; curator_id: number | null; actor: string; details: Record<string, unknown> }>(
  'SELECT action, curator_id, actor, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [id],
)).rows;

/** A curator's word on a pair in the history, as it stays when the pair's own row does not say it. */
async function curatorSaid(on: number, other: number, action: string, answer: string): Promise<void> {
  await pool.query(
    `INSERT INTO experience_curation_log (experience_id, curator_id, action, actor, details) VALUES ($1, $2, $3, 'curator', $4)`,
    [on, adminId, action, JSON.stringify({ proposalId: 1, otherId: other, answer })],
  );
}

/** The watch's lines about the fixture's places. */
async function watched(): Promise<string[]> {
  const [watch] = nearPairAssertions;
  const { rows } = await pool.query<Record<string, unknown>>(watch.sql);
  return rows.filter(row => ALL.includes(Number(row.first_id))).map(row => watch.describe(row));
}

beforeEach(async () => {
  question.version = 1;
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the rule: Jev's reading", () => {
  it(`takes *two* at ${SURE_READING}, and leaves one below it, an unread pair and a refused answer`, async () => {
    const id = await twoMonuments();
    expect(await taken(id)).toBe(false);
    await reading(id, null, 0);
    expect(await taken(id)).toBe(false);
    await reading(id, 'two', SURE_READING - 0.01);
    expect(await taken(id)).toBe(false);
    await reading(id, 'two', SURE_READING);
    expect(await taken(id)).toBe(true);
  });

  it.each(['one', 'part_of'])('leaves *%s* to a curator, however sure Jev is', async (judgement) => {
    const id = await twoMonuments();
    await reading(id, judgement, 1);
    expect(await taken(id)).toBe(false);
  });

  it('leaves the word of a model the rule was not measured on', async () => {
    const id = await twoMonuments();
    await reading(id, 'two', 1, 'jev-1.14.0');
    expect(await taken(id)).toBe(false);
  });

  it('reads the newest judgement of the pair, not one it said before', async () => {
    const id = await twoMonuments();
    await reading(id);
    await reading(id, 'part_of', 0.99);
    expect(await taken(id)).toBe(false);
  });

  it('leaves a reading of the pair as it stood before a place was renamed or a measure moved', async () => {
    const id = await twoMonuments();
    await reading(id);
    expect(await taken(id)).toBe(true);
    await pool.query(`UPDATE experiences SET name = 'Fixture Obelisk' WHERE id = $1`, [B]);
    expect(await taken(id)).toBe(false);
    await reading(id);
    expect(await taken(id)).toBe(true);
    await moved(id, B, 210);
    expect(await taken(id)).toBe(false);
  });

  it("leaves a reading of the pair as it stood before a place's item moved or it joined a kind", async () => {
    const id = await twoMonuments();
    await reading(id);
    expect(await taken(id)).toBe(true);
    // The question names the item, and the new one is claimed as the old one was.
    await pool.query(`UPDATE source_records SET external_id = 'Q933700009' WHERE experience_id = $1`, [B]);
    expect(await taken(id)).toBe(false);
    await reading(id);
    expect(await taken(id)).toBe(true);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q933700009', 'auto', NOW() FROM experience_sources s WHERE s.name = $2`, [B, WORSHIP],
    );
    expect(await taken(id)).toBe(false);
  });

  it.each([['first', A], ['other', B]] as const)(
    'leaves a reading of the pair as it stood before its %s place was put in a country',
    async (_which, settled) => {
      const id = await twoMonuments();
      await reading(id);
      expect(await taken(id)).toBe(true);
      await inKiribati(settled);
      expect(await taken(id)).toBe(false);
    },
  );
});

describe('the rule: the two stand apart', () => {
  it('leaves a pair whose place was moved, until it is paired again at the new pins', async () => {
    const id = await twoMonuments();
    await reading(id);
    expect(await taken(id)).toBe(true);
    // 100 m apart now, while the pair still says 200.
    await moveOnly(B, 100);
    expect(await taken(id)).toBe(false);
    expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 0 });
    expect(await pairOf(id)).toMatchObject({ answer: null });
  });

  it(`takes a pair ${SURE_OTHER_DISTANCE_M} m apart and leaves one a metre nearer`, async () => {
    const id = await twoMonuments();
    await moved(id, B, SURE_OTHER_DISTANCE_M);
    await reading(id);
    expect(await taken(id)).toBe(true);
    await moved(id, B, SURE_OTHER_DISTANCE_M - 1);
    await reading(id);
    expect(await taken(id)).toBe(false);
  });

  it.each([['the lower', A, B], ['the higher', B, A]])(
    "leaves a pair where the outline of %s place holds the other's point, however far", async (_which, outer, inner) => {
      // Saint Isaac's Cathedral, inside its square and 153 m from the square's own point.
      await place(outer, 'Fixture Isaac Square', SQUARES, 0, { outline: [-40, 200] });
      await place(inner, 'Fixture Isaac Cathedral', WORSHIP, 160);
      const id = await propose(A, B);
      await reading(id);
      expect(await taken(id)).toBe(false);
    },
  );

  it(`takes a church ${CLEAR_OF_DRAWING_M} m or more off its square's outline, and leaves one nearer or inside it`, async () => {
    expect(await taken(await churchBySquare(46))).toBe(true);
    await clearPlaces();
    expect(await taken(await churchBySquare(44))).toBe(false);
    await clearPlaces();
    expect(await taken(await churchBySquare(20))).toBe(false);
  });

  it('measures from all the ground of the other place, not from its point alone', async () => {
    // The church's point stands 60 m off the square, and its walls 2 m off it.
    expect(await taken(await churchBySquare(100, { outline: [42, 140] }))).toBe(false);
    await clearPlaces();
    expect(await taken(await churchBySquare(100, { outline: [60, 140] }))).toBe(true);
  });

  it("reads a street's line as its drawing, whichever of the two is the street", async () => {
    // The Gros Horloge spans its street; a church 30 m past the street's end does not.
    expect(await taken(await churchBySquare(38, {}, { line: [-40, 40] }))).toBe(false);
    await clearPlaces();
    expect(await taken(await churchBySquare(70, {}, { line: [-40, 40] }))).toBe(true);
    await clearPlaces();
    await place(A, 'Fixture Church', WORSHIP, 70);
    await place(B, 'Fixture Church Street', SQUARES, 0, { line: [-40, 40] });
    const id = await propose(A, B);
    await reading(id);
    expect(await taken(id)).toBe(true);
  });

  it('leaves a near pair with an undrawn square, with two squares, and with no square', async () => {
    expect(await taken(await churchBySquare(100, {}, {}))).toBe(false);
    await clearPlaces();
    await place(A, 'Fixture Upper Square', SQUARES, 0, { outline: [-40, 40] });
    await place(B, 'Fixture Lower Square', SQUARES, 100, { outline: [60, 140] });
    const squares = await propose(A, B);
    await reading(squares);
    expect(await taken(squares)).toBe(false);
    await clearPlaces();
    await place(A, 'Fixture Fort', MONUMENTS, 0, { outline: [-40, 40] });
    await place(B, 'Fixture Fort Chapel', WORSHIP, 100);
    const fort = await propose(A, B);
    await reading(fort);
    expect(await taken(fort)).toBe(false);
  });

  it('leaves a pair whose church has lost its point: nothing says where it stands', async () => {
    const id = await churchBySquare(100);
    expect(await taken(id)).toBe(true);
    await pool.query('UPDATE experiences SET location = NULL WHERE id = $1', [B]);
    await reading(id);
    expect(await taken(id)).toBe(false);
  });

  it('counts a square by a record its kind admits', async () => {
    const id = await churchBySquare(100);
    expect(await taken(id)).toBe(true);
    // A second kind keeps the place offered, and the pair open, once the square's own kind refuses it.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1::int, s.kind_id, s.id, 'Q' || $1::int, 'auto', NOW() FROM experience_sources s WHERE s.name = $2`,
      [A, MONUMENTS],
    );
    await pool.query(
      `UPDATE source_records SET admission = 'refused'
        WHERE experience_id = $1 AND kind_id = (SELECT kind_id FROM experience_sources WHERE name = $2)`, [A, SQUARES],
    );
    await reading(id);
    expect(await taken(id)).toBe(false);
    // The open pair and its reading stand: at the distance the rule takes, it is taken still.
    await moved(id, B, 200);
    await reading(id);
    expect(await taken(id)).toBe(true);
  });
});

describe('the rule: what speaks for one place', () => {
  it('leaves an exact pair', async () => {
    const id = await twoMonuments({ exact: true });
    await reading(id);
    expect(await taken(id)).toBe(false);
  });

  it.each(['outline', 'shared_item', 'statement', 'within'])('leaves a pair found by %s, whatever was read of it', async (foundBy) => {
    const id = await twoMonuments({ foundBy });
    await reading(id);
    expect(await taken(id)).toBe(false);
  });

  it('leaves two places that carry one Wikidata item', async () => {
    const id = await twoMonuments();
    await pool.query(`UPDATE source_records SET wikidata_items = ARRAY['Q933700009'] WHERE experience_id = ANY($1)`, [[A, B]]);
    await reading(id);
    expect((await pool.query(
      `SELECT count(DISTINCT experience_id)::int AS n FROM place_identifiers WHERE value = 'Q933700009' AND experience_id = ANY($1)`, [[A, B]],
    )).rows[0].n).toBe(2);
    expect(await taken(id)).toBe(false);
  });
});

describe("the rule: a curator's word", () => {
  it('leaves a pair marked as taken back', async () => {
    const id = await twoMonuments();
    await reading(id);
    await pool.query('UPDATE experience_merge_proposals SET taken_back_at = NOW() WHERE id = $1', [id]);
    expect(await taken(id)).toBe(false);
  });

  it.each([
    ['answered from the lower place', A, B, 'merge_proposal_answered', 'one'],
    ['answered from the higher place', B, A, 'merge_proposal_answered', 'one'],
    ['taken back', A, B, 'merge_proposal_taken_back', 'two'],
  ])('leaves a pair the history says a curator had %s, on a row that says nothing of it', async (_how, on, other, action, answer) => {
    const id = await twoMonuments();
    await reading(id);
    await curatorSaid(on, other, action, answer);
    expect(await taken(id)).toBe(false);
  });

  it("is not a curator's word on another pair of the place", async () => {
    const id = await twoMonuments();
    await reading(id);
    await curatorSaid(A, C, 'merge_proposal_answered', 'two');
    expect(await taken(id)).toBe(true);
  });
});

describe('the pass', () => {
  it('answers the pair two places as the catalogue, and names the reading in the history', async () => {
    const id = await twoMonuments();
    await reading(id);

    expect(await answerSurePairs(running)).toEqual({ answered: 1, left: 0 });

    expect(await pairOf(id)).toEqual({
      answer: 'two', answered_by: null, answered_by_catalogue: true, answer_statement: null, taken_back_at: null,
    });
    expect(await logOf(A)).toEqual([{
      action: 'merge_proposal_answered', curator_id: null, actor: 'catalogue',
      details: { proposalId: id, otherId: B, otherName: 'Fixture Obelisk of the South', answer: 'two', catalogue: 'reading', confidence: 0.95 },
    }]);
    expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 0 });
  });

  it('answers nothing without Jev, nor while the question is another than the one measured', async () => {
    const id = await twoMonuments();
    await reading(id);
    vi.mocked(jevConfigured).mockReturnValueOnce(false);
    expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 0 });
    question.version = MEASURED_PAIR_QUESTION + 1;
    expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 0 });
    expect(await pairOf(id)).toMatchObject({ answer: null });
  });

  it('answers every pair of a place in one pass, though each answer has its places paired again', async () => {
    const first = await twoMonuments();
    await place(C, 'Fixture Obelisk of the West', MONUMENTS, -200);
    const second = await propose(A, C);
    await reading(first);
    await reading(second);
    expect(await answerSurePairs(running)).toEqual({ answered: 2, left: 0 });
  });

  it('stops between two pairs when the run is cancelled, and says what it left', async () => {
    const first = await twoMonuments();
    await reading(first);
    await place(C, 'Fixture Column of the North', MONUMENTS, 5000);
    await place(D, 'Fixture Column of the South', MONUMENTS, 5200);
    const second = await propose(C, D);
    await reading(second);

    let asked = 0;
    expect(await answerSurePairs({ isCancelled: () => (asked += 1) > 1 })).toEqual({ answered: 1, left: 1 });
    expect(await pairOf(first)).toMatchObject({ answer: 'two' });
    expect(await pairOf(second)).toMatchObject({ answer: null });
  });

  it('leaves a pair a curator is answering at that moment', async () => {
    const id = await twoMonuments();
    await reading(id);
    const curator = await pool.connect();
    try {
      await curator.query('BEGIN');
      await curator.query(`SELECT pg_advisory_xact_lock(hashtext('merge_proposal:' || $1))`, [id]);
      expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 1 });
    } finally {
      await curator.query('ROLLBACK');
      curator.release();
    }
    expect(await pairOf(id)).toMatchObject({ answer: null });
  });

  it('asks the rule again under the locks: a place renamed while the pass waited is left', async () => {
    const id = await twoMonuments();
    await reading(id);
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query(`UPDATE experiences SET name = 'Fixture Obelisk' WHERE id = $1`, [B]);
      const pass = answerSurePairs(running);
      await vi.waitFor(async () => {
        const waiting = await pool.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(waiting.rowCount).toBeGreaterThan(0);
      }, { timeout: 5000 });
      await other.query('COMMIT');
      expect(await pass).toEqual({ answered: 0, left: 0 });
    } finally {
      await other.query('ROLLBACK');
      other.release();
    }
    expect(await pairOf(id)).toMatchObject({ answer: null, answered_by_catalogue: false });
    expect(await logOf(A)).toEqual([]);
  });
});

describe('after the answer', () => {
  it("is taken back from the history as Jev's reading, open again, and never answered so again", async () => {
    const id = await twoMonuments();
    await reading(id);
    await answerSurePairs(running);

    expect(await takeBackMergeProposalAnswer({ params: { id: A, proposalId: id }, caller: caller() }))
      .toEqual({ proposalId: id, answer: 'two', partId: null, catalogue: true });

    expect((await logOf(A)).at(-1)).toEqual({
      action: 'merge_proposal_taken_back', curator_id: adminId, actor: 'curator',
      details: { proposalId: id, otherId: B, otherName: 'Fixture Obelisk of the South', answer: 'two', catalogue: 'reading' },
    });
    expect(await answerSurePairs(running)).toEqual({ answered: 0, left: 0 });
    const open = await pairOf(id);
    expect(open).toMatchObject({ answer: null, answered_by: null, answered_by_catalogue: false });
    expect(open.taken_back_at).not.toBeNull();
  });

  it('is proposed no more, and lying within is still read off the ground', async () => {
    const id = await churchBySquare(46);
    expect(await answerSurePairs(running)).toEqual({ answered: 1, left: 0 });
    // The square is drawn anew, and the church stands on it.
    await pool.query(
      `UPDATE record_geometries SET geom = ST_Multi(ST_MakeEnvelope($2, $4, $3, $5, 4326)) WHERE experience_id = $1`,
      [A, east(-40), east(80), LAT - 0.0005, LAT + 0.0005],
    );
    await pool.query('INSERT INTO experience_pairing_due (experience_id) SELECT unnest($1::int[]) ON CONFLICT DO NOTHING', [[A, B]]);
    expect(await drainPairing()).not.toBeNull();

    expect(await pairOf(id)).toMatchObject({ answer: 'two', answered_by_catalogue: true });
    expect((await pool.query(
      'SELECT 1 FROM experience_merge_proposals WHERE answer IS NULL AND (place_a = ANY($1) OR place_b = ANY($1))', [[A, B]],
    )).rowCount).toBe(0);
    expect((await pool.query('SELECT inner_id, outer_id FROM experience_lies_within WHERE inner_id = $1', [B])).rows)
      .toEqual([{ inner_id: B, outer_id: A }]);
  });

  it("gives way to a curator's no to lying within, and comes back as Jev's reading when that is taken back", async () => {
    const id = await churchBySquare(46);
    await answerSurePairs(running);
    await pool.query("INSERT INTO experience_lies_within (inner_id, outer_id, basis) VALUES ($1, $2, 'point')", [B, A]);

    const refused = await refuseLiesWithinAnswer({ params: { id: B, outerId: A }, caller: caller() });
    expect(refused.proposalId).toBe(id);
    expect(await pairOf(id)).toMatchObject({ answer: 'two', answered_by: adminId, answered_by_catalogue: false });
    expect(await watched()).toEqual([]);

    await takeBackMergeProposalAnswer({ params: { id: A, proposalId: id }, caller: caller() });
    expect(await pairOf(id)).toMatchObject({ answer: 'two', answered_by: null, answered_by_catalogue: true });
    expect(await watched()).toHaveLength(1);
    await takeBackMergeProposalAnswer({ params: { id: A, proposalId: id }, caller: caller() });
    expect((await logOf(A)).at(-1)).toMatchObject({
      action: 'merge_proposal_taken_back', details: { answer: 'two', catalogue: 'reading' },
    });
  });
});

describe('the watch', () => {
  it('lists each answer with both places, their distance, the confidence and what let it through', async () => {
    const far = await twoMonuments();
    await reading(far, 'two', 0.97);
    await place(C, 'Fixture Market Square', SQUARES, 5000, { outline: [4960, 5040] });
    await place(D, 'Fixture Market Church', WORSHIP, 5060);
    const near = await propose(C, D);
    await reading(near, 'two', 0.91);
    expect(await watched()).toEqual([]);

    await answerSurePairs(running);
    // What Jev was asked of the pair at another moment says nothing of what the answer rested on.
    await reading(near, 'two', 0.5);
    await pool.query(
      `UPDATE experience_merge_suggestions SET asked = asked || '{"aName": "Another name"}', asked_at = NOW() - INTERVAL '1 minute'
        WHERE place_a = $1 AND confidence = 0.5`, [C],
    );

    expect(await watched()).toEqual([
      `Fixture Market Square (#${C}) and Fixture Market Church (#${D}). They stand 60 m apart, and Jev is sure at 0.91. `
        + `Let through: ${CLEAR_OF_DRAWING_M} m or more outside the square's or street's drawing`,
      `Fixture Obelisk of the North (#${A}) and Fixture Obelisk of the South (#${B}). They stand 200 m apart, and Jev is sure at 0.97. `
        + `Let through: ${SURE_OTHER_DISTANCE_M} m or more apart`,
    ]);
  });

  it("leaves out a curator's two places, the World Heritage list's, and an answer taken back", async () => {
    const id = await twoMonuments();
    await reading(id);
    await pool.query(
      `UPDATE experience_merge_proposals SET answer = 'two', answered_at = NOW(), answered_by = $2 WHERE id = $1`, [id, adminId],
    );
    expect(await watched()).toEqual([]);
    await pool.query('UPDATE experience_merge_proposals SET answered_by = NULL, answered_by_catalogue = true WHERE id = $1', [id]);
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, action, actor, details) VALUES ($1, 'merge_proposal_answered', 'catalogue', $2)`,
      [A, JSON.stringify({ proposalId: id, otherId: B, answer: 'two', catalogue: 'world-heritage-list' })],
    );
    expect(await watched()).toEqual([]);

    await pool.query(
      'UPDATE experience_merge_proposals SET answer = NULL, answered_at = NULL, answered_by_catalogue = false WHERE id = $1', [id],
    );
    expect(await answerSurePairs(running)).toEqual({ answered: 1, left: 0 });
    expect(await watched()).toHaveLength(1);
    await takeBackMergeProposalAnswer({ params: { id: A, proposalId: id }, caller: caller() });
    expect(await watched()).toEqual([]);
  });
});

describe('the key a reading is kept under', () => {
  it("names the question's version from the second on, so a reading of version 1 keeps its key", async () => {
    const id = await twoMonuments();
    const key = async (version: number) => (await pool.query<{ asked: Record<string, unknown> }>(
      `SELECT ${askedPairSql('p', 'a', 'b', version)} AS asked
         FROM experience_merge_proposals p JOIN experiences a ON a.id = p.place_a JOIN experiences b ON b.id = p.place_b WHERE p.id = $1`, [id],
    )).rows[0].asked;
    const first = await key(1);
    expect(first).not.toHaveProperty('version');
    expect(await key(2)).toEqual({ ...first, version: 2 });
  });
});
