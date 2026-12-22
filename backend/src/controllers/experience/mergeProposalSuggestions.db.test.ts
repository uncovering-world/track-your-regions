import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Jev's judgement of two near places with similar names (#1249), against
 * PostgreSQL, with Jev itself stood in for: Durham as the pass proposes it,
 * the World Heritage row "Durham Castle and Cathedral" with the cathedral as a
 * place of worship 139 m off and a public-art row of the same name 20 m off,
 * Jev calling the first a part of the other and the second one place. Asked
 * once per pair as it stands, in one call for the card, kept while the pair
 * stands, asked again once the pass refreshes its measures; and what curators
 * then answered is compared with it. After a run, the same question is asked
 * about every open pair no judgement is kept for (`readOpenPairs`, #3370).
 */

vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: () => true,
  askJevChoices: vi.fn(),
}));
// The curator is in scope for the place: the real resolver would read grants
// this fixture does not make.
vi.mock('./mergeProposalController.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./mergeProposalController.js')>()),
  mergeProposalsScope: vi.fn(async () => ({ permitted: true, logRegionId: null, found: true, sourceIds: [1, 3, 4] })),
}));

import { pool } from '../../db/index.js';
import { askJevChoices } from '../../services/jev/jevClient.js';
import { AISpendingLimitReached } from '../../services/ai/spendingLimit.js';
import { getJevUsage } from '../admin/jevUsageController.js';
import { answerMergeProposalsOneByOne, type AdmittedPairs } from './mergeProposalController.js';
import { readOpenPairs, suggestMergeProposals } from './mergeProposalSuggestionController.js';

/** Every pair admitted, with no region: the scope is `mergeProposalsScope`'s, read in its own specs. */
const ANY_PAIR: AdmittedPairs = { has: () => true, get: () => null };

const mockedAsk = askJevChoices as unknown as ReturnType<typeof vi.fn>;

const SITE = 9750;
const CATHEDRAL = 9751;
const PLAQUE = 9752;
const PLACES = [SITE, CATHEDRAL, PLAQUE];
const CURATOR = '00000000-0000-4000-8000-000000009750';
let curatorId = 0;
const PAIRS = { cathedral: 0, plaque: 0 };
/** The base-layer world view the places' country is read from (ADR-0232 decision 5). */
const VIEW = 'Merge suggestion fixture (base layer)';
/** The GADM row id of the fixture's division of England, by which it is found and deleted. */
const UK_UID = 979750;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  // A *one place* answer folds a place and records the merge, which references both places.
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid = $1', [UK_UID]);
}

/**
 * The places placed in England, a leaf of a base-layer view under the United Kingdom, which GADM's
 * point of view reads as the United Kingdom: where their country is read from.
 */
async function placeInTheUnitedKingdom(): Promise<void> {
  const division = (await pool.query<{ id: number }>(
    `INSERT INTO administrative_divisions (name, gadm_uid) VALUES ('England', $1) RETURNING id`, [UK_UID],
  )).rows[0].id;
  const view = (await pool.query<{ id: number }>(
    `INSERT INTO world_views (name, is_default, source_type) VALUES ($1, false, 'base_layer') RETURNING id`, [VIEW],
  )).rows[0].id;
  const root = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name) VALUES ($1, 'Europe') RETURNING id`, [view],
  )).rows[0].id;
  const country = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, 'United Kingdom', $2) RETURNING id`, [view, root],
  )).rows[0].id;
  const england = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, parent_region_id) VALUES ($1, 'England', $2) RETURNING id`, [view, country],
  )).rows[0].id;
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [england, division]);
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = 'GB'`, [england],
  );
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) SELECT unnest($1::int[]), $2, 'manual'`,
    [PLACES, england],
  );
}

async function place(id: number, name: string, source: string, lon: number): Promise<void> {
  // The id the source knows the place by, in its scheme: a World Heritage site's number, else an item.
  const key = source === 'UNESCO World Heritage Sites' ? String(id) : `Q${id}002`;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 54.7745), 4326))`,
    [id, name, lon],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, key, source],
  );
}

async function propose(a: number, b: number, distance: number, similarity: number, exact: boolean): Promise<number> {
  const result = await pool.query<{ id: number }>(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
     VALUES ($1, $2, $3, $4, $5, 300) RETURNING id`,
    [a, b, distance, similarity, exact],
  );
  return result.rows[0].id;
}

const ask = () => suggestMergeProposals({ params: { id: SITE }, caller: { id: curatorId, role: 'curator' } as Express.User });

const stored = async () => (await pool.query<{
  proposal_id: number | null; place_b: number; judgement: string | null; input_tokens: number; asked: Record<string, unknown>;
}>(
  // By the other place, never by id: one INSERT ... SELECT gives its rows no id order.
  `SELECT s.proposal_id, s.place_b, s.judgement, s.input_tokens, s.asked FROM experience_merge_suggestions s
    WHERE s.place_a = $1 ORDER BY s.place_b, s.id`, [SITE],
)).rows;

const jevSays = (answers: Record<string, { choice: string; confidence: number } | { refused: true }>) => ({
  answers: Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, 'refused' in a ? a : { ...a, probabilities: {} }])),
  model: 'jev-1.13.0', inputTokens: 1001,
});

beforeEach(async () => {
  await clear();
  mockedAsk.mockReset();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await place(SITE, 'Durham Castle and Cathedral', 'UNESCO World Heritage Sites', -1.5760);
  await place(CATHEDRAL, 'Durham Cathedral', 'Places of worship', -1.5755);
  await place(PLAQUE, 'Durham Castle and Cathedral', 'Public art', -1.5758);
  await placeInTheUnitedKingdom();
  PAIRS.cathedral = await propose(SITE, CATHEDRAL, 139, 0.65, false);
  PAIRS.plaque = await propose(SITE, PLAQUE, 20, 1, true);
  mockedAsk.mockResolvedValue(jevSays({
    [`p${PAIRS.cathedral}`]: { choice: 'part_of', confidence: 0.84 },
    [`p${PAIRS.plaque}`]: { choice: 'one', confidence: 0.95 },
  }));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("Jev's judgement of a place's pairs of near places (#1249)", () => {
  it('asks about every open pair in one call, shares the cost out, and asks nothing the second time', async () => {
    const first = await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(1);
    const [state, questions] = mockedAsk.mock.calls[0];
    expect(state).toEqual({ place: 'Durham Castle and Cathedral', kinds: ['World Heritage Sites'], countries: ['United Kingdom'] });
    expect(Object.keys(questions)).toEqual([`p${PAIRS.cathedral}`, `p${PAIRS.plaque}`]);
    expect(questions[`p${PAIRS.cathedral}`].instructions)
      .toContain('the place "Durham Cathedral" is in Places of worship, in United Kingdom, and has');
    expect(questions[`p${PAIRS.cathedral}`].instructions).toContain('stand 139 m apart');
    expect(questions[`p${PAIRS.plaque}`].instructions).toContain('one and the same name');
    expect(questions[`p${PAIRS.plaque}`].criteria).toEqual(
      expect.objectContaining({ one: expect.any(String), two: expect.any(String), part_of: expect.any(String) }),
    );
    expect(first).toEqual({
      configured: true,
      suggestions: [
        { proposalId: PAIRS.cathedral, judgement: 'part_of', confidence: 0.84 },
        { proposalId: PAIRS.plaque, judgement: 'one', confidence: 0.95 },
      ],
    });
    // 1001 tokens over two questions: 501 for the first asked, 500 for the
    // other. Read by pair: one INSERT ... SELECT gives its rows no id order.
    expect(Object.fromEntries((await stored()).map(row => [row.proposal_id, row.input_tokens])))
      .toEqual({ [PAIRS.cathedral]: 501, [PAIRS.plaque]: 500 });

    const second = await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect(second.suggestions).toEqual(first.suggestions);
  });

  it('records an answer it refused with no judgement, shows none, and does not ask about that pair again', async () => {
    mockedAsk.mockResolvedValue(jevSays({
      [`p${PAIRS.cathedral}`]: { refused: true },
      [`p${PAIRS.plaque}`]: { choice: 'one', confidence: 0.95 },
    }));

    const first = await ask();
    expect(first.suggestions.map(s => s.proposalId)).toEqual([PAIRS.plaque]);
    expect((await stored()).find(row => row.proposal_id === PAIRS.cathedral)).toMatchObject({ judgement: null });

    await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it('asks again about a pair the pass measured anew, and not about the rest', async () => {
    await ask();
    // The next pass found the cathedral 10 m closer.
    await pool.query('UPDATE experience_merge_proposals SET distance_m = 129 WHERE id = $1', [PAIRS.cathedral]);
    mockedAsk.mockResolvedValue(jevSays({ [`p${PAIRS.cathedral}`]: { choice: 'part_of', confidence: 0.88 } }));

    const again = await ask();

    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(Object.keys(mockedAsk.mock.calls[1][1])).toEqual([`p${PAIRS.cathedral}`]);
    expect(again.suggestions).toContainEqual({ proposalId: PAIRS.cathedral, judgement: 'part_of', confidence: 0.88 });
    expect(again.suggestions).toContainEqual({ proposalId: PAIRS.plaque, judgement: 'one', confidence: 0.95 });
  });

  it('keeps a paid judgement when a pass drops the pair, and finds it again for the pair proposed anew', async () => {
    await ask();
    // The next pass no longer finds the cathedral within reach: the finder
    // deletes the open proposal, as writeProposals does.
    await pool.query('DELETE FROM experience_merge_proposals WHERE id = $1', [PAIRS.cathedral]);
    expect((await stored()).map(row => [row.place_b, row.proposal_id, row.input_tokens])).toEqual([
      [CATHEDRAL, null, 501], [PLAQUE, PAIRS.plaque, 500],
    ]);
    expect(await ask()).toEqual({ configured: true, suggestions: [{ proposalId: PAIRS.plaque, judgement: 'one', confidence: 0.95 }] });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    expect((await getJevUsage()).byQuestion.find(q => q.question === 'mergeProposals')).toMatchObject({ calls: 2, inputTokens: 1001 });

    // A later pass proposes the same pair again, with the same measures: the
    // judgement is the pair's, not the row's, so nothing is asked or paid for.
    const again = await propose(SITE, CATHEDRAL, 139, 0.65, false);
    expect((await ask()).suggestions).toContainEqual({ proposalId: again, judgement: 'part_of', confidence: 0.84 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it('records a paid judgement for a pair the pass dropped while the call was in flight, with no proposal', async () => {
    mockedAsk.mockImplementation(async () => {
      // The pass no longer finds the cathedral within reach while Jev is answering.
      await pool.query('DELETE FROM experience_merge_proposals WHERE id = $1', [PAIRS.cathedral]);
      return jevSays({
        [`p${PAIRS.cathedral}`]: { choice: 'part_of', confidence: 0.84 },
        [`p${PAIRS.plaque}`]: { choice: 'one', confidence: 0.95 },
      });
    });
    await ask();
    expect((await stored()).map(row => [row.place_b, row.proposal_id, row.input_tokens])).toEqual([
      [CATHEDRAL, null, 501], [PLAQUE, PAIRS.plaque, 500],
    ]);
    expect((await getJevUsage()).byQuestion.find(q => q.question === 'mergeProposals')).toMatchObject({ calls: 2, inputTokens: 1001 });
    // Proposed anew with the same measures, the pair has its judgement already.
    const again = await propose(SITE, CATHEDRAL, 139, 0.65, false);
    expect((await ask()).suggestions).toContainEqual({ proposalId: again, judgement: 'part_of', confidence: 0.84 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });

  it('records a judgement for the pair as it was asked, so one measured anew while the call was in flight is asked again', async () => {
    mockedAsk.mockImplementation(async () => {
      // The pass refreshes the cathedral's distance while Jev is answering.
      await pool.query('UPDATE experience_merge_proposals SET distance_m = 129 WHERE id = $1', [PAIRS.cathedral]);
      return jevSays({
        [`p${PAIRS.cathedral}`]: { choice: 'part_of', confidence: 0.84 },
        [`p${PAIRS.plaque}`]: { choice: 'one', confidence: 0.95 },
      });
    });
    const first = await ask();
    // The answer is shown once, as the answer to the question that was asked.
    expect(first.suggestions).toHaveLength(2);
    expect((await stored()).find(row => row.place_b === CATHEDRAL)?.asked).toMatchObject({ distanceM: 139 });

    mockedAsk.mockResolvedValue(jevSays({ [`p${PAIRS.cathedral}`]: { choice: 'part_of', confidence: 0.88 } }));
    const again = await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(Object.keys(mockedAsk.mock.calls[1][1])).toEqual([`p${PAIRS.cathedral}`]);
    expect(again.suggestions).toContainEqual({ proposalId: PAIRS.cathedral, judgement: 'part_of', confidence: 0.88 });
  });

  it("asks again about a pair once a curator's part of makes one of its places a part (#2847)", async () => {
    // The cathedral and the plaque, an open pair of their own, asked with the
    // group the three places make (#2829): the cathedral is a part of nothing yet.
    const pair = await propose(CATHEDRAL, PLAQUE, 119, 0.6, false);
    const askCathedral = () => suggestMergeProposals({ params: { id: CATHEDRAL }, caller: { id: curatorId, role: 'curator' } as Express.User });
    // Jev answers every pair it is asked; a group's pairs are asked per lower place.
    const answerAll = (confidence: number) => mockedAsk.mockImplementation(async (_state: unknown, questions: Record<string, unknown>) => (
      jevSays(Object.fromEntries(Object.keys(questions).map(key => [key, { choice: 'two', confidence }])))
    ));
    const askedPair = () => mockedAsk.mock.calls.filter(call => `p${pair}` in call[1]).map(call => call[1][`p${pair}`]);
    answerAll(0.7);
    await askCathedral();
    expect(askedPair()).toHaveLength(1);
    expect(askedPair()[0].instructions).not.toContain('is a component of');

    // The cathedral recorded as a part of the site: the question about the
    // cathedral and the plaque now names the site it is a part of, as a part a
    // curator named, since the site's list holds no record of it (#2861). An
    // admin's word: a part of changes both places, and the fixture grants no scope.
    expect(await answerMergeProposalsOneByOne(SITE, { id: curatorId, role: 'admin' }, [
      { proposalId: PAIRS.cathedral, answer: 'part_of', partId: CATHEDRAL },
    ], ANY_PAIR)).toMatchObject({ partOf: 1, refused: [] });
    answerAll(0.9);
    const again = await askCathedral();

    expect(askedPair()).toHaveLength(2);
    expect(askedPair()[1].instructions).toContain('is a part of "Durham Castle and Cathedral"');
    expect(again.suggestions).toContainEqual({ proposalId: pair, judgement: 'two', confidence: 0.9 });
  });

  it('leaves the pairs without a judgement when the call fails, and asks again next time', async () => {
    mockedAsk.mockRejectedValueOnce(new Error('Jev answered 503'));
    expect((await ask()).suggestions).toEqual([]);
    expect(await stored()).toEqual([]);

    const again = await ask();
    expect(mockedAsk).toHaveBeenCalledTimes(2);
    expect(again.suggestions).toHaveLength(2);
  });

  it("counts what it cost and whether the curators' answers took what it suggested", async () => {
    await ask();
    // The cathedral recorded as the part, as Jev said; the plaque kept as two
    // places against Jev's word.
    await answerMergeProposalsOneByOne(SITE, { id: curatorId, role: 'admin' }, [
      { proposalId: PAIRS.cathedral, answer: 'part_of', partId: CATHEDRAL },
      { proposalId: PAIRS.plaque, answer: 'two' },
    ], ANY_PAIR);

    const usage = await getJevUsage();
    const pairs = usage.byQuestion.find(q => q.question === 'mergeProposals')!;
    expect(pairs).toMatchObject({ calls: 2, inputTokens: 1001, compared: 2, agreed: 1 });
    expect(usage.calls).toBeGreaterThanOrEqual(2);
    expect(usage.usd).toBeCloseTo(usage.inputTokens * 0.042 / 1_000_000, 6);
  });

  it("still counts a pair answered one place, whose fold changes the question's key (#2194)", async () => {
    // The judgement the curator saw is the newest asked before the answer. A match on
    // the question's key would miss it: *one place* folds the plaque into the site, the
    // folded place's claim on its item reads false, and the key the pair was asked
    // under is no longer the key its places give now.
    await ask();
    await answerMergeProposalsOneByOne(SITE, { id: curatorId, role: 'curator' }, [{ proposalId: PAIRS.plaque, answer: 'one' }], ANY_PAIR);

    const pairs = (await getJevUsage()).byQuestion.find(q => q.question === 'mergeProposals')!;
    expect(pairs).toMatchObject({ compared: 1, agreed: 1 });
  });
});

describe("Jev's reading of every open near pair after a run (#3370)", () => {
  const going = { isCancelled: () => false };
  const both = () => [`p${PAIRS.cathedral}`, `p${PAIRS.plaque}`];
  /** The questions of each call, by pair. */
  const asked = () => mockedAsk.mock.calls.map(call => Object.keys(call[1]));
  /** Jev calls every pair it is asked about two places. */
  const answersAll = () => mockedAsk.mockImplementation(async (_state: unknown, questions: Record<string, unknown>) => (
    jevSays(Object.fromEntries(Object.keys(questions).map(key => [key, { choice: 'two', confidence: 0.96 }])))
  ));

  it('asks about the open pairs with no judgement as the card does, keeps the answers, and neither it nor the card asks again', async () => {
    expect(await readOpenPairs(going)).toEqual({ read: 2, places: 1, left: 0, kept: 0 });
    expect(asked()).toEqual([both()]);
    expect(mockedAsk.mock.calls[0][0]).toEqual({ place: 'Durham Castle and Cathedral', kinds: ['World Heritage Sites'], countries: ['United Kingdom'] });
    expect((await stored()).map(row => [row.place_b, row.judgement])).toEqual([[CATHEDRAL, 'part_of'], [PLAQUE, 'one']]);

    expect(await readOpenPairs(going)).toEqual({ read: 0, places: 0, left: 0, kept: 2 });
    expect((await ask()).suggestions).toHaveLength(2);
    expect(mockedAsk).toHaveBeenCalledTimes(1);
    // It only reads: both pairs are still a curator's to answer.
    const open = await pool.query('SELECT id FROM experience_merge_proposals WHERE place_a = $1 AND answer IS NULL', [SITE]);
    expect(open.rowCount).toBe(2);
  });

  it('asks nothing of a run cancelled already, and says what is left', async () => {
    expect(await readOpenPairs({ isCancelled: () => true })).toEqual({ read: 0, places: 0, left: 2, kept: 0 });
    expect(mockedAsk).not.toHaveBeenCalled();
  });

  it('asks only about the pair with no judgement kept, and again about one whose facts changed', async () => {
    await pool.query("UPDATE experience_merge_proposals SET answer = 'two', answered_at = NOW() WHERE id = $1", [PAIRS.plaque]);
    answersAll();
    expect(await readOpenPairs(going)).toEqual({ read: 1, places: 1, left: 0, kept: 0 });
    await pool.query('UPDATE experience_merge_proposals SET answer = NULL, answered_at = NULL WHERE id = $1', [PAIRS.plaque]);
    expect(await readOpenPairs(going)).toEqual({ read: 1, places: 1, left: 0, kept: 1 });
    // A run renamed the cathedral: its pair is another question now, the plaque's is not.
    await pool.query("UPDATE experiences SET name = 'Cathedral of Durham' WHERE id = $1", [CATHEDRAL]);
    expect(await readOpenPairs(going)).toEqual({ read: 1, places: 1, left: 0, kept: 1 });

    expect(asked()).toEqual([[`p${PAIRS.cathedral}`], [`p${PAIRS.plaque}`], [`p${PAIRS.cathedral}`]]);
    expect(mockedAsk.mock.calls[2][1][`p${PAIRS.cathedral}`].instructions).toContain('"Cathedral of Durham"');
  });

  it('asks nothing about a pair a Wikidata statement proposed, which the card asks nothing about either', async () => {
    await pool.query(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by, found_statement)
       VALUES ($1, $2, 119, 0.6, false, 10000, 'statement', jsonb_build_object('property', 'P361', 'subject', 'Q1', 'value', 'Q2', 'partId', $2::int))`,
      [CATHEDRAL, PLAQUE],
    );
    answersAll();

    expect(await readOpenPairs(going)).toEqual({ read: 2, places: 1, left: 0, kept: 0 });
    expect(asked()).toEqual([both()]);
  });

  it('leaves a place whose call failed for the next pass, and reads the next place', async () => {
    const other = await propose(CATHEDRAL, PLAQUE, 119, 0.6, false);
    answersAll();
    mockedAsk.mockRejectedValueOnce(new Error('Jev answered 503'));

    expect(await readOpenPairs(going)).toEqual({ read: 1, places: 1, left: 2, kept: 0 });
    expect(await stored()).toEqual([]);

    expect(await readOpenPairs(going)).toEqual({ read: 2, places: 1, left: 0, kept: 1 });
    expect(asked()).toEqual([both(), [`p${other}`], both()]);
  });

  it("stops at the AI spending limit's first refusal", async () => {
    await propose(CATHEDRAL, PLAQUE, 119, 0.6, false);
    mockedAsk.mockReset();
    mockedAsk.mockRejectedValue(new AISpendingLimitReached('month'));

    expect(await readOpenPairs(going)).toEqual({ read: 0, places: 0, left: 3, kept: 0 });
    expect(mockedAsk).toHaveBeenCalledTimes(1);
  });
});
