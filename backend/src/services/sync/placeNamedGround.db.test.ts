import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';

/**
 * A place stands on the outline it shows where the outline's object carries
 * the place's own name (`place_own_outline()`, `place_stands_at()`, ADR-0352),
 * against PostgreSQL.
 *
 * The fixture is Ayla as the development catalogue held it: Wikidata's point at
 * a border crossing, 4.4 km from the ruins on Aqaba's waterfront, which
 * OpenStreetMap draws and names. The item is the fixture's own, deleted before
 * and after.
 */

const ITEM = 'Q9458001';
const POINT = { lon: 34.9790, lat: 29.5680 };
/** Metres in one degree of longitude at this latitude, near enough for a fixture's distances. */
const LON_METRES = 96_900;
const LAT_METRES = 110_850;

let archaeology = 0;

/** A rectangle of `width` by `height` metres whose nearest side lies `east` metres east of the source's point. */
function rectangle(east: number, width: number, height: number): string {
  const west = POINT.lon + east / LON_METRES;
  const right = west + width / LON_METRES;
  const south = POINT.lat - height / 2 / LAT_METRES;
  const north = POINT.lat + height / 2 / LAT_METRES;
  return `((${west} ${south}, ${right} ${south}, ${right} ${north}, ${west} ${north}, ${west} ${south}))`;
}
/** Under a hectare, 4.4 km off; and over one. */
const SMALL = `POLYGON${rectangle(4_400, 50, 50)}`;
const LARGE = `POLYGON${rectangle(4_400, 200, 200)}`;

const record = (wkt: string | null, tags: Record<string, string> | null, changes: Partial<ExperienceUpsertParams> = {}): ExperienceUpsertParams => ({
  sourceId: archaeology, externalId: ITEM, name: 'Ayla', nameLocal: { en: 'Ayla' }, subtitle: null, description: null,
  type: 'site', tags: [], ...POINT, imageUrl: null, readsExtents: true, boundaryWkt: wkt, boundaryTags: tags,
  metadata: {
    wikidataQid: ITEM,
    osm: { verdict: 'ruin', object: 'way/9458', tag: 'historic=archaeological_site', extentFrom: wkt ? 'way/9458' : null, readAt: '2026-12-30T09:00:00.000Z', door: 'local' },
  },
  ...changes,
});
const run = (...args: Parameters<typeof record>) => upsertExperienceRecord(record(...args), { syncLogId: null });

/** Where the place stands: its shape, whether it holds a coordinate, how far its pin lies from the source's point and from its outline. */
async function ground() {
  const { rows: [row] } = await pool.query<{ shape: string; holds_point: boolean; moved: number; off_outline: number | null }>(
    `SELECT e.shape, e.location IS NOT NULL AS holds_point,
            ST_Distance(e.pin::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography) AS moved,
            ST_Distance(e.pin::geography, e.boundary::geography) AS off_outline
       FROM experiences e JOIN source_records r ON r.experience_id = e.id WHERE r.external_id = $1`, [ITEM, POINT.lon, POINT.lat],
  );
  return row;
}
/** A point `metres` east of the source's. */
const eastOf = (metres: number) => ({ lon: POINT.lon + metres / LON_METRES, lat: POINT.lat });
const placeSql = '(SELECT experience_id FROM source_records WHERE external_id = $1)';
/** The run's change of the place's coordinate, or none. */
const move = (outcome: Awaited<ReturnType<typeof run>>) => [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields]
  .find(field => field.field === 'location');
const stays = { shape: 'point', holds_point: true, moved: 0 };

const clear = () => pool.query(
  'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = $1)', [ITEM],
);

beforeEach(async () => {
  await clear();
  archaeology = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Archaeology'")).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a place stands on the outline that carries its name (ADR-0352)', () => {
  it('stands on one under a hectare as a point, at any distance, and its next run finds it there', async () => {
    await run(SMALL, { name: 'آيلة', 'name:en': 'Ayla' });

    const after = await ground();
    expect(after).toMatchObject({ shape: 'point', holds_point: true, off_outline: 0 });
    expect(after.moved).toBeGreaterThan(4_000);
    // The record keeps the source's own point.
    expect((await pool.query(
      'SELECT ST_X(reported_location) AS lon, ST_Y(reported_location) AS lat FROM source_records WHERE external_id = $1', [ITEM],
    )).rows).toEqual([POINT]);

    const again = await run(SMALL, { name: 'آيلة', 'name:en': 'Ayla' });
    expect([...again.changeSet.changedFields, ...again.changeSet.heldFields].map(field => field.field)).not.toContain('location');
    expect(await ground()).toEqual(after);
  });

  it('is an area on one of a hectare or more', async () => {
    await run(LARGE, { name: 'Ayla' });
    const after = await ground();
    expect(after).toMatchObject({ shape: 'area', holds_point: false, off_outline: 0 });
    expect(after.moved).toBeGreaterThan(4_000);
  });

  it('stands on the piece nearest the point of the source', async () => {
    await run(`MULTIPOLYGON(${rectangle(9_000, 60, 60)}, ${rectangle(2_000, 40, 40)})`, { name: 'Ayla' });
    const { off_outline, moved } = await ground();
    expect(off_outline).toBe(0);
    expect(moved).toBeGreaterThan(1_900);
    expect(moved).toBeLessThan(2_200);
  });

  it('stays at the point beside an outline of another name, of a name that only says where, or of none', async () => {
    const others: Array<Record<string, string>> = [{ name: 'Aqaba Fort' }, { name: 'Byzantine church, Ayla' }, { historic: 'ruins' }];
    for (const tags of others) {
      await run(LARGE, tags);
      expect(await ground()).toMatchObject(stays);
    }
  });

  it("moves with the outline's name", async () => {
    await run(SMALL, { name: 'Aqaba Fort' });
    expect(await ground()).toMatchObject(stays);
    await run(SMALL, { name: 'Ayla' });
    expect(await ground()).toMatchObject({ off_outline: 0 });
    await run(SMALL, { name: 'Aqaba Fort' });
    expect(await ground()).toMatchObject(stays);
  });

  it("moves with the place's name", async () => {
    await run(SMALL, { name: 'Ayla' });
    // The source calls it otherwise by now, and a curator's name alone keeps it on the outline.
    await pool.query("UPDATE experiences SET name_local = '{}', curated_fields = '{name}' WHERE id = (SELECT experience_id FROM source_records WHERE external_id = $1)", [ITEM]);
    await pool.query("UPDATE source_records SET reported_name = 'Berenice', accepted_name = 'Berenice' WHERE external_id = $1", [ITEM]);
    expect(await ground()).toMatchObject({ off_outline: 0 });
    const setName = (name: string) => pool.query(
      'UPDATE experiences SET name = $2 WHERE id = (SELECT experience_id FROM source_records WHERE external_id = $1)', [ITEM, name],
    );
    await setName('Elath');
    expect(await ground()).toMatchObject(stays);
    await setName('Ayla');
    expect(await ground()).toMatchObject({ off_outline: 0 });
  });

  it('takes a name no one has accepted yet for none of its own', async () => {
    const other = { name: 'Berenice', nameLocal: { en: 'Berenice' } };
    await run(SMALL, { name: 'Ayla' }, other);
    await pool.query("UPDATE source_records SET reported_name = 'Ayla' WHERE external_id = $1", [ITEM]);
    await pool.query(`SELECT settle_shown_values(ARRAY[${placeSql}])`, [ITEM]);
    expect(await ground()).toMatchObject(stays);
  });

  it("moves with the place's name in another language", async () => {
    await run(SMALL, { name: 'آيلة' });
    expect(await ground()).toMatchObject(stays);
    const inArabic = (names: string) => pool.query(`UPDATE experiences SET name_local = $2 WHERE id = ${placeSql}`, [ITEM, names]);
    await inArabic('{"en": "Ayla", "ar": "آيلة"}');
    expect(await ground()).toMatchObject({ off_outline: 0 });
    await inArabic('{"en": "Ayla"}');
    expect(await ground()).toMatchObject(stays);
  });

  it('leaves the outline for a line of its own, and stands on it again once the line is gone', async () => {
    await run(SMALL, { name: 'Ayla' });
    expect(await ground()).toMatchObject({ off_outline: 0 });
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
       SELECT r.id, r.experience_id, 'line', ST_SetSRID(ST_GeomFromText($2), 4326), '{way/9459}', NULL, 'local', now()
         FROM source_records r WHERE r.external_id = $1`,
      [ITEM, `MULTILINESTRING((${POINT.lon} ${POINT.lat}, ${POINT.lon} ${POINT.lat + 0.001}))`],
    );
    expect(await ground()).toMatchObject(stays);

    await pool.query(`DELETE FROM record_geometries WHERE role = 'line' AND experience_id = ${placeSql}`, [ITEM]);
    expect(await ground()).toMatchObject({ shape: 'point', off_outline: 0 });
  });

  it('asks nobody about a move the rule makes, and holds one the source makes beside the outline', async () => {
    // The source's point is 240 m short of the outline, near enough to stay, and 265 m from the pin the rule gives.
    await run(SMALL, { name: 'Ayla' }, eastOf(4_160));
    await pool.query("UPDATE source_records SET curation_state = 'verified', published_at = now() WHERE external_id = $1", [ITEM]);
    // It goes back to the border crossing: the rule puts the place on the outline.
    const far = await run(SMALL, { name: 'Ayla' });
    expect(move(far)).toMatchObject({ passedTheGate: 'named-object' });
    const onOutline = await ground();
    expect(onOutline).toMatchObject({ off_outline: 0 });

    // It states a point 240 m past the outline: near enough to stay, and the source's own claim.
    const beside = await run(SMALL, { name: 'Ayla' }, eastOf(4_690));
    expect(beside.changeSet.heldFields.map(field => field.field)).toContain('location');
    expect(await ground()).toEqual(onOutline);
  });

  it('keeps the point of the source a curator chose', async () => {
    await run(SMALL, { name: 'Ayla' });
    await pool.query(
      `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
       SELECT r.experience_id, 'location', r.id, '{}' FROM source_records r WHERE r.external_id = $1`, [ITEM],
    );
    expect(await ground()).toMatchObject(stays);
    expect(move(await run(SMALL, { name: 'Ayla' }))).toBeUndefined();
    expect(await ground()).toMatchObject(stays);
  });

  it('stays at a point within 250 m of the outline, and moves from one farther off', async () => {
    await run(`POLYGON${rectangle(230, 50, 50)}`, { name: 'Ayla' });
    expect(await ground()).toMatchObject(stays);
    await run(`POLYGON${rectangle(270, 50, 50)}`, { name: 'Ayla' });
    expect(await ground()).toMatchObject({ shape: 'point', off_outline: 0 });
  });

  it('keeps the point a curator set', async () => {
    await run(null, null);
    await pool.query(
      `UPDATE experiences SET curated_fields = '{location}' WHERE id = (SELECT experience_id FROM source_records WHERE external_id = $1)`, [ITEM],
    );
    await run(SMALL, { name: 'Ayla' });
    expect(await ground()).toMatchObject(stays);
    await run(LARGE, { name: 'Ayla' });
    expect(await ground()).toMatchObject(stays);
  });

  it("is at the source's point again once the outline is gone", async () => {
    for (const drawn of [SMALL, LARGE]) {
      await run(drawn, { name: 'Ayla' });
      expect((await ground()).moved).toBeGreaterThan(4_000);
      await run(null, null);
      expect(await ground()).toMatchObject(stays);
    }
  });
});
