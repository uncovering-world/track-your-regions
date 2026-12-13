import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeCasts, type CastWrite } from '../../db/castWriter.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';

/**
 * A cast group is one object with its work, and is found by the work's item
 * (ADR-0253, which narrows ADR-0203 decision 1 and ADR-0218 decision 14;
 * #2868), against PostgreSQL.
 *
 * *The Burghers of Calais* (Q978987 in Wikidata) is a work cast more than
 * once, read by Public art and by Monuments & memorials, with casts at Calais,
 * in Victoria Tower Gardens and at Stanford. On the development catalogue of
 * 2026-12-13 it was two places with three cast places each: Public art's
 * casts made its place a serial object, which held its item as referring, so
 * the Monuments & memorials run found no place for the item and made one, and
 * its cast writer found no cast under its own source and made three more.
 *
 * The registry also follows a serial object that takes its first cast or
 * loses its last while it keeps other parts, and a part whose reason turns to
 * a cast's. Ids and items are the fixture's own, deleted before and after;
 * the run's places are found by their records.
 */

/** The work's item; the run makes the work's place, which takes no pinned id. */
const BURGHERS_ITEM = 'Q99380001';
/** A serial object a curator made of two places 8,800 km apart, as the Catacombs of Rome are made of theirs. */
const GROUP = 99381;
const NEAR = 99382;
const FAR = 99383;
const GROUP_ITEM = 'Q99381001';
const PLACES = [GROUP, NEAR, FAR];
const ITEMS = [BURGHERS_ITEM, GROUP_ITEM];
const CURATOR = '00000000-0000-4000-8000-000000099381';

/** The casts as Wikidata states them, each keyed by its coordinate statement. */
const statement = (qid: string, id: string) => `${qid}$${id}`;
const CALAIS: CastWrite = { key: statement('Q99380002', '3370b386-4753-0846-9b7d-5a911f544dd1'), name: 'Calais', lon: 1.8536, lat: 50.9513 };
const WESTMINSTER: CastWrite = { key: statement('Q99380003', 'e362e881-49b5-5887-5725-fa69c8ed4f68'), name: 'Victoria Tower Gardens', lon: -0.1253, lat: 51.4966 };
const STANFORD: CastWrite = { key: statement('Q99380004', '4f10e361-4466-79fe-9d03-5c95edbce12a'), name: 'Stanford', lon: -122.1702, lat: 37.4329 };
const BURGHERS_CASTS = [CALAIS, WESTMINSTER, STANFORD];
const GROUP_CAST: CastWrite = { key: statement('Q99381002', '0b2c3d4e-0000-4000-8000-000000000001'), name: 'Calais', lon: 1.8540, lat: 50.9520 };
const KEYS = [...BURGHERS_CASTS, GROUP_CAST].map(cast => cast.key);

let publicArt = 0;
let monuments = 0;
let curators = 0;

const params = (sourceId: number): ExperienceUpsertParams => ({
  sourceId,
  externalId: BURGHERS_ITEM,
  name: 'The Burghers of Calais (fixture)',
  nameLocal: { en: 'The Burghers of Calais (fixture)' },
  subtitle: 'bronze sculpture by Auguste Rodin',
  description: null,
  type: null,
  tags: [],
  lon: CALAIS.lon,
  lat: CALAIS.lat,
  imageUrl: null,
  metadata: {},
});

async function clear(): Promise<void> {
  // The casts first: places of their own, found by their records.
  await pool.query(
    `DELETE FROM experiences WHERE id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE external_id = ANY($1::text[]))`, [KEYS],
  );
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM ${MEMBERSHIPS} WHERE external_id = ANY($2::text[]))`,
    [PLACES, ITEMS],
  );
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A place standing at its point, with `source`'s record of it in its kind under `key`, as a run writes one. */
async function place(id: number, name: string, sourceId: number, key: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
  );
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW(), ST_SetSRID(ST_MakePoint($4, $5), 4326) FROM experience_sources s WHERE s.id = $2`,
    [id, sourceId, key, lon, lat],
  );
}

/** A curator's record making `part` a part of `whole`, as `setCuratorPartRecord` writes it. */
async function curatorPart(whole: number, part: number): Promise<void> {
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
     VALUES ($1::int, $2::int, $3, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
    [part, whole, curators],
  );
}

/** The registry's rows for an item, as `place:identifies`. */
async function held(value: string): Promise<string[]> {
  return (await pool.query<{ row: string }>(
    `SELECT experience_id || ':' || CASE WHEN identifies THEN 'identifies' ELSE 'refers' END AS row
       FROM place_identifiers WHERE scheme = 'wikidata' AND value = $1 ORDER BY experience_id`,
    [value],
  )).rows.map(r => r.row);
}

/** Whether the registry holds the item as its columns derive it. */
async function inStep(value: string): Promise<boolean> {
  const differing = await pool.query(
    `SELECT 1 FROM place_identifiers_expected('wikidata', ARRAY[$1]) x
       FULL JOIN (SELECT * FROM place_identifiers WHERE scheme = 'wikidata' AND value = $1) pi
         ON pi.experience_id = x.experience_id
      WHERE x.experience_id IS NULL OR pi.experience_id IS NULL
         OR (x.identifies, x.claims_identity, x.basis) IS DISTINCT FROM (pi.identifies, pi.claims_identity, pi.basis)`,
    [value],
  );
  return differing.rowCount === 0;
}

/** The places that hold a kind's record keyed by the item, in id order. */
async function placesOf(item: string): Promise<number[]> {
  return (await pool.query<{ experience_id: number }>(
    `SELECT DISTINCT experience_id FROM ${MEMBERSHIPS} WHERE external_id = $1 AND kind_id IS NOT NULL ORDER BY experience_id`, [item],
  )).rows.map(r => r.experience_id);
}

/** The whole's parts as `place:reason`, in id order. */
async function partsOf(whole: number): Promise<string[]> {
  return (await pool.query<{ row: string }>(
    `SELECT part_id || ':' || reason AS row FROM experience_parts WHERE whole_id = $1 ORDER BY part_id`, [whole],
  )).rows.map(r => r.row);
}

const isSerial = async (id: number) => (await pool.query<{ serial: boolean }>(
  'SELECT place_is_whole($1) AS serial', [id],
)).rows[0].serial;

beforeEach(async () => {
  const sources = await pool.query<{ id: number; name: string }>(
    "SELECT id, name FROM experience_sources WHERE name IN ('Public art', 'Monuments & memorials', 'Curators')",
  );
  const id = (name: string) => sources.rows.find(row => row.name === name)!.id;
  publicArt = id('Public art');
  monuments = id('Monuments & memorials');
  curators = id('Curators');
  await clear();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a cast group is found by its work\'s item (ADR-0253)', () => {
  it('leaves the Burghers of Calais, read by Public art and then Monuments & memorials, one whole with one set of casts', async () => {
    const first = await upsertExperienceRecord(params(publicArt), { syncLogId: null });
    const burghers = first.experienceId;
    expect(first.changeSet.changeType).toBe('created');
    const written = await writeCasts(burghers, BURGHERS_CASTS, { sourceId: publicArt, syncLogId: null });
    expect(written?.standing.every(cast => cast.created)).toBe(true);
    const castPlaces = written!.standing.map(cast => cast.placeId);
    // The casts make the work a serial object, and it still claims the work's item.
    expect(await isSerial(burghers)).toBe(true);
    expect(await held(BURGHERS_ITEM)).toEqual([`${burghers}:identifies`]);

    // Monuments & memorials reads the same item: its record joins the work's place.
    const second = await upsertExperienceRecord(params(monuments), { syncLogId: null });
    expect(second.experienceId).toBe(burghers);
    expect(await placesOf(BURGHERS_ITEM)).toEqual([burghers]);

    // Its casts are the casts Public art read, found by their statements.
    const again = await writeCasts(burghers, BURGHERS_CASTS, { sourceId: monuments, syncLogId: null });
    expect(again?.standing.some(cast => cast.created)).toBe(false);
    expect(again!.standing.map(cast => cast.placeId)).toEqual(castPlaces);
    expect(await partsOf(burghers)).toEqual([...castPlaces].sort((a, b) => a - b).map(cast => `${cast}:copy`));
    // Each cast holds both kinds' records of it in the work.
    const records = await pool.query<{ place: number; sources: number[] }>(
      `SELECT experience_id AS place, array_agg(source_id ORDER BY source_id) AS sources FROM ${MEMBERSHIPS}
        WHERE whole_id = $1 AND part_role = 'copy' GROUP BY experience_id ORDER BY experience_id`,
      [burghers],
    );
    expect(records.rows).toHaveLength(3);
    expect(records.rows.every(row => row.sources.join() === [publicArt, monuments].sort((a, b) => a - b).join())).toBe(true);
    expect(await inStep(BURGHERS_ITEM)).toBe(true);
  });
});

describe('the registry follows a serial object taking its first cast or losing its last (ADR-0253)', () => {
  beforeEach(async () => {
    // A series of two places a curator confirmed, 8,800 km apart: none from the answer on, a
    // serial object, which refers.
    const curator = (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
    )).rows[0].id;
    await place(GROUP, 'A group (fixture)', publicArt, GROUP_ITEM, 1.8536, 50.9513);
    await place(NEAR, 'Near (fixture)', monuments, 'Q99382001', 1.8536, 50.9513);
    await place(FAR, 'Far (fixture)', monuments, 'Q99383001', -122.1702, 37.4329);
    await pool.query(
      "UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [GROUP, curator],
    );
    await curatorPart(GROUP, NEAR);
    await curatorPart(GROUP, FAR);
    expect(await isSerial(GROUP)).toBe(true);
    expect(await held(GROUP_ITEM)).toEqual([`${GROUP}:refers`]);
  });

  it('claims the item once the group takes its first cast, and refers again once it loses its last', async () => {
    await writeCasts(GROUP, [GROUP_CAST], { sourceId: publicArt, syncLogId: null });
    expect(await held(GROUP_ITEM)).toEqual([`${GROUP}:identifies`]);
    expect(await inStep(GROUP_ITEM)).toBe(true);

    // The source no longer reads the cast: its listing ends, and with it the part.
    await writeCasts(GROUP, [], { sourceId: publicArt, syncLogId: null });
    expect(await isSerial(GROUP)).toBe(true);
    expect(await held(GROUP_ITEM)).toEqual([`${GROUP}:refers`]);
    expect(await inStep(GROUP_ITEM)).toBe(true);
  });

  it('claims the item once a part the curator named becomes a cast, and refers again once it is the curator\'s alone', async () => {
    // Public art reads the near place as a cast of the group: the part's reason turns to copy.
    const cast = await pool.query<{ id: number }>(
      `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, part_role, reported_location)
       VALUES ($1, $2, $3, $4, 'copy', ST_SetSRID(ST_MakePoint($5, $6), 4326)) RETURNING id`,
      [NEAR, GROUP, publicArt, GROUP_CAST.key, GROUP_CAST.lon, GROUP_CAST.lat],
    );
    expect(await partsOf(GROUP)).toEqual([`${NEAR}:copy`, `${FAR}:curator`]);
    expect(await held(GROUP_ITEM)).toEqual([`${GROUP}:identifies`]);

    await pool.query(`UPDATE ${MEMBERSHIPS} SET missing_since = NOW() WHERE id = $1`, [cast.rows[0].id]);
    expect(await partsOf(GROUP)).toEqual([`${NEAR}:curator`, `${FAR}:curator`]);
    expect(await held(GROUP_ITEM)).toEqual([`${GROUP}:refers`]);
    expect(await inStep(GROUP_ITEM)).toBe(true);
  });
});
