import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { groundsOf } from './placeGrounds.js';

/**
 * What a region's batch sends a map to draw an area or a line by (ADR-0218
 * decision 5, #2652), against PostgreSQL. The places stand where the real ones
 * do: Naqsh-e Jahan Square, its 523 m frame drawn as a rectangle, the Øresund
 * Bridge's deck, Museum Island, which holds an outline and stays a point, and
 * Charles Bridge, a line too short to be one. Everything is deleted before and
 * after.
 */

const SQUARE = 926200;
const ORESUND = 926201;
const ISLAND = 926202;
const CHARLES = 926203;
const PLACES = [SQUARE, ORESUND, ISLAND, CHARLES];

const point = (lon: number, lat: number) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/** A place of the source `source`, at its point, its record of type `type` reporting the same point. */
async function place(id: number, name: string, source: string, type: string | null, at: [number, number]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1::int, s.id, 'Q' || $1::text, $2, ${point(at[0], at[1])} FROM experience_sources s WHERE s.name = $3`,
    [id, name, source],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location)
     SELECT $1::int, s.kind_id, s.id, 'Q' || $1::text, $2, 'auto', NOW(), ${point(at[0], at[1])} FROM experience_sources s WHERE s.name = $3`,
    [id, type, source],
  );
}

/** The outline or line of the place's kind record, as a run writes it; the place's copy follows by trigger. */
async function view(id: number, role: 'outline' | 'line', geom: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, r.experience_id, $2, ${geom}, '{way/1}', 'local', NOW()
       FROM source_records r WHERE r.experience_id = $1 AND r.kind_id IS NOT NULL ORDER BY r.id LIMIT 1`,
    [id, role],
  );
}

beforeEach(async () => {
  await clear();
  await place(SQUARE, 'Naqsh-e Jahan Square', 'Squares & streets', 'square', [51.6774, 32.6578]);
  await view(SQUARE, 'outline', `ST_GeomFromText('MULTIPOLYGON(((51.67616 32.65548, 51.67871 32.65548, 51.67871 32.66018,
    51.67616 32.66018, 51.67616 32.65548)))', 4326)`);
  await place(ORESUND, 'Øresund Bridge', 'Bridges & engineering marvels', 'bridge', [12.8197, 55.5751]);
  await view(ORESUND, 'line', "ST_GeomFromText('MULTILINESTRING((12.8794 55.5641, 12.7493 55.5718))', 4326)");
  await place(ISLAND, 'Museum Island', 'Art Museums', null, [13.3977, 52.5194]);
  await view(ISLAND, 'outline', `ST_GeomFromText('MULTIPOLYGON(((13.3936 52.5165, 13.4030 52.5165, 13.4030 52.5225,
    13.3936 52.5225, 13.3936 52.5165)))', 4326)`);
  await place(CHARLES, 'Charles Bridge', 'Bridges & engineering marvels', 'bridge', [14.4114, 50.0865]);
  await view(CHARLES, 'line', "ST_GeomFromText('MULTILINESTRING((14.4076 50.0865, 14.4140 50.0860))', 4326)");
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the grounds a region sends', () => {
  it('sends the square as its outline from zoom 11 and the bridge as its line from zoom 7, each with its pin', async () => {
    const grounds = await groundsOf(PLACES);

    expect(Object.keys(grounds).sort()).toEqual([String(SQUARE), String(ORESUND)].sort());
    expect(grounds[SQUARE]).toMatchObject({ shape: 'area', shape_min_zoom: 11, geometry: { type: 'MultiPolygon' } });
    expect(grounds[ORESUND]).toMatchObject({ shape: 'line', shape_min_zoom: 7, geometry: { type: 'MultiLineString' } });

    // The square's pin stands inside its outline, inside the frame the map flies to.
    const [west, south, east, north] = grounds[SQUARE].extent;
    const [lon, lat] = grounds[SQUARE].pin;
    expect(lon).toBeGreaterThan(west);
    expect(lon).toBeLessThan(east);
    expect(lat).toBeGreaterThan(south);
    expect(lat).toBeLessThan(north);
  });

  it('sends nothing for a place that stays a point, outline or not: Museum Island and Charles Bridge', async () => {
    expect(await groundsOf([ISLAND, CHARLES])).toEqual({});
  });

  it('answers only for the places asked', async () => {
    expect(Object.keys(await groundsOf([ORESUND]))).toEqual([String(ORESUND)]);
    expect(await groundsOf([])).toEqual({});
  });
});
