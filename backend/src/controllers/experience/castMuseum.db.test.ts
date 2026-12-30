/**
 * A curator adds the museum a cast stands at from the cast itself (ADR-0355),
 * against PostgreSQL. What Wikidata answers is given here; the ids are the
 * fixture's own.
 */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { moveCastVisits } from '../../db/visitWriter.js';
import { placesOtherSourcesOffer } from '../../services/sync/shownElsewhere.js';
import { sparqlQuery } from '../../services/sync/wikidataUtils.js';
import { createManualExperienceBodySchema } from '../../types/index.js';
import { getCastMuseum } from './castMuseum.js';
import { createManualExperience } from './manualExperienceController.js';
import { readWorkFacts, type WorkFacts } from './workItemFacts.js';

vi.mock('../../services/sync/wikidataUtils.js', async (original) => ({ ...await original<object>(), sparqlQuery: vi.fn() }));
vi.mock('./workItemFacts.js', async (original) => ({ ...await original<object>(), readWorkFacts: vi.fn() }));

const [WORK, CAST, OTHER_CAST, VIEW, COUNTRY, TOWN, GATES, COUNTY] = [939850, 939851, 939852, 939853, 939854, 939855, 939856, 939857];
const WORK_ITEM = 'Q939850001';
const CAST_ITEM = 'Q939850002';
const MUSEUM_ITEM = 'Q939850003';
const GATES_ITEM = 'Q939850005';
const KEY = `${CAST_ITEM}$11111111-1111-1111-1111-111111111111`;
const USERS = ['cast-admin@example.test', 'cast-nobody@example.test'];
const FACTS: WorkFacts = {
  item: WORK_ITEM, name: 'The Burghers (test)', type: 'sculpture', notWork: null, makers: ['Auguste Rodin'], attributedMakers: [],
  made: null, imageUrl: null, sitelinks: 5, wikipediaUrl: null,
};
const uri = (item: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${item}` });
const GARDEN_ROW = {
  m: uri('Q939850004'), mLabel: { type: 'literal', value: 'Sculpture Garden' }, coord: { type: 'literal', value: 'Point(-118.1604 34.1462)' },
  outer: uri(MUSEUM_ITEM),
};
const MUSEUM_ROW = {
  m: uri(MUSEUM_ITEM), mLabel: { type: 'literal', value: 'Norton Simon Museum (test)' }, coord: { type: 'literal', value: 'Point(-118.1592 34.1462)' },
};
let admin: Express.User;
let nobody: Express.User;
let art = 0;
let publicArt = 0;

const clear = async () => {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1)', [[WORK_ITEM, GATES_ITEM]]);
  await pool.query(
    'DELETE FROM experiences WHERE id = ANY($1) OR id IN (SELECT experience_id FROM source_records WHERE external_id = $2)',
    [[WORK, CAST, OTHER_CAST, GATES], MUSEUM_ITEM]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [VIEW]);
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [USERS]);
};
const user = async (email: string, role: string) => (await pool.query<Express.User>(
  `INSERT INTO users (uuid, email, display_name, role) VALUES (gen_random_uuid(), $1, 'Casts', $2) RETURNING id, uuid, role`, [email, role])).rows[0];

beforeEach(async () => {
  await clear();
  admin = await user(USERS[0], 'admin');
  nobody = await user(USERS[1], 'curator');
  art = (await pool.query("SELECT id FROM experience_sources WHERE name = 'Art Museums'")).rows[0].id;
  publicArt = (await pool.query("SELECT id FROM experience_sources WHERE name = 'Public art'")).rows[0].id;
  await pool.query("INSERT INTO world_views (id, name) VALUES ($1, 'Casts (test)')", [VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_custom_boundary, geom)
     SELECT id, $1, name, parent, true, ST_Multi(ST_SetSRID(ST_MakeEnvelope(west, 32, -114, 36), 4326))
       FROM (VALUES ($2::int, 'California (test)', NULL::int, -124), ($3, 'Los Angeles (test)', $2, -119)) r(id, name, parent, west)
      ORDER BY parent NULLS FIRST`, [VIEW, COUNTRY, TOWN]);
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'The Burghers (test)', NULL),
       ($2, 'Sculpture Garden', ST_SetSRID(ST_MakePoint(-118.1604, 34.1462), 4326)), ($3, 'Calais', ST_SetSRID(ST_MakePoint(1.853, 50.952), 4326))`,
    [WORK, CAST, OTHER_CAST]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, $2, 'verified', NOW() FROM experience_sources WHERE id = $3`, [WORK, WORK_ITEM, publicArt]);
  for (const [id, key] of [[CAST, KEY], [OTHER_CAST, 'Q939850009$22222222-2222-2222-2222-222222222222']]) {
    await pool.query(
      `INSERT INTO source_records (experience_id, source_id, whole_id, external_id, part_role) VALUES ($1, $2, $3, $4, 'copy')`,
      [id, publicArt, WORK, key]);
  }
  for (const region of [COUNTRY, TOWN]) {
    await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual') ON CONFLICT DO NOTHING", [CAST, region]);
  }
  vi.mocked(sparqlQuery).mockReset().mockResolvedValue([GARDEN_ROW, MUSEUM_ROW]);
  vi.mocked(readWorkFacts).mockReset().mockResolvedValue(FACTS);
});
afterAll(async () => {
  await clear();
  await pool.end();
});

const read = (id = CAST, caller = admin) => getCastMuseum({ params: { id }, query: { worldViewId: VIEW }, caller });
const save = (caller = admin, kindId = artKind) => createManualExperience({
  body: createManualExperienceBodySchema.parse({
    name: 'Norton Simon Museum (test)', latitude: 34.1462, longitude: -118.1592, regionId: TOWN,
    kindId, reasonCode: 'other', note: 'It holds a cast', museumOfCast: { castId: CAST, item: MUSEUM_ITEM },
  }), caller,
});
let artKind = 0;
beforeEach(async () => { artKind = (await pool.query('SELECT kind_id FROM experience_sources WHERE id = $1', [art])).rows[0].kind_id; });
const listed = async () => (await pool.query<{ experience_id: number }>(
  "SELECT experience_id FROM source_records WHERE whole_id = $1 AND part_role = 'copy' AND missing_since IS NULL ORDER BY 1", [WORK])).rows.map(r => r.experience_id);

describe('the museum a cast stands at', () => {
  it('is the outermost one, and goes to the smallest region the cast stands in', async () => {
    expect(await read()).toEqual({
      museum: { item: MUSEUM_ITEM, name: 'Norton Simon Museum (test)', latitude: 34.1462, longitude: -118.1592, known: false },
      region: { id: TOWN, name: 'Los Angeles (test)' },
      kinds: expect.arrayContaining([artKind]),
    });
  });

  it('goes to the smallest region past one between that holds no ground', async () => {
    // Los Angeles has the higher id; the county between it and California has no outline.
    await pool.query('INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES ($1, $2, $3, $4)', [COUNTY, VIEW, 'County (test)', COUNTRY]);
    await pool.query('UPDATE regions SET parent_region_id = $2 WHERE id = $1', [TOWN, COUNTY]);
    expect((await read()).region?.id).toBe(TOWN);
  });

  it('is asked for as far up as a run looks, and a museum beyond that holds nothing', async () => {
    vi.mocked(sparqlQuery).mockResolvedValue([GARDEN_ROW]);
    expect((await read()).museum?.name).toBe('Sculpture Garden');
    expect(vi.mocked(sparqlQuery).mock.calls[0][0]).toContain(`wd:${CAST_ITEM} wdt:P276/(wdt:P276|wdt:P361)?/(wdt:P276|wdt:P361)? ?m .`);
  });

  it('can be filed under Art Museums first, and under no kind the next run would not find it by', async () => {
    const { kinds } = await read();
    const kindOf = async (name: string) => (await pool.query('SELECT kind_id FROM experience_sources WHERE name = $1', [name])).rows[0].kind_id;
    expect(kinds[0]).toBe(artKind);
    for (const name of ['Public art', 'Monuments & memorials', 'UNESCO World Heritage Sites']) {
      expect(kinds).not.toContain(await kindOf(name));
      await expect(save(admin, await kindOf(name))).rejects.toMatchObject({ statusCode: 400 });
    }
  });

  it('is none where Wikidata names no museum, and is said to be known once the catalogue holds it', async () => {
    vi.mocked(sparqlQuery).mockResolvedValueOnce([]);
    expect((await read()).museum).toBeNull();
    await save();
    vi.mocked(sparqlQuery).mockResolvedValueOnce([MUSEUM_ROW]);
    expect((await read(OTHER_CAST)).museum?.known).toBe(true);
  });

  it('is not asked for a cast keyed by the work\'s own coordinate, whose item names every museum at once', async () => {
    await pool.query('UPDATE source_records SET external_id = $2 WHERE experience_id = $1', [CAST, `${WORK_ITEM}$33333333-3333-3333-3333-333333333333`]);
    expect((await read()).museum).toBeNull();
    expect(sparqlQuery).not.toHaveBeenCalled();
  });

  it('is refused to a curator whose word does not reach the cast, and says when Wikidata is silent', async () => {
    await expect(read(CAST, nobody)).rejects.toMatchObject({ statusCode: 403 });
    vi.mocked(sparqlQuery).mockRejectedValueOnce(new Error('timeout'));
    await expect(read()).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('adding it', () => {
  it('makes the cast the museum\'s work, closes its pin alone, moves the visit, and keeps the next run from opening it', async () => {
    const { rows: [visit] } = await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2) RETURNING id', [admin.id, CAST]);
    await pool.query('INSERT INTO user_visit_trips (visit_id) VALUES ($1)', [visit.id]);
    const museum = await save();
    // The trip says where the work was seen.
    expect((await pool.query(
      `SELECT et.experience_id FROM user_visit_trips t JOIN user_visits v ON v.id = t.visit_id JOIN experience_treasures et ON et.id = t.at_link_id
        WHERE v.user_id = $1`, [admin.id])).rows).toEqual([{ experience_id: museum.id }]);
    expect(museum.externalId).toBe(MUSEUM_ITEM);
    expect((await pool.query(
      `SELECT t.external_id, t.name, p.evidence FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
         JOIN experience_treasure_placements p ON p.link_id = et.id WHERE et.experience_id = $1`, [museum.id])).rows)
      .toEqual([{ external_id: WORK_ITEM, name: 'The Burghers (test)', evidence: 'curator' }]);
    expect(await listed()).toEqual([OTHER_CAST]);
    // Seen at the museum, so the museum is visited too, as with a work ticked there.
    expect((await pool.query('SELECT experience_id, treasure_id IS NOT NULL AS work FROM user_visits WHERE user_id = $1 ORDER BY 1', [admin.id])).rows)
      .toEqual([{ experience_id: museum.id, work: false }, { experience_id: null, work: true }]);
    expect((await placesOtherSourcesOffer([publicArt])).has(MUSEUM_ITEM)).toBe(true);
  });

  it('is refused a second time, and leaves nothing half done', async () => {
    await save();
    await pool.query('UPDATE source_records SET missing_since = NULL WHERE experience_id = $1', [CAST]);
    await expect(save()).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('already holds this museum') });
    expect(await listed()).toEqual([CAST, OTHER_CAST]);
  });

  const seenWorks = async () => (await pool.query<{ external_id: string }>(
    'SELECT t.external_id FROM user_visits v JOIN treasures t ON t.id = v.treasure_id WHERE v.user_id = $1 ORDER BY 1', [admin.id])).rows.map(row => row.external_id);
  const alsoOfTheGates = async (endedAgo: string | null) => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'The Gates (test)', NULL)", [GATES]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, kind_id, id, $2, 'verified', NOW() FROM experience_sources WHERE id = $3`, [GATES, GATES_ITEM, publicArt]);
    await pool.query(
      `INSERT INTO source_records (experience_id, source_id, whole_id, external_id, part_role) VALUES ($1, $2, $3, $4, 'copy')`,
      [CAST, publicArt, GATES, KEY]);
    await pool.query('UPDATE source_records SET missing_since = NOW() - $2::interval WHERE whole_id = $1', [GATES, endedAgo]);
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [admin.id, CAST]);
    vi.mocked(readWorkFacts).mockImplementation(async (item) => ({ ...FACTS, item, name: item === GATES_ITEM ? 'The Gates (test)' : FACTS.name }));
  };

  it('hangs both works of a cast that stands in two, and leaves it no pin', async () => {
    await alsoOfTheGates(null);
    const museum = await save();
    expect((await pool.query(
      'SELECT t.external_id FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id WHERE et.experience_id = $1 ORDER BY 1',
      [museum.id])).rows.map(row => row.external_id)).toEqual([WORK_ITEM, GATES_ITEM]);
    expect((await pool.query(
      "SELECT 1 FROM source_records WHERE experience_id = $1 AND part_role = 'copy' AND missing_since IS NULL", [CAST])).rowCount).toBe(0);
    // Both works read seen by the cast, so both keep it.
    expect(await seenWorks()).toEqual([WORK_ITEM, GATES_ITEM]);
  });

  it('leaves no visit on a work the cast stopped being listed in long before', async () => {
    await alsoOfTheGates('1 year');
    // A museum shows that work all the same.
    const { rows: [gates] } = await pool.query(
      "INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, 'The Gates (test)', 'sculpture', 'auto') RETURNING id", [GATES_ITEM]);
    const museum = await save();
    expect(await seenWorks()).toEqual([WORK_ITEM]);
    await pool.query("INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto')", [museum.id, gates.id]);
    await pool.query('DELETE FROM user_visits WHERE user_id = $1', [admin.id]);
    await pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [admin.id, CAST]);
    expect(await moveCastVisits(WORK_ITEM, [KEY])).toBe(1);
    expect(await seenWorks()).toEqual([WORK_ITEM]);
  });

  it('is refused where a World Heritage site is the museum, by the item beside its number', async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
       SELECT $1, kind_id, id, '939850', ARRAY[$2], 'verified', NOW() FROM experience_sources WHERE id = 1`, [OTHER_CAST, MUSEUM_ITEM]);
    expect((await read()).museum?.known).toBe(true);
    await expect(save()).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('already holds this museum') });
  });

  it('waits for another curator who is adding the same museum', async () => {
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query("SELECT lock_place_identifiers('wikidata', ARRAY[$1]::text[])", [MUSEUM_ITEM]);
      const saved = save();
      const first = await Promise.race([saved.then(() => 'saved'), new Promise(done => { setTimeout(() => done('waits'), 300); })]);
      expect(first).toBe('waits');
      await other.query('COMMIT');
      expect((await saved).externalId).toBe(MUSEUM_ITEM);
    } finally {
      other.release();
    }
  });

  it('is refused where another source holds the museum', async () => {
    await pool.query('UPDATE experiences SET name = $2 WHERE id = $1', [OTHER_CAST, 'Norton Simon Museum (test)']);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, kind_id, id, $2, 'verified', NOW() FROM experience_sources WHERE name = 'Archaeology'`, [OTHER_CAST, MUSEUM_ITEM]);
    await expect(save()).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('already holds this museum') });
    expect(await listed()).toEqual([CAST, OTHER_CAST]);
  });

  it('is refused for a cast that has left the map, and to a curator of nowhere', async () => {
    await expect(save(nobody)).rejects.toMatchObject({ statusCode: 403 });
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1', [CAST]);
    await expect(save()).rejects.toMatchObject({ statusCode: 404 });
  });
});
