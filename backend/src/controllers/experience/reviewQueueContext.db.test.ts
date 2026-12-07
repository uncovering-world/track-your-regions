import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { objectContextSelectSql } from './reviewQueueContext.js';

/**
 * Where a review card says a place stands, against PostgreSQL: its pin, which
 * a square keeps when its outline takes its coordinate (ADR-0218, ADR-0235),
 * and where that pin comes from, so the card credits it to OpenStreetMap.
 *
 * The fixture is shaped on Place Bellecour in Lyon: a square of Squares &
 * streets waiting for a curator, its point inside the area OpenStreetMap
 * draws for it. A second place is shaped on the Forth Bridge: a bridge of
 * Bridges & engineering marvels waiting for a curator, which is also a World
 * Heritage site and so holds the site's outline beside its 2.5 km line. Fixture
 * ids and items, not real ones; deleted before and after, the dependants cascade.
 */

const SQUARE = 9886;
const ITEM = 'Q9886001';

const AREA = 'MULTIPOLYGON(((4.8300 45.7565, 4.8345 45.7565, 4.8345 45.7585, 4.8300 45.7585, 4.8300 45.7565)))';

const BRIDGE = 9887;
const BRIDGE_ITEM = 'Q9887001';
const SITE_REF = '98871';
const DECK = 'MULTILINESTRING((-3.3856 55.9897, -3.3885 56.0005, -3.3915 56.0123))';
const SITE = 'MULTIPOLYGON(((-3.3960 55.9880, -3.3810 55.9880, -3.3810 56.0140, -3.3960 56.0140, -3.3960 55.9880)))';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SQUARE, BRIDGE]]);
}

/** The card's own columns for the fixture's place, and whether it still holds a coordinate. */
interface Card { latitude: number | null; longitude: number | null; pin_from: string | null; located: boolean }

async function card(place = SQUARE): Promise<Card> {
  const result = await pool.query<Card>(
    `SELECT ${objectContextSelectSql('e')}, e.location IS NOT NULL AS located FROM experiences e WHERE e.id = $1`,
    [place],
  );
  const { latitude, longitude, pin_from, located } = result.rows[0];
  return { latitude, longitude, pin_from, located };
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'A square (card fixture)', ST_SetSRID(ST_MakePoint(4.8322, 45.7575), 4326))`,
    [SQUARE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state)
     SELECT $1, s.kind_id, s.id, $2, 'square', 'pending' FROM experience_sources s WHERE s.id = 9`,
    [SQUARE, ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("where a review card says a place stands", () => {
  it('is its coordinate while it holds one', async () => {
    expect(await card()).toEqual({ latitude: 45.7575, longitude: 4.8322, pin_from: null, located: true });
  });

  it('is its pin once its outline took the coordinate, so the card keeps its map', async () => {
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, $1, 'outline', ST_GeomFromText($2, 4326), '{way/98860001}', 'local', now()
         FROM source_records r WHERE r.experience_id = $1 AND r.source_id = 9`,
      [SQUARE, AREA],
    );
    const shown = await card();
    expect(shown.located).toBe(false);
    expect(shown.pin_from).toBe('outline');
    expect(shown.latitude).toBeCloseTo(45.7575, 3);
    expect(shown.longitude).toBeCloseTo(4.8322, 2);
  });

  it('says a line pins it, never the outline it also holds, as the shape picks the pin (ADR-0218)', async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'A bridge (card fixture)', ST_SetSRID(ST_MakePoint(-3.3885, 56.0005), 4326))`,
      [BRIDGE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state)
       SELECT $1, s.kind_id, s.id, CASE s.id WHEN 8 THEN $2 ELSE $3 END, CASE s.id WHEN 8 THEN 'bridge' END, 'pending'
         FROM experience_sources s WHERE s.id IN (1, 8)`,
      [BRIDGE, BRIDGE_ITEM, SITE_REF],
    );
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, $1, CASE r.source_id WHEN 8 THEN 'line' ELSE 'outline' END,
              ST_GeomFromText(CASE r.source_id WHEN 8 THEN $2 ELSE $3 END, 4326),
              CASE r.source_id WHEN 8 THEN '{way/98870001}'::text[] ELSE '{relation/98870002}'::text[] END, 'local', now()
         FROM source_records r WHERE r.experience_id = $1`,
      [BRIDGE, DECK, SITE],
    );
    const ground = await pool.query<{ shape: string; outlined: boolean; lined: boolean }>(
      'SELECT shape, boundary IS NOT NULL AS outlined, path IS NOT NULL AS lined FROM experiences WHERE id = $1',
      [BRIDGE],
    );
    expect(ground.rows[0]).toEqual({ shape: 'line', outlined: true, lined: true });
    const shown = await card(BRIDGE);
    expect(shown.located).toBe(false);
    expect(shown.pin_from).toBe('line');
  });
});

describe('which regions a review card names (#2830)', () => {
  // Place Bellecour counts in a region of a world view readers see and in one
  // of a view being prepared for publication, which only an admin may see.
  const SHOWN_VIEW = 98860;
  const HIDDEN_VIEW = 98861;

  async function regionLists(): Promise<Record<string, string[] | null>> {
    const result = await pool.query<Record<string, string[] | null>>(
      `SELECT x.region_names, x.top_region_names, x.every_region_names, x.every_top_region_names
         FROM (SELECT ${objectContextSelectSql('e')} FROM experiences e WHERE e.id = $1) x`,
      [SQUARE],
    );
    return result.rows[0];
  }

  it('names a curator the regions of the views readers see, and an admin every view\'s', async () => {
    await pool.query(
      `INSERT INTO world_views (id, name, is_default, is_public)
       VALUES ($1, 'France by region (card fixture)', false, true), ($2, 'France, being prepared (card fixture)', false, false)`,
      [SHOWN_VIEW, HIDDEN_VIEW],
    );
    try {
      await pool.query(
        `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf)
         VALUES ($1, $2, 'Auvergne-Rhône-Alpes', NULL, true), ($3, $4, 'Lyonnais', NULL, true)`,
        [SHOWN_VIEW, SHOWN_VIEW, HIDDEN_VIEW, HIDDEN_VIEW],
      );
      await pool.query(
        "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'auto'), ($1, $3, 'auto')",
        [SQUARE, SHOWN_VIEW, HIDDEN_VIEW],
      );
      expect(await regionLists()).toEqual({
        region_names: ['Auvergne-Rhône-Alpes'],
        top_region_names: ['Auvergne-Rhône-Alpes'],
        every_region_names: ['Auvergne-Rhône-Alpes', 'Lyonnais'],
        every_top_region_names: ['Auvergne-Rhône-Alpes', 'Lyonnais'],
      });
    } finally {
      await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[SHOWN_VIEW, HIDDEN_VIEW]]);
    }
  });
});
