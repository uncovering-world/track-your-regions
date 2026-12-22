import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { PART_POINTS_HELD_SQL } from './osm/partOutlines.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { writeComponentLines } from './componentLineWriter.js';

/**
 * A part of a serial site stands on the object its own outline was read from
 * when a kind's run writes it (`partNamedGround.ts`, #2652, #2816), against
 * PostgreSQL.
 *
 * The fixture is Panagia Chalkeon as the development catalogue held it: a part
 * of the Paleochristian and Byzantine Monuments of Thessaloniki, standing at the
 * list's point 1.5 km north-east of the church, while its Places of worship
 * record puts it on the church and an OpenStreetMap way carries both its
 * component reference and its item. Ids, references and items are the
 * fixture's own, deleted before and after.
 */

const SITE = 9456;
const ITEM = 'Q9456007';
const CHURCH = { lon: 22.943665, lat: 40.63679 };
const CHALKEON = { name: 'Church of Panagia Chalkeon', ref: '9456-007', lon: 22.9576666667, lat: 40.6444444444 };
const ROTUNDA = { name: 'Rotunda', ref: '9456-001', lon: 22.9527, lat: 40.6333 };

let heritage = 0;
let worship = 0;

const record = (at: { lon: number; lat: number } = CHURCH): ExperienceUpsertParams => ({
  sourceId: worship,
  externalId: ITEM,
  name: 'Panagia Chalkeon',
  nameLocal: { en: 'Panagia Chalkeon' },
  subtitle: 'Byzantine church in Thessaloniki',
  description: null,
  type: 'church',
  tags: [],
  ...at,
  imageUrl: null,
  metadata: { wikidataQid: ITEM },
});

async function partId(): Promise<number> {
  return (await pool.query<{ id: number }>(
    `SELECT pr.experience_id AS id FROM source_records pr
      WHERE pr.whole_id = $1 AND pr.source_id = 10 AND pr.external_id = $2`,
    [SITE, CHALKEON.ref],
  )).rows[0].id;
}

/** The church's walls as OpenStreetMap draws them, about 40 m across, read by the tags `tagRead`. */
async function outline(tagRead: string): Promise<void> {
  await pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
     SELECT r.id, r.experience_id, 'outline',
            ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, 20)::geometry),
            '{way/50445383}', $5, 'local', now()
       FROM source_records r WHERE r.whole_id = $1 AND r.source_id = 10 AND r.external_id = $2`,
    [SITE, CHALKEON.ref, CHURCH.lon, CHURCH.lat, tagRead],
  );
}

/** Where the place stands, how far from the church, and its Places of worship record's view. */
async function ground(id: number) {
  return (await pool.query<{ from_church: number; on_walls: boolean; reported_from_church: number }>(
    `SELECT ST_Distance(e.pin::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) AS from_church,
            ST_DWithin(e.pin::geography, (part_own_outline(e.id)).outline::geography, 1) AS on_walls,
            ST_Distance(r.reported_location::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) AS reported_from_church
       FROM experiences e JOIN source_records r ON r.experience_id = e.id AND r.source_id = $4
      WHERE e.id = $1`,
    [id, CHURCH.lon, CHURCH.lat, worship],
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
    `SELECT id, kind_id, name FROM experience_sources WHERE name IN ('UNESCO World Heritage Sites', 'Places of worship')`,
  );
  const unesco = sources.rows.find(row => row.name === 'UNESCO World Heritage Sites')!;
  heritage = unesco.id;
  worship = sources.rows.find(row => row.name === 'Places of worship')!.id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Monuments of Thessaloniki (fixture)', ST_SetSRID(ST_MakePoint(22.95, 40.64), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9456', 'auto', NOW())`,
    [SITE, unesco.kind_id, heritage],
  );
  await writeComponentLines(SITE, [CHALKEON, ROTUNDA], { syncLogId: null, sourceId: heritage });
  // The component-items pass binds the component's record to the item it found.
  await pool.query(
    'UPDATE source_records SET wikidata_items = ARRAY[$3] WHERE whole_id = $1 AND source_id = 10 AND external_id = $2',
    [SITE, CHALKEON.ref, ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a part stands on the object its own outline was read from (#2652, #2816)', () => {
  it('stands on the church its Places of worship record and the object agree on, with no curator question', async () => {
    // The church's record arrived and a curator passed it while the layer
    // held no outline: the part stood at the list's point, and readers saw it.
    const part = await partId();
    await upsertExperienceRecord(record(), { syncLogId: null });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND source_id = $2`,
      [part, worship],
    );
    expect((await ground(part)).from_church).toBeGreaterThan(1_000);
    await outline(`ref:whc=${CHALKEON.ref} wikidata=${ITEM}`);

    const outcome = await upsertExperienceRecord(record(), { syncLogId: null });

    expect(outcome.experienceId).toBe(part);
    const after = await ground(part);
    expect(after.from_church).toBeLessThan(25);
    expect(after.on_walls).toBe(true);
    // The record keeps the run's own view, and the gated source's move asks nobody.
    expect(after.reported_from_church).toBeLessThan(1);
    expect(outcome.changeSet.heldFields.map(field => field.field)).not.toContain('location');
    const moved = outcome.changeSet.changedFields.find(field => field.field === 'location');
    expect(moved).toMatchObject({ passedTheGate: 'named-object' });
    expect(outcome.groundMoved).toBe(true);

    // The next run finds it standing there and moves nothing.
    const again = await upsertExperienceRecord(record(), { syncLogId: null });
    expect(again.changeSet.changedFields.map(field => field.field)).not.toContain('location');
    expect((await ground(part)).from_church).toBeLessThan(25);
  });

  it('stands on the church on its arrival too, when the object is held already', async () => {
    const part = await partId();
    await outline(`ref:whc=${CHALKEON.ref} wikidata=${ITEM}`);

    const outcome = await upsertExperienceRecord(record(), { syncLogId: null });

    expect(outcome.experienceId).toBe(part);
    expect((await ground(part)).from_church).toBeLessThan(25);
    expect(outcome.changeSet.heldFields.map(field => field.field)).not.toContain('location');
  });

  it('stands on the object when the item states a point far off, the record keeping that point', async () => {
    // Suyab: the item states a point 5 km from the ruins the object outlines.
    const part = await partId();
    await outline(`ref:whc=${CHALKEON.ref} wikidata=${ITEM}`);
    const far = { lon: CHURCH.lon + 0.06, lat: CHURCH.lat };

    await upsertExperienceRecord(record(far), { syncLogId: null });

    const after = await ground(part);
    expect(after.on_walls).toBe(true);
    expect(after.from_church).toBeLessThan(25);
    expect(after.reported_from_church).toBeGreaterThan(4_000);

    // On a part readers see, a point the item moves farther still asks nobody, so it is accepted as the record's own (ADR-0287).
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND source_id = $2`,
      [part, worship],
    );
    await upsertExperienceRecord(record({ ...far, lon: far.lon + 0.01 }), { syncLogId: null });
    const { rows } = await pool.query(
      `SELECT ST_X(accepted_location) AS lon FROM source_records WHERE experience_id = $1 AND source_id = $2`, [part, worship],
    );
    expect(rows).toEqual([{ lon: far.lon + 0.01 }]);
  });

  it("stands on the church where an object names it by one id and the run's own view lies on its walls", async () => {
    // Nereditsa: the list's point 985 m off, the Places of worship record 17 m
    // from the church the object carrying the part's item outlines. The place
    // keeps the list's point against the contradicting view, and stands on the
    // walls by the view that agrees with the object, unasked though a reader
    // sees it.
    const part = await partId();
    await upsertExperienceRecord(record(), { syncLogId: null });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND source_id = $2`,
      [part, worship],
    );
    expect((await ground(part)).from_church).toBeGreaterThan(1_000);
    await outline(`ref:whc=${CHALKEON.ref}`);

    const outcome = await upsertExperienceRecord(record(), { syncLogId: null });

    const after = await ground(part);
    expect(after.on_walls).toBe(true);
    expect(after.from_church).toBeLessThan(1);
    expect(outcome.changeSet.changedFields.find(field => field.field === 'location'))
      .toMatchObject({ passedTheGate: 'named-object' });
    expect((await pool.query(PART_POINTS_HELD_SQL)).rows.filter(row => row.part_id === part)).toEqual([]);
  });

  it('keeps its point where an object names it by one id over 500 m from every point a source gives, and the check names it by its pin', async () => {
    // Binarowa: the church lies 907 m from the list's point and 592 m from its item's.
    const part = await partId();
    await outline(`ref:whc=${CHALKEON.ref}`);
    const far = { lon: CHURCH.lon + 0.06, lat: CHURCH.lat };

    const outcome = await upsertExperienceRecord(record(far), { syncLogId: null });

    expect((await ground(part)).from_church).toBeGreaterThan(1_000);
    expect(outcome.changeSet.changedFields.map(field => field.field)).not.toContain('location');
    const held = (await pool.query<{ part_id: number; ref: string; why: string; metres: number }>(
      PART_POINTS_HELD_SQL,
    )).rows.filter(row => row.part_id === part);
    expect(held).toEqual([expect.objectContaining({ ref: 'way/50445383', why: 'far' })]);
    expect(held[0].metres).toBeGreaterThan(1_000);
  });

  it('keeps a coordinate a curator claimed on the part', async () => {
    const part = await partId();
    await outline(`ref:whc=${CHALKEON.ref} wikidata=${ITEM}`);
    await pool.query(
      `UPDATE experiences SET curated_fields = array_append(curated_fields, 'location') WHERE id = $1`,
      [part],
    );

    await upsertExperienceRecord(record(), { syncLogId: null });

    expect((await ground(part)).from_church).toBeGreaterThan(1_000);
  });
});
