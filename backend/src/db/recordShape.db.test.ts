import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { hasPinSql, shownByPartsSql } from './readerPredicates.js';

/**
 * A record states its shape (ADR-0218 decisions 1, 2 and 4), against
 * PostgreSQL: the five records the decision is checked on are each stored as
 * what they are, and the ground's constraints (`experiences_shape_holds`,
 * `experiences_pin_follows_shape`) refuse a row that cannot stand where its
 * shape says, and `experiences_pin_off_null_island` one at 0°, 0°. Each shape here is stated by a curator's pin, since
 * `place_ground()` settles an unpinned one by `default_shape()`; what gives a
 * record its shape by default is `defaultShape.db.test.ts`'s and
 * `componentParts.db.test.ts`'s.
 *
 * Everything is deleted before and after; the dependants cascade.
 */

const UFFIZI = 924001;
const SQUARE = 924002;
const CANAL = 924003;
const ARC = 924004;
const MATSURI = 924005;
const OTHER = 924010;
const CURATOR = '00000000-0000-4000-8000-000000924999';
/** A row's shape is refused by whichever of the ground's two constraints PostgreSQL checks first. */
const REFUSED = /experiences_(shape_holds|pin_follows_shape)/;
let curatorId: number;

const POINT = "ST_SetSRID(ST_MakePoint(11.2553, 43.7678), 4326)";
const OUTLINE = "ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(51.6776, 32.6575), 4326)::geography, 150)::geometry)";
const LINE = "ST_Multi(ST_SetSRID(ST_MakeLine(ST_MakePoint(1.4194, 43.6116), ST_MakePoint(3.6945, 43.3400)), 4326))";

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id BETWEEN 924000 AND 924999');
}

/**
 * One row of `shape`, pinned by a curator, holding the geometry named: each an
 * SQL expression or NULL. An outline or a line is a view on the place's record
 * (ADR-0232 decision 2), so a row holding one is stored as a run makes it: at
 * a point on the drawing, then the view, then without the coordinate unless
 * one is named.
 */
async function store(id: number, name: string, shape: string | null, held: { location?: string; boundary?: string; path?: string } = {}) {
  const drawn = held.boundary ?? held.path;
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, shape, shape_pinned_by, shape_pinned_at, location)
     SELECT $1::int, s.id, 'Q' || $1::text || '001', $2, $3, $4, NOW(),
            ${held.location ?? (drawn ? `ST_PointOnSurface(${drawn})` : 'NULL')}
       FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, name, shape, curatorId],
  );
  if (!drawn) return;
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, 'Q' || $1::text || '001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id],
  );
  for (const [role, geom] of [['outline', held.boundary], ['line', held.path]] as const) {
    if (!geom) continue;
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, r.experience_id, $2, ${geom}, '{way/1}', 'local', NOW() FROM source_records r WHERE r.experience_id = $1`,
      [id, role],
    );
  }
  if (!held.location) await pool.query('UPDATE experiences SET location = NULL WHERE id = $1 AND location IS NOT NULL', [id]);
}

beforeAll(async () => {
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
});

beforeEach(clear);

afterAll(async () => {
  await clear();
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.end();
});

describe('a record states its shape (ADR-0218)', () => {
  it('stores the five records the decision is checked on, each as what it is', async () => {
    await store(UFFIZI, 'Uffizi Gallery', 'point', { location: POINT });
    await store(SQUARE, 'Naqsh-e Jahan Square', 'area', { boundary: OUTLINE });
    await store(CANAL, 'Canal du Midi', 'line', { path: LINE });
    await store(ARC, 'Struve Geodetic Arc', 'none');
    await store(MATSURI, 'Gion Matsuri', 'none');

    const held = await pool.query(
      `SELECT e.id, e.shape, e.location IS NOT NULL AS coordinate, e.boundary IS NOT NULL AS outline, e.path IS NOT NULL AS line
         FROM experiences e WHERE e.id BETWEEN 924000 AND 924999 ORDER BY e.id`,
    );
    expect(held.rows).toEqual([
      { id: UFFIZI, shape: 'point', coordinate: true, outline: false, line: false },
      { id: SQUARE, shape: 'area', coordinate: false, outline: true, line: false },
      { id: CANAL, shape: 'line', coordinate: false, outline: false, line: true },
      { id: ARC, shape: 'none', coordinate: false, outline: false, line: false },
      { id: MATSURI, shape: 'none', coordinate: false, outline: false, line: false },
    ]);
  });

  it('is a point where nothing states a shape', async () => {
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location)
       SELECT $1, s.id, 'Q924001001', 'Uffizi Gallery', ${POINT} FROM experience_sources s WHERE s.name = 'Art Museums'`, [UFFIZI],
    );
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [UFFIZI])).rows[0].shape).toBe('point');
  });

  it('keeps an area or a line its coordinate while it holds no outline or line, and a drawing on any shape', async () => {
    await store(SQUARE, 'Museum Island', 'area', { location: POINT });
    await store(CANAL, 'Ring of Kerry', 'line', { location: POINT });
    // Charles Bridge's line and a dig's outline on a point; an outline on a record of shape none.
    await store(UFFIZI, 'Charles Bridge', 'point', { location: POINT, path: LINE, boundary: OUTLINE });
    await store(ARC, 'Mausoleum of the First Qin Emperor', 'none', { boundary: OUTLINE });
    expect((await pool.query('SELECT count(*)::int AS n FROM experiences WHERE id BETWEEN 924000 AND 924999')).rows[0].n).toBe(4);
  });

  it.each([
    ['a point with no coordinate', 'point', {}],
    ['a point with only an outline', 'point', { boundary: OUTLINE }],
    ['an area with neither a coordinate nor an outline', 'area', {}],
    ['an area with only a line', 'area', { path: LINE }],
    ['a line with neither a coordinate nor a line', 'line', {}],
    ['a line with only an outline', 'line', { boundary: OUTLINE }],
  ])('refuses %s', async (_what, shape, held) => {
    await expect(store(OTHER, 'Refused fixture', shape, held)).rejects.toThrow(REFUSED);
  });

  it('refuses a shape outside the four, and a row with none stated', async () => {
    await expect(store(OTHER, 'Refused fixture', 'parts', { location: POINT })).rejects.toThrow(/experiences_shape_check/);
    await expect(store(OTHER, 'Refused fixture', null, { location: POINT })).rejects.toThrow(/null value in column "shape"/);
  });

  it('refuses the coordinate being taken off a point, and empties one put on a record of shape none', async () => {
    await store(UFFIZI, 'Uffizi Gallery', 'point', { location: POINT });
    await store(MATSURI, 'Gion Matsuri', 'none', { location: POINT });
    await expect(pool.query('UPDATE experiences SET location = NULL WHERE id = $1', [UFFIZI])).rejects.toThrow(REFUSED);
    await pool.query(`UPDATE experiences SET location = ${POINT} WHERE id = $1`, [MATSURI]);
    expect((await pool.query('SELECT location, pin FROM experiences WHERE id = $1', [MATSURI])).rows[0])
      .toEqual({ location: null, pin: null });
  });

  it('refuses a place at 0°, 0°, a point stored there or an area on its own outline written there (#2766)', async () => {
    const nullIsland = 'ST_SetSRID(ST_MakePoint(0, 0), 4326)';
    await expect(store(UFFIZI, 'Uffizi Gallery', 'point', { location: nullIsland }))
      .rejects.toThrow(/experiences_pin_off_null_island/);
    // Patan Durbar Square's case: an outline far from 0°, 0° does not take that coordinate away, so it would be the pin.
    await store(SQUARE, 'Naqsh-e Jahan Square', 'area', { boundary: OUTLINE });
    await expect(pool.query(`UPDATE experiences SET location = ${nullIsland} WHERE id = $1`, [SQUARE]))
      .rejects.toThrow(/experiences_pin_off_null_island/);
  });
});

describe('the predicates readers compose (ADR-0218 decision 11)', () => {
  it('finds a serial site shown by its parts with no pin, and a point with a pin', async () => {
    await store(UFFIZI, 'Uffizi Gallery', 'point', { location: POINT });
    await store(ARC, 'Struve Geodetic Arc', 'none');
    const asked = await pool.query(
      `SELECT e.id, ${shownByPartsSql('e')} AS shown_by_parts, ${hasPinSql('e')} AS has_pin
         FROM experiences e WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[UFFIZI, ARC]],
    );
    expect(asked.rows).toEqual([
      { id: UFFIZI, shown_by_parts: false, has_pin: true },
      { id: ARC, shown_by_parts: true, has_pin: false },
    ]);
  });
});
