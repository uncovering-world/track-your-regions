import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getReviewQueue } from './reviewQueueController.js';
import { sayReplacedBy, takeReplacedByOff } from './successorController.js';
import { reviewQueueQuerySchema } from '../../types/index.js';
import { proposeStatedSuccessors } from '../../services/sync/successorProposals.js';

/**
 * What Wikidata says replaced a place, proposed to a curator (#3022), against
 * PostgreSQL over the local subset's items: Old St. Peter's Basilica and St.
 * Peter's Basilica, stated from both sides; the Second Temple and the Dome of
 * the Rock, from the gone side alone, and the Al-Aqsa Mosque, from the other;
 * a place readers are not shown, and a deprecated statement. Ids are the fixture's own.
 */

const OLD = 932301;
const NEW = 932302;
const TEMPLE = 932303;
const DOME = 932304;
const MOSQUE = 932305;
const WAITING = 932306;
const SITE = 932307;
const PART = 932308;
const PLACES = [OLD, NEW, TEMPLE, DOME, MOSQUE, WAITING, SITE, PART];
const item = (id: number) => `Q${id}001`;
const CURATOR = '00000000-0000-4000-8000-000000932301';
let admin: Express.User;
let curator: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1)', [PLACES.map(item)]);
  const own = 'SELECT id FROM users WHERE uuid::text = $1';
  await pool.query(`DELETE FROM curator_assignments WHERE user_id IN (${own})`, [CURATOR]);
  await pool.query('DELETE FROM users WHERE uuid::text = $1', [CURATOR]);
}

async function place(id: number, name: string, source: string, state = 'auto'): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.45, 41.9), 4326))', [id, name]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $4::varchar, CASE WHEN $4::varchar = 'auto' THEN NOW() END FROM experience_sources s WHERE s.name = $3`,
    [id, item(id), source, state],
  );
}

/** The item of the place `id`, with one statement for each of `says`. */
async function says(id: number, ...statements: { property: string; other: number; rank?: string }[]): Promise<void> {
  const claims: Record<string, object[]> = {};
  for (const { property, other, rank } of statements) {
    const said = { id: `${item(id)}$${property}-${other}`, value: item(other), ...(rank ? { rank } : {}) };
    claims[property] = [...(claims[property] ?? []), said];
  }
  await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2)', [item(id), JSON.stringify({ claims })]);
}

const rows = async () => (await pool.query(
  `SELECT from_id, to_id, state, statement_property, source_id FROM experience_relations WHERE from_id = ANY($1) ORDER BY from_id, to_id`, [PLACES],
)).rows;
const queue = async (caller: Express.User) =>
  getReviewQueue({ query: reviewQueueQuerySchema.parse({ q: 'Fixture', kind: 'successors' }), caller });
const pair = (id: number, successorId: number) => ({ params: { id, successorId }, caller: admin });

beforeEach(async () => {
  await clear();
  const { rows: [user] } = await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  );
  admin = { id: user.id, role: 'admin' } as Express.User;
  curator = { id: user.id, role: 'curator' } as Express.User;
  await place(OLD, "Fixture Old St. Peter's Basilica", 'Places of worship');
  await place(NEW, "Fixture St. Peter's Basilica", 'Places of worship');
  await place(TEMPLE, 'Fixture Second Temple', 'Places of worship');
  await place(DOME, 'Fixture Dome of the Rock', 'Places of worship');
  await place(MOSQUE, 'Fixture Al-Aqsa Mosque', 'Monuments & memorials');
  await place(WAITING, 'Fixture Waiting Church', 'Places of worship', 'pending');
  await says(OLD, { property: 'P167', other: NEW }, { property: 'P167', other: WAITING });
  await says(NEW, { property: 'P1398', other: OLD }, { property: 'P1398', other: DOME, rank: 'deprecated' }, { property: 'P1398', other: NEW });
  await says(TEMPLE, { property: 'P167', other: DOME }, { property: 'P1366', other: NEW });
  await says(MOSQUE, { property: 'P1398', other: TEMPLE });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const proposed = (from: number, to: number, property: string) =>
  ({ from_id: from, to_id: to, state: 'proposed', statement_property: property, source_id: 12 });

describe('proposeStatedSuccessors', () => {
  it('proposes each pair once, whichever side states it, and shows it on no card', async () => {
    expect(await proposeStatedSuccessors()).toBe(3);
    expect(await rows()).toEqual([
      proposed(OLD, NEW, 'P167'), proposed(TEMPLE, DOME, 'P167'), proposed(TEMPLE, MOSQUE, 'P1398'),
    ]);
    expect(await proposeStatedSuccessors()).toBe(0);
  });

  it('proposes nothing for a site that only refers to the item, nor for a part no kind holds', async () => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Fixture site', ST_SetSRID(ST_MakePoint(12.4, 41.8), 4326)), ($2, 'Fixture part', ST_SetSRID(ST_MakePoint(12.4, 41.8), 4326))", [SITE, PART]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = 1`, [SITE, String(SITE), [item(SITE), `Q${SITE}002`]],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curation_state, published_at)
       VALUES ($1, $2, 10, $3, $4, 'auto', NOW())`, [PART, SITE, `${SITE}-001`, [item(PART)]],
    );
    await says(SITE, { property: 'P167', other: NEW });
    await says(PART, { property: 'P167', other: NEW });
    const { rows: held } = await pool.query(
      "SELECT experience_id AS id, identifies FROM place_identifiers WHERE scheme = 'wikidata' AND value = ANY($1) ORDER BY 1", [[item(SITE), item(PART)]],
    );
    expect(held).toEqual([{ id: SITE, identifies: false }, { id: PART, identifies: true }]);
    expect(await proposeStatedSuccessors()).toBe(3);
    expect((await rows()).map(row => row.from_id)).toEqual([OLD, TEMPLE, TEMPLE]);
  });

  it('asks a curator one card a gone place, with every successor and the statement', async () => {
    await proposeStatedSuccessors();
    const { successors, order } = await queue(admin);
    expect(order.map(row => [row.kind, row.id]).sort()).toEqual([['successors', OLD], ['successors', TEMPLE]]);
    expect(successors.find(card => card.id === TEMPLE)!.successor_proposals).toEqual([
      expect.objectContaining({ id: MOSQUE, property: 'P1398', item: item(MOSQUE) }),
      expect.objectContaining({ id: DOME, property: 'P167', item: item(TEMPLE) }),
    ]);
  });

  it('asks a curator only about a pair whose two places are both theirs', async () => {
    const asked = async () => (await queue(curator)).successors.sort((a, b) => a.id - b.id).map(card => card.successor_proposals!.map(p => p.id));
    await proposeStatedSuccessors();
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', id, $1 FROM experience_sources WHERE name = 'Monuments & memorials'`, [curator.id],
    );
    expect((await queue(curator)).order).toEqual([]);
    await pool.query("UPDATE curator_assignments SET source_id = (SELECT id FROM experience_sources WHERE name = 'Places of worship') WHERE user_id = $1", [curator.id]);
    // The Second Temple's card leaves out the mosque, which is a monument's curator's too.
    expect(await asked()).toEqual([[NEW], [DOME]]);
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', id, $1 FROM experience_sources WHERE name = 'Monuments & memorials'`, [curator.id],
    );
    expect(await asked()).toEqual([[NEW], [MOSQUE, DOME]]);
  });

  it("keeps a curator's yes and no, and asks neither again", async () => {
    await proposeStatedSuccessors();
    await sayReplacedBy(pair(OLD, NEW));
    await takeReplacedByOff(pair(TEMPLE, DOME));
    expect(await proposeStatedSuccessors()).toBe(0);
    expect((await rows()).map(row => row.state)).toEqual(['standing', 'refused', 'proposed']);
    expect((await queue(admin)).successors.map(card => card.successor_proposals!.map(p => p.id))).toEqual([[MOSQUE]]);
    const { rows: log } = await pool.query(
      `SELECT action, details->'proposed' AS proposed FROM experience_curation_log WHERE experience_id = ANY($1) ORDER BY action, experience_id`,
      [[OLD, TEMPLE]],
    );
    expect(log).toEqual([{ action: 'successor_removed', proposed: true }, { action: 'successor_stated', proposed: true }]);
  });

  it('never proposes the opposite of a pair the catalogue holds', async () => {
    await sayReplacedBy(pair(NEW, OLD));
    expect(await proposeStatedSuccessors()).toBe(2);
    expect((await rows()).filter(row => row.from_id === OLD)).toEqual([]);
  });
});
