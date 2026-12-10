import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';
import { shownNameSql } from './placeWholes.js';
import type { MergeGroup } from '../api/responses/mergeGroup.js';
import { queryMergeProposals } from '../controllers/experience/reviewQueueMergeProposals.js';
import { searchExperiences } from '../controllers/experience/experienceQueryController.js';
import { findPartCandidates, listPlaceParts } from '../controllers/experience/partRecordRead.js';
import { experienceSearchQuerySchema } from '../types/index.js';
import { partCandidatesQuerySchema } from '../types/partSchemas.js';

/**
 * A work's cast is shown on a row of its own by the work's name with where it
 * stands (`shownNameSql`, #2939), against PostgreSQL. Its stored name stays
 * where it stands, as the work's card lists it.
 *
 * Louise Bourgeois's *Maman* with its casts in London and Bilbao, and one the
 * source gave no place, called by the work; the Millennium Bridge 283 m from
 * the London cast and Tate Modern beside it, each asked as one place with it.
 * Rodin's *The Thinker* with its casts at the Musée Rodin and at Columbia
 * University, the first holding a Public art record of its own, as a merge of
 * the cast's own item leaves it. Each cast is written as `writeCasts` writes
 * one: a place at its point and Public art's record of it in the work, of the
 * role `copy`, which makes it a part. Ids are the fixture's own, deleted
 * before and after.
 */

const MAMAN = 939500;
const BRIDGE = 939501;
const LONDON = 939502;
const BILBAO = 939503;
const TATE = 939504;
/** A cast of *Maman* whose source names no place, called by its work. */
const NAMELESS = 939505;
const THINKER = 939510;
const RODIN_CAST = 939511;
const COLUMBIA = 939512;
/** A work whose short name sits inside a word of where its cast stands. */
const EVE = 939513;
const CLEVELAND = 939514;
/** A work whose name ends in punctuation, with a cast its source gave no place. */
const SPIDER = 939515;
const SPIDER_CAST = 939516;
const PLACES = [MAMAN, BRIDGE, LONDON, BILBAO, TATE, NAMELESS, THINKER, RODIN_CAST, COLUMBIA, EVE, CLEVELAND, SPIDER, SPIDER_CAST];
const ADMIN = '00000000-0000-4000-8000-000000939500';
let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** A place at its point, with its record in `source`'s kind under the fixture's own item, or none. */
async function place(id: number, name: string, source: string | null, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, lon, lat],
  );
  if (source === null) return;
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`,
    [id, `Q${id}001`, source],
  );
}

/** The cast `id` of `work`, standing at its point: Public art's record of it in the work, keyed by a statement. */
async function cast(id: number, work: number, name: string, lon: number, lat: number): Promise<void> {
  await place(id, name, null, lon, lat);
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, source_id, whole_id, external_id, part_role, reported_name, reported_location)
     SELECT $1, s.id, $2, $3, 'copy', $4, ST_SetSRID(ST_MakePoint($5, $6), 4326) FROM experience_sources s WHERE s.name = 'Public art'`,
    [id, work, `Q${work}001$1b2c3d4e-0000-4000-8000-000000${id}`, name, lon, lat],
  );
}

async function proposal(a: number, b: number, distanceM: number): Promise<void> {
  await pool.query(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, exact, reach_m)
     VALUES ($1, $2, $3, 0.1, false, 300)`,
    [a, b, distanceM],
  );
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  await place(MAMAN, 'Maman', 'Public art', -0.099333, 51.507694);
  await place(BRIDGE, 'Millennium Bridge', 'Bridges & engineering marvels', -0.098500, 51.510000);
  await cast(LONDON, MAMAN, 'London', -0.099333, 51.507694);
  await cast(BILBAO, MAMAN, 'Bilbao', -2.932958, 43.269189);
  await place(TATE, 'Tate Modern', 'Art Museums', -0.099400, 51.507600);
  await cast(NAMELESS, MAMAN, 'Maman', 139.7296602, 35.6610104);
  await place(THINKER, 'The Thinker', 'Public art', 2.315800, 48.855300);
  await cast(RODIN_CAST, THINKER, 'Musée Rodin', 2.315800, 48.855300);
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Public art'`,
    [RODIN_CAST, `Q${RODIN_CAST}001`],
  );
  await cast(COLUMBIA, THINKER, 'Columbia University', -73.961200, 40.808000);
  await place(EVE, 'Eve', 'Public art', -81.611900, 41.508900);
  await cast(CLEVELAND, EVE, 'Cleveland Museum of Art', -81.611900, 41.508900);
  await place(SPIDER, 'Spider (1997)', 'Public art', 2.3, 48.9);
  await cast(SPIDER_CAST, SPIDER, 'Spider (1997)', 2.3, 48.9);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);

describe("a work's cast, on a row of its own (#2939)", () => {
  it('reads "Maman (London)" beside the Millennium Bridge, with no "Part of Maman" beside it', async () => {
    await proposal(BRIDGE, LONDON, 283);
    await proposal(BRIDGE, NAMELESS, 9000);
    const { rows } = await queryMergeProposals([BRIDGE]);
    const { places } = rows[0].merge_group as MergeGroup;
    expect(places.map(place => [place.id, place.name, place.partOf?.name ?? null])).toEqual([
      [BRIDGE, 'Millennium Bridge', null],
      [LONDON, 'Maman (London)', null],
      // A cast called by its work reads as it stands, and the card says whose part it is.
      [NAMELESS, 'Maman', 'Maman'],
    ]);
    // The stored name is where it stands.
    expect((await pool.query('SELECT name FROM experiences WHERE id = $1', [LONDON])).rows).toEqual([{ name: 'London' }]);
  });

  it('heads its own card as "Maman (London)" when the cast is the place the card is about', async () => {
    await proposal(LONDON, TATE, 12);
    const { rows } = await queryMergeProposals([LONDON]);
    expect(rows[0].name).toBe('Maman (London)');
    const { places } = rows[0].merge_group as MergeGroup;
    expect(places.map(place => [place.name, place.partOf])).toEqual([['Maman (London)', null], ['Tate Modern', null]]);
  });

  it("reads The Thinker's cast in a search result by the work's name with where it stands", async () => {
    const found = await searchExperiences({ query: experienceSearchQuerySchema.parse({ q: 'Musée Rodin', limit: 100 }) });
    expect(found.results.find(result => result.id === RODIN_CAST)?.name).toBe('The Thinker (Musée Rodin)');
    const work = await searchExperiences({ query: experienceSearchQuerySchema.parse({ q: 'The Thinker', limit: 100 }) });
    expect(work.results.find(result => result.id === THINKER)?.name).toBe('The Thinker');
  });

  it("keeps a cast's bare name among its own work's parts, and names its work beside another place", async () => {
    const parts = await listPlaceParts({ params: { id: THINKER }, caller: admin() });
    expect(parts.parts.map(part => part.place.name)).toEqual(['Columbia University', 'Musée Rodin']);
    const query = partCandidatesQuerySchema.parse({ role: 'part', q: 'Columbia University' });
    const fromWork = await findPartCandidates({ params: { id: THINKER }, query, caller: admin() });
    expect(fromWork.candidates.find(c => c.place.id === COLUMBIA)?.place.name).toBe('Columbia University');
    const fromBridge = await findPartCandidates({ params: { id: BRIDGE }, query, caller: admin() });
    expect(fromBridge.candidates.find(c => c.place.id === COLUMBIA)?.place.name).toBe('The Thinker (Columbia University)');
  });

  it("names the work only where the cast's name does not hold it as whole words", async () => {
    const shown = async (id: number) => (await pool.query<{ name: string }>(
      `SELECT ${shownNameSql('e')} AS name FROM experiences e WHERE e.id = $1`, [id],
    )).rows[0].name;
    expect(await shown(NAMELESS)).toBe('Maman');
    expect(await shown(CLEVELAND)).toBe('Eve (Cleveland Museum of Art)');
    expect(await shown(SPIDER_CAST)).toBe('Spider (1997)');
  });
});
