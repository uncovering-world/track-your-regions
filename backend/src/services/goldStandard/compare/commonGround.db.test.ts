import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../../db/index.js';
import type { KeptShape } from '../shapes.js';
import type { GoldSubject } from '../validate.js';
import type { Found } from './align.js';
import { readCommonGround } from './commonGround.js';
import type { CatalogueSubject } from './types.js';

/**
 * The share of common ground of a shape the gold keeps and the outline a reader is shown (#3430), against
 * PostgreSQL: two squares beside the equator, so a half of one is a half on the ground.
 */

const PLACE = 924100;
type Box = [west: number, east: number];
const square = ([west, east]: Box): Extract<KeptShape, { type: 'Polygon' }> => ({ type: 'Polygon', coordinates: [[[west, 0], [east, 0], [east, 0.01], [west, 0.01], [west, 0]]] });

const clear = () => pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);

/** A place shown with one outline, over the first hundredth of a degree. */
async function shown(): Promise<void> {
  await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Common ground fixture', ST_SetSRID(ST_MakePoint(0.005, 0.005), 4326))`, [PLACE]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, 'Q' || $1::text, 'auto', NOW() FROM experience_sources s WHERE s.kind_id IS NOT NULL AND s.id <> 1 ORDER BY s.id LIMIT 1`,
    [PLACE]);
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($2), 4326)), '{way/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1`,
    [PLACE, JSON.stringify(square([0, 0.01]))]);
}

/** The place as the comparison found it, its gold keeping `shape`. */
function found(shape?: KeptShape): Found {
  const catalogue: CatalogueSubject = {
    sort: 'place', id: PLACE, name: 'Common ground fixture', names: [], ids: { wikidata: [], whc: [], osm: [] }, point: null,
    statements: { outline: [{ value: { osm: ['way/1'] } }] }, kinds: {},
  };
  return { gold: { shape } as GoldSubject, catalogue, by: 'wikidata' };
}

async function valueWith(shape?: KeptShape): Promise<unknown> {
  const entry = found(shape);
  await inTransaction((client) => readCommonGround(client, [entry]));
  return entry.catalogue.statements.outline?.[0]?.value;
}

describe('readCommonGround', () => {
  beforeEach(async () => {
    await clear();
    await shown();
  });
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  it('gives the share of the ground of both that both hold', async () => {
    expect(await valueWith(square([0, 0.01]))).toEqual({ osm: ['way/1'], common_ground: 1 });
    expect(await valueWith(square([0, 0.02]))).toEqual({ osm: ['way/1'], common_ground: 0.5 });
    expect(await valueWith(square([0.02, 0.03]))).toEqual({ osm: ['way/1'], common_ground: 0 });
  });

  it('counts the ground two pieces of a kept shape share once, and never as a hole', async () => {
    const pieces: Box[] = [[0, 0.006], [0.004, 0.01]];
    const overlapping: KeptShape = { type: 'MultiPolygon', coordinates: pieces.map((piece) => square(piece).coordinates) };
    expect(await valueWith(overlapping)).toEqual({ osm: ['way/1'], common_ground: 1 });
  });

  it('leaves the outline of a place whose gold keeps no polygon as it was', async () => {
    expect(await valueWith()).toEqual({ osm: ['way/1'] });
    expect(await valueWith({ type: 'LineString', coordinates: [[0, 0], [0.01, 0]] })).toEqual({ osm: ['way/1'] });
  });
});
