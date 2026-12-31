import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { writeRefusedOutlines, type RefusedOutline } from './refusedOutlines.js';

/**
 * The outline a site Archaeology refuses keeps (ADR-0236), against PostgreSQL.
 *
 * Shaped on the places run 1163 left without one (#2759): the Temple of Peace
 * in Rome, refused below the world bars and shown in Places of worship, whose
 * ruin's area the run reads again; a refused dig no other kind admits, which
 * held an outline from the days it was admitted; one another kind admits that
 * this run did not judge; one the map now draws no area for; and one the run
 * admits again, whose record the sweep has not restored yet. Fixture numbers
 * and items, not real ones; everything is deleted before and after.
 */

const TEMPLE = 9940;
const ALONE = 9941;
const UNJUDGED = 9942;
const BARE = 9943;
const AGAIN = 9944;
const PLACES = [TEMPLE, ALONE, UNJUDGED, BARE, AGAIN];
const ARCHAEOLOGY = 5;
const WORSHIP = 4;
const READ_AT = '2026-12-01T00:00:00.000Z';
const item = (place: number) => `Q${place}05`;

const square = (lon: number, lat: number, d: number) =>
  `POLYGON((${lon} ${lat}, ${lon + d} ${lat}, ${lon + d} ${lat + d}, ${lon} ${lat + d}, ${lon} ${lat}))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/** A place with its Archaeology record refused, and a Places of worship record admitted where `worship` says. */
async function place(id: number, worship: boolean): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.4875, 41.8925), 4326))`,
    [id, `Refused outline fixture ${id}`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, admission, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'site', 'refused', 'auto', NOW() FROM experience_sources s WHERE s.id = $3`,
    [id, item(id), ARCHAEOLOGY],
  );
  if (!worship) return;
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, NULL, 'verified', NOW() FROM experience_sources s WHERE s.id = $3`,
    [id, `Q${id}04`, WORSHIP],
  );
}

/** An outline already held on the place's Archaeology record, from an earlier read. */
async function held(id: number): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     SELECT r.id, $1, 'outline', ST_Multi(ST_GeomFromText($2, 4326)), '{way/99400099}', 'local', now()
       FROM source_records r WHERE r.experience_id = $1 AND r.source_id = $3`,
    [id, square(12.487, 41.892, 0.001), ARCHAEOLOGY],
  );
}

/** The objects each fixture place's Archaeology outline was read from, and whether the place shows an outline. */
async function outlines(): Promise<Array<{ id: number; refs: string[] | null; outlined: boolean }>> {
  const result = await pool.query<{ id: number; refs: string[] | null; outlined: boolean }>(
    `SELECT e.id, g.object_refs AS refs, e.boundary IS NOT NULL AS outlined
       FROM experiences e
       LEFT JOIN (record_geometries g JOIN source_records r ON r.id = g.record_id AND r.source_id = $2)
              ON g.experience_id = e.id AND g.role = 'outline'
      WHERE e.id = ANY($1::int[]) ORDER BY e.id`,
    [PLACES, ARCHAEOLOGY],
  );
  return result.rows;
}

const outline = (id: number, extent: RefusedOutline['extent']): RefusedOutline => ({ qid: item(id), extent, readAt: READ_AT, door: 'local' });

beforeEach(async () => {
  await clear();
  await place(TEMPLE, true);
  await place(ALONE, false);
  await place(UNJUDGED, true);
  await place(BARE, true);
  await place(AGAIN, false);
  for (const id of [ALONE, UNJUDGED, BARE, AGAIN]) await held(id);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the outline of a site Archaeology refuses (ADR-0236)', () => {
  it('writes the area read for a refused site another kind admits, as the Temple of Peace in Places of worship', async () => {
    const changed = await writeRefusedOutlines(pool, [
      outline(TEMPLE, { ref: 'relation/1841167', wkt: square(12.4868, 41.8920, 0.0008), tags: { name: 'Tempio della Pace' } }),
      outline(BARE, null),
    ], { door: 'local', admitted: [item(AGAIN)] });

    expect(changed.filter((id) => PLACES.includes(id))).toEqual([TEMPLE, ALONE, BARE]);
    expect(await outlines()).toEqual([
      // Read now, and shown by the place a visitor sees in Places of worship.
      { id: TEMPLE, refs: ['relation/1841167'], outlined: true },
      // No other kind admits it: it holds none, as a refused record does.
      { id: ALONE, refs: null, outlined: false },
      // Not judged this run, and admitted elsewhere: the outline last read stays.
      { id: UNJUDGED, refs: ['way/99400099'], outlined: true },
      // Judged, and the map draws no area around it any more.
      { id: BARE, refs: null, outlined: false },
      // Admitted by this run, though still refused until the sweep: its outline is the item writer's.
      { id: AGAIN, refs: ['way/99400099'], outlined: true },
    ]);
    const stamp = await pool.query<{ door: string; read_at: Date }>(
      `SELECT g.door, g.read_at FROM record_geometries g WHERE g.experience_id = $1`, [TEMPLE],
    );
    expect(stamp.rows).toEqual([{ door: 'local', read_at: new Date(READ_AT) }]);
  });

  it('writes none for a refused site no other kind admits, though the map draws its area', async () => {
    await writeRefusedOutlines(pool, [outline(ALONE, { ref: 'way/99410001', wkt: square(12.4868, 41.8920, 0.0008), tags: { name: 'Tempio della Pace' } })], {
      door: 'local', admitted: [],
    });
    expect((await outlines()).find((row) => row.id === ALONE)).toEqual({ id: ALONE, refs: null, outlined: false });
  });

  it('keeps the area of a refused site another kind admits while its relation is broken on OpenStreetMap (#3876)', async () => {
    const temple = { ref: 'relation/994400002', wkt: square(12.4868, 41.8920, 0.0008), tags: { name: 'Tempio della Pace' } };
    await writeRefusedOutlines(pool, [outline(TEMPLE, temple)], { door: 'local', admitted: [item(AGAIN)] });
    await pool.query(`INSERT INTO osm_objects (osm_type, osm_id, tags) VALUES ('R', 994400002, '{"type": "multipolygon"}')`);
    try {
      const kept = await writeRefusedOutlines(pool, [outline(TEMPLE, null)], { door: 'local', admitted: [item(AGAIN)] });
      expect(kept).not.toContain(TEMPLE);
      expect((await outlines()).find((row) => row.id === TEMPLE)).toEqual({ id: TEMPLE, refs: ['relation/994400002'], outlined: true });
    } finally {
      await pool.query("DELETE FROM osm_objects WHERE osm_type = 'R' AND osm_id = 994400002");
    }
    expect(await writeRefusedOutlines(pool, [outline(TEMPLE, null)], { door: 'local', admitted: [item(AGAIN)] })).toContain(TEMPLE);
  });

  it('answers no change when it writes the same area again', async () => {
    const temple = [outline(TEMPLE, { ref: 'relation/1841167', wkt: square(12.4868, 41.8920, 0.0008), tags: { name: 'Tempio della Pace' } })];
    await writeRefusedOutlines(pool, temple, { door: 'local', admitted: [item(AGAIN)] });
    const again = await writeRefusedOutlines(pool, temple, { door: 'local', admitted: [item(AGAIN)] });
    expect(again.filter((id) => PLACES.includes(id))).toEqual([]);
  });
});
