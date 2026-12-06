import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { writeComponentLines } from '../services/sync/componentLineWriter.js';
import { pool } from './index.js';

/**
 * The point a part of a serial site holding no coordinate is tested and
 * placed by (`place_reference_point()`, `db/init/08-ground.sql`), against
 * PostgreSQL: where `part_stands_at()` stands the point its kind record gives
 * it, as the kind's run asks it (ADR-0244 decision 1, #2652).
 *
 * The fixture is Suyab as the development catalogue held it: a part of the
 * Silk Roads standing on its own outline, the ruins at Ak-Beshim, which an
 * OpenStreetMap way names by both its component reference and its item; the
 * list's point lies on the ruins, and its Archaeology record states a point
 * 5 km east of them. Ids, references and items are the fixture's own, deleted
 * before and after.
 */

const SITE = 9457;
const ITEM = 'Q9457008';
const SUYAB = { name: 'Suyab', ref: '9457-008', lon: 75.20333, lat: 42.80194 };
const NAVEKAT = { name: 'Navekat', ref: '9457-009', lon: 74.99, lat: 42.88 };
/** The Archaeology record's point, 5 km east of the ruins. */
const EAST = { lon: 75.2667, lat: 42.8 };
/** A point on the ruins 150 m north of the list's point. */
const ON_RUINS = { lon: 75.20333, lat: 42.80329 };

let archaeology = { id: 0, kind: 0 };

const at = (point: { lon: number; lat: number }) =>
  `ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}), 4326)`;

async function partId(): Promise<number> {
  return (await pool.query<{ id: number }>(
    `SELECT r.experience_id AS id FROM source_records r
      WHERE r.whole_id = $1 AND r.source_id = 10 AND r.external_id = $2`,
    [SITE, SUYAB.ref],
  )).rows[0].id;
}

/** The ruins as the way draws them, 350 m around the list's point (38 ha), read by the tags `tagRead`. */
async function outline(tagRead: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
     SELECT r.id, r.experience_id, 'outline', ST_Multi(ST_Buffer(${at(SUYAB)}::geography, 350)::geometry),
            '{way/1159578900}', $3, 'local', now()
       FROM source_records r WHERE r.whole_id = $1 AND r.source_id = 10 AND r.external_id = $2`,
    [SITE, SUYAB.ref, tagRead],
  );
}

/** The part's Archaeology record, stating `point`, as the kind's run writes it. */
async function kindRecord(part: number, point: { lon: number; lat: number }): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_location)
     VALUES ($1, $2, $3, $4, 'auto', NOW(), ${at(point)})`,
    [part, archaeology.kind, archaeology.id, ITEM],
  );
}

/** The place's shape and coordinate, and its reference point's distance from the ruins and from `point`. */
async function ground(part: number, point: { lon: number; lat: number }) {
  return (await pool.query<{ shape: string; located: boolean; off_ruins: number; from_point: number }>(
    `SELECT e.shape, e.location IS NOT NULL AS located,
            ST_Distance(ref.point::geography, (part_own_outline(e.id)).outline::geography) AS off_ruins,
            ST_Distance(ref.point::geography, ${at(point)}::geography) AS from_point
       FROM experiences e
      CROSS JOIN LATERAL (SELECT place_reference_point(e.id, e.claimed_location) AS point) ref
      WHERE e.id = $1`,
    [part],
  )).rows[0];
}

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences
      WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)
         OR id IN (SELECT experience_id FROM source_records WHERE external_id = $2)`,
    [SITE, ITEM],
  );
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

beforeEach(async () => {
  await clear();
  const sources = await pool.query<{ id: number; kind_id: number; name: string }>(
    `SELECT id, kind_id, name FROM experience_sources WHERE name IN ('UNESCO World Heritage Sites', 'Archaeology')`,
  );
  const unesco = sources.rows.find(row => row.name === 'UNESCO World Heritage Sites')!;
  const found = sources.rows.find(row => row.name === 'Archaeology')!;
  archaeology = { id: found.id, kind: found.kind_id };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Silk Roads (fixture)', ${at({ lon: 75.1, lat: 42.84 })})`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9457', 'auto', NOW())`,
    [SITE, unesco.kind_id, unesco.id],
  );
  await writeComponentLines(SITE, [SUYAB, NAVEKAT], { syncLogId: null, sourceId: unesco.id });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a part's reference point is where it stands on its own outline (ADR-0244, #2652)", () => {
  it('stands on the ruins both ids name, not at the kind record 5 km off, and stays an area', async () => {
    const part = await partId();
    await outline(`ref:whc=${SUYAB.ref} wikidata=${ITEM}`);
    expect(await ground(part, EAST)).toMatchObject({ shape: 'area', located: false });

    // The kind record's arrival settles the place's shape again from its reference point.
    await kindRecord(part, EAST);
    await pool.query('UPDATE experiences SET shape = shape WHERE id = $1', [part]);

    const after = await ground(part, EAST);
    expect(after.off_ruins).toBeLessThan(1);
    expect(after.from_point).toBeGreaterThan(4_000);
    expect(after).toMatchObject({ shape: 'area', located: false });
  });

  it("keeps the kind record's point where it lies on the ruins", async () => {
    const part = await partId();
    await outline(`ref:whc=${SUYAB.ref} wikidata=${ITEM}`);

    await kindRecord(part, ON_RUINS);

    const after = await ground(part, ON_RUINS);
    expect(after.from_point).toBeLessThan(0.01);
    expect(after).toMatchObject({ shape: 'area', located: false });
  });

  it("keeps the kind record's point 5 km off where only one id names the ruins", async () => {
    // Past 500 m one id does not tell the part from a copy of its tag: the
    // part stays at the point its kind gives it, a point, for a person to look at.
    const part = await partId();
    await outline(`ref:whc=${SUYAB.ref}`);

    await kindRecord(part, EAST);

    const after = await ground(part, EAST);
    expect(after.from_point).toBeLessThan(0.01);
    expect(after.shape).toBe('point');
  });
});
