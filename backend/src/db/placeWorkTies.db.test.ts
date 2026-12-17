import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { getVisitedIds, markVisited, unmarkVisited } from '../controllers/experience/experienceVisitController.js';
import { unmarkPlacesVisited } from '../controllers/experience/placesVisitController.js';
import {
  getViewedTreasureIds, markTreasureViewed, unmarkTreasureViewed,
} from '../controllers/experience/experienceTreasureController.js';

/**
 * A place and a work that are one object are one tick (ADR-0225 decision 28,
 * #3092), against PostgreSQL: the place a Wikidata item identifies and the
 * work known by the same item (`placeWorkTiesSql`, `db/visits.ts`).
 *
 * The fixture: a museum (9461), as the Met, holding a work that is also a
 * place (9462), as the Temple of Dendur; a work cast twice whose cast group
 * (9463) claims its item, as The Burghers of Calais, with casts at Calais
 * (9464) and London (9465) and the work held by a second museum (9466), as the
 * Musée Rodin; a place under an item of its own (9467) beside a work of the
 * museum under another; and two places claiming one item (9468, 9469), which
 * then identifies neither. Deleted before and after; the dependants cascade.
 */

const MUSEUM = 9461;
const TEMPLE = 9462;
const GROUP = 9463;
const CAST_CALAIS = 9464;
const CAST_LONDON = 9465;
const RODIN = 9466;
const UNTIED = 9467;
const TWINS = [9468, 9469];
const PLACES = [MUSEUM, TEMPLE, GROUP, CAST_CALAIS, CAST_LONDON, RODIN, UNTIED, ...TWINS];

const ITEM = {
  temple: 'Q930946201', burghers: 'Q930946202', untiedPlace: 'Q930946203', untiedWork: 'Q930946204',
  shared: 'Q930946205',
};
const TRAVELLER = '00000000-0000-4000-8000-000000009461';

let userId = 0;
const works: Record<keyof typeof ITEM, number> = { temple: 0, burghers: 0, untiedPlace: 0, untiedWork: 0, shared: 0 };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(ITEM)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
}

/** A place at a point, or standing nowhere of its own (`lon` null), with a record in `source` under `externalId`. */
async function place(id: number, name: string, source: string, externalId: string, lon: number | null = 13.4): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, 52.5), 4326))`,
    [id, name, lon],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, externalId, source],
  );
}

/** A work under the item `key`, held by the museum `venue`. */
async function work(key: keyof typeof ITEM, venue: number): Promise<void> {
  works[key] = (await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state)
     VALUES ($1, $2, 'sculpture', 'verified') RETURNING id`, [ITEM[key], `A work ${key} (ties fixture)`],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified')`,
    [venue, works[key]],
  );
}

const traveller = () => ({ id: userId, role: 'user' }) as Express.User;
const visit = (placeId: number) =>
  pool.query('INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)', [userId, placeId]);
const see = (key: keyof typeof ITEM, venue: number) =>
  markTreasureViewed({ params: { treasureId: works[key] }, body: { experienceId: venue }, caller: traveller() });

/** The visit rows the traveller holds, places and works apart. */
async function held(): Promise<{ places: number[]; works: number[] }> {
  const rows = (await pool.query<{ experience_id: number | null; treasure_id: number | null }>(
    'SELECT experience_id, treasure_id FROM user_visits WHERE user_id = $1 ORDER BY experience_id, treasure_id', [userId],
  )).rows;
  return {
    places: rows.flatMap(row => (row.experience_id === null ? [] : [row.experience_id])),
    works: rows.flatMap(row => (row.treasure_id === null ? [] : [row.treasure_id])),
  };
}

/** Map mode's and Discover's read, kept to the fixture's places. */
async function visited() {
  const answer = await getVisitedIds({ query: {}, caller: traveller() });
  const mine = (ids: number[]) => ids.filter(id => PLACES.includes(id)).sort((a, b) => a - b);
  return {
    visited: mine(answer.visitedIds),
    pinTicked: mine(answer.pinTickedIds),
    wholeTicked: mine(answer.wholeTickedIds),
    counted: mine(answer.wholeProgress.map(row => row.experienceId)),
  };
}

/** The works the traveller reads as seen, everywhere or in the list of `venue`. */
async function seen(venue?: number): Promise<number[]> {
  const answer = await getViewedTreasureIds({ query: venue ? { experienceId: venue } : {}, caller: traveller() });
  return answer.viewedTreasureIds.filter(id => Object.values(works).includes(id)).sort((a, b) => a - b);
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
  )).rows[0].id;

  await place(MUSEUM, 'A museum (ties fixture)', 'Art Museums', 'Q930946290');
  await place(RODIN, 'A second museum (ties fixture)', 'Art Museums', 'Q930946291', 2.3);
  await place(TEMPLE, 'A temple in the museum (ties fixture)', 'Public art', ITEM.temple);
  await work('temple', MUSEUM);

  // A work cast twice, its cast group under the work's item (ADR-0253), the work itself held by the second museum.
  await place(GROUP, 'A sculpture cast twice (ties fixture)', 'Public art', ITEM.burghers, null);
  await place(CAST_CALAIS, 'Calais (ties fixture)', 'Monuments & memorials', 'Q930946292', 1.85);
  await place(CAST_LONDON, 'London (ties fixture)', 'Monuments & memorials', 'Q930946293', -0.12);
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) SELECT $1, part, 'copy' FROM unnest($2::int[]) AS part`,
    [GROUP, [CAST_CALAIS, CAST_LONDON]],
  );
  await work('burghers', RODIN);

  await place(UNTIED, 'A fountain under its own item (ties fixture)', 'Public art', ITEM.untiedPlace);
  await work('untiedWork', MUSEUM);

  // Two kinds' places claim one item, so it identifies neither (ADR-0143 decision 2).
  await place(TWINS[0], 'A statue (ties fixture)', 'Public art', ITEM.shared);
  await place(TWINS[1], 'The statue again (ties fixture)', 'Monuments & memorials', ITEM.shared);
  await work('shared', MUSEUM);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a place and a work that are one object are one tick (#3092)', () => {
  it('reads the place visited, its pin ticked, once the work is seen at the museum, and writes no visit on it', async () => {
    // The Temple of Dendur seen in the Met's list of works.
    await see('temple', MUSEUM);

    expect(await held()).toEqual({ places: [MUSEUM], works: [works.temple] });
    expect(await visited()).toMatchObject({ visited: [MUSEUM, TEMPLE], pinTicked: [MUSEUM, TEMPLE] });
  });

  it('reads the work seen, in the museum\'s list too, once the place is ticked, and writes no visit on the work', async () => {
    await markVisited({ params: { experienceId: TEMPLE }, body: {}, caller: traveller() });

    expect(await held()).toEqual({ places: [TEMPLE], works: [] });
    expect(await seen()).toEqual([works.temple]);
    expect(await seen(MUSEUM)).toEqual([works.temple]);
  });

  it('takes the one tick back from the place, the work unseen and the museum still visited', async () => {
    await see('temple', MUSEUM);

    const answer = await unmarkVisited({ params: { experienceId: TEMPLE }, caller: traveller() });

    expect(answer.removed.map(visit => visit.visitOf)).toEqual([{ of: 'work', id: works.temple }]);
    expect(await held()).toEqual({ places: [MUSEUM], works: [] });
    expect((await visited()).visited).toEqual([MUSEUM]);
    expect(await seen()).toEqual([]);
  });

  it('takes the one tick back from the work, the place unticked', async () => {
    await markVisited({ params: { experienceId: TEMPLE }, body: {}, caller: traveller() });

    const answer = await unmarkTreasureViewed({ params: { treasureId: works.temple }, caller: traveller() });

    expect(answer.removed.map(visit => visit.visitOf)).toEqual([{ of: 'place', id: TEMPLE }]);
    expect(await held()).toEqual({ places: [], works: [] });
    expect((await visited()).visited).toEqual([]);
  });

  it('counts the work seen at a museum as one of its cast group\'s casts, never as the group\'s own tick', async () => {
    // The Burghers of Calais seen at the Musée Rodin: the group is visited, as
    // after a tick at Calais, with no tick of its own to take back, no count
    // (ADR-0232 decision 4), and neither cast ticked.
    await see('burghers', RODIN);

    expect(await visited()).toEqual({ visited: [GROUP, RODIN], pinTicked: [RODIN], wholeTicked: [], counted: [] });
    await visit(CAST_CALAIS);
    expect(await visited()).toEqual({
      visited: [GROUP, CAST_CALAIS, RODIN], pinTicked: [CAST_CALAIS, RODIN], wholeTicked: [], counted: [],
    });
  });

  it('leaves the museum\'s cast unseen when a cast standing outdoors is ticked, each cast an object of its own', async () => {
    // The cast in Calais is not the one the Musée Rodin holds.
    await visit(CAST_CALAIS);
    expect(await seen(RODIN)).toEqual([]);
    expect(await seen()).toEqual([]);
  });

  it("takes back a cast group's own tick and leaves the work seen at the museum", async () => {
    await visit(GROUP);
    await see('burghers', RODIN);

    const answer = await unmarkVisited({ params: { experienceId: GROUP }, caller: traveller() });

    expect(answer.removed.map(visit => visit.visitOf)).toEqual([{ of: 'place', id: GROUP }]);
    expect(await held()).toEqual({ places: [RODIN], works: [works.burghers] });
  });

  it('takes the one tick back with Unmark all on the place, its work unseen and counted as one place', async () => {
    await see('temple', MUSEUM);
    const tiedOnly = await unmarkPlacesVisited({ params: { experienceId: TEMPLE }, query: {}, caller: traveller() });
    expect(tiedOnly.removed.map(visit => visit.visitOf)).toEqual([{ of: 'work', id: works.temple }]);
    expect(tiedOnly.placesUnmarked).toBe(1);
    expect(await held()).toEqual({ places: [MUSEUM], works: [] });
    expect((await visited()).visited).toEqual([MUSEUM]);

    // Ticked on both sides, the place still lost one tick.
    await see('temple', MUSEUM);
    await markVisited({ params: { experienceId: TEMPLE }, body: {}, caller: traveller() });
    expect((await unmarkPlacesVisited({ params: { experienceId: TEMPLE }, query: {}, caller: traveller() })).placesUnmarked)
      .toBe(1);
    expect(await held()).toEqual({ places: [MUSEUM], works: [] });
  });

  it('keeps the visit on a place a curator refused since when the work is unseen, which no Undo could put back', async () => {
    await markVisited({ params: { experienceId: TEMPLE }, body: {}, caller: traveller() });
    await see('temple', MUSEUM);
    await pool.query(`UPDATE ${MEMBERSHIPS} SET admission = 'refused' WHERE experience_id = $1`, [TEMPLE]);
    // The place keeps its item: the tie stands, only the place is no longer shown.
    const identifying = await pool.query(
      `SELECT identifies FROM place_identifiers WHERE experience_id = $1 AND scheme = 'wikidata' AND value = $2`,
      [TEMPLE, ITEM.temple],
    );
    expect(identifying.rows).toEqual([{ identifies: true }]);

    const answer = await unmarkTreasureViewed({ params: { treasureId: works.temple }, caller: traveller() });

    expect(answer.removed.map(visit => visit.visitOf)).toEqual([{ of: 'work', id: works.temple }]);
    expect(await held()).toEqual({ places: [MUSEUM, TEMPLE], works: [] });
    // The work reads unseen: a tick its untick cannot take back sees nothing.
    expect(await seen(MUSEUM)).toEqual([]);
  });

  it('keeps a place and a work under different items apart', async () => {
    await markVisited({ params: { experienceId: UNTIED }, body: {}, caller: traveller() });
    expect(await seen()).toEqual([]);
    await unmarkVisited({ params: { experienceId: UNTIED }, caller: traveller() });

    await see('untiedWork', MUSEUM);
    expect((await visited()).visited).toEqual([MUSEUM]);
    await markVisited({ params: { experienceId: UNTIED }, body: {}, caller: traveller() });
    await unmarkVisited({ params: { experienceId: UNTIED }, caller: traveller() });
    expect(await held()).toEqual({ places: [MUSEUM], works: [works.untiedWork] });
  });

  it('ties nothing by an item two places claim, which identifies neither', async () => {
    const identifying = await pool.query(
      `SELECT experience_id, identifies FROM place_identifiers WHERE scheme = 'wikidata' AND value = $1 ORDER BY 1`,
      [ITEM.shared],
    );
    expect(identifying.rows).toEqual([
      { experience_id: TWINS[0], identifies: false }, { experience_id: TWINS[1], identifies: false },
    ]);

    await markVisited({ params: { experienceId: TWINS[0] }, body: {}, caller: traveller() });
    expect(await seen()).toEqual([]);

    await see('shared', MUSEUM);
    expect((await visited()).visited).toEqual([MUSEUM, TWINS[0]]);
    await unmarkTreasureViewed({ params: { treasureId: works.shared }, caller: traveller() });
    expect(await held()).toEqual({ places: [MUSEUM, TWINS[0]], works: [] });
  });
});
