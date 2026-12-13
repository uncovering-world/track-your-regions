import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { MergeGroup } from '../../api/responses/mergeGroup.js';
import { answerMergeProposalsOneByOne, mergeProposalsScope, openPairs, type AdmittedPairs } from './mergeProposalController.js';
import { queryQueueKeys } from './reviewQueueKeys.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { holdPairingDrain, type PairingDrainHold } from '../../testSupport/pairingDrain.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';
import { mergeGroupCardsSql } from './reviewQueuePredicates.js';
import { undoMerge } from './placeMerge.js';

/** Every pair admitted, with no region: the scope is `mergeProposalsScope`'s, read in its own specs. */
const ANY_PAIR: AdmittedPairs = { has: () => true, get: () => null };

/**
 * Near places asked about as a group (#2829), against PostgreSQL.
 *
 * Dzordzor as the development catalogue holds it: the chapel as a place of
 * worship, and two lines of the Armenian Monastic Ensembles of Iran 21 m off,
 * the main chapel and the Baran village, standing on one point. The pass
 * paired the chapel with each line, and the two lines with nothing. Tallinn
 * is a star: three places each paired with the Historic Centre alone, which
 * holds the highest id. Ids are the fixture's own, deleted before and after.
 */

const CHAPEL = 928291;
const ENSEMBLE = 928292;
const MAIN = 928293;
const VILLAGE = 928294;
const OLAF = 928295;
const OLAF_TOWER = 928296;
const SQUARE = 928297;
const CENTRE = 928298;
const PETER = 928299;
const RIGA_SQUARE = 928300;
const RIGA = 928301;
const PLACES = [CHAPEL, ENSEMBLE, MAIN, VILLAGE, OLAF, OLAF_TOWER, SQUARE, CENTRE, PETER, RIGA_SQUARE, RIGA];
const CURATOR = '00000000-0000-4000-8000-000000928290';
/** A world view and its one region, the square's block of Tallinn's Old Town: the square and the Old Town lie in it, the church does not. */
const WORLD_VIEW = 928290;
const SQUARE_BLOCK = 928290;
let curatorId = 0;
const PAIRS = { main: 0, village: 0, olaf: 0, tower: 0, square: 0, peter: 0, rigaSquare: 0 };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_regions WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_parts WHERE whole_id = ANY($1) OR part_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

/** The curator's scope: a source by name, or the square's block of the Old Town. */
async function grant(scope: { source: string } | 'square-block'): Promise<void> {
  if (scope !== 'square-block') {
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', s.id, $1 FROM experience_sources s WHERE s.name = $2`,
      [curatorId, scope.source],
    );
    return;
  }
  await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Near places fixture', false)`, [WORLD_VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf) VALUES ($1, $2, 'The Town Hall Square block', NULL, true)`,
    [SQUARE_BLOCK, WORLD_VIEW],
  );
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $3, 'manual'), ($2, $3, 'manual')`,
    [SQUARE, CENTRE, SQUARE_BLOCK],
  );
  await pool.query(
    `INSERT INTO curator_assignments (user_id, scope_type, region_id, assigned_by) VALUES ($1, 'region', $2, $1)`,
    [curatorId, SQUARE_BLOCK],
  );
}

/** A place standing at its point, with its record in `source`'s kind; a part, with `source` null, holds no kind. */
async function place(id: number, name: string, source: string | null, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, lat],
  );
  if (source === null) return;
  // The id the source knows the place by, in its scheme: a World Heritage site's number, else an item.
  const key = source === 'UNESCO World Heritage Sites' ? String(id) : `Q${id}001`;
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, key, source],
  );
}

/** A line of the ensemble's list, a part of it with its record in World Heritage components. */
async function line(id: number, name: string, ref: string): Promise<void> {
  await place(id, name, null, 44.6211, 38.8912);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items) VALUES ($1, $2, 10, $3, ARRAY['Q2561858'])`,
    [id, ENSEMBLE, ref],
  );
}

async function propose(a: number, b: number, distance: number): Promise<number> {
  const result = await pool.query<{ id: number }>(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m, found_by)
     VALUES ($1, $2, $3, 0.4, false, 300, 'words') RETURNING id`,
    [a, b, distance],
  );
  return result.rows[0].id;
}

/** The stack's pairing drain, held off the fixture's places for the file; the specs' own drains let it in (#2992). */
let drainHold: PairingDrainHold;

beforeAll(async () => {
  drainHold = await holdPairingDrain();
});

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await place(CHAPEL, 'Dzordzor Chapel', 'Places of worship', 44.6213, 38.8913);
  await place(ENSEMBLE, 'Armenian Monastic Ensembles of Iran (fixture)', 'UNESCO World Heritage Sites', 45.0, 38.9);
  await line(MAIN, 'The main chapel (Dzordzor)', `${ENSEMBLE}-007`);
  await line(VILLAGE, 'The Baran village (Dzordzor)', `${ENSEMBLE}-008`);
  PAIRS.main = await propose(CHAPEL, MAIN, 21);
  PAIRS.village = await propose(CHAPEL, VILLAGE, 21);

  await place(OLAF, "St Olaf's Church", 'Places of worship', 24.7477, 59.4399);
  await place(OLAF_TOWER, "St Olaf's tower", 'Towers', 24.7478, 59.4399);
  await place(SQUARE, 'Tallinn Town Hall Square', 'Monuments & memorials', 24.7453, 59.4372);
  await place(CENTRE, 'Historic Centre (Old Town) of Tallinn', 'UNESCO World Heritage Sites', 24.7450, 59.4370);
  PAIRS.olaf = await propose(OLAF, CENTRE, 320);
  PAIRS.tower = await propose(OLAF_TOWER, CENTRE, 320);
  PAIRS.square = await propose(SQUARE, CENTRE, 25);

  await place(PETER, "St. Peter's Church, Riga", 'Places of worship', 24.1092, 56.9475);
  await place(RIGA_SQUARE, 'Town Hall Square, Riga', 'Monuments & memorials', 24.1065, 56.9473);
  await place(RIGA, 'Historic Centre of Riga', 'UNESCO World Heritage Sites', 24.1070, 56.9480);
  PAIRS.peter = await propose(PETER, RIGA, 230);
  PAIRS.rigaSquare = await propose(RIGA_SQUARE, RIGA, 90);
});

afterAll(async () => {
  await clear();
  try {
    await drainHold.release();
  } finally {
    await pool.end();
  }
});

const proposal = async (id: number) => (await pool.query<{ answer: string | null; merge_id: number | null }>(
  'SELECT answer, merge_id FROM experience_merge_proposals WHERE id = $1', [id],
)).rows[0];
const mergedInto = async (id: number) => (await pool.query<{ merged_into_id: number | null }>(
  'SELECT merged_into_id FROM experiences WHERE id = $1', [id],
)).rows[0].merged_into_id;

describe('near places asked about as a group (#2829)', () => {
  it("asks Dzordzor's three places on the chapel's card alone, every place read alike", async () => {
    const { rows } = await queryMergeProposals([CHAPEL, MAIN, VILLAGE]);
    // One card, the group's lowest id; the two lines have none of their own.
    expect(rows.map(row => row.id)).toEqual([CHAPEL]);
    const group = rows[0].merge_group as MergeGroup;
    expect(group.places).toMatchObject([
      { id: CHAPEL, name: 'Dzordzor Chapel', kinds: ['Places of worship'], partOf: null },
      { id: MAIN, kinds: [], wikidataItem: 'Q2561858', partOf: { id: ENSEMBLE, ref: `${ENSEMBLE}-007` } },
      { id: VILLAGE, kinds: [], wikidataItem: 'Q2561858', partOf: { id: ENSEMBLE, ref: `${ENSEMBLE}-008` } },
    ]);
    // Each place's nearest other: the two lines stand on one point, with no pair between them.
    expect(group.places.map(place => place.nearestM)).toEqual([group.places[0].nearestM, 0, 0]);
    expect(group.places[0].nearestM).toBeGreaterThan(10);
    expect(group.pairs.map(pair => pair.proposalId).sort()).toEqual([PAIRS.main, PAIRS.village].sort());
    expect(group.pairs[0]).toMatchObject({ placeA: CHAPEL, foundBy: 'words' });

    const cards = await pool.query<{ place_id: number; card_id: number }>(
      `SELECT place_id, card_id FROM ${mergeGroupCardsSql()} cards WHERE place_id = ANY($1) ORDER BY place_id`, [PLACES],
    );
    expect(cards.rows).toEqual([
      { place_id: CHAPEL, card_id: CHAPEL }, { place_id: MAIN, card_id: CHAPEL }, { place_id: VILLAGE, card_id: CHAPEL },
      { place_id: OLAF, card_id: OLAF }, { place_id: OLAF_TOWER, card_id: OLAF }, { place_id: SQUARE, card_id: OLAF },
      { place_id: CENTRE, card_id: OLAF },
      { place_id: PETER, card_id: PETER }, { place_id: RIGA_SQUARE, card_id: PETER }, { place_id: RIGA, card_id: PETER },
    ]);
  });

  it('asks a pair of two places as a group of two, on the lower id', async () => {
    await pool.query('DELETE FROM experience_merge_proposals WHERE id = $1', [PAIRS.village]);
    const { rows } = await queryMergeProposals([CHAPEL, MAIN]);
    expect(rows.map(row => row.id)).toEqual([CHAPEL]);
    const group = rows[0].merge_group as MergeGroup;
    expect(group.places.map(place => place.id)).toEqual([CHAPEL, MAIN]);
    expect(group.pairs.map(pair => pair.proposalId)).toEqual([PAIRS.main]);
  });

  it('makes the chapel and its line one place and keeps the village apart, written pair by pair', async () => {
    const outcome = await answerMergeProposalsOneByOne(CHAPEL, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.main, answer: 'one' },
      { proposalId: PAIRS.village, answer: 'two' },
    ], ANY_PAIR);
    expect(outcome).toMatchObject({ two: 1, refused: [] });
    expect(outcome.merged).toHaveLength(1);
    expect(await mergedInto(MAIN)).toBe(CHAPEL);
    expect(await proposal(PAIRS.village)).toEqual({ answer: 'two', merge_id: null });
    // The history names both places of the answer.
    const logged = await pool.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'merge_proposal_answered' ORDER BY id`, [CHAPEL],
    );
    expect(logged.rows.map(row => [row.details.placeName, row.details.otherName, row.details.answer])).toEqual([
      ['Dzordzor Chapel', 'The Baran village (Dzordzor)', 'two'],
      ['Dzordzor Chapel', 'The main chapel (Dzordzor)', 'one'],
    ]);
    expect((await queryMergeProposals([CHAPEL])).rows).toEqual([]);
  });

  it("makes Tallinn's star one place from its first place's card, though each place's one pair is with the centre", async () => {
    expect(await openPairs(OLAF, 'all')).toEqual([PAIRS.olaf, PAIRS.tower, PAIRS.square]);
    const outcome = await answerMergeProposalsOneByOne(OLAF, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.olaf, answer: 'one' },
      { proposalId: PAIRS.tower, answer: 'one' },
      { proposalId: PAIRS.square, answer: 'one' },
    ], ANY_PAIR);
    expect(outcome.refused).toEqual([]);
    expect(outcome.merged).toHaveLength(3);
    for (const id of [OLAF_TOWER, SQUARE, CENTRE]) expect(await mergedInto(id)).toBe(OLAF);
    // The square's pair is with the centre, and its merge is with the church the centre went into.
    const squareMerge = outcome.merged.find(one => one.proposalId === PAIRS.square)!.mergeId;
    expect(await proposal(PAIRS.square)).toEqual({ answer: 'one', merge_id: squareMerge });

    // Undone, the square stands apart again, and its pair is no longer answered.
    const undone = await undoMerge(squareMerge, curatorId, null);
    expect(undone.refusal).toBeUndefined();
    expect(await mergedInto(SQUARE)).toBeNull();
    expect(await proposal(PAIRS.square)).toEqual({ answer: null, merge_id: null });
  });

  it('keeps a place apart before it folds the place of its pair, whatever order the answers came in', async () => {
    // The tower and the church are one place; the square stays apart from the
    // centre, and the centre is one with the church.
    const outcome = await answerMergeProposalsOneByOne(OLAF, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.olaf, answer: 'one' },
      { proposalId: PAIRS.tower, answer: 'one' },
      { proposalId: PAIRS.square, answer: 'two' },
    ], ANY_PAIR);
    expect(outcome).toMatchObject({ two: 1, refused: [] });
    expect(await proposal(PAIRS.square)).toEqual({ answer: 'two', merge_id: null });
    expect(await mergedInto(SQUARE)).toBeNull();
    expect(await mergedInto(CENTRE)).toBe(OLAF);
    expect(await mergedInto(OLAF_TOWER)).toBe(OLAF);
  });

  it('admits each pair before anything is written, so an earlier merge of the answer moves no pair out of scope', async () => {
    // A curator of World Heritage alone: each of Riga's pairs is in scope through the Historic Centre, and the
    // Town Hall Square's pair stays so once the centre is folded into St. Peter's Church.
    await grant({ source: 'UNESCO World Heritage Sites' });
    const scope = await mergeProposalsScope(curatorId, 'curator', PETER);
    expect([...scope.pairs.keys()].sort()).toEqual([PAIRS.peter, PAIRS.rigaSquare].sort());
    const outcome = await answerMergeProposalsOneByOne(PETER, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.peter, answer: 'one' },
      { proposalId: PAIRS.rigaSquare, answer: 'one' },
    ], scope.pairs);
    expect(outcome.refused).toEqual([]);
    for (const id of [RIGA_SQUARE, RIGA]) expect(await mergedInto(id)).toBe(PETER);
  });

  it("lists a group within a region where any of its places is, not only the place it is listed on", async () => {
    // The square's block holds the square and the Old Town; the group is listed on St Olaf's Church, outside it.
    await grant('square-block');
    const { keys } = await queryQueueKeys({ userId: curatorId, isAdmin: true, filters: { regionId: SQUARE_BLOCK, sort: 'date', limit: 25 } });
    expect(keys.filter(key => key.kind === 'merge-proposals').map(key => key.id)).toEqual([OLAF]);
  });

  it('refuses whole, writing nothing, an answer that makes two parts of one whole one place', async () => {
    // The main chapel and the Baran village are two lines of one list: the chapel cannot be one place with both.
    const outcome = await answerMergeProposalsOneByOne(CHAPEL, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.main, answer: 'one' },
      { proposalId: PAIRS.village, answer: 'one' },
    ], ANY_PAIR);
    const said = 'The main chapel (Dzordzor) and The Baran village (Dzordzor) are parts of one whole, and two parts of one '
      + 'whole stay two places: make only one of them one place with another.';
    expect(outcome).toMatchObject({ merged: [], two: 0, partOf: 0 });
    expect(outcome.refused).toEqual([{ proposalId: PAIRS.main, error: said }, { proposalId: PAIRS.village, error: said }]);
    for (const id of [MAIN, VILLAGE]) expect(await mergedInto(id)).toBeNull();
  });

  it("finds a group's row by the name of any of its places, not only the place it is listed on", async () => {
    await grant({ source: 'Places of worship' });
    const searched = async (q: string) => (await queryQueueKeys({
      userId: curatorId, isAdmin: false, filters: { q, sort: 'date', limit: 25 },
    })).keys.map(key => [key.kind, key.id]);
    expect(await searched('Town Hall Square, Riga')).toEqual([['merge-proposals', PETER]]);
    expect(await searched('Historic Centre of Riga')).toEqual([['merge-proposals', PETER]]);
    expect(await searched('Riga Cathedral')).toEqual([]);
  });

  it("asks a regional curator a group's pairs by each pair's own place, never by the card's", async () => {
    // The square's block holds the square and the Old Town, not the church the card is on.
    await grant('square-block');
    const { keys } = await queryQueueKeys({
      userId: curatorId, isAdmin: false, filters: { q: "St Olaf's Church", sort: 'date', limit: 25 },
    });
    expect(keys.map(key => [key.kind, key.id])).toEqual([['merge-proposals', OLAF]]);
    const scope = await mergeProposalsScope(curatorId, 'curator', OLAF);
    expect(scope).toMatchObject({ permitted: true, logRegionId: SQUARE_BLOCK });
    expect([...scope.pairs]).toEqual([[PAIRS.square, SQUARE_BLOCK]]);
    const outcome = await answerMergeProposalsOneByOne(OLAF, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.olaf, answer: 'two' },
      { proposalId: PAIRS.square, answer: 'two' },
    ], scope.pairs);
    expect(outcome).toMatchObject({
      two: 1, refused: [{ proposalId: PAIRS.olaf, error: 'Neither place of this pair is in a source or a region you curate' }],
    });
    expect(await proposal(PAIRS.olaf)).toEqual({ answer: null, merge_id: null });
    const logged = await pool.query<{ region_id: number | null }>(
      `SELECT region_id FROM experience_curation_log WHERE action = 'merge_proposal_answered' AND (details->>'proposalId')::int = $1`,
      [PAIRS.square],
    );
    expect(logged.rows).toEqual([{ region_id: SQUARE_BLOCK }]);
  });

  it('refuses whole, writing nothing, an answer that makes a place both one with another and made of parts', async () => {
    // Refused before anything is written, whatever the whole's shape: either order could stop halfway.
    const outcome = await answerMergeProposalsOneByOne(PETER, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.peter, answer: 'one' },
      { proposalId: PAIRS.rigaSquare, answer: 'part_of', partId: RIGA_SQUARE },
    ], ANY_PAIR);
    const said = 'Historic Centre of Riga cannot be one place with another and have a part in the same answer. Save one of the two first.';
    expect(outcome).toMatchObject({ merged: [], two: 0, partOf: 0 });
    expect(outcome.refused).toEqual([{ proposalId: PAIRS.peter, error: said }, { proposalId: PAIRS.rigaSquare, error: said }]);
    expect(await mergedInto(RIGA)).toBeNull();
    expect(await proposal(PAIRS.rigaSquare)).toEqual({ answer: null, merge_id: null });
  });

  it('keeps a pair an answer holds from the near-places drain, and lets the drain take it once let go', async () => {
    // The centre folded into the church: the square's pair with the centre is one the pass no longer finds. The pair is
    // held before the fold, so no drain of the stack's own can take it in between.
    const holder = await pool.connect();
    try {
      await holder.query('SELECT pg_advisory_lock(hashtext($1))', [`merge_proposal:${PAIRS.rigaSquare}`]);
      await answerMergeProposalsOneByOne(PETER, { id: curatorId, role: 'curator' }, [{ proposalId: PAIRS.peter, answer: 'one' }], ANY_PAIR);
      await drainHold.ownDrain(() => drainPairing());
      expect(await proposal(PAIRS.rigaSquare)).toEqual({ answer: null, merge_id: null });
    } finally {
      await holder.query('SELECT pg_advisory_unlock_all()');
      holder.release();
    }
    await pool.query('INSERT INTO experience_pairing_due (experience_id) VALUES ($1) ON CONFLICT DO NOTHING', [RIGA_SQUARE]);
    await drainHold.ownDrain(() => drainPairing());
    expect(await proposal(PAIRS.rigaSquare)).toBeUndefined();
  });

  it("refuses a pair of another group on this group's card", async () => {
    const outcome = await answerMergeProposalsOneByOne(CHAPEL, { id: curatorId, role: 'curator' }, [
      { proposalId: PAIRS.square, answer: 'two' },
    ], ANY_PAIR);
    expect(outcome.refused.map(one => one.proposalId)).toEqual([PAIRS.square]);
    expect(await proposal(PAIRS.square)).toEqual({ answer: null, merge_id: null });
  });
});
