import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { MergeGroupPair } from '../../api/responses/mergeGroup.js';
import { pool } from '../../db/index.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { keptApartSql } from '../../services/sync/statementPartWriter.js';
import { identifierAssertions } from '../admin/dataAssertions/identifierAssertions.js';
import { getVisitedIds } from './experienceVisitController.js';
import { answerMergeProposalsOneByOne, openPairs, type PairAnswer, type AdmittedPairs } from './mergeProposalController.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { takeBackMergeProposalAnswer } from './mergeProposalTakeBackController.js';
import { readPair } from './partRecordController.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';

/** Every pair admitted, with no region: the scope is `mergeProposalsScope`'s, read in its own specs. */
const ANY_PAIR: AdmittedPairs = { has: () => true, get: () => null };

/**
 * The question one Wikidata item asks of a kind's place and a place made of
 * parts that holds it (#2126, ADR-0218 decision 14), against PostgreSQL.
 *
 * Modelled on the development catalogue of 2026-12-09:
 * - Khajuraho: the temple group in Places of worship and the World Heritage
 *   site, the site the lower id; *the same group* folds the kind's place into
 *   the site, which keeps its count over the parts UNESCO lists.
 * - Baalbek: the Archaeology entry, here under the lower id, and the site of
 *   the city's item; *a part of it* makes it one of the places the site
 *   counts, and *the same group* keeps the site whatever the ids.
 * - The Mausoleum of the First Qin Emperor: Archaeology's tomb and the site's
 *   part 441-001, one outline; *the same place as one of its parts* folds the
 *   part into the tomb, the lower id, which becomes the site's part.
 * - Macao: the site holds the items of nine places of worship, each asked on
 *   its own card.
 * - The Burghers of Calais: a place made of parts on the kind's side, whose
 *   item a site also holds, is not asked.
 * Ids and items are the fixture's own, deleted before and after.
 */

const KHAJURAHO_SITE = 98901;
const KHAJURAHO_WEST = 98902;
const KHAJURAHO_EAST = 98903;
const KHAJURAHO = 98911;
const BURGHERS = 98912;
const BURGHERS_CAST = 98913;
const BAALBEK = 98920;
const BAALBEK_SITE = 98921;
const BAALBEK_SANCTUARY = 98922;
const BAALBEK_MERCURY = 98923;
const MAUSOLEUM = 98930;
const MAUSOLEUM_SITE = 98931;
const MAUSOLEUM_PART = 98932;
const TERRACOTTA = 98933;
const MACAO_SITE = 98940;
const MACAO_CHURCHES = [98941, 98942, 98943, 98944, 98945, 98946, 98947, 98948, 98949];
const MACAO_PART = 98950;
const OLD_SITE = 98960;
const OLD_KIND = 98961;
const OLD_PART = 98962;
const CATACOMBS = 98970;
const CALLIXTUS = 98971;
const PRISCILLA = 98972;
const CATACOMBS_KIND = 98973;
const PLACES = [
  KHAJURAHO_SITE, KHAJURAHO_WEST, KHAJURAHO_EAST, KHAJURAHO, BURGHERS, BURGHERS_CAST, BAALBEK, BAALBEK_SITE,
  BAALBEK_SANCTUARY, BAALBEK_MERCURY, MAUSOLEUM, MAUSOLEUM_SITE, MAUSOLEUM_PART, TERRACOTTA, MACAO_SITE,
  ...MACAO_CHURCHES, MACAO_PART, OLD_SITE, OLD_KIND, OLD_PART, CATACOMBS, CALLIXTUS, PRISCILLA, CATACOMBS_KIND,
];
const ADMIN = '00000000-0000-4000-8000-000000098901';
const TRAVELLER = '00000000-0000-4000-8000-000000098902';

const item = (id: number) => `Q${id}001`;
let curatorId = 0;
let travellerId = 0;

async function clear(): Promise<void> {
  // The fixture's places, and any place a separation made of one of them.
  const places = [...PLACES, ...(await pool.query<{ id: number }>(
    'SELECT separated_id AS id FROM experience_separations WHERE original_id = ANY($1::int[])', [PLACES],
  )).rows.map(row => row.id)];
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1::int[]) OR separated_id = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1::int[]) OR place_b = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [places]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN, TRAVELLER]]);
}

/** A place standing at a longitude east of Khajuraho's 79.9, offered in `source`'s kind under its own key. */
async function place(id: number, name: string, source: string | null, lon: number, items: string[] | null = null): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 24.85), 4326))', [id, name, lon]);
  if (source === null) return;
  const key = source === 'UNESCO World Heritage Sites' ? String(id) : item(id);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $4, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, key, source, items],
  );
}

/** Make each place a part of its whole, under the reference its list gives it, as the World Heritage run does. */
async function parts(whole: number, ...partIds: number[]): Promise<void> {
  for (const [i, part] of partIds.entries()) {
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3)`,
      [part, whole, `${whole}-${String(i + 1).padStart(3, '0')}`],
    );
  }
}

/** The pairs the item proposed among the fixture's places, as `place_a-place_b`. */
async function sharedPairs(): Promise<string[]> {
  return (await pool.query<{ pair: string }>(
    `SELECT place_a || '-' || place_b AS pair FROM experience_merge_proposals
      WHERE found_by = 'shared_item' AND place_a = ANY($1::int[]) ORDER BY place_a, place_b`,
    [PLACES],
  )).rows.map(row => row.pair);
}

async function pairOf(kindPlace: number): Promise<{ id: number; answer: string | null; with_part_id: number | null; shared_item: string }> {
  return (await pool.query<{ id: number; answer: string | null; with_part_id: number | null; shared_item: string }>(
    `SELECT id, answer, with_part_id, shared_item FROM experience_merge_proposals
      WHERE found_by = 'shared_item' AND $1 IN (place_a, place_b)`,
    [kindPlace],
  )).rows[0];
}

/** The pairs the item proposed on a place's card. */
async function cardPairs(anchor: number): Promise<MergeGroupPair[]> {
  const read = await queryMergeProposals([anchor]);
  // The near pairs the names and the reach propose beside it are asked as ever.
  return ((read.rows[0]?.merge_group?.pairs ?? []) as MergeGroupPair[]).filter(pair => pair.foundBy === 'shared_item');
}

const answer = (anchor: number, answers: PairAnswer[]) =>
  answerMergeProposalsOneByOne(anchor, { id: curatorId, role: 'admin' }, answers, ANY_PAIR);

const foldedInto = async (id: number) => (await pool.query<{ merged_into_id: number | null }>(
  'SELECT merged_into_id FROM experiences WHERE id = $1', [id],
)).rows[0].merged_into_id;

const wholesOf = async (part: number) => (await pool.query<{ whole_id: number }>(
  'SELECT whole_id FROM experience_parts WHERE part_id = $1 ORDER BY whole_id', [part],
)).rows.map(row => row.whole_id);

const kindsOf = async (id: number) => (await pool.query<{ source_id: number }>(
  'SELECT source_id FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL ORDER BY source_id', [id],
)).rows.map(row => row.source_id);

async function progressOf(whole: number): Promise<{ visited: number | null; total: number } | undefined> {
  const states = await getVisitedIds({ query: {}, caller: { id: travellerId, role: 'user' } as Express.User });
  const row = states.wholeProgress.find(one => one.experienceId === whole);
  return row && { visited: row.visited, total: row.total };
}

/** The check's rows among the fixture's merges, by merge id. */
async function mergesOntoAWhole(): Promise<number[]> {
  const check = identifierAssertions.find(assertion => assertion.id === 'merge-onto-a-whole')!;
  return (await pool.query<{ merge_id: number; survivor_id: number }>(check.sql)).rows
    .filter(row => PLACES.includes(Number(row.survivor_id)))
    .map(row => Number(row.merge_id));
}

beforeEach(async () => {
  await clear();
  [curatorId, travellerId] = await Promise.all([[ADMIN, 'admin'], [TRAVELLER, 'user']].map(async ([uuid, role]) =>
    (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A fixture user', $2) RETURNING id", [uuid, role],
    )).rows[0].id));
  // Khajuraho: the site holds the temple group's item and, for the Burghers' case, the sculpture's.
  await place(KHAJURAHO_SITE, 'Khajuraho Group of Monuments', 'UNESCO World Heritage Sites', 79.920, [item(KHAJURAHO), item(BURGHERS)]);
  await place(KHAJURAHO_WEST, 'Western Group', null, 79.921);
  await place(KHAJURAHO_EAST, 'Eastern Group', null, 79.935);
  await parts(KHAJURAHO_SITE, KHAJURAHO_WEST, KHAJURAHO_EAST);
  await place(KHAJURAHO, 'Khajuraho Group of Monuments', 'Places of worship', 79.9212);
  // The Burghers of Calais: a sculpture made of its casts, holding an item the site holds too.
  await place(BURGHERS, 'The Burghers of Calais', 'Public art', 79.95);
  await place(BURGHERS_CAST, 'The Burghers of Calais (cast)', null, 79.951);
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
     VALUES ($1, $2, 11, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
    [BURGHERS_CAST, BURGHERS],
  );
  // Its casts stand in a dozen cities, so it has no ground of its own: shape none, as its copies make it.
  await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [BURGHERS, curatorId]);
  // Baalbek: the Archaeology entry is the lower id.
  await place(BAALBEK, 'Baalbek (Baalbek-Hermel)', 'Archaeology', 80.100);
  await place(BAALBEK_SITE, 'Baalbek', 'UNESCO World Heritage Sites', 80.101, [item(BAALBEK)]);
  await place(BAALBEK_SANCTUARY, 'Monumental sanctuary complex', null, 80.104);
  await place(BAALBEK_MERCURY, 'Temple of Mercury', null, 80.105);
  await parts(BAALBEK_SITE, BAALBEK_SANCTUARY, BAALBEK_MERCURY);
  // The mausoleum: the tomb and the site's first part stand on one spot.
  await place(MAUSOLEUM, 'Mausoleum of the First Qin Emperor', 'Archaeology', 80.300);
  await place(MAUSOLEUM_SITE, 'Mausoleum of the First Qin Emperor', 'UNESCO World Heritage Sites', 80.300, [item(MAUSOLEUM)]);
  await place(MAUSOLEUM_PART, 'Mausoleum of the First Qin Emperor (Lintong)', null, 80.300);
  await place(TERRACOTTA, 'Pits of Terracotta Army', null, 80.318);
  await parts(MAUSOLEUM_SITE, MAUSOLEUM_PART, TERRACOTTA);
  // Macao: one site, the items of nine places of worship.
  await place(MACAO_SITE, 'Historic Centre of Macao', 'UNESCO World Heritage Sites', 80.500, MACAO_CHURCHES.map(item));
  await place(MACAO_PART, 'Senado Square', null, 80.501);
  await parts(MACAO_SITE, MACAO_PART);
  for (const [i, church] of MACAO_CHURCHES.entries()) await place(church, `Macao church ${i + 1}`, 'Places of worship', 80.502 + i / 1000);
  await drainPairing();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a kind’s place and a place made of parts that hold one item (#2126)', () => {
  it('pairs each kind’s place with the site that holds its item, and never a place made of parts on the kind’s side', async () => {
    expect(await sharedPairs()).toEqual([
      `${KHAJURAHO_SITE}-${KHAJURAHO}`,
      `${BAALBEK}-${BAALBEK_SITE}`,
      `${MAUSOLEUM}-${MAUSOLEUM_SITE}`,
      ...MACAO_CHURCHES.map(church => `${MACAO_SITE}-${church}`),
    ]);
    expect((await pairOf(KHAJURAHO)).shared_item).toBe(item(KHAJURAHO));
  });

  it('asks each on the kind’s place’s card, Macao’s nine on nine cards, with what the card reads', async () => {
    const [khajuraho] = await cardPairs(KHAJURAHO);
    expect(khajuraho).toMatchObject({ placeA: KHAJURAHO_SITE, placeB: KHAJURAHO, foundBy: 'shared_item' });
    expect(khajuraho.sharedItem).toMatchObject({
      item: item(KHAJURAHO), wholeId: KHAJURAHO_SITE, wholeRef: String(KHAJURAHO_SITE), placeHasPin: true,
      parts: [
        expect.objectContaining({ id: KHAJURAHO_WEST, ref: `${KHAJURAHO_SITE}-001` }),
        expect.objectContaining({ id: KHAJURAHO_EAST, ref: `${KHAJURAHO_SITE}-002` }),
      ],
    });
    expect(await cardPairs(KHAJURAHO_SITE)).toEqual([]);
    for (const church of MACAO_CHURCHES) {
      expect((await cardPairs(church)).map(pair => pair.sharedItem?.wholeId)).toEqual([MACAO_SITE]);
    }
    expect(await cardPairs(MACAO_SITE)).toEqual([]);
  });

  it('folds Khajuraho’s temple group into the site on the same group, which keeps its count over its parts', async () => {
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [travellerId, KHAJURAHO_WEST]);
    expect(await progressOf(KHAJURAHO_SITE)).toEqual({ visited: 1, total: 2 });
    const { id } = await pairOf(KHAJURAHO);

    const outcome = await answer(KHAJURAHO, [{ proposalId: id, answer: 'one' }]);
    expect(outcome.refused).toEqual([]);
    expect(await foldedInto(KHAJURAHO)).toBe(KHAJURAHO_SITE);
    // One card, listed in both kinds.
    expect(await kindsOf(KHAJURAHO_SITE)).toEqual([1, 4]);
    expect(await progressOf(KHAJURAHO_SITE)).toEqual({ visited: 1, total: 2 });
    // The one standing merge onto a whole the check leaves out.
    expect(await mergesOntoAWhole()).toEqual([]);

    // Undone from its own row, the pair is asked again.
    expect((await undoMerge(outcome.merged[0].mergeId, curatorId)).refusal).toBeUndefined();
    expect(await foldedInto(KHAJURAHO)).toBeNull();
    expect((await pairOf(KHAJURAHO)).answer).toBeNull();
  });

  it('folds a kind separated from the site after the same group back into it on the separation’s undo', async () => {
    const { id } = await pairOf(KHAJURAHO);
    await answer(KHAJURAHO, [{ proposalId: id, answer: 'one' }]);
    const membership = (await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 4 AND kind_id IS NOT NULL', [KHAJURAHO_SITE],
    )).rows[0].id;
    const separated = await separateMembership({ placeId: KHAJURAHO_SITE, membershipId: membership, separatedBy: curatorId });
    expect(separated.refusal).toBeUndefined();
    expect(await kindsOf(KHAJURAHO_SITE)).toEqual([1]);

    const undone = await undoSeparation(separated.result!.separationId, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await kindsOf(KHAJURAHO_SITE)).toEqual([1, 4]);
    expect(await mergesOntoAWhole()).toEqual([]);
  });

  it('keeps the site on the same group even where the kind’s place has the lower id', async () => {
    const { id } = await pairOf(BAALBEK);
    const outcome = await answer(BAALBEK, [{ proposalId: id, answer: 'one' }]);
    expect(outcome.refused).toEqual([]);
    expect(await foldedInto(BAALBEK)).toBe(BAALBEK_SITE);
    expect(await foldedInto(BAALBEK_SITE)).toBeNull();
  });

  it('makes Baalbek’s Archaeology entry a part of the site on a part of it, and takes it back', async () => {
    const { id } = await pairOf(BAALBEK);
    // The place made of parts is a part of nothing here.
    const turned = await answer(BAALBEK, [{ proposalId: id, answer: 'part_of', partId: BAALBEK_SITE }]);
    expect(turned.refused).toHaveLength(1);
    expect(await wholesOf(BAALBEK)).toEqual([]);

    const outcome = await answer(BAALBEK, [{ proposalId: id, answer: 'part_of', partId: BAALBEK }]);
    expect(outcome).toMatchObject({ refused: [], partOf: 1 });
    expect(await wholesOf(BAALBEK)).toEqual([BAALBEK_SITE]);
    // A site UNESCO lists counts the places its list names: a curator's part is visited with it and adds
    // nothing to its count, as Hagia Sophia in the Historic Areas of Istanbul (ADR-0246 decision 3, #3073).
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [travellerId, BAALBEK]);
    expect(await progressOf(BAALBEK_SITE)).toEqual({ visited: null, total: 2 });

    await takeBackMergeProposalAnswer({
      params: { id: BAALBEK, proposalId: id }, caller: { id: curatorId, role: 'admin' } as Express.User,
    });
    expect(await wholesOf(BAALBEK)).toEqual([]);
    expect((await pairOf(BAALBEK)).answer).toBeNull();
  });

  it('folds the site’s part into the mausoleum, the lower id, on the same place as one of its parts', async () => {
    const { id } = await pairOf(MAUSOLEUM);
    // Only one of the site's parts can be named.
    const elsewhere = await answer(MAUSOLEUM, [{ proposalId: id, answer: 'one_with_part', withPartId: BAALBEK_MERCURY }]);
    expect(elsewhere.refused).toHaveLength(1);
    expect(elsewhere.merged).toEqual([]);

    const outcome = await answer(MAUSOLEUM, [{ proposalId: id, answer: 'one_with_part', withPartId: MAUSOLEUM_PART }]);
    expect(outcome.refused).toEqual([]);
    expect(await foldedInto(MAUSOLEUM_PART)).toBe(MAUSOLEUM);
    expect(await wholesOf(MAUSOLEUM)).toEqual([MAUSOLEUM_SITE]);
    expect(await pairOf(MAUSOLEUM)).toMatchObject({ answer: 'one_with_part', with_part_id: MAUSOLEUM_PART });

    expect((await undoMerge(outcome.merged[0].mergeId, curatorId)).refusal).toBeUndefined();
    expect(await foldedInto(MAUSOLEUM_PART)).toBeNull();
    expect(await pairOf(MAUSOLEUM)).toMatchObject({ answer: null, with_part_id: null });
  });

  it('takes unrelated back on the kind’s place’s card, though it is the higher id', async () => {
    const { id } = await pairOf(KHAJURAHO);
    expect(await answer(KHAJURAHO, [{ proposalId: id, answer: 'two' }])).toMatchObject({ refused: [], two: 1 });
    expect(await takeBackMergeProposalAnswer({
      params: { id: KHAJURAHO, proposalId: id }, caller: { id: curatorId, role: 'admin' } as Express.User,
    })).toMatchObject({ proposalId: id, answer: 'two' });
    expect((await pairOf(KHAJURAHO)).answer).toBeNull();
  });

  it('takes unrelated back on the kind’s place’s card after the group is pinned an area, which moves the card', async () => {
    // The Catacombs of Rome: a group a curator confirmed, none from the answer on, holding the item
    // Places of worship knows its own entry by; the group is the lower id.
    await place(CATACOMBS, 'Catacombs of Rome', 'Archaeology', 81.20, [item(CATACOMBS_KIND)]);
    await place(CALLIXTUS, 'Catacomb of Callixtus', null, 81.21);
    await place(PRISCILLA, 'Catacomb of Priscilla', null, 81.25);
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [CATACOMBS, curatorId]);
    for (const part of [CALLIXTUS, PRISCILLA]) {
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
         VALUES ($1, $2, 11, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
        [part, CATACOMBS],
      );
    }
    await place(CATACOMBS_KIND, 'Catacombs of Rome', 'Places of worship', 81.2001);
    await drainPairing();
    const { id } = await pairOf(CATACOMBS_KIND);
    expect(await answer(CATACOMBS_KIND, [{ proposalId: id, answer: 'two' }])).toMatchObject({ refused: [], two: 1 });

    // Pinned an area at the Via Appia's catacombs, the group is no serial object: the pair's card is now the lower id's.
    await pool.query(
      `UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(81.21, 24.85), 4326),
                              shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1`,
      [CATACOMBS, curatorId],
    );
    expect(await takeBackMergeProposalAnswer({
      params: { id: CATACOMBS_KIND, proposalId: id }, caller: { id: curatorId, role: 'admin' } as Express.User,
    })).toMatchObject({ proposalId: id, answer: 'two' });
  });

  it('never asks about a kind’s place filed under a part of the site whose item it holds', async () => {
    // A statement filed Places of worship's entry under the Western Group: the site's own part, one level down.
    await parts(KHAJURAHO_WEST, KHAJURAHO);
    await pool.query("UPDATE experiences SET name = name || ' ' WHERE id = $1", [KHAJURAHO]);
    await drainPairing();
    expect(await sharedPairs()).not.toContain(`${KHAJURAHO_SITE}-${KHAJURAHO}`);
  });

  it('records unrelated alone, never by a batch, and never asks it again', async () => {
    const { id } = await pairOf(BAALBEK);
    // A batch's "two places" is not "unrelated": the queue's batch leaves the question to the card.
    expect(await openPairs(BAALBEK, 'all')).toEqual([]);
    expect(await answer(BAALBEK, [{ proposalId: id, answer: 'two' }])).toMatchObject({ refused: [], two: 1 });
    expect(await foldedInto(BAALBEK)).toBeNull();
    expect(await wholesOf(BAALBEK)).toEqual([]);
    await pool.query("UPDATE experiences SET name = name || ' ' WHERE id = $1", [BAALBEK]);
    await drainPairing();
    expect((await pairOf(BAALBEK)).answer).toBe('two');
    expect(await cardPairs(BAALBEK)).toEqual([]);
  });

  it('lists a merge onto a whole in the check, the same group’s apart, and refuses a part, a curator’s or a statement’s, only after such a merge', async () => {
    const { id } = await pairOf(KHAJURAHO);
    await answer(KHAJURAHO, [{ proposalId: id, answer: 'one' }]);
    // A merge made while a site still had no parts, as the catalogue's join made them.
    await place(OLD_SITE, 'An old site', 'UNESCO World Heritage Sites', 81.0);
    await place(OLD_KIND, 'An old site', 'Archaeology', 81.0);
    const old = await mergePlaces({ survivorId: OLD_SITE, foldedId: OLD_KIND, mergedBy: curatorId, reason: 'curator' });
    expect(old.refusal).toBeUndefined();
    await place(OLD_PART, 'Its first part', null, 81.001);

    const client = await pool.connect();
    try {
      const caller = { id: curatorId, role: 'admin' } as const;
      expect((await readPair(client, OLD_SITE, OLD_PART, caller)).whole_merged_onto).toBe(true);
      // Its parts gone, the site the same group stands on still takes a curator's first part.
      await pool.query('DELETE FROM source_records WHERE whole_id = $1 AND source_id = 10', [KHAJURAHO_SITE]);
      expect((await readPair(client, KHAJURAHO_SITE, OLD_PART, caller)).whole_merged_onto).toBe(false);
      // The near-places drain holds a Wikidata statement's part to the same rule.
      const keptApart = async (whole: number) => (await client.query<{ kept: boolean }>(
        `SELECT ${keptApartSql('$1::int', '$2::int')} AS kept`, [whole, OLD_PART],
      )).rows[0].kept;
      // A point takes a statement's part as an area, which is never a serial object (ADR-0218 decision 13).
      expect(await keptApart(OLD_SITE)).toBe(false);
      expect(await keptApart(KHAJURAHO_SITE)).toBe(false);
      // A site of shape none would be one with its first part: kept apart while the merge stands.
      await pool.query(
        'UPDATE experiences SET shape = $2, shape_pinned_by = $3, shape_pinned_at = NOW() WHERE id = $1', [OLD_SITE, 'none', curatorId],
      );
      expect(await keptApart(OLD_SITE)).toBe(true);
    } finally {
      client.release();
    }
    await parts(OLD_SITE, OLD_PART);
    expect(await mergesOntoAWhole()).toEqual([old.result!.mergeId]);
  });
});
