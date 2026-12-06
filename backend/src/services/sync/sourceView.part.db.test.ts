import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { writeComponentLines } from './componentLineWriter.js';

/**
 * A serial site's part keeps what UNESCO says of it when a kind's run reaches
 * it (#2061), against PostgreSQL: the part's record in its site is UNESCO's
 * view of the part, and the views that contradict a field are decided in SQL.
 *
 * The fixture is the Roman Cologne components of the Lower German Limes
 * (1631-076 and 1631-077 on the list, here under the fixture's own numbers)
 * as the World Heritage run leaves them: the site parted into the Praetorium
 * and the Deutz fort, the Praetorium's record bound to the item of Roman
 * Cologne as a whole. An Archaeology run then reads that item, with the
 * city's name and a coordinate 140 m away. Ids and items are the fixture's
 * own, deleted before and after. Which view the part then shows is a
 * curator's question (`viewChoices.part.db.test.ts`, #2063). A part that
 * stands on its own outline holds no coordinate to keep against UNESCO's
 * (#2766).
 */

const SITE = 9490;
const ITEM = 'Q9490001';
const PRAETORIUM = { name: 'Köln-Praetorium', ref: '9490-076', lon: 6.9588889, lat: 50.9380528 };
const DEUTZ = { name: 'Köln-Deutz', ref: '9490-077', lon: 6.9709, lat: 50.9364 };
const PICTURE = 'https://commons.wikimedia.org/wiki/Special:FilePath/Cologne-fixture-kapitol.jpg';

let heritage = 0;
let archaeology = 0;
let squares = 0;

const record = (): ExperienceUpsertParams => ({
  sourceId: archaeology,
  externalId: ITEM,
  name: 'Colonia Claudia Ara Agrippinensium',
  nameLocal: { en: 'Colonia Claudia Ara Agrippinensium' },
  subtitle: 'Roman colony on the Rhine',
  description: null,
  type: null,
  tags: [],
  lon: PRAETORIUM.lon + 0.002,
  lat: PRAETORIUM.lat,
  imageUrl: PICTURE,
  metadata: { wikidataQid: ITEM, imageCredit: { artist: 'Fixture photographer', license: 'CC BY-SA 4.0' } },
});

async function praetorium(): Promise<{ id: number; name: string; subtitle: string | null; image_url: string | null; lon: number }> {
  return (await pool.query(
    `SELECT e.id, e.name, e.subtitle, e.image_url, ST_X(e.location) AS lon
       FROM experience_parts p JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
      WHERE p.whole_id = $1 AND pr.external_id = $2`,
    [SITE, PRAETORIUM.ref],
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
    `SELECT id, kind_id, name FROM experience_sources WHERE name IN ('UNESCO World Heritage Sites', 'Archaeology', 'Squares & streets')`,
  );
  const unesco = sources.rows.find(row => row.name === 'UNESCO World Heritage Sites')!;
  heritage = unesco.id;
  archaeology = sources.rows.find(row => row.name === 'Archaeology')!.id;
  squares = sources.rows.find(row => row.name === 'Squares & streets')!.id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Frontiers of the Roman Empire – The Lower German Limes (fixture)', ST_SetSRID(ST_MakePoint(6.96, 50.94), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9490', 'auto', NOW())`,
    [SITE, unesco.kind_id, heritage],
  );
  await writeComponentLines(SITE, [PRAETORIUM, DEUTZ], { syncLogId: null, sourceId: heritage });
  // The component-items pass binds the component's record to the item it found.
  await pool.query(
    'UPDATE source_records SET wikidata_items = ARRAY[$3] WHERE whole_id = $1 AND source_id = 10 AND external_id = $2',
    [SITE, PRAETORIUM.ref, ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a serial site's part keeps UNESCO's view of it (#2061)", () => {
  it("keeps the component's name and point when a kind's run joins the part, and records the run's view", async () => {
    const part = await praetorium();

    const outcome = await upsertExperienceRecord(record(), { syncLogId: null });

    expect(outcome.experienceId).toBe(part.id);
    // Still a component of its site, under its record in it.
    const component = await pool.query<{ reason: string; external_id: string }>(
      `SELECT p.reason, rec.external_id FROM experience_parts p
         JOIN source_records rec ON rec.experience_id = p.part_id AND rec.whole_id = p.whole_id AND rec.source_id = 10
        WHERE p.part_id = $1 AND p.whole_id = $2`,
      [part.id, SITE],
    );
    expect(component.rows).toEqual([{ reason: 'component', external_id: PRAETORIUM.ref }]);
    const stored = await praetorium();
    expect(stored.name).toBe('Köln-Praetorium');
    expect(stored.lon).toBeCloseTo(PRAETORIUM.lon, 6);
    const view = await pool.query<{ name: string }>(
      'SELECT reported_name AS name FROM source_records WHERE experience_id = $1 AND source_id = $2',
      [part.id, archaeology],
    );
    expect(view.rows[0].name).toBe('Colonia Claudia Ara Agrippinensium');
  });

  it('keeps them once the membership is published, while the fields UNESCO does not hold reach the part', async () => {
    const part = await praetorium();
    await upsertExperienceRecord(record(), { syncLogId: null });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [part.id, archaeology],
    );

    const outcome = await upsertExperienceRecord(record(), { syncLogId: null });

    const stored = await praetorium();
    expect(stored.name).toBe('Köln-Praetorium');
    expect(stored.lon).toBeCloseTo(PRAETORIUM.lon, 6);
    expect(stored.subtitle).toBe('Roman colony on the Rhine');
    expect(stored.image_url).toBe(PICTURE);
    const proposed = [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].map(f => f.field);
    expect(proposed).not.toContain('name');
    expect(proposed).not.toContain('location');
  });
});

describe('a part standing on its own outline holds no coordinate after a run whose coordinate UNESCO contradicts (#2766)', () => {
  // Patan Durbar Square on the development catalogue: a square, a component of the
  // Kathmandu Valley, whose outline arrived from the OpenStreetMap layer while its
  // Squares & streets record was still pending, and whose run's point stands 67 m from
  // the list's. The coordinate the place does not hold is no 0°, 0° to keep.
  const square = (): ExperienceUpsertParams => ({ ...record(), sourceId: squares, type: 'square' });

  it('takes no 0°, 0°: the pin stays on the outline', async () => {
    const part = await praetorium();
    await upsertExperienceRecord(square(), { syncLogId: null });
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
       SELECT r.id, r.experience_id, 'outline',
              ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 300)::geometry),
              '{way/1}', 'local', now()
         FROM source_records r WHERE r.experience_id = $1 AND r.source_id = $2`,
      [part.id, squares, PRAETORIUM.lon, PRAETORIUM.lat],
    );
    const ground = async () => (await pool.query<{ shape: string; location: string | null; pin: string; on_outline: boolean }>(
      `SELECT shape, ST_AsText(location) AS location, ST_AsText(pin) AS pin, ST_Intersects(pin, boundary) AS on_outline
         FROM experiences WHERE id = $1`,
      [part.id],
    )).rows[0];
    const before = await ground();
    expect(before).toMatchObject({ shape: 'area', location: null, on_outline: true });

    await upsertExperienceRecord(square(), { syncLogId: null });

    const after = await ground();
    expect(after.pin).not.toBe('POINT(0 0)');
    expect(after).toMatchObject({ shape: 'area', location: null, on_outline: true });
  });
});
