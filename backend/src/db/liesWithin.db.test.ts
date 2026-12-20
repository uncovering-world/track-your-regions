import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { lockTwoExperiences } from './experienceWriter.js';
import { getVisitedIds } from '../controllers/experience/experienceVisitController.js';
import { takeBackMergeProposal } from '../controllers/experience/mergeProposalAnswers.js';
import { withdrawStatementPartRecord, writeStatementPartRecords } from '../services/sync/statementPartWriter.js';
import { candidatePairsSql, drainPairing } from '../services/sync/mergeProposalFinder.js';
import { refuseLiesWithinAnswer } from '../controllers/experience/liesWithinController.js';
import { getExperience } from '../controllers/experience/experienceQueryController.js';
import { leafCountSql } from './visits.js';

/**
 * What lies within what (#2125, ADR-0232 decision 6), against PostgreSQL:
 * the pairs `refresh_lies_within()` derives from geometry and the guards that
 * keep a pair out, the visit a place within another gives the other, the
 * question two places with one outline ask, and the part a Wikidata statement
 * makes.
 *
 * The places stand where they stand on the ground, their outlines drawn as
 * boxes around them: Palace Square and the Alexander Column at its centre,
 * Red Square with Saint Basil's on it, Castel Sant'Angelo, which the castle
 * and the national museum hold as one outline, Yellowstone and Old Faithful,
 * Museum Island and the James-Simon-Galerie, the Danish Wadden Sea and Mandø
 * By, Hiroshima's Children's Peace Monument 140 m from the Genbaku Dome's
 * footprint, and the Town Hall and Roland on the Marketplace of Bremen.
 * Everything is deleted before and after; the dependants cascade.
 */

const BASE = 926000;
const SQUARE = 926001;
const COLUMN = 926002;
const ARCH = 926006;
const HERITAGE_POINT = 926003;
const SERIAL = 926004;
const COMPONENT = 926005;
const RED_SQUARE = 926010;
const SAINT_BASIL = 926011;
const PROMENADE = 926012;
const GARDEN = 926013;
const CASTLE = 926020;
const MUSEUM = 926021;
const YELLOWSTONE = 926030;
const OLD_FAITHFUL = 926031;
const MUSEUM_ISLAND = 926040;
const GALLERY = 926041;
const WADDEN = 926050;
const DANISH = 926051;
const GERMAN = 926052;
const DUTCH = 926053;
const MANDO = 926054;
const DOME = 926060;
const MONUMENT = 926061;
const PENDING = 926070;
const PENDING_INNER = 926071;
const BREMEN = 926080;
const ROLAND = 926081;
const MARKETPLACE = 926082;
const PERGAMON = 926090;
const ALTAR = 926091;
const FUJISAN = 926100;
const OSHINO_HAKKAI = 926101;
const POND = 926102;
const SHRINE = 926103;
const TRAVELLER = '00000000-0000-4000-8000-000000926999';
const CURATOR = '00000000-0000-4000-8000-000000926998';

/** The near-places pass's pairs of the castle alone. */
const CASTLE_ONLY = `ARRAY[${CASTLE}]`;

let userId = 0;
let curatorId = 0;

/** A box `half` degrees each side of a point, as an outline. */
const box = (lon: number, lat: number, half: number) =>
  `ST_Multi(ST_MakeEnvelope(${lon - half}, ${lat - half / 2}, ${lon + half}, ${lat + half / 2}, 4326))`;
const point = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a BETWEEN $1 AND $2 OR place_b BETWEEN $1 AND $2', [BASE, BASE + 999]);
  await pool.query('DELETE FROM experiences WHERE id BETWEEN $1 AND $2', [BASE, BASE + 999]);
  await pool.query(
    'DELETE FROM curator_assignments WHERE user_id IN (SELECT id FROM users WHERE uuid::text = ANY($1::text[]))', [[TRAVELLER, CURATOR]],
  );
  await pool.query('DELETE FROM users WHERE uuid::text = ANY($1::text[])', [[TRAVELLER, CURATOR]]);
}

/**
 * A place with its kind record from `source` (by name), offered unless
 * `pending`, holding `location` and, where given, an outline or a line.
 */
async function place(id: number, name: string, source: string, ground: {
  location?: string; boundary?: string; path?: string; type?: string; pending?: boolean;
}): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${ground.location ?? 'NULL'})`,
    [id, name],
  );
  if (source === '') return;
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, CASE WHEN s.id_scheme = 'whc-site' THEN $1::int::text ELSE 'Q' || $1::int END, $3,
            $4::varchar, CASE WHEN $4::varchar = 'pending' THEN NULL ELSE NOW() END
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, ground.type ?? null, ground.pending ? 'pending' : 'auto'],
  );
  if (ground.boundary) await view(id, 'outline', ground.boundary);
  if (ground.path) await view(id, 'line', ground.path);
}

/**
 * An outline or line on the place's first record, as a run writes it (ADR-0232
 * decision 2); the place's copy follows by trigger.
 */
async function view(id: number, role: 'outline' | 'line', geom: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $2, ${geom}, '{way/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1 ORDER BY r.kind_id IS NULL, r.id LIMIT 1`,
    [id, role],
  );
}

/** Derive the pairs of these places, as the near-places drain does. */
const refresh = (ids: number[] | null) => pool.query('SELECT refresh_lies_within($1::int[])', [ids]);

/** The pairs held, as inner:outer:basis, in order. */
async function pairs(): Promise<string[]> {
  const rows = await pool.query<{ pair: string }>(
    `SELECT inner_id || ':' || outer_id || ':' || basis AS pair FROM experience_lies_within
      WHERE inner_id BETWEEN $1 AND $2 ORDER BY inner_id, outer_id`,
    [BASE, BASE + 999],
  );
  return rows.rows.map(row => row.pair);
}

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
const visit = (placeId: number) =>
  pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, placeId]);

/** What the traveller has visited among the fixture's places, and what each was counted from. */
async function visited(): Promise<{ ids: number[]; from: Record<number, string>; counts: Record<number, string> }> {
  const answer = await getVisitedIds({ query: {}, caller: traveller() });
  const ours = (id: number) => id >= BASE && id <= BASE + 999;
  return {
    ids: answer.visitedIds.filter(ours).sort(),
    from: Object.fromEntries(answer.countedFrom.filter(row => ours(row.experienceId)).map(row => [row.experienceId, row.fromName])),
    counts: Object.fromEntries(answer.wholeProgress.filter(row => ours(row.experienceId))
      .map(row => [row.experienceId, `${row.visited ?? '?'} of ${row.total}`])),
  };
}

/** Answer a pair as a curator would, on the pair in id order. */
async function answer(a: number, b: number, given: 'two' | null, foundBy: string): Promise<void> {
  await pool.query(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, answer, answered_by, answered_at)
     VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), 10, 0.6, false, 300, $4, $3::varchar, $5,
             CASE WHEN $3::varchar IS NULL THEN NULL ELSE NOW() END)`,
    [a, b, given, foundBy, given === null ? null : curatorId],
  );
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  // Palace Square, an area by its type and its outline; the column at its centre.
  await place(SQUARE, 'Palace Square', 'Squares & streets', { boundary: box(30.3158, 59.939, 0.002), type: 'square' });
  await place(COLUMN, 'Alexander Column', 'Monuments & memorials', { location: point(30.3158, 59.939) });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what lies within what', () => {
  it('puts a monument on the square it stands on, and nothing on the monument (traveller-120)', async () => {
    await refresh(null);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
    // A second refresh writes nothing.
    const again = await pool.query<{ n: number }>('SELECT refresh_lies_within(NULL) AS n');
    expect(again.rows[0].n).toBe(0);
  });

  it('never puts a World Heritage site, a whole or a component inside by its point alone (settle-077)', async () => {
    await place(HERITAGE_POINT, 'A site pinned on the square', 'UNESCO World Heritage Sites', { location: point(30.3159, 59.9391) });
    await place(SERIAL, 'A serial site', 'UNESCO World Heritage Sites', { location: point(30.4, 59.9) });
    await place(COMPONENT, 'A component on the square', '', { location: point(30.3157, 59.9389) });
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1::int, $2::int, 10, $2::int || '-001', 'auto', NOW())`,
      [COMPONENT, SERIAL],
    );
    await refresh(null);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
    // The component's guard is its part relation, and nothing else: taken out, it lies within.
    await pool.query('DELETE FROM source_records WHERE whole_id = $1', [SERIAL]);
    await refresh([COMPONENT]);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`, `${COMPONENT}:${SQUARE}:point`]);
  });

  it('takes an outline 99.5 % inside and a line inside, never a larger outline, and only an offered outer', async () => {
    await place(RED_SQUARE, 'Red Square (Moscow)', 'Squares & streets', { boundary: box(37.6208, 55.7539, 0.003), type: 'square' });
    await place(PROMENADE, 'A promenade across the square', 'Squares & streets', {
      path: 'ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint(37.6185, 55.7539), ST_MakePoint(37.6231, 55.7539)), 4326))', type: 'promenade',
    });
    await place(GARDEN, 'A garden on the square', 'Monuments & memorials', { boundary: box(37.6208, 55.7539, 0.0012) });
    await place(PENDING, 'An outline nobody has passed', 'Squares & streets', {
      boundary: box(37.7, 55.7, 0.003), type: 'square', pending: true,
    });
    await place(PENDING_INNER, 'A statue inside it', 'Monuments & memorials', { location: point(37.7, 55.7) });
    await refresh(null);
    expect(await pairs()).toEqual([
      `${COLUMN}:${SQUARE}:point`, `${PROMENADE}:${RED_SQUARE}:line`, `${GARDEN}:${RED_SQUARE}:outline`,
    ]);
  });

  it('keeps out a pair a part relation links, and a pair the near-places pass holds open', async () => {
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-926', 'admitted', 'verified', NOW())`,
      [COLUMN, SQUARE, curatorId],
    );
    await refresh([COLUMN]);
    expect(await pairs()).toEqual([]);
    await pool.query('DELETE FROM source_records WHERE source_id = 11 AND experience_id = $1', [COLUMN]);
    await answer(COLUMN, SQUARE, null, 'words');
    await refresh([COLUMN]);
    expect(await pairs()).toEqual([]);
  });

  it('reads a place by its point where the outline it holds is not its ground (the Pergamon Altar)', async () => {
    await place(PERGAMON, 'Pergamon and its Multi-Layered Cultural Landscape', 'Monuments & memorials', {
      boundary: box(27.184, 39.132, 0.01),
    });
    await place(ALTAR, 'Pergamon Altar', 'Monuments & memorials', { location: point(13.3967, 52.5211) });
    await view(ALTAR, 'outline', box(27.184, 39.132, 0.002));
    // A curator's area keeps the altar's point in Berlin: the outline of Pergamon is not where it stands.
    await pool.query(
      "UPDATE experiences SET shape = 'area', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1",
      [ALTAR, curatorId],
    );
    const altar = await pool.query<{ shape: string; kept: boolean }>(
      'SELECT shape, location IS NOT NULL AS kept FROM experiences WHERE id = $1', [ALTAR],
    );
    expect(altar.rows).toEqual([{ shape: 'area', kept: true }]);
    await refresh(null);
    expect((await pairs()).filter(pair => pair.startsWith(`${ALTAR}:`))).toEqual([]);
    // Nor does an outline its place does not stand on hold another: Pergamon's, once a curator's
    // area keeps a point of its own far from it.
    await place(PERGAMON + 2, 'Fixture fountain', 'Monuments & memorials', { location: point(27.184, 39.132) });
    await refresh(null);
    expect(await pairs()).toContain(`${PERGAMON + 2}:${PERGAMON}:point`);
    await pool.query(
      `UPDATE experiences SET location = ${point(13.3967, 52.5211)}, shape = 'area', shape_pinned_by = $2, shape_pinned_at = NOW()
        WHERE id = $1`,
      [PERGAMON, curatorId],
    );
    await refresh(null);
    expect((await pairs()).filter(pair => pair.endsWith(`:${PERGAMON}:point`))).toEqual([]);
  });

  // A pair a Wikidata part statement proposed (ADR-0259) and one an item both places hold proposed (#2126),
  // each answered two places by a curator: the no to lying within takes the pair over and keeps what found it.
  it.each([
    { foundBy: 'statement', column: 'found_statement',
      value: { property: 'P361', subject: 'Q9260110', value: 'Q9260100', partId: SAINT_BASIL } },
    { foundBy: 'shared_item', column: 'shared_item', value: 'Q9260100' },
  ])('keeps what found a $foundBy pair under a no to lying within, and gives it back with the pair', async ({ foundBy, column, value }) => {
    await place(RED_SQUARE, 'Red Square (Moscow)', 'Squares & streets', { boundary: box(37.6208, 55.7539, 0.003), type: 'square' });
    await place(SAINT_BASIL, "Saint Basil's Cathedral", 'Places of worship', { location: point(37.6231, 55.7525) });
    await pool.query(
      `INSERT INTO experience_merge_proposals
         (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, ${column}, answer, answered_by, answered_at)
       VALUES ($1, $2, 120, 0.1, false, 10000, $3, $4, 'two', $5, NOW())`,
      [RED_SQUARE, SAINT_BASIL, foundBy, value, curatorId],
    );
    await refresh(null);
    expect(await pairs()).toContain(`${SAINT_BASIL}:${RED_SQUARE}:point`);

    const refused = await refuseLiesWithinAnswer({
      params: { id: SAINT_BASIL, outerId: RED_SQUARE }, caller: { id: curatorId, role: 'admin' } as Express.User,
    });
    const row = async () => (await pool.query<{ found_by: string; answer: string; kept: unknown }>(
      `SELECT found_by, answer, ${column} AS kept FROM experience_merge_proposals WHERE id = $1`, [refused.proposalId],
    )).rows[0];
    expect(await row()).toEqual({ found_by: 'within', answer: 'two', kept: value });

    await inTransaction(async back => {
      const locked = (await lockTwoExperiences(back, SAINT_BASIL, RED_SQUARE))!;
      expect(await takeBackMergeProposal(
        back, { a: locked.get(RED_SQUARE)!.lock, b: locked.get(SAINT_BASIL)!.lock }, refused.proposalId,
        { answer: 'two', foundBy: 'within' },
      )).toMatchObject({ answer: 'two', foundBy: 'within' });
    });
    expect(await row()).toEqual({ found_by: foundBy, answer: 'two', kept: value });
  });

  it("lets a pair two places by their names alone stand, and keeps out one a curator said is not within (St Basil's)", async () => {
    await place(RED_SQUARE, 'Red Square (Moscow)', 'Squares & streets', { boundary: box(37.6208, 55.7539, 0.003), type: 'square' });
    await place(SAINT_BASIL, "Saint Basil's Cathedral", 'Places of worship', { location: point(37.6231, 55.7525) });
    await answer(SAINT_BASIL, RED_SQUARE, 'two', 'words');
    await refresh(null);
    expect(await pairs()).toContain(`${SAINT_BASIL}:${RED_SQUARE}:point`);

    const refused = await refuseLiesWithinAnswer({
      params: { id: SAINT_BASIL, outerId: RED_SQUARE }, caller: { id: curatorId, role: 'admin' } as Express.User,
    });
    await refresh([SAINT_BASIL]);
    expect(await pairs()).not.toContain(`${SAINT_BASIL}:${RED_SQUARE}:point`);

    const takeBack = async (foundBy: string) => {
      const back = await pool.connect();
      try {
        await back.query('BEGIN');
        const locked = (await lockTwoExperiences(back, SAINT_BASIL, RED_SQUARE))!;
        const taken = await takeBackMergeProposal(
          back, { a: locked.get(RED_SQUARE)!.lock, b: locked.get(SAINT_BASIL)!.lock }, refused.proposalId, { answer: 'two', foundBy },
        );
        await back.query('COMMIT');
        return taken;
      } finally {
        back.release();
      }
    };
    // A take-back whose scope was read for the names' answer leaves the no another curator gave since.
    expect(await takeBack('words')).toBeNull();
    expect(await takeBack('within')).toMatchObject({ answer: 'two', foundBy: 'within' });
    // Taken back, the no gives back the two places on the names it replaced, which keeps no pair apart.
    const back = await pool.query<{ answer: string; found_by: string; answered_by: number | null }>(
      'SELECT answer, found_by, answered_by FROM experience_merge_proposals WHERE id = $1', [refused.proposalId],
    );
    expect(back.rows).toEqual([{ answer: 'two', found_by: 'words', answered_by: curatorId }]);
    await refresh([SAINT_BASIL]);
    expect(await pairs()).toContain(`${SAINT_BASIL}:${RED_SQUARE}:point`);

    // The answer given back is the curator's on the names, and is taken back as any two places: the pair is asked again (#3206).
    expect(await takeBack('words')).toMatchObject({ answer: 'two', foundBy: 'words', catalogue: false });
    const open = await pool.query<{ answer: string | null; answered_by: number | null; marked: boolean }>(
      'SELECT answer, answered_by, taken_back_at IS NOT NULL AS marked FROM experience_merge_proposals WHERE id = $1',
      [refused.proposalId],
    );
    expect(open.rows).toEqual([{ answer: null, answered_by: null, marked: true }]);
  });

  it('deletes a no that replaced no answer when it is taken back, and derives the pair again', async () => {
    await refresh(null);
    const refused = await refuseLiesWithinAnswer({
      params: { id: COLUMN, outerId: SQUARE }, caller: { id: curatorId, role: 'admin' } as Express.User,
    });
    const back = await pool.connect();
    try {
      await back.query('BEGIN');
      const locked = (await lockTwoExperiences(back, COLUMN, SQUARE))!;
      const [a, b] = COLUMN < SQUARE ? [COLUMN, SQUARE] : [SQUARE, COLUMN];
      await takeBackMergeProposal(back, { a: locked.get(a)!.lock, b: locked.get(b)!.lock }, refused.proposalId, { answer: 'two', foundBy: 'within' });
      await back.query('COMMIT');
    } finally {
      back.release();
    }
    // The no was never a question on the queue: taken back, the pair is gone.
    expect((await pool.query('SELECT 1 FROM experience_merge_proposals WHERE id = $1', [refused.proposalId])).rows).toEqual([]);
    await refresh([COLUMN]);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
  });

  it('asks two places with one outline as one place or two, and derives no pair either way (traveller-121, -122, settle-185)', async () => {
    const outline = box(12.4663, 41.9031, 0.0012);
    await place(CASTLE, "Castel Sant'Angelo", 'Monuments & memorials', { boundary: outline });
    await place(MUSEUM, "National Museum of Castel Sant'Angelo", 'Art Museums', { boundary: outline });
    await refresh(null);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
    const asked = await pool.query<{ place_a: number; place_b: number; found_by: string }>(
      `SELECT place_a, place_b, found_by FROM (${candidatePairsSql(CASTLE_ONLY)}) c`,
    );
    // Their names are alike, so the names' rule asks them, as it found them.
    expect(asked.rows.map(row => [row.place_a, row.place_b])).toEqual([[CASTLE, MUSEUM]]);
    expect(asked.rows[0].found_by).not.toBe('outline');

    // A tick at one visits that one alone.
    await visit(MUSEUM);
    expect((await visited()).ids).toEqual([MUSEUM]);

    // Answered two places on the outline's question, the pair is still no pair.
    await answer(CASTLE, MUSEUM, 'two', 'outline');
    await refresh([CASTLE, MUSEUM]);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
  });

  it('asks an outline pair whose names are not alike by its outline', async () => {
    const outline = box(12.4853, 41.8925, 0.002);
    await place(CASTLE, 'Roman Forum', 'Archaeology', { boundary: outline, type: 'site' });
    await place(MUSEUM, 'Historic Centre of Rome, a component', 'Monuments & memorials', { boundary: outline });
    const asked = await pool.query<{ place_a: number; place_b: number; found_by: string; matched_words: string[] | null }>(
      `SELECT place_a, place_b, found_by, matched_words FROM (${candidatePairsSql(CASTLE_ONLY)}) c`,
    );
    expect(asked.rows).toEqual([{ place_a: CASTLE, place_b: MUSEUM, found_by: 'outline', matched_words: null }]);
  });

  it('makes the museum seen inside the castle a part of it on a curator\'s word, and its tick visits both (settle-186)', async () => {
    const outline = box(12.4663, 41.9031, 0.0012);
    await place(CASTLE, "Castel Sant'Angelo", 'Monuments & memorials', { boundary: outline });
    await place(MUSEUM, "National Museum of Castel Sant'Angelo", 'Art Museums', { boundary: outline });
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-927', 'admitted', 'verified', NOW())`,
      [MUSEUM, CASTLE, curatorId],
    );
    await refresh(null);
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
    await visit(MUSEUM);
    const seen = await visited();
    expect(seen.ids).toEqual([CASTLE, MUSEUM]);
    // A whole of claimed parts reads no count.
    expect(seen.counts).toEqual({});
  });
});

describe("a curator's no, through the endpoint", () => {
  const no = (role: 'admin' | 'curator') =>
    refuseLiesWithinAnswer({ params: { id: COLUMN, outerId: SQUARE }, caller: { id: curatorId, role } as Express.User });

  it('refuses a curator whose scope does not reach both places, and writes nothing', async () => {
    await refresh(null);
    await expect(no('curator')).rejects.toMatchObject({ statusCode: 403 });
    expect(await pairs()).toEqual([`${COLUMN}:${SQUARE}:point`]);
  });

  it('takes the column off the square at once, logs the no on the lower id, and refuses a second no', async () => {
    await refresh(null);
    const answered = await no('admin');
    expect(answered).toMatchObject({ innerId: COLUMN, outerId: SQUARE });
    expect(await pairs()).toEqual([]);
    const logged = await pool.query<{ experience_id: number; details: Record<string, unknown> }>(
      `SELECT experience_id, details FROM experience_curation_log WHERE action = 'merge_proposal_answered' AND (details->>'proposalId')::int = $1`,
      [answered.proposalId],
    );
    expect(logged.rows).toEqual([{
      experience_id: SQUARE,
      details: expect.objectContaining({ otherId: COLUMN, answer: 'two', foundBy: 'within', innerId: COLUMN, outerId: SQUARE }),
    }]);
    await expect(no('admin')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('is offered on the column\'s card only to a caller the endpoint takes it from (#2842)', async () => {
    await refresh(null);
    const offered = async (caller: Express.User | undefined) =>
      (await getExperience({ params: { id: COLUMN }, caller })).lies_within.map(outer => [outer.id, outer.may_refuse]);
    const scope = (source: string) => pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', s.id, $1 FROM experience_sources s WHERE s.name = $2`,
      [curatorId, source],
    );
    expect(await offered(undefined)).toEqual([[SQUARE, false]]);
    expect(await offered(traveller())).toEqual([[SQUARE, false]]);
    expect(await offered({ id: curatorId, role: 'admin' } as Express.User)).toEqual([[SQUARE, true]]);
    // A curator of the column's kind curates the column and not the square: no button, as the endpoint answers 403.
    const curator = { id: curatorId, role: 'curator' } as Express.User;
    await scope('Monuments & memorials');
    expect(await offered(curator)).toEqual([[SQUARE, false]]);
    await expect(no('curator')).rejects.toMatchObject({ statusCode: 403 });
    await scope('Squares & streets');
    expect(await offered(curator)).toEqual([[SQUARE, true]]);
  });
});

describe('a visit to a place within another', () => {
  it('visits the square from the column, and says so; a tick on the square visits no column (traveller-120)', async () => {
    await refresh(null);
    await visit(COLUMN);
    expect(await visited()).toEqual({ ids: [SQUARE, COLUMN].sort(), from: { [SQUARE]: 'Alexander Column' }, counts: {} });
    await pool.query('DELETE FROM user_visits WHERE user_id = $1', [userId]);
    await visit(SQUARE);
    expect(await visited()).toEqual({ ids: [SQUARE], from: {}, counts: {} });
  });

  it('visits the square once from two monuments ticked on it, in the read\'s own list and its total (#3073)', async () => {
    await place(ARCH, 'General Staff Arch', 'Monuments & memorials', { location: point(30.3165, 59.9393) });
    await refresh(null);
    await visit(COLUMN);
    await visit(ARCH);
    const answer = await getVisitedIds({ query: {}, caller: traveller() });
    expect(answer.visitedIds.filter(id => id >= BASE && id <= BASE + 999).sort()).toEqual([SQUARE, COLUMN, ARCH].sort());
    expect(new Set(answer.visitedIds).size).toBe(answer.visitedIds.length);
    expect(answer.total).toBe(new Set(answer.visitedIds).size);
  });

  it('visits Yellowstone from Old Faithful, with no count, since Yellowstone is no whole (traveller-118)', async () => {
    await place(YELLOWSTONE, 'Yellowstone National Park', 'UNESCO World Heritage Sites', { boundary: box(-110.6, 44.6, 0.6) });
    await place(OLD_FAITHFUL, 'Old Faithful', 'Monuments & memorials', { location: point(-110.8281, 44.4605) });
    await refresh(null);
    await visit(OLD_FAITHFUL);
    expect(await visited()).toEqual({ ids: [YELLOWSTONE, OLD_FAITHFUL], from: { [YELLOWSTONE]: 'Old Faithful' }, counts: {} });
  });

  it('visits Museum Island from the James-Simon-Galerie, which is within it and no part of it: no count (traveller-119, -150)', async () => {
    await place(MUSEUM_ISLAND, 'Museumsinsel (Museum Island), Berlin', 'UNESCO World Heritage Sites', { boundary: box(13.398, 52.519, 0.004) });
    await place(GALLERY, 'James-Simon-Galerie', 'Art Museums', { location: point(13.3965, 52.5195) });
    await refresh(null);
    await visit(GALLERY);
    const seen = await visited();
    expect(seen.ids).toEqual([MUSEUM_ISLAND, GALLERY]);
    expect(seen.counts).toEqual({});
  });

  it('counts the Danish component Mandø By lies within, and the Wadden Sea reads 1 of 3 (settle-130)', async () => {
    await place(WADDEN, 'Wadden Sea', 'UNESCO World Heritage Sites', {});
    await place(DANISH, 'Danish Wadden Sea', '', {});
    await place(GERMAN, 'Wadden Sea of Lower Saxony', '', { location: point(7.9, 53.7) });
    await place(DUTCH, 'Dutch Wadden Sea', '', { location: point(5.4, 53.4) });
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       SELECT part, $1::int, 10, $1::int || '-00' || n, 'admitted', 'auto', NOW()
         FROM unnest($2::int[]) WITH ORDINALITY AS u(part, n)`,
      [WADDEN, [DANISH, GERMAN, DUTCH]],
    );
    await view(DANISH, 'outline', box(8.6, 55.3, 0.3));
    await place(MANDO, 'Mandø By', 'Monuments & memorials', { location: point(8.565, 55.28) });
    await refresh(null);
    expect(await pairs()).toContain(`${MANDO}:${DANISH}:point`);
    await visit(MANDO);
    const seen = await visited();
    expect(seen.ids).toEqual([WADDEN, DANISH, MANDO]);
    expect(seen.counts).toEqual({ [WADDEN]: '1 of 3' });
  });

  it('holds nothing in a component of a site no reader is shown, nor counts it (#2847)', async () => {
    await place(WADDEN, 'Wadden Sea', 'UNESCO World Heritage Sites', {});
    await place(DANISH, 'Danish Wadden Sea', '', {});
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1::int, $2::int, 10, $2::int || '-001', 'admitted', 'auto', NOW())`,
      [DANISH, WADDEN],
    );
    await view(DANISH, 'outline', box(8.6, 55.3, 0.3));
    await place(MANDO, 'Mandø By', 'Monuments & memorials', { location: point(8.565, 55.28) });
    // The kind's rule refuses the site: its component's own line is still
    // listed, and the site that shows it is shown to nobody.
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1 AND kind_id IS NOT NULL`, [WADDEN]);
    await refresh(null);
    expect((await pairs()).filter(pair => pair.startsWith(`${MANDO}:`))).toEqual([]);
    await visit(MANDO);
    expect((await visited()).ids).toEqual([MANDO]);
  });

  it("is never derived from nearness alone: the Children's Peace Monument is in nothing", async () => {
    await place(DOME, 'Hiroshima Peace Memorial (Genbaku Dome)', 'UNESCO World Heritage Sites', {
      location: point(132.4536, 34.3955), boundary: box(132.4536, 34.3955, 0.0001),
    });
    await place(MONUMENT, "Children's Peace Monument", 'Monuments & memorials', { location: point(132.4521, 34.3955) });
    await refresh(null);
    expect((await pairs()).filter(pair => pair.startsWith(`${MONUMENT}:`))).toEqual([]);
  });
});

describe('a part a Wikidata statement claims', () => {
  beforeEach(async () => {
    await place(BREMEN, 'Town Hall and Roland on the Marketplace of Bremen', 'UNESCO World Heritage Sites', {
      location: point(8.8075, 53.0759),
    });
    await place(ROLAND, 'Bremen Roland', 'Public art', { location: point(8.8073, 53.0758) });
  });

  const statement = 'Q19665$ac9cc338-4cca-52b7-70cf-4c0ff22ae6fb';

  it('makes the Roland a part of the marketplace, which stays an area of its own and reads no count', async () => {
    const pair = { wholeId: BREMEN, partId: ROLAND, statementId: statement };
    expect((await inTransaction(client => writeStatementPartRecords(client, [pair]))).written).toEqual([pair]);
    // Written once: a second write of the same pair writes nothing, and refuses nothing.
    expect(await inTransaction(client => writeStatementPartRecords(client, [pair]))).toEqual({ written: [], refused: [] });
    const part = await pool.query('SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [BREMEN, ROLAND]);
    expect(part.rows).toEqual([{ reason: 'wikidata_part_of' }]);
    const ground = await pool.query<{ shape: string; count: number | null }>(
      `SELECT e.shape, ${leafCountSql('e.id')} AS count FROM experiences e WHERE e.id = $1`, [BREMEN],
    );
    // A place with a part is an area, never shown by its parts: only listed components make a site none.
    expect(ground.rows[0]).toEqual({ shape: 'area', count: null });
    await visit(ROLAND);
    expect(await visited()).toMatchObject({ ids: [BREMEN, ROLAND], counts: {} });

    // Taken back, the record goes and the part with it.
    const back = await pool.connect();
    try {
      await back.query('BEGIN');
      const locked = (await lockTwoExperiences(back, BREMEN, ROLAND))!;
      expect(await withdrawStatementPartRecord(back, locked.get(BREMEN)!.lock, locked.get(ROLAND)!.lock)).not.toBeNull();
      await back.query('COMMIT');
    } finally {
      back.release();
    }
    expect((await pool.query('SELECT 1 FROM experience_parts WHERE whole_id = $1', [BREMEN])).rows).toEqual([]);
  });

  it('writes none of a batch\'s records that would close a loop the records before it made (#2842)', async () => {
    // Three statements that hold each other round: the hall holds the Roland,
    // the Roland the marketplace, the marketplace the hall. Each passes against
    // the graph before the batch; the third closes the loop once the first two stand.
    await place(MARKETPLACE, 'Bremen Marketplace', 'Squares & streets', { location: point(8.8072, 53.0757) });
    {
      const outcome = await inTransaction(client => writeStatementPartRecords(client, [
        { wholeId: BREMEN, partId: ROLAND, statementId: 'Q19665$00000000-0000-0000-0000-000000000001' },
        { wholeId: ROLAND, partId: MARKETPLACE, statementId: 'Q19665$00000000-0000-0000-0000-000000000002' },
        { wholeId: MARKETPLACE, partId: BREMEN, statementId: 'Q19665$00000000-0000-0000-0000-000000000003' },
      ]));
      expect(outcome.written).toHaveLength(2);
      expect(outcome.refused).toMatchObject([{ wholeId: MARKETPLACE, partId: BREMEN }]);
    }
    const parts = await pool.query<{ pair: string }>(
      `SELECT whole_id || '>' || part_id AS pair FROM experience_parts WHERE whole_id = ANY($1::int[]) ORDER BY whole_id`,
      [[BREMEN, ROLAND, MARKETPLACE]],
    );
    expect(parts.rows.map(row => row.pair)).toEqual([`${BREMEN}>${ROLAND}`, `${ROLAND}>${MARKETPLACE}`]);
  });

  it('writes no record that would make a loop, nor one onto a place another was merged into', async () => {
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [ROLAND, BREMEN]);
    const refusedOf = (statementId: string) =>
      inTransaction(client => writeStatementPartRecords(client, [{ wholeId: BREMEN, partId: ROLAND, statementId }]));
    expect((await refusedOf(statement)).refused).toHaveLength(1);
    expect((await refusedOf('q19665$not-a-statement')).refused).toHaveLength(1);
  });
});

describe('a leaf of a whole nested in a site (#2863)', () => {
  it('takes what lies within a pond away once the site above its group is refused, and the drain reaches the pond', async () => {
    // Fujisan, a site; Oshino Hakkai, its component with no kind of its own; a
    // pond a curator nests in Oshino Hakkai, holding an outline; a shrine on it.
    await place(FUJISAN, 'Fujisan', 'UNESCO World Heritage Sites', {});
    await place(OSHINO_HAKKAI, 'Oshino Hakkai', '', { location: point(138.835, 35.46) });
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1::int, $2::int, 10, $2::int || '-001', 'auto', NOW())`,
      [OSHINO_HAKKAI, FUJISAN],
    );
    await place(POND, 'Wakuike', '', {});
    await pool.query(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-' || $3::int || '-' || $1::int, 'admitted', 'verified', NOW())`,
      [POND, OSHINO_HAKKAI, curatorId],
    );
    await view(POND, 'outline', box(138.8327, 35.4606, 0.0005));
    await place(SHRINE, 'A shrine on the pond', 'Monuments & memorials', { location: point(138.8327, 35.4606) });
    await refresh([SHRINE]);
    // A drain first, so the one after the refusal pairs the marked places alone,
    // never the whole catalogue a stored rule version older than the rule asks for.
    await drainPairing();
    expect((await pairs()).filter(pair => pair.startsWith(`${SHRINE}:`))).toEqual([`${SHRINE}:${POND}:point`]);

    // The refusal marks Fujisan alone; the pond two levels down is no outer any more.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND kind_id IS NOT NULL`, [FUJISAN]);
    await drainPairing();
    expect((await pairs()).filter(pair => pair.startsWith(`${SHRINE}:`))).toEqual([]);
  });
});
