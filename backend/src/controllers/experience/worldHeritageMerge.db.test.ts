import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { undoMerge } from './placeMerge.js';

/**
 * A World Heritage site of one point is its one Wikidata item (#1248,
 * ADR-0088), against PostgreSQL. Chartres Cathedral is a World Heritage row
 * (81, one point) and a place of worship (Q9831083) thirty metres apart: they
 * merge, to one place at the site's coordinate. A serial site of two points
 * sharing an item, a site whose id resolves to two items, and a site whose
 * point was never written merge with nothing. Osun-Osogbo is the same shape
 * with a point the list withdrew beside the one it stands on (#1360): a
 * withdrawn point is no point, so the site is still its one item and the grove
 * folds into it. Only the World Heritage run writes points (#2652): a place of
 * worship stands at its coordinate alone.
 */

const CHARTRES = 9830;
const CHARTRES_WORSHIP = 9831;
const SERIAL = 9832;
const SERIAL_WORSHIP = 9833;
const TWO_ITEMS = 9834;
const TWO_ITEMS_WORSHIP = 9835;
const NO_POINT = 9836;
const NO_POINT_WORSHIP = 9837;
const OSUN = 9838;
const OSUN_GROVE = 9839;
const PLACES = [
  CHARTRES, CHARTRES_WORSHIP, SERIAL, SERIAL_WORSHIP, TWO_ITEMS, TWO_ITEMS_WORSHIP, NO_POINT, NO_POINT_WORSHIP,
  OSUN, OSUN_GROVE,
];
const CURATOR = '00000000-0000-4000-8000-000000009830';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experience_locations SET merged_into_id = NULL WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function place(
  id: number, source: string, externalId: string, items: string[] | null, points: Array<[string, number, number]>,
): Promise<void> {
  const [, lon, lat] = points[0] ?? ['', 30, 30];
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, 'World Heritage merge fixture', ST_SetSRID(ST_MakePoint($3, $4), 4326)
       FROM experience_sources s WHERE s.name = $5`,
    [id, externalId, lon, lat, source],
  );
  const membership = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3 FROM experience_sources s WHERE s.name = $4 RETURNING id`,
    [id, externalId, items, source],
  );
  if (source !== 'UNESCO World Heritage Sites') return;
  for (const [ref, pointLon, pointLat] of points) {
    const point = await pool.query<{ id: number }>(
      `INSERT INTO experience_locations (experience_id, name, external_ref, location)
       VALUES ($1, $2, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)) RETURNING id`,
      [id, ref, pointLon, pointLat],
    );
    await pool.query('INSERT INTO experience_location_placements (location_id, membership_id) VALUES ($1, $2)',
      [point.rows[0].id, membership.rows[0].id]);
  }
}

/** A point the list withdrew: marked, kept, and on no reader's map. */
async function withdrawnPoint(id: number, ref: string, lon: number, lat: number): Promise<void> {
  await pool.query(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, missing_since)
     VALUES ($1, $2, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326), NOW())`,
    [id, ref, lon, lat],
  );
}

/** The pins a reader is drawn: neither folded nor withdrawn. */
const pins = async (id: number) => (await pool.query<{ ref: string }>(
  `SELECT external_ref AS ref FROM experience_locations
    WHERE experience_id = $1 AND merged_into_id IS NULL AND missing_since IS NULL ORDER BY id`, [id],
)).rows.map(row => row.ref);

const coordinates = async (ids: number[]) => (await pool.query<{ lon: number; lat: number }>(
  'SELECT ST_X(location) AS lon, ST_Y(location) AS lat FROM experiences WHERE id = ANY($1::int[]) ORDER BY id', [ids],
)).rows.map(row => [row.lon, row.lat]);

const standingPoints = async (id: number) => (await pool.query<{ placements: number }>(
  `SELECT (SELECT count(*)::int FROM experience_location_placements p WHERE p.location_id = el.id) AS placements
     FROM experience_locations el WHERE el.experience_id = $1 AND el.merged_into_id IS NULL`, [id],
)).rows;

beforeEach(async () => {
  await clear();
  const unesco = 'UNESCO World Heritage Sites';
  const worship = 'Places of worship';
  await place(CHARTRES, unesco, '9830', ['Q9831083'], [['81-001', 1.4878, 48.4477]]);
  await place(CHARTRES_WORSHIP, worship, 'Q9831083', null, [['Q9831083', 1.4876, 48.4479]]);
  await place(SERIAL, unesco, '9832', ['Q9833083'], [['9832-001', 10, 10], ['9832-002', 10.01, 10.01]]);
  await place(SERIAL_WORSHIP, worship, 'Q9833083', null, [['Q9833083', 10, 10]]);
  await place(TWO_ITEMS, unesco, '9834', ['Q9835083', 'Q9835084'], [['9834-001', 20, 20]]);
  await place(TWO_ITEMS_WORSHIP, worship, 'Q9835083', null, [['Q9835083', 20, 20]]);
  await place(NO_POINT, unesco, '9836', ['Q9837083'], []);
  await place(NO_POINT_WORSHIP, worship, 'Q9837083', null, [['Q9837083', 30, 30]]);
  // 190 m apart, as on the development catalogue; the site also holds a
  // point its list withdrew.
  await place(OSUN, unesco, '9838', ['Q9839083'], [['9838-001', 40, 40]]);
  await withdrawnPoint(OSUN, '9838-002', 40.01, 40.01);
  await place(OSUN_GROVE, worship, 'Q9839083', null, [['Q9839083', 40.0022, 40]]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a World Heritage site of one point and its one item (ADR-0088)', () => {
  it('merges with the place of worship sharing its item, to one place, and with nothing else', async () => {
    const report = await joinPlacesClaimingOneItem(['Q9831083', 'Q9833083', 'Q9835083', 'Q9835084', 'Q9837083']);

    expect(report.merged).toEqual([expect.objectContaining({ qid: 'Q9831083', survivorId: CHARTRES, foldedId: CHARTRES_WORSHIP })]);
    expect(report.refused).toEqual([]);
    expect(await standingPoints(CHARTRES)).toEqual([{ placements: 1 }]);
    expect(await standingPoints(SERIAL)).toHaveLength(2);
    // The survivor keeps its coordinate, and the folded church keeps its own.
    expect(await coordinates([CHARTRES, CHARTRES_WORSHIP])).toEqual([[1.4878, 48.4477], [1.4876, 48.4479]]);
  });

  it('counts only standing points: a withdrawn one neither keeps a site from its item nor adds a pin (#1360)', async () => {
    const report = await joinPlacesClaimingOneItem(['Q9839083']);

    expect(report.merged).toEqual([expect.objectContaining({ qid: 'Q9839083', survivorId: OSUN, foldedId: OSUN_GROVE })]);
    expect(await pins(OSUN)).toEqual(['9838-001']);
    expect(await pins(OSUN_GROVE)).toEqual([]);
  });

  it('gives both places back their own records on an undo, the site its point', async () => {
    const report = await joinPlacesClaimingOneItem(['Q9831083']);
    const curator = await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
    );

    await undoMerge(report.merged[0].mergeId, curator.rows[0].id);

    expect(await standingPoints(CHARTRES)).toEqual([{ placements: 1 }]);
    const records = await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM source_records WHERE experience_id = ANY($1::int[]) ORDER BY experience_id', [[CHARTRES, CHARTRES_WORSHIP]],
    );
    expect(records.rows.map(row => row.experience_id)).toEqual([CHARTRES, CHARTRES_WORSHIP]);
  });
});
