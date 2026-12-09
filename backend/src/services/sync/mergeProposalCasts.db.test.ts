import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { writeCasts } from '../../db/castWriter.js';
import { drainPairing } from './mergeProposalFinder.js';

/**
 * A cast compared by its work's names (#2940, ADR-0232 decision 4), against
 * PostgreSQL. A cast is named after where it stands, so its own name would
 * pair it with any place of that city's name: the Millennium Bridge (London)
 * 283 m from *Maman*'s London cast, on one word, "london". Compared by the
 * work's names, the two share none, and a place carrying the work's name
 * beside the cast is still asked. A city's name that a building's name and a
 * historic centre's title share still asks its part-of question: St. Peter's
 * Church (Riga) in the Historic Centre of Riga. A write to the work's names
 * marks its casts, which are compared by them.
 *
 * The fixture stands at sea (3 S, 160 W), the casts written by their writer;
 * fixture ids and the casts' places are deleted before and after.
 */

const SEA = { lat: -3.0, lon: -160.0 };
const P = { maman: 929400, bridge: 929401, mamanTwin: 929402, rigaCentre: 929403, stPeters: 929404 } as const;
const ALL: number[] = Object.values(P);

/** Metres east of the fixture's centre as degrees of longitude, near the equator. */
const east = (metres: number) => SEA.lon + metres / 111_195;

async function clear(): Promise<void> {
  const casts = `SELECT experience_id FROM ${MEMBERSHIPS} WHERE whole_id = ANY($1)`;
  await pool.query(`DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)
                       OR place_a IN (${casts}) OR place_b IN (${casts})`, [ALL]);
  await pool.query(`DELETE FROM experiences WHERE id = ANY($1) OR id IN (${casts})`, [ALL]);
}

/** A place admitted and published in the kind its source fills, at its own point. */
async function place(id: number, name: string, source: string, metresEast: number, areaHa?: number): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [id, name, east(metresEast), SEA.lat],
  );
  const key = source === 'UNESCO World Heritage Sites' ? String(id) : `Q${id}`;
  const record = await pool.query<{ id: number }>(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, admission)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), 'admitted' FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [id, key, source],
  );
  if (areaHa !== undefined) {
    await pool.query('INSERT INTO record_heritage_inscriptions (record_id, area_ha) VALUES ($1, $2)', [record.rows[0].id, areaHa]);
  }
}

let londonCast = 0;

/** The open pairs holding `id`, each as the other place and what found it. */
const pairsOf = async (id: number) => (await pool.query<{ other: number; found_by: string; exact: boolean; matched_words: string[] | null }>(
  `SELECT CASE WHEN place_a = $1 THEN place_b ELSE place_a END AS other, found_by, exact, matched_words
     FROM experience_merge_proposals WHERE (place_a = $1 OR place_b = $1) AND answer IS NULL ORDER BY other`,
  [id],
)).rows;

beforeAll(async () => {
  await clear();
  const publicArt = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Public art'")).rows[0].id;
  await place(P.maman, 'Maman', 'Public art', 50_000);
  // Maman's casts, each named after where it stands; London's at the fixture's centre.
  const written = await writeCasts(P.maman, [
    { key: 'Q929400$1b2c3d4e-0000-4000-8000-000000929410', name: 'London', lon: east(0), lat: SEA.lat },
    { key: 'Q929400$1b2c3d4e-0000-4000-8000-000000929411', name: 'Bilbao', lon: east(20_000), lat: SEA.lat },
  ], { sourceId: publicArt, syncLogId: null });
  londonCast = written!.standing.find(cast => cast.name === 'London')!.placeId;
  await place(P.bridge, 'Millennium Bridge (London)', 'Bridges & engineering marvels', 283);
  // A place carrying the work's name beside its cast: one place, or two, for a curator to say.
  await place(P.mamanTwin, 'Maman', 'Places of worship', 20_020);
  // 435.86 ha: a reach of 1 178 m.
  await place(P.rigaCentre, 'Historic Centre of Riga', 'UNESCO World Heritage Sites', 30_000, 435.86);
  await place(P.stPeters, "St. Peter's Church (Riga)", 'Places of worship', 30_400);
  await drainPairing();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a cast compared by its work\'s names (#2940)', () => {
  it('pairs no place with a cast on the name of the city the cast stands in', async () => {
    expect(await pairsOf(londonCast)).toEqual([]);
    expect(await pairsOf(P.bridge)).toEqual([]);
  });

  it("pairs a cast with a near place carrying its work's name, as one name within fifty metres", async () => {
    const bilbao = (await pool.query<{ id: number }>(
      `SELECT experience_id AS id FROM ${MEMBERSHIPS} WHERE whole_id = $1 AND reported_name = 'Bilbao'`, [P.maman],
    )).rows[0].id;
    expect(await pairsOf(bilbao)).toEqual([{ other: P.mamanTwin, found_by: 'similar', exact: true, matched_words: null }]);
  });

  it("still asks a building inside a historic centre on the city's name the two share", async () => {
    expect(await pairsOf(P.rigaCentre)).toEqual([{ other: P.stPeters, found_by: 'words', exact: false, matched_words: ['riga'] }]);
  });

  it("marks a work's casts for pairing again when the work's names change", async () => {
    const marked = async () => (await pool.query<{ id: number }>(
      'SELECT experience_id AS id FROM experience_pairing_due WHERE experience_id = $1', [londonCast],
    )).rows;
    await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = $1', [londonCast]);
    await pool.query("UPDATE experiences SET name = 'Maman (Louise Bourgeois)' WHERE id = $1", [P.maman]);
    expect(await marked()).toEqual([{ id: londonCast }]);
    await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = $1', [londonCast]);
    await pool.query(`UPDATE ${MEMBERSHIPS} SET reported_name = 'Maman (1999)' WHERE experience_id = $1 AND kind_id IS NOT NULL`, [P.maman]);
    expect(await marked()).toEqual([{ id: londonCast }]);
  });
});
