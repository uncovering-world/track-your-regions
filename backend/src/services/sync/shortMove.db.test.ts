import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { shortMovePassesSql } from '../../db/shortMove.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { writeComponentLines } from './componentLineWriter.js';

/**
 * A short move of a place or a component line a reader sees passes the gate
 * (#1837, ADR-0140), against PostgreSQL. The fixture is the Choragic Monument
 * of Lysicrates as Archaeology's run held it on 2026-10-22: its coordinate
 * moved 28 m, onto the monument; and the same move of a component of a serial
 * World Heritage site of the fixture's own, under that source gated for the
 * spec. Two GADM leaves of the fixture's own stand in for the district and its
 * neighbour. Ids are the fixture's own, deleted before and after.
 */

const LYSICRATES = 9837;
const QID = 'Q9837001';
const NEIGHBOUR = 9838;
const NEIGHBOUR_QID = 'Q9838001';
/** A serial site whose first line is the monument. */
const SITE = 9836;
const DISTRICT = 98370001;
const NEXT_DISTRICT = 98370002;
const UNESCO = 1;

const STORED = { lon: 23.73, lat: 37.970833 };
const ONTO_THE_MONUMENT = { lon: 23.729949, lat: 37.971083 };
const MONUMENT_LINE = { ref: '9836-001', name: 'Choragic Monument of Lysicrates' };
/** The site's second line, far enough off to be no nearer place. */
const SECOND_LINE = { ref: '9836-002', name: 'Tower of the Winds', lon: 23.7266, lat: 37.9743 };

let archaeology = 0;
let kind = 0;

const box = (west: number, east: number) =>
  `MULTIPOLYGON(((${west} 37.95, ${east} 37.95, ${east} 37.99, ${west} 37.99, ${west} 37.95)))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [SITE]);
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[]))`,
    [[LYSICRATES, NEIGHBOUR, SITE], [QID, NEIGHBOUR_QID]],
  );
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [[DISTRICT, NEXT_DISTRICT]]);
}

/** A place readers see, its kind's record read by a curator. */
async function publishedPlace(id: number, qid: string, at: { lon: number; lat: number }): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, qid, at.lon, at.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, admission,
                                 reported_location)
     VALUES ($1, $2, $3, $4, 'verified', NOW(), 'admitted', ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, kind, archaeology, qid, at.lon, at.lat],
  );
}

const passes = async (to: { lon: number; lat: number }) => (await pool.query<{ passes: boolean }>(
  `SELECT ${shortMovePassesSql('$1::int', 'ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326)',
    'ST_SetSRID(ST_MakePoint($4::float8, $5::float8), 4326)')} AS passes`,
  [LYSICRATES, STORED.lon, STORED.lat, to.lon, to.lat],
)).rows[0].passes;

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; kind_id: number; requires_curation: boolean }>(
    "SELECT id, kind_id, requires_curation FROM experience_sources WHERE name = 'Archaeology'",
  )).rows[0];
  expect(source.requires_curation).toBe(true);
  [archaeology, kind] = [source.id, source.kind_id];
  await pool.query(
    `INSERT INTO administrative_divisions (id, name, geom) VALUES
       ($1, 'Lysicrates district fixture', ST_GeomFromText($3, 4326)),
       ($2, 'Neighbouring district fixture', ST_GeomFromText($4, 4326))`,
    // The district's edges lie 88 m west and 88 m east of the stored point.
    [DISTRICT, NEXT_DISTRICT, box(23.729, 23.731), box(23.731, 23.733)],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the short-move rule', () => {
  beforeEach(() => publishedPlace(LYSICRATES, QID, STORED));

  it('passes 28 m onto the monument, in the same district', async () => {
    expect(await passes(ONTO_THE_MONUMENT)).toBe(true);
  });

  it('holds a move into another district, into none, and one of 250 m or more', async () => {
    expect(await passes({ lon: 23.7312, lat: STORED.lat })).toBe(false);
    expect(await passes({ lon: 23.7289, lat: STORED.lat })).toBe(false);
    // 278 m north, inside the district.
    expect(await passes({ lon: STORED.lon, lat: STORED.lat + 0.0025 })).toBe(false);
  });

  it('holds a move that lands nearer another place than its own stored point', async () => {
    await publishedPlace(NEIGHBOUR, NEIGHBOUR_QID, { lon: 23.72995, lat: 37.97112 });
    expect(await passes(ONTO_THE_MONUMENT)).toBe(false);
  });

  it('passes it all the same where that place is a part of the same place', async () => {
    await publishedPlace(NEIGHBOUR, NEIGHBOUR_QID, { lon: 23.72995, lat: 37.97112 });
    // A curator's word makes the neighbour a part of the monument.
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-9837-1', 'admitted', 'verified', NOW())`,
      [NEIGHBOUR, LYSICRATES],
    );
    expect(await passes(ONTO_THE_MONUMENT)).toBe(true);
  });
});

describe('a component line a reader sees, moved a short way', () => {
  const run = { syncLogId: null, sourceId: UNESCO };
  const write = (at: { lon: number; lat: number }) =>
    writeComponentLines(SITE, [{ ...MONUMENT_LINE, ...at }, SECOND_LINE], run);
  /** The monument line's record: where the list puts it, and the part it is on. */
  const line = async () => (await pool.query<{ lon: number; lat: number; part_lon: number }>(
    `SELECT ST_X(rec.reported_location) AS lon, ST_Y(rec.reported_location) AS lat, ST_X(e.location) AS part_lon
       FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
      WHERE rec.source_id = 10 AND rec.whole_id = $1 AND rec.external_id = $2`,
    [SITE, MONUMENT_LINE.ref],
  )).rows[0];

  let wasGated: boolean;
  beforeAll(async () => {
    wasGated = (await pool.query<{ gated: boolean }>(
      'SELECT requires_curation AS gated FROM experience_sources WHERE id = $1', [UNESCO],
    )).rows[0].gated;
    await pool.query('UPDATE experience_sources SET requires_curation = true WHERE id = $1', [UNESCO]);
  });
  afterAll(async () => {
    await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [UNESCO, wasGated]);
  });

  beforeEach(async () => {
    // A serial site holds no coordinate of its own (ADR-0210), so it stands nearer nothing.
    await pool.query(
      `INSERT INTO experiences (id, name) VALUES ($1, 'Monuments of Athens (short move fixture)')`, [SITE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '9836', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
      [SITE, UNESCO],
    );
    await write(STORED);
    // Read by a curator, so a reader sees the parts and the gate holds what the source changes.
    await pool.query(
      "UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE source_id = 10 AND whole_id = $1",
      [SITE],
    );
  });

  it('takes the new spot on the record, and the part follows it', async () => {
    const result = await write(ONTO_THE_MONUMENT);

    expect(await line()).toMatchObject({ lon: ONTO_THE_MONUMENT.lon, lat: ONTO_THE_MONUMENT.lat });
    expect((await line()).part_lon).toBeCloseTo(ONTO_THE_MONUMENT.lon, 6);
    expect(result.delta.changed).toEqual([expect.objectContaining({
      fields: [expect.objectContaining({ field: 'location', held: false })],
    })]);
  });

  it('holds the record where it was where the line moves 300 m', async () => {
    const result = await write({ lon: STORED.lon, lat: STORED.lat + 0.0027 });

    expect(await line()).toMatchObject({ lon: STORED.lon, lat: STORED.lat });
    expect(result.delta.changed).toEqual([expect.objectContaining({
      fields: [expect.objectContaining({ field: 'location', held: true })],
    })]);
  });
});

describe('the place\'s own coordinate, moved a short way', () => {
  beforeEach(() => publishedPlace(LYSICRATES, QID, STORED));

  const record = (at: { lon: number; lat: number }): ExperienceUpsertParams => ({
    sourceId: archaeology, externalId: QID, name: QID, nameLocal: {}, subtitle: null, description: null,
    type: null, tags: [], ...at, imageUrl: null, metadata: {},
  });

  it('is written past the gate, and a move into another district is held', async () => {
    await upsertExperienceRecord(record(STORED));
    const moved = await upsertExperienceRecord(record(ONTO_THE_MONUMENT));
    expect(moved.changeSet.heldFields).toEqual([]);
    expect(moved.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['location', 'short-move']]);

    // 110 m east, across the district's edge.
    const crossed = await upsertExperienceRecord(record({ lon: 23.7312, lat: ONTO_THE_MONUMENT.lat }));
    expect(crossed.changeSet.heldFields.map(f => f.field)).toEqual(['location']);
    const place = (await pool.query<{ lon: number }>('SELECT ST_X(location) AS lon FROM experiences WHERE id = $1', [LYSICRATES])).rows[0];
    expect(place.lon).toBeCloseTo(ONTO_THE_MONUMENT.lon, 6);
  });
});
