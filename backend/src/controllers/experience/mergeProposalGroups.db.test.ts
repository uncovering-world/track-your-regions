import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { MergeGroup } from '../../api/responses/mergeGroup.js';
import { answerMergeProposalsOneByOne, mergeProposalsScope, openPairs, type AdmittedPairs } from './mergeProposalController.js';
import { queryQueueKeys } from './reviewQueueKeys.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { holdPairingDrain, type PairingDrainHold } from '../../testSupport/pairingDrain.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';
import { sitePointsSql } from '../../db/placePins.js';
import { mergeGroupCardsSql } from './reviewQueuePredicates.js';
import { undoMerge } from './placeMerge.js';
import { queueItemOf, type QueueRow } from './reviewQueueItem.js';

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
/** The ensemble's other lines and a second site (#3264): parts the group does not hold. */
const STEPANOS = 928302;
const REFUSED = 928303;
const ROUTE = 928304;
const ROUTE_STOP = 928305;
const PLACES = [
  CHAPEL, ENSEMBLE, MAIN, VILLAGE, OLAF, OLAF_TOWER, SQUARE, CENTRE, PETER, RIGA_SQUARE, RIGA, STEPANOS, REFUSED, ROUTE, ROUTE_STOP,
];
const CURATOR = '00000000-0000-4000-8000-000000928290';
/** A world view and its one region, the square's block of Tallinn's Old Town: the square and the Old Town lie in it, the church does not. */
const WORLD_VIEW = 928290;
const SQUARE_BLOCK = 928290;
/**
 * Two world views over Tallinn for the regions the card names (#3263): one
 * readers see, with Estonia, Tallinn in it and the square's block, and one
 * being prepared, with the Old Town alone, smaller than Tallinn. Each region
 * is a box of its own area, drawn by hand so a child's shape leaves its
 * parent's standing (ADR-0035), and the smallest is read off the ground.
 */
const SHOWN_VIEW = 928291;
const HIDDEN_VIEW = 928292;
const ESTONIA = 928291;
const TALLINN = 928292;
const BLOCK = 928293;
const OLD_TOWN = 928294;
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
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[WORLD_VIEW, SHOWN_VIEW, HIDDEN_VIEW]]);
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

/** A line of a site's list, the ensemble's by default, a part of it with its record in World Heritage components. */
async function line(id: number, name: string, ref: string, at: { lon: number; lat: number; site?: number } = { lon: 44.6211, lat: 38.8912 }): Promise<void> {
  await place(id, name, null, at.lon, at.lat);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items) VALUES ($1, $2, 10, $3, ARRAY['Q2561858'])`,
    [id, at.site ?? ENSEMBLE, ref],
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

describe('the regions a near-places card names (#3263)', () => {
  const box = (west: number, south: number, east: number, north: number) =>
    `ST_Multi(ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326))`;
  const STAR = [OLAF, OLAF_TOWER, SQUARE, CENTRE];

  /** The two views, their regions, and which of Tallinn's places each region holds: the fixture's rows alone. */
  async function tallinnRegions(): Promise<void> {
    await pool.query(
      `INSERT INTO world_views (id, name, is_default, is_public)
       VALUES ($1, 'Estonia (card fixture)', false, true), ($2, 'Estonia, being prepared (card fixture)', false, false)`,
      [SHOWN_VIEW, HIDDEN_VIEW],
    );
    const regions: Array<[number, number, string, number | null, string, number[]]> = [
      [ESTONIA, SHOWN_VIEW, 'Estonia', null, box(21.7, 57.5, 28.3, 59.8), STAR],
      [TALLINN, SHOWN_VIEW, 'Tallinn', ESTONIA, box(24.55, 59.35, 24.95, 59.50), STAR],
      [BLOCK, SHOWN_VIEW, 'Town Hall Square block', TALLINN, box(24.744, 59.436, 24.747, 59.438), [SQUARE, CENTRE]],
      [OLD_TOWN, HIDDEN_VIEW, 'Old Town', null, box(24.735, 59.430, 24.760, 59.445), STAR],
    ];
    await pool.query('DELETE FROM experience_regions WHERE experience_id = ANY($1::int[])', [STAR]);
    for (const [id, view, name, parent, geom, places] of regions) {
      await pool.query(
        `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, is_custom_boundary, geom)
         VALUES ($1, $2, $3, $4, $5, true, ${geom})`,
        [id, view, name, parent, id !== ESTONIA && id !== TALLINN],
      );
      await pool.query(
        `INSERT INTO experience_regions (experience_id, region_id, assignment_type)
         SELECT unnest($1::int[]), $2, 'manual' ON CONFLICT (experience_id, region_id) DO NOTHING`,
        [places, id],
      );
    }
  }

  /** The card's group, as the statement reads it. */
  async function group(): Promise<QueueRow> {
    const { rows } = await queryMergeProposals([OLAF]);
    return rows[0] as QueueRow;
  }

  it("names each place's regions narrowest first, and the narrowest region holding every place, a reader's or every view's", async () => {
    await tallinnRegions();
    const row = await group();
    const read = row.merge_group!;
    // Each view's deepest region holding every place, then the smaller: the Old Town of the view being
    // prepared, a root there, is smaller than Tallinn, and only an admin is shown it.
    expect([read.commonRegion, read.everyCommonRegion]).toEqual(['Tallinn', 'Old Town']);
    const square = read.places.find(place => place.id === SQUARE)!;
    expect(square.regionNames).toEqual(['Town Hall Square block', 'Tallinn', 'Estonia']);
    // Read from the ground up in each view: the block and the Old Town are each the square's deepest.
    expect(square.everyRegionNames).toEqual(['Town Hall Square block', 'Old Town', 'Tallinn', 'Estonia']);

    const curator = queueItemOf(row).merge_group!;
    const admin = queueItemOf(row, { admin: true }).merge_group!;
    expect([curator.commonRegion, admin.commonRegion]).toEqual(['Tallinn', 'Old Town']);
    expect(curator.places.map(place => place.regionNames[0])).toEqual(['Tallinn', 'Tallinn', 'Town Hall Square block', 'Town Hall Square block']);
    expect(admin.places.map(place => place.regionNames[0])).toEqual(['Old Town', 'Old Town', 'Town Hall Square block', 'Town Hall Square block']);
    // What the card is sent carries one list per place and one region for the group, as its schema holds.
    expect(Object.keys(admin)).not.toContain('everyCommonRegion');
    expect(Object.keys(admin.places[0])).not.toContain('everyRegionNames');
  });

  it('keeps a region whose area waits to be recomputed where its depth puts it, never after the continent', async () => {
    await tallinnRegions();
    // A region's area is cleared while its geometry waits to be recomputed (ADR-0035).
    await pool.query('UPDATE regions SET geom = NULL WHERE id = $1', [TALLINN]);
    const read = (await group()).merge_group!;
    expect(read.commonRegion).toBe('Tallinn');
    expect(read.places.find(place => place.id === SQUARE)!.regionNames).toEqual(['Town Hall Square block', 'Tallinn', 'Estonia']);
  });

  it('names no common region where none holds every place, and none where no place counts in one', async () => {
    await tallinnRegions();
    // The tower counts in the square's block alone, and the church is not in the block.
    await pool.query('DELETE FROM experience_regions WHERE experience_id = $1', [OLAF_TOWER]);
    await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [OLAF_TOWER, BLOCK]);
    const split = (await group()).merge_group!;
    expect([split.commonRegion, split.everyCommonRegion]).toEqual([null, null]);
    expect(split.places.find(place => place.id === OLAF_TOWER)!.regionNames).toEqual(['Town Hall Square block']);

    await pool.query('DELETE FROM experience_regions WHERE experience_id = ANY($1::int[])', [STAR]);
    const nowhere = (await group()).merge_group!;
    expect([nowhere.commonRegion, nowhere.everyCommonRegion]).toEqual([null, null]);
    expect(nowhere.places.map(place => place.regionNames)).toEqual([[], [], [], []]);
  });
});

describe("the other places of a group's sites (#3264)", () => {
  /** The card's group, as the statement reads it. */
  async function wholesOf(place: number): Promise<MergeGroup['wholes']> {
    const { rows } = await queryMergeProposals([place]);
    return (rows[0] as QueueRow).merge_group!.wholes;
  }

  it("draws the ensemble's other lines around Dzordzor, never the group's own lines", async () => {
    // Saint Stepanos, a line of the ensemble some 75 km off; and a line a curator refused, which no map shows.
    await line(STEPANOS, 'Saint Stepanos Monastery', `${ENSEMBLE}-001`, { lon: 45.4664, lat: 38.9719 });
    await line(REFUSED, 'A refused line', `${ENSEMBLE}-009`, { lon: 45.2, lat: 38.95 });
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1`, [REFUSED]);

    const wholes = await wholesOf(CHAPEL);
    expect(wholes).toEqual([{
      id: ENSEMBLE,
      otherPlaces: [expect.objectContaining({
        placeId: STEPANOS, name: 'Saint Stepanos Monastery', ref: `${ENSEMBLE}-001`, latitude: 38.9719, longitude: 45.4664,
      })],
    }]);
    // The same places the component-items card's map draws around the site, less the group's.
    const site = await pool.query<{ points: Array<{ placeId: number }> }>(
      `SELECT ${sitePointsSql('e')} AS points FROM experiences e WHERE e.id = $1`, [ENSEMBLE],
    );
    expect(site.rows[0].points.map(point => point.placeId).filter(id => ![MAIN, VILLAGE].includes(id)))
      .toEqual(wholes[0].otherPlaces.map(point => point.placeId));
  });

  it("draws each site's other places where the group holds components of two", async () => {
    await line(STEPANOS, 'Saint Stepanos Monastery', `${ENSEMBLE}-001`, { lon: 45.4664, lat: 38.9719 });
    await place(ROUTE, 'A pilgrimage route (fixture)', 'UNESCO World Heritage Sites', 44.0, 39.5);
    await line(ROUTE_STOP, 'A stop on the route', `${ROUTE}-002`, { lon: 44.1, lat: 39.4, site: ROUTE });
    // The chapel is the route's first line too.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3)`,
      [CHAPEL, ROUTE, `${ROUTE}-001`],
    );
    const wholes = await wholesOf(CHAPEL);
    expect(wholes.map(whole => [whole.id, whole.otherPlaces.map(point => point.placeId)])).toEqual([
      [ENSEMBLE, [STEPANOS]],
      [ROUTE, [ROUTE_STOP]],
    ]);
  });

  it("draws no other cast of a work the group's place is a cast of: a cast is no site's component", async () => {
    // As Maman (London) beside the Millennium Bridge: another cast of the work stands across the world.
    await place(ROUTE, 'A work cast more than once (fixture)', null, 44.0, 39.5);
    await place(ROUTE_STOP, 'Another cast of the work', null, -73.9, 40.7);
    for (const [cast, key] of [[CHAPEL, 'Q9741001'], [ROUTE_STOP, 'Q9741002']] as const) {
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, part_role) VALUES ($1, $2, 3, $3, 'copy')`,
        [cast, ROUTE, key],
      );
    }
    const parts = await pool.query(`SELECT reason FROM experience_parts WHERE whole_id = $1 AND part_id = $2`, [ROUTE, CHAPEL]);
    expect(parts.rows).toEqual([{ reason: 'copy' }]);
    expect((await wholesOf(CHAPEL)).map(whole => whole.id)).not.toContain(ROUTE);
  });

  it('draws nothing where every place of the site is in the group, or no place of the group is a part', async () => {
    // Dzordzor's two lines are the ensemble's every line, and both are the group's.
    expect(await wholesOf(CHAPEL)).toEqual([]);
    // Tallinn's places are parts of nothing.
    expect(await wholesOf(OLAF)).toEqual([]);
  });
});
