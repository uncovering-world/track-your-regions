import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getExperience } from './experienceQueryController.js';
import { getVisitedIds } from './experienceVisitController.js';
import { answerMergeProposalsOneByOne, type AdmittedPairs } from './mergeProposalController.js';
import { findPartCandidates } from './partRecordRead.js';
import { undoMerge } from './placeMerge.js';
import { sayReplacedBy, takeReplacedByOff } from './successorController.js';

/**
 * What stands where a place stood (#3022, ADR-0351), against PostgreSQL:
 * O'Connell Street's Nelson's Pillar (1809 to 1966) and the Spire of Dublin
 * (2003), a curator's word and its removal, who may give it, what each card
 * reads, that a visit stays with its own place, and a merge that moves the
 * word and gives it back. Ids are the fixture's own, deleted before and after.
 */

const PILLAR = 932201;
const SPIRE = 932202;
const SPIRE_TWIN = 932203;
const WAITING = 932204;
const PLACES = [PILLAR, SPIRE, SPIRE_TWIN, WAITING];
const CURATOR = '00000000-0000-4000-8000-000000932201';
const TRAVELLER = '00000000-0000-4000-8000-000000932202';
const ANY_PAIR: AdmittedPairs = { has: () => true, get: () => null };
let admin: Express.User;
let curator: Express.User;
let travellerId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid::text = ANY($1::text[])', [[CURATOR, TRAVELLER]]);
}

async function place(id: number, name: string, source: string, lat: number, state = 'auto'): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-6.2603, $3), 4326))', [id, name, lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $4::varchar, CASE WHEN $4::varchar = 'auto' THEN NOW() END FROM experience_sources s WHERE s.name = $3`,
    [id, `Q${id}001`, source, state],
  );
}

const stood = (id: number, from: number, until: number | null) => pool.query(
  `INSERT INTO place_periods (experience_id, says, ordinal, from_year, until_year, ended, source_id, decided_at)
   VALUES ($1, 'stood', 1, $2, $3, $3::int IS NOT NULL, 11, NOW())`, [id, from, until],
);

beforeEach(async () => {
  await clear();
  const user = async (uuid: string, role: string) => (await pool.query<{ id: number }>(
    'INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, $3) RETURNING id', [uuid, `A ${role}`, role],
  )).rows[0].id;
  const curatorId = await user(CURATOR, 'curator');
  travellerId = await user(TRAVELLER, 'user');
  admin = { id: curatorId, role: 'admin' } as Express.User;
  curator = { id: curatorId, role: 'curator' } as Express.User;
  await place(PILLAR, "Fixture Nelson's Pillar", 'Monuments & memorials', 53.34980);
  await place(SPIRE, 'Fixture Spire of Dublin', 'Monuments & memorials', 53.34982);
  await place(SPIRE_TWIN, 'Fixture Spire of Dublin', 'Public art', 53.34983);
  await place(WAITING, 'Fixture Waiting Column', 'Monuments & memorials', 53.34990, 'pending');
  await stood(PILLAR, 1809, 1966);
  await stood(SPIRE, 2003, null);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const card = (id: number, caller?: Express.User) => getExperience({ params: { id }, caller } as Parameters<typeof getExperience>[0]);
const say = (id: number, successorId: number, caller = admin) => sayReplacedBy({ params: { id, successorId }, caller });
const take = (id: number, successorId: number, caller = admin) => takeReplacedByOff({ params: { id, successorId }, caller });
const relations = async () => (await pool.query(
  'SELECT from_id, to_id, state, source_id FROM experience_relations WHERE from_id = ANY($1) OR to_id = ANY($1)', [PLACES],
)).rows;

describe('what stands where a place stood', () => {
  it('is said on both cards, each with when the other stood, and logged on both', async () => {
    await say(PILLAR, SPIRE);
    const [pillar, spire] = await Promise.all([card(PILLAR), card(SPIRE)]);
    expect(pillar.replaced_by).toMatchObject([{ id: SPIRE, name: 'Fixture Spire of Dublin', from: { year: 2003 }, until: null }]);
    expect(pillar.replaced_by[0].may_remove).toBe(false);
    expect((await card(PILLAR, admin)).replaced_by[0].may_remove).toBe(true);
    expect((await card(PILLAR, curator)).replaced_by[0].may_remove).toBe(false);
    expect(pillar.replaces).toEqual([]);
    expect(spire.replaces).toMatchObject([{ id: PILLAR, from: { year: 1809 }, until: { year: 1966 } }]);
    expect(spire.replaced_by).toEqual([]);
    const log = await pool.query('SELECT experience_id, action FROM experience_curation_log WHERE experience_id = ANY($1) ORDER BY experience_id', [PLACES]);
    expect(log.rows).toEqual([PILLAR, SPIRE].map(experience_id => ({ experience_id, action: 'successor_stated' })));
  });

  it('leaves a visit with the place it was made to', async () => {
    await say(PILLAR, SPIRE);
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [travellerId, SPIRE]);
    const visited = await getVisitedIds({ query: {}, caller: { id: travellerId, role: 'user' } } as unknown as Parameters<typeof getVisitedIds>[0]);
    expect(JSON.stringify(visited)).toContain(String(SPIRE));
    expect(JSON.stringify(visited)).not.toContain(String(PILLAR));
  });

  it('refuses a second word, the opposite one, the place itself, an unread place and a curator of neither', async () => {
    await say(PILLAR, SPIRE);
    await expect(say(PILLAR, SPIRE)).rejects.toMatchObject({ statusCode: 409 });
    await expect(say(SPIRE, PILLAR)).rejects.toMatchObject({ statusCode: 409 });
    await expect(say(PILLAR, PILLAR)).rejects.toThrow('A place does not stand in its own stead');
    await expect(say(PILLAR, WAITING)).rejects.toMatchObject({ statusCode: 409 });
    await expect(say(PILLAR, SPIRE_TWIN, curator)).rejects.toThrow('you do not curate both');
    await expect(take(PILLAR, SPIRE, curator)).rejects.toThrow('you do not curate both');
    expect(await relations()).toHaveLength(1);
  });

  it("goes when a curator takes it off, and a source's own is kept as refused", async () => {
    await say(PILLAR, SPIRE);
    await take(PILLAR, SPIRE);
    expect(await relations()).toEqual([]);
    expect((await card(PILLAR)).replaced_by).toEqual([]);
    await expect(take(PILLAR, SPIRE)).rejects.toMatchObject({ statusCode: 409 });
    await pool.query(
      `INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property, decided_at)
       SELECT $1, $2, 'replaced_by', 'standing', source_id, 'P167', NOW() FROM source_records WHERE experience_id = $1 LIMIT 1`, [PILLAR, SPIRE],
    );
    await take(PILLAR, SPIRE);
    expect(await relations()).toMatchObject([{ state: 'refused' }]);
    await say(PILLAR, SPIRE);
    expect(await relations()).toMatchObject([{ state: 'standing' }]);
  });

  it('is offered from the search, which says what is said already and what readers are not shown', async () => {
    await say(PILLAR, SPIRE);
    const { candidates } = await findPartCandidates({ params: { id: PILLAR }, query: { role: 'stead', q: 'Fixture' }, caller: admin });
    const taken = new Map(candidates.map(candidate => [candidate.place.id, candidate.taken]));
    expect(taken.get(PILLAR)).toBe('self');
    expect(taken.get(SPIRE)).toBe('already');
    expect(taken.get(SPIRE_TWIN)).toBeNull();
    expect(taken.get(WAITING)).toBe('waiting');
    await expect(findPartCandidates({ params: { id: WAITING }, query: { role: 'stead', q: 'Fixture' }, caller: admin }))
      .rejects.toThrow('Fixture Waiting Column is not shown to readers yet. Publish it first.');
  });

  it('moves with a merged place, and back when the merge is undone', async () => {
    await say(PILLAR, SPIRE_TWIN);
    const pair = await pool.query<{ id: number }>(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
       VALUES ($1, $2, 2, 1, true, 300) RETURNING id`, [SPIRE, SPIRE_TWIN],
    );
    const outcome = await answerMergeProposalsOneByOne(SPIRE, { id: admin.id, role: 'admin' }, [{ proposalId: pair.rows[0].id, answer: 'one' }], ANY_PAIR);
    expect(outcome.refused).toEqual([]);
    expect((await card(PILLAR)).replaced_by).toMatchObject([{ id: SPIRE }]);
    const merge = await pool.query<{ id: number }>('SELECT id FROM experience_merges WHERE folded_id = $1', [SPIRE_TWIN]);
    expect((await undoMerge(merge.rows[0].id, admin.id)).refusal).toBeUndefined();
    expect((await card(PILLAR)).replaced_by).toMatchObject([{ id: SPIRE_TWIN }]);
  });

  it.each([
    ['', false], [', though a source stated that opposite and it was refused', true],
  ])('never gives the surviving place the opposite of what its card says%s', async (_, refusedOpposite) => {
    await say(SPIRE_TWIN, PILLAR);
    await say(PILLAR, SPIRE);
    if (refusedOpposite) {
      await pool.query(
        `INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property, refused_at)
         SELECT $1, $2, 'replaced_by', 'refused', source_id, 'P167', NOW() FROM source_records WHERE experience_id = $1`, [SPIRE, PILLAR],
      );
    }
    const pair = await pool.query<{ id: number }>(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
       VALUES ($1, $2, 2, 1, true, 300) RETURNING id`, [SPIRE, SPIRE_TWIN],
    );
    await answerMergeProposalsOneByOne(SPIRE, { id: admin.id, role: 'admin' }, [{ proposalId: pair.rows[0].id, answer: 'one' }], ANY_PAIR);
    const spire = await card(SPIRE);
    expect(spire.replaces).toMatchObject([{ id: PILLAR }]);
    expect(spire.replaced_by).toEqual([]);
    const merge = await pool.query<{ id: number }>('SELECT id FROM experience_merges WHERE folded_id = $1', [SPIRE_TWIN]);
    expect((await undoMerge(merge.rows[0].id, admin.id)).refusal).toBeUndefined();
    expect((await card(SPIRE_TWIN)).replaced_by).toMatchObject([{ id: PILLAR }]);
  });

  it('keeps the word readers see when the surviving place holds the same pair refused, and gives both back', async () => {
    await say(PILLAR, SPIRE_TWIN);
    await pool.query(
      `INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property, refused_at)
       SELECT $1, $2, 'replaced_by', 'refused', source_id, 'P167', NOW() FROM source_records WHERE experience_id = $1`, [PILLAR, SPIRE],
    );
    const pair = await pool.query<{ id: number }>(
      `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
       VALUES ($1, $2, 2, 1, true, 300) RETURNING id`, [SPIRE, SPIRE_TWIN],
    );
    await answerMergeProposalsOneByOne(SPIRE, { id: admin.id, role: 'admin' }, [{ proposalId: pair.rows[0].id, answer: 'one' }], ANY_PAIR);
    const states = async () => (await pool.query(
      'SELECT to_id, state FROM experience_relations WHERE from_id = $1 ORDER BY to_id', [PILLAR])).rows;
    expect(await states()).toEqual([{ to_id: SPIRE, state: 'standing' }, { to_id: SPIRE_TWIN, state: 'refused' }]);
    const merge = await pool.query<{ id: number }>('SELECT id FROM experience_merges WHERE folded_id = $1', [SPIRE_TWIN]);
    expect((await undoMerge(merge.rows[0].id, admin.id)).refusal).toBeUndefined();
    expect(await states()).toEqual([{ to_id: SPIRE, state: 'refused' }, { to_id: SPIRE_TWIN, state: 'standing' }]);
  });
});
