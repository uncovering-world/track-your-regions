import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { brokenOutlines } from '../../db/recordGeometryWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';

/**
 * The outline Archaeology's run draws while the relation it was read from is
 * broken on OpenStreetMap (#3876), against PostgreSQL: the layer holds the
 * relation with no shape, and the run reads no outline. A fixture item and a
 * fixture relation; everything is deleted before and after.
 */

const ARCHAEOLOGY = 5;
const QID = 'Q99440001';
const RELATION = 994400001;
const DRAWN = 'POLYGON((2.335 48.859, 2.340 48.859, 2.340 48.862, 2.335 48.862, 2.335 48.859))';
const REDRAWN = 'POLYGON((2.333 48.858, 2.342 48.858, 2.342 48.863, 2.333 48.863, 2.333 48.858))';
const READ_AT = '2026-10-30T09:00:00.000Z';
const WITH_AREA = {
  verdict: 'ruin', object: 'node/9441', extentFrom: `relation/${RELATION}`, extentDoor: 'local', extentReadAt: READ_AT, readAt: READ_AT,
};
/** What the run says once the relation has no shape: another object still speaks for the site, and nothing draws it. */
const NO_AREA = { verdict: 'ruin', object: 'node/9441', extentFrom: null, readAt: '2026-12-31T09:00:00.000Z' };

const read = (boundaryWkt: string | null, osm: object): ExperienceUpsertParams => ({
  sourceId: ARCHAEOLOGY, externalId: QID, name: 'Outline fixture ruin', nameLocal: { en: 'Outline fixture ruin' }, subtitle: null, description: null,
  type: 'site', tags: [], lon: 2.3376, lat: 48.8606, imageUrl: null, metadata: { wikidataQid: QID, osm }, boundaryWkt, readsExtents: true,
});

/** The place as it stands: its outline, its pin and what its note says of the map. */
const place = async () => (await pool.query<{ id: number; boundary: string | null; pin: string; osm: unknown }>(
  `SELECT e.id, ST_AsText(e.boundary) AS boundary, ST_AsText(e.pin) AS pin, e.metadata -> 'osm' AS osm
     FROM experiences e JOIN source_records r ON r.experience_id = e.id WHERE r.source_id = $1 AND r.external_id = $2`, [ARCHAEOLOGY, QID],
)).rows[0];

/** The layer's relation without a shape, tagged as `type`; or none at all. */
async function layerHolds(type: string | null): Promise<void> {
  await pool.query("DELETE FROM osm_objects WHERE osm_type = 'R' AND osm_id = $1", [RELATION]);
  if (type) await pool.query("INSERT INTO osm_objects (osm_type, osm_id, tags) VALUES ('R', $1, jsonb_build_object('type', $2::text))", [RELATION, type]);
}

async function clear(): Promise<void> {
  await layerHolds(null);
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = $2)', [ARCHAEOLOGY, QID],
  );
}

const outlineChanged = (outcome: Awaited<ReturnType<typeof upsertExperienceRecord>>) =>
  [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].some(field => field.field === 'boundary');

beforeEach(async () => {
  await clear();
  await upsertExperienceRecord(read(DRAWN, WITH_AREA));
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a run's own outline while its relation is broken on OpenStreetMap (#3876)", () => {
  it('stays with its pin and its object, is no change, is named, and gives way to the border once whole', async () => {
    const before = await place();
    expect(before.boundary).not.toBeNull();
    await layerHolds('multipolygon');

    expect(outlineChanged(await upsertExperienceRecord(read(null, NO_AREA), { dryRun: true }))).toBe(false);
    expect(outlineChanged(await upsertExperienceRecord(read(null, NO_AREA)))).toBe(false);

    const kept = await place();
    expect({ boundary: kept.boundary, pin: kept.pin }).toEqual({ boundary: before.boundary, pin: before.pin });
    // The object stays in the note, so the layer goes on holding it until it is whole.
    expect(kept.osm).toEqual({ ...NO_AREA, extentFrom: `relation/${RELATION}`, extentDoor: 'local', extentReadAt: READ_AT });
    expect(await brokenOutlines(pool, ARCHAEOLOGY)).toContain(`Outline fixture ruin (${before.id})`);

    // Another object the run falls back to meanwhile replaces nothing.
    const lesser = { ...NO_AREA, extentFrom: 'way/994400003' };
    expect(outlineChanged(await upsertExperienceRecord(read(REDRAWN, lesser)))).toBe(false);
    expect(await place()).toEqual(kept);

    expect(outlineChanged(await upsertExperienceRecord(read(REDRAWN, WITH_AREA)))).toBe(true);
    expect((await place()).boundary).not.toBe(before.boundary);
  });

  it('keeps when and where the outline was read, which a note of one object states as the verdict\'s', async () => {
    const together = { verdict: 'ruin', object: `relation/${RELATION}`, extentFrom: `relation/${RELATION}`, door: 'local', readAt: READ_AT };
    await upsertExperienceRecord(read(DRAWN, together));
    await layerHolds('boundary');
    const now = { verdict: 'ruin', object: `relation/${RELATION}`, extentFrom: null, door: 'overpass', readAt: NO_AREA.readAt };
    // The second run reads the note the first one wrote, and says the same.
    for (let run = 0; run < 2; run += 1) {
      await upsertExperienceRecord(read(null, now));
      expect((await place()).osm).toEqual({ ...now, extentFrom: `relation/${RELATION}`, extentDoor: 'local', extentReadAt: READ_AT });
    }
  });

  it('goes, broken as it is, when the run draws the site from that relation no more (ADR-0359)', async () => {
    await layerHolds('multipolygon');
    // A kept object that is not the broken relation lets nothing go; the relation itself, kept, does.
    const letGo = (object: string) => ({ ...read(null, { ...NO_AREA, object }), outlineLetGo: object });
    expect(outlineChanged(await upsertExperienceRecord(letGo('node/9441')))).toBe(false);
    expect((await place()).boundary).not.toBeNull();
    expect(outlineChanged(await upsertExperienceRecord(letGo(`relation/${RELATION}`)))).toBe(true);
    expect(await place()).toMatchObject({ boundary: null, osm: { ...NO_AREA, object: `relation/${RELATION}` } });
    // The second run reads the note the first one wrote, and changes nothing.
    expect(outlineChanged(await upsertExperienceRecord(letGo(`relation/${RELATION}`)))).toBe(false);
  });

  it.each([['is deleted', null], ['is an area no longer', 'site']])('goes when the relation %s', async (_what, type) => {
    await layerHolds(type);
    expect(outlineChanged(await upsertExperienceRecord(read(null, NO_AREA)))).toBe(true);
    expect(await place()).toMatchObject({ boundary: null, osm: NO_AREA });
    expect(await brokenOutlines(pool, ARCHAEOLOGY)).toEqual([]);
  });
});
