import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { lockIdentifiedPlace } from '../../db/experienceWriter.js';
import { candidatePairsSql, drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { mergePlaces, OWN_PART_REFUSAL, SERIAL_SURVIVOR_REFUSAL, SHARED_PART_REFUSAL, TOO_DEEP_REFUSAL, WHOLE_REFUSAL } from './placeMerge.js';
import { editExperience } from './curationEditController.js';
import { editExperienceBodySchema } from '../../types/index.js';

/**
 * A record with parts is found by its item unless it is a serial object, a
 * record with parts and shape none (ADR-0218 decision 13, which narrows
 * ADR-0203 decisions 1 and 3; #2934), against PostgreSQL.
 *
 * Modelled on the development catalogue of 2026-12-12, where 33 places with
 * parts are areas:
 * - the Historic Centre of Vienna, a World Heritage site that Wikidata gives
 *   St. Stephen's Cathedral as a part: an area, found by its item;
 * - the Canal du Midi, a line a curator stated, with the Fonserannes locks as
 *   its part and the locks' lower chamber as theirs: found by its item, one
 *   place with another kind's record of the canal, never with its own lock;
 * - the Catacombs of Rome, a group a curator confirmed, shape none, met at the
 *   catacombs of Callixtus and Priscilla 7.5 km apart: not found by its item.
 * Ids and items are the fixture's own, deleted before and after.
 */

const VIENNA = 99340;
const STEPHANSDOM = 99341;
const RING = 99342;
const VIENNA_TWIN = 99343;
const BELVEDERE = 99344;
const CANAL = 99350;
const LOCKS = 99351;
const LOCK_CHAMBER = 99352;
const CANAL_TWIN = 99353;
const CATACOMBS = 99360;
const CALLIXTUS = 99361;
const PRISCILLA = 99362;
const CATACOMBS_TWIN = 99363;
/** Seven places a run nested under the Fonserannes lower chamber, one under the other. */
const DEEP = [99370, 99371, 99372, 99373, 99374, 99375, 99376];
const PLACES = [VIENNA, STEPHANSDOM, RING, VIENNA_TWIN, BELVEDERE, CANAL, LOCKS, LOCK_CHAMBER, CANAL_TWIN, CATACOMBS, CALLIXTUS, PRISCILLA, CATACOMBS_TWIN, ...DEEP];
const ADMIN = '00000000-0000-4000-8000-000000099340';

// The seeded sources, by name: the fixture never leans on the ids they were seeded under.
const WORLD_HERITAGE = 'UNESCO World Heritage Sites';
const PLACES_OF_WORSHIP = 'Places of worship';
const ARCHAEOLOGY = 'Archaeology';
const MONUMENTS = 'Monuments & memorials';
const TOWERS = 'Towers';
const BRIDGES = 'Bridges & engineering marvels';
/** The Curators source, whose records are a curator's word on a part. */
const CURATORS = "(SELECT id FROM experience_sources WHERE name = 'Curators')";

const item = (id: number) => `Q${id}001`;
let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1::int[]) OR place_b = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[]) OR folded_id = ANY($1::int[])', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/**
 * A place at a coordinate of its own, offered in the kind its source fills under its own item (a
 * World Heritage site under its number, carrying the item), the record reporting the coordinate.
 */
async function place(id: number, name: string, source: string, lon: number, lat: number, key = item(id)): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
  );
  const heritage = source === WORLD_HERITAGE;
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at,
                                 reported_location)
     SELECT $1, s.kind_id, s.id, $3, $4, 'auto', NOW(), ST_SetSRID(ST_MakePoint($5, $6), 4326)
       FROM experience_sources s WHERE s.name = $2`,
    [id, source, heritage ? String(id) : key, heritage ? [key] : null, lon, lat],
  );
}

/** A curator's record making `part` a part of `whole`, as `setCuratorPartRecord` writes it. */
async function curatorPart(whole: number, part: number): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
     VALUES ($1::int, $2::int, ${CURATORS}, 'curator-' || $2::int || '-' || $1::int, 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
    [part, whole],
  );
}

/** A curator pins the place's shape (ADR-0218 decision 3). */
async function pinShape(id: number, shape: 'point' | 'area' | 'line' | 'none'): Promise<void> {
  await pool.query(
    'UPDATE experiences SET shape = $2, shape_pinned_by = $3, shape_pinned_at = NOW() WHERE id = $1', [id, shape, adminId],
  );
}

const shapeOf = async (id: number) => (await pool.query<{ shape: string }>(
  'SELECT shape FROM experiences WHERE id = $1', [id],
)).rows[0].shape;

const isSerial = async (id: number) => (await pool.query<{ serial: boolean }>(
  'SELECT place_is_whole($1) AS serial', [id],
)).rows[0].serial;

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

/** The place a run of `source` reading `value` would add its record to, or null where it would make one. */
async function lookup(source: string, value: string): Promise<number | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: number }>('SELECT id FROM experience_sources WHERE name = $1', [source]);
    return (await lockIdentifiedPlace(client, rows[0].id, [value]))?.id ?? null;
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

const foldedInto = async (id: number) => (await pool.query<{ merged_into_id: number | null }>(
  'SELECT merged_into_id FROM experiences WHERE id = $1', [id],
)).rows[0].merged_into_id;

/** The pairs the near-places pass finds holding one of `among`, as `a-b`. */
async function pairs(among: number[]): Promise<string[]> {
  return (await pool.query<{ place_a: number; place_b: number }>(candidatePairsSql('$1::int[]'), [among]))
    .rows.map(row => `${row.place_a}-${row.place_b}`).sort();
}

/**
 * The Historic Centre of Vienna's own outline on its World Heritage record, the Innere Stadt and the
 * Belvedere's gardens within it, which makes it an area whatever its parts (ADR-0255).
 */
async function viennaOutline(): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_MakeEnvelope(16.355, 48.185, 16.39, 48.218, 4326)),
            '{relation/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL`,
    [VIENNA],
  );
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;

  await place(VIENNA, 'Historic Centre of Vienna (fixture)', WORLD_HERITAGE, 16.3725, 48.2083);
  await place(STEPHANSDOM, "St. Stephen's Cathedral (fixture)", PLACES_OF_WORSHIP, 16.3731, 48.2085);
  await curatorPart(VIENNA, STEPHANSDOM);

  await place(CANAL, 'Canal du Midi (fixture)', BRIDGES, 3.2160, 43.3300);
  await pinShape(CANAL, 'line');
  await place(LOCKS, 'Fonserannes Locks (fixture)', TOWERS, 3.1937, 43.3478);
  await place(LOCK_CHAMBER, 'Fonserannes lower chamber (fixture)', MONUMENTS, 3.1940, 43.3470);
  await curatorPart(CANAL, LOCKS);
  await curatorPart(LOCKS, LOCK_CHAMBER);

  await place(CATACOMBS, 'Catacombs of Rome (fixture)', ARCHAEOLOGY, 12.4964, 41.9028);
  await place(CALLIXTUS, 'Catacomb of Callixtus (fixture)', PLACES_OF_WORSHIP, 12.5106, 41.8587);
  await place(PRISCILLA, 'Catacomb of Priscilla (fixture)', MONUMENTS, 12.5097, 41.9264);
  // The group a curator confirmed: none from the answer on, met at its catacombs.
  await pinShape(CATACOMBS, 'none');
  await curatorPart(CATACOMBS, CALLIXTUS);
  await curatorPart(CATACOMBS, PRISCILLA);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a record with parts is found by its item unless it is a serial object (ADR-0218 decision 13)', () => {
  it('finds the Historic Centre of Vienna, an area with a part, by its item', async () => {
    expect(await shapeOf(VIENNA)).toBe('area');
    expect(await isSerial(VIENNA)).toBe(false);
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:identifies`]);
    expect(await inStep(item(VIENNA))).toBe(true);
    // Archaeology reading the centre's item adds its record to it rather than making a second centre.
    expect(await lookup(ARCHAEOLOGY, item(VIENNA))).toBe(VIENNA);
  });

  it('finds the Canal du Midi, a line with the Fonserannes locks as its part, by its item', async () => {
    expect(await shapeOf(CANAL)).toBe('line');
    expect(await isSerial(CANAL)).toBe(false);
    expect(await held(item(CANAL))).toEqual([`${CANAL}:identifies`]);
    expect(await lookup(ARCHAEOLOGY, item(CANAL))).toBe(CANAL);
  });

  it('does not find the Catacombs of Rome, of shape none with their catacombs as parts, by their item', async () => {
    expect(await shapeOf(CATACOMBS)).toBe('none');
    expect(await isSerial(CATACOMBS)).toBe(true);
    expect(await held(item(CATACOMBS))).toEqual([`${CATACOMBS}:refers`]);
    expect(await inStep(item(CATACOMBS))).toBe(true);
    expect(await lookup(PLACES_OF_WORSHIP, item(CATACOMBS))).toBeNull();
  });

  it('finds a record of shape none by its item again once its last part goes', async () => {
    await pool.query(`DELETE FROM source_records WHERE source_id = ${CURATORS} AND whole_id = $1 AND experience_id = $2`, [CATACOMBS, CALLIXTUS]);
    expect(await held(item(CATACOMBS))).toEqual([`${CATACOMBS}:refers`]);

    await pool.query(`DELETE FROM source_records WHERE source_id = ${CURATORS} AND whole_id = $1 AND experience_id = $2`, [CATACOMBS, PRISCILLA]);
    // Still none, as the curator pinned it, and no serial object: a record with no part.
    expect(await shapeOf(CATACOMBS)).toBe('none');
    expect(await isSerial(CATACOMBS)).toBe(false);
    expect(await held(item(CATACOMBS))).toEqual([`${CATACOMBS}:identifies`]);
    expect(await inStep(item(CATACOMBS))).toBe(true);
  });
});

describe('the claim follows the shape (ADR-0218 decision 13)', () => {
  it('makes the item find the Catacombs once a curator pins them an area, and stops once pinned none again', async () => {
    await pinShape(CATACOMBS, 'area');
    expect(await shapeOf(CATACOMBS)).toBe('area');
    expect(await held(item(CATACOMBS))).toEqual([`${CATACOMBS}:identifies`]);
    expect(await inStep(item(CATACOMBS))).toBe(true);
    expect(await lookup(PLACES_OF_WORSHIP, item(CATACOMBS))).toBe(CATACOMBS);

    await pinShape(CATACOMBS, 'none');
    expect(await held(item(CATACOMBS))).toEqual([`${CATACOMBS}:refers`]);
    expect(await inStep(item(CATACOMBS))).toBe(true);
  });

  it('leaves the claim of a place whose shape moves between a point and an area alone', async () => {
    // The centre loses its one part: back to the point it was, and still its item's place.
    await pool.query(`DELETE FROM source_records WHERE source_id = ${CURATORS} AND whole_id = $1`, [VIENNA]);
    expect(await shapeOf(VIENNA)).toBe('point');
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:identifies`]);

    await curatorPart(VIENNA, STEPHANSDOM);
    expect(await shapeOf(VIENNA)).toBe('area');
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:identifies`]);
    expect(await inStep(item(VIENNA))).toBe(true);
  });
});

describe("a curator's shape, as decision 13 narrows ADR-0203", () => {
  const chooseShape = (place: number, shape: string) => editExperience({
    params: { id: place }, body: editExperienceBodySchema.parse({ shape }), caller: { id: adminId, role: 'admin' } as Express.User,
  });

  it('refuses to show the Historic Centre of Vienna by its parts alone while a kind twin stands merged into it', async () => {
    await place(VIENNA_TWIN, 'Historic Centre of Vienna', ARCHAEOLOGY, 16.3728, 48.2083, item(VIENNA));
    const merged = await mergePlaces({ survivorId: VIENNA, foldedId: VIENNA_TWIN, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();

    await expect(chooseShape(VIENNA, 'none')).rejects.toMatchObject({ statusCode: 409 });
    expect(await shapeOf(VIENNA)).toBe('area');
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:identifies`]);
  });

  it('shows a place by its parts alone where no merge stands on it, and its item no longer finds it', async () => {
    await chooseShape(VIENNA, 'none');
    expect(await isSerial(VIENNA)).toBe(true);
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:refers`]);
  });

  it('pins none on a place another place stands merged into while it has no part, which no merge forbids', async () => {
    // The locks' lower chamber, a point with no part of its own, and Archaeology's entry for it folded in.
    await place(CATACOMBS_TWIN, 'Fonserannes lower chamber', ARCHAEOLOGY, 3.1941, 43.3471, item(LOCK_CHAMBER));
    const merged = await mergePlaces({ survivorId: LOCK_CHAMBER, foldedId: CATACOMBS_TWIN, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
    await chooseShape(LOCK_CHAMBER, 'none');
    expect(await shapeOf(LOCK_CHAMBER)).toBe('none');
    expect(await isSerial(LOCK_CHAMBER)).toBe(false);
  });
});

describe('a merge, as decision 13 narrows ADR-0203', () => {
  it("makes the Canal du Midi one place with another kind's record of it", async () => {
    await place(CANAL_TWIN, 'Canal du Midi', ARCHAEOLOGY, 1.4180, 43.6110, item(CANAL));
    // Two live places claim the item: neither is its place until the join makes them one.
    expect(await held(item(CANAL))).toEqual([`${CANAL}:refers`, `${CANAL_TWIN}:refers`]);

    const joined = await joinPlacesClaimingOneItem([item(CANAL)]);
    expect(joined.refused).toEqual([]);
    expect(joined.merged.map(m => [m.survivorId, m.foldedId])).toEqual([[CANAL, CANAL_TWIN]]);
    expect(await foldedInto(CANAL_TWIN)).toBe(CANAL);
    expect(await held(item(CANAL))).toEqual([`${CANAL}:identifies`]);
    // The canal keeps its lock.
    const lock = await pool.query('SELECT 1 FROM experience_parts WHERE whole_id = $1 AND part_id = $2', [CANAL, LOCKS]);
    expect(lock.rowCount).toBe(1);
  });

  it('folds the Historic Centre of Vienna, with parts 2 km apart within its outline, into a point of it, which stays an area by the outline', async () => {
    // The Belvedere, 2 km south-east of the cathedral, a second part of the centre, both within its outline.
    await viennaOutline();
    await place(BELVEDERE, 'Belvedere (fixture)', MONUMENTS, 16.3809, 48.1915);
    await curatorPart(VIENNA, BELVEDERE);
    await place(VIENNA_TWIN, 'Historic Centre of Vienna', ARCHAEOLOGY, 16.3728, 48.2083, item(VIENNA));

    const merged = await mergePlaces({ survivorId: VIENNA_TWIN, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
    expect([await shapeOf(VIENNA_TWIN), await isSerial(VIENNA_TWIN)]).toEqual(['area', false]);
    expect(await held(item(VIENNA))).toEqual([`${VIENNA_TWIN}:identifies`]);
  });

  it('refuses to fold it into a place pinned none, which its parts would leave shown only by them, and merges the other way', async () => {
    await place(VIENNA_TWIN, 'Historic Centre of Vienna', ARCHAEOLOGY, 16.3728, 48.2083, item(VIENNA));
    await pinShape(VIENNA_TWIN, 'none');

    const refused = await mergePlaces({ survivorId: VIENNA_TWIN, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(refused.refusal).toEqual({ status: 409, error: SERIAL_SURVIVOR_REFUSAL });
    expect([await foldedInto(VIENNA), await isSerial(VIENNA_TWIN), await shapeOf(VIENNA)]).toEqual([null, false, 'area']);
    const kept = await pool.query('SELECT part_id FROM experience_parts WHERE whole_id = $1 ORDER BY part_id', [VIENNA]);
    expect(kept.rows.map(row => row.part_id)).toEqual([STEPHANSDOM]);

    const merged = await mergePlaces({ survivorId: VIENNA, foldedId: VIENNA_TWIN, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:identifies`]);
  });

  it('refuses a merge whose moved parts would nest five places deep, and takes one four deep', async () => {
    // A chain only, whatever the places: the lower chamber stands third under the Canal du Midi, and
    // the cathedral, Vienna's part, is given a part of its own, so Vienna folded into the chamber makes five.
    await place(RING, 'Ringstrasse (fixture)', MONUMENTS, 16.3722, 48.2085);
    await curatorPart(STEPHANSDOM, RING);
    const refused = await mergePlaces({ survivorId: LOCK_CHAMBER, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(refused.refusal).toEqual({ status: 409, error: TOO_DEEP_REFUSAL });
    expect(await foldedInto(VIENNA)).toBeNull();
    const kept = await pool.query('SELECT whole_id FROM experience_parts WHERE part_id = $1', [STEPHANSDOM]);
    expect(kept.rows).toEqual([{ whole_id: VIENNA }]);

    await pool.query('DELETE FROM source_records WHERE experience_id = $1 AND whole_id = $2', [RING, STEPHANSDOM]);
    const merged = await mergePlaces({ survivorId: LOCK_CHAMBER, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
  });

  it('merges a place with no parts into one whose chain stood past the limit before, which the check lists', async () => {
    // A chain a run wrote without asking: the lower chamber given two levels more, five places in all.
    await place(RING, 'Ringstrasse (fixture)', MONUMENTS, 16.3722, 48.2085);
    await place(BELVEDERE, 'Belvedere (fixture)', MONUMENTS, 16.3809, 48.1915);
    await curatorPart(LOCK_CHAMBER, RING);
    await curatorPart(RING, BELVEDERE);
    await place(CANAL_TWIN, 'Canal du Midi', ARCHAEOLOGY, 1.4180, 43.6110, item(CANAL));
    const merged = await mergePlaces({ survivorId: CANAL, foldedId: CANAL_TWIN, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
  });

  it('refuses a merge that takes another chain past the limit, though the folded place stood in one past it', async () => {
    // A chain a run wrote without asking: the lower chamber over the Ringstrasse over the Belvedere, five in all.
    await place(RING, 'Ringstrasse (fixture)', MONUMENTS, 16.3722, 48.2085);
    await place(BELVEDERE, 'Belvedere (fixture)', MONUMENTS, 16.3809, 48.1915);
    await curatorPart(LOCK_CHAMBER, RING);
    await curatorPart(RING, BELVEDERE);
    // Folded into Vienna, the Ringstrasse's place under the chamber puts Vienna's cathedral five deep too.
    // Its outline keeps Vienna an area with the Belvedere 2 km off, so the chain is what refuses it.
    await viennaOutline();
    const refused = await mergePlaces({ survivorId: VIENNA, foldedId: RING, mergedBy: adminId, reason: 'curator' });
    expect(refused.refusal).toEqual({ status: 409, error: TOO_DEEP_REFUSAL });
    expect(await foldedInto(RING)).toBeNull();
  });

  it("refuses a merge whose moved part takes the survivor's own chain of wholes past the limit", async () => {
    // The Ringstrasse stands five deep under the lock chamber, with the Belvedere its part; the
    // cathedral stands four deep, under Vienna, under two wholes above it.
    await place(RING, 'Ringstrasse (fixture)', MONUMENTS, 16.3722, 48.2085);
    await place(BELVEDERE, 'Belvedere (fixture)', MONUMENTS, 16.3809, 48.1915);
    await curatorPart(LOCK_CHAMBER, RING);
    await curatorPart(RING, BELVEDERE);
    await place(VIENNA_TWIN, 'Vienna (fixture)', ARCHAEOLOGY, 16.3728, 48.2083);
    await place(CANAL_TWIN, 'Austria (fixture)', ARCHAEOLOGY, 14.55, 47.52);
    await curatorPart(CANAL_TWIN, VIENNA_TWIN);
    await curatorPart(VIENNA_TWIN, VIENNA);
    // Folded into the cathedral, the Belvedere goes under it, five deep beneath Austria.
    const refused = await mergePlaces({ survivorId: STEPHANSDOM, foldedId: RING, mergedBy: adminId, reason: 'curator' });
    expect(refused.refusal).toEqual({ status: 409, error: TOO_DEEP_REFUSAL });
    expect(await foldedInto(RING)).toBeNull();
  });

  it('refuses the Catacombs of Rome as the place that stays and as the one folded', async () => {
    await place(CATACOMBS_TWIN, 'Catacombs of Rome', MONUMENTS, 12.4970, 41.9030);
    for (const [survivorId, foldedId] of [[CATACOMBS, CATACOMBS_TWIN], [CATACOMBS_TWIN, CATACOMBS]]) {
      const outcome = await mergePlaces({ survivorId, foldedId, mergedBy: adminId, reason: 'curator' });
      expect(outcome.refusal).toEqual({ status: 409, error: WHOLE_REFUSAL });
    }
    expect([await foldedInto(CATACOMBS), await foldedInto(CATACOMBS_TWIN)]).toEqual([null, null]);
  });

  it('refuses a place and its own part, at any level, whatever the shape of the whole', async () => {
    const pairsOf = [[CANAL, LOCKS], [LOCKS, CANAL], [CANAL, LOCK_CHAMBER], [LOCK_CHAMBER, CANAL], [VIENNA, STEPHANSDOM]];
    for (const [survivorId, foldedId] of pairsOf) {
      const outcome = await mergePlaces({ survivorId, foldedId, mergedBy: adminId, reason: 'curator' });
      expect(outcome.refusal).toEqual({ status: 409, error: OWN_PART_REFUSAL });
    }
    for (const id of [CANAL, LOCKS, LOCK_CHAMBER, VIENNA, STEPHANSDOM]) expect(await foldedInto(id)).toBeNull();
  });

  it("refuses to fold the Historic Centre of Vienna into a twin that holds its cathedral too, and merges once the twin's record of it goes", async () => {
    await place(VIENNA_TWIN, 'Vienna (fixture)', ARCHAEOLOGY, 16.3728, 48.2083);
    await curatorPart(VIENNA_TWIN, STEPHANSDOM);
    const refused = await mergePlaces({ survivorId: VIENNA_TWIN, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(refused.refusal).toEqual({ status: 409, error: SHARED_PART_REFUSAL });
    expect(await foldedInto(VIENNA)).toBeNull();

    // A curator's word alone made it the twin's part, so taking it out withdraws the record.
    await pool.query('DELETE FROM source_records WHERE experience_id = $1 AND whole_id = $2', [STEPHANSDOM, VIENNA_TWIN]);
    const merged = await mergePlaces({ survivorId: VIENNA_TWIN, foldedId: VIENNA, mergedBy: adminId, reason: 'curator' });
    expect(merged.refusal).toBeUndefined();
    const wholes = await pool.query('SELECT whole_id FROM experience_parts WHERE part_id = $1', [STEPHANSDOM]);
    expect(wholes.rows).toEqual([{ whole_id: VIENNA_TWIN }]);
  });

  it('refuses a place and its own part nine levels down, deeper than the walk that finds wholes', async () => {
    // A chain a run wrote without asking: seven places under the lower chamber, the last nine below the
    // Canal du Midi. Folded into the canal, its record in the place above it would close a loop.
    let whole = LOCK_CHAMBER;
    for (const [n, id] of DEEP.entries()) {
      await place(id, `Fonserannes chamber ${n + 2} (fixture)`, MONUMENTS, 3.1940, 43.3470 - n * 0.0002);
      await curatorPart(whole, id);
      whole = id;
    }
    const bottom = DEEP[DEEP.length - 1];
    const outcome = await mergePlaces({ survivorId: CANAL, foldedId: bottom, mergedBy: adminId, reason: 'curator' });
    expect(outcome.refusal).toEqual({ status: 409, error: OWN_PART_REFUSAL });
    expect(await foldedInto(bottom)).toBeNull();
    const kept = await pool.query('SELECT whole_id FROM experience_parts WHERE part_id = $1', [bottom]);
    expect(kept.rows).toEqual([{ whole_id: DEEP[DEEP.length - 2] }]);
  });
});

describe('the near-places pass, as decision 13 narrows ADR-0203', () => {
  /** The pairs one shared item proposed among the fixture's places, as `a-b`. */
  const sharedPairs = async () => (await pool.query<{ pair: string }>(
    `SELECT place_a || '-' || place_b AS pair FROM experience_merge_proposals
      WHERE found_by = 'shared_item' AND place_a = ANY($1::int[]) ORDER BY place_a, place_b`,
    [PLACES],
  )).rows.map(row => row.pair);

  it('pairs an area with parts with a near place of its name, never with its own part', async () => {
    await place(VIENNA_TWIN, 'Historic Centre of Vienna', ARCHAEOLOGY, 16.3728, 48.2083);
    await place(RING, 'Historic Centre of Vienna (Ringstrasse fixture)', MONUMENTS, 16.3722, 48.2085);
    await curatorPart(VIENNA, RING);

    const found = await pairs([VIENNA]);
    expect(found).toContain(`${VIENNA}-${VIENNA_TWIN}`);
    expect(found).not.toContain(`${VIENNA}-${RING}`);
  });

  it("asks a kind's area with parts about the serial object holding its item, and leaves an area with parts to the join", async () => {
    // Places of worship's catacomb group, made an area by its one part, under the Catacombs' item.
    await place(CATACOMBS_TWIN, 'Catacombs of Rome', PLACES_OF_WORSHIP, 12.5100, 41.8590, item(CATACOMBS));
    await curatorPart(CATACOMBS_TWIN, CALLIXTUS);
    expect(await shapeOf(CATACOMBS_TWIN)).toBe('area');
    // Monuments' entry for the centre under the centre's item: both claim it, so the join, not a question.
    await place(VIENNA_TWIN, 'Historic Centre of Vienna', MONUMENTS, 16.3728, 48.2083, item(VIENNA));
    expect(await held(item(VIENNA))).toEqual([`${VIENNA}:refers`, `${VIENNA_TWIN}:refers`]);

    expect(await drainPairing()).not.toBeNull();
    expect(await sharedPairs()).toEqual([`${CATACOMBS}-${CATACOMBS_TWIN}`]);
  });
});
