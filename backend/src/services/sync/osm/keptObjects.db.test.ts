import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AdmissionWhy } from '@tyr/shared/admission';
import { pool } from '../../../db/index.js';
import { ruinTagOf } from '../archaeology/siteTest.js';
import { upsertExperienceRecord } from '../experienceUpsert.js';
import { keptObjectsOf } from './keptObjects.js';

/**
 * The object that once showed a site, found again by its id (ADR-0359), against
 * PostgreSQL. Shaped on Sulci, whose way is the necropolis of Is Pirixeddus on
 * the map now, without the city's item. Fixture items and objects; everything
 * is deleted before and after.
 */

const ARCHAEOLOGY = 5;
const SULCI = 'Q99438911';
const OTHERS = ['Q99438912', 'Q99438913'];
const WAY = 9_438_900_001;
const NODE = 9_438_900_002;
const CURATOR = '3891aaaa-0000-4000-8000-000000000001';
const READ_AT = '2026-12-24T00:00:00.000Z';
let build = 0;

const note = (over: object = {}) => ({
  verdict: 'ruin', object: `way/${WAY}`, tag: 'historic=archaeological_site', extentFrom: `way/${WAY}`, door: 'local', readAt: READ_AT, ...over,
});
const reads = () => keptObjectsOf(ARCHAEOLOGY, 'site', (object) => ruinTagOf(object) !== null);

/** A site as a run writes it, with what the map said of it. */
const writes = (qid: string, osm: object, admissionWhy: AdmissionWhy | null = null, tier: 'world' | 'surroundings' = 'surroundings') => upsertExperienceRecord({
  sourceId: ARCHAEOLOGY, externalId: qid, name: `Kept fixture ${qid}`, nameLocal: {}, subtitle: null, description: null, type: 'site', tags: [],
  lon: 8.45, lat: 39.0667, imageUrl: null, metadata: { wikidataQid: qid, osm }, boundaryWkt: null, readsExtents: true, tier, admissionWhy,
});

/** The run's refusal of a site, with `set` beside it. */
const refused = (qid: string, code: string, set = '') => pool.query(
  `UPDATE source_records SET admission = 'refused', admission_code = $3, admission_evidence = '{"mapped": false, "objects": 0}'${set}
    WHERE source_id = $1 AND external_id = $2`, [ARCHAEOLOGY, qid, code],
);

/** The layer's object: `tags` of the way under any item, or none at all. */
async function layerHolds(tags: Record<string, string> | null, id = WAY, type = 'W'): Promise<void> {
  await pool.query('DELETE FROM osm_objects WHERE osm_type = $1 AND osm_id = $2', [type, id]);
  if (tags) await pool.query('INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata) VALUES ($1, $2, $3, $4)', [type, id, tags, 'Q1']);
}

async function clear(): Promise<void> {
  await layerHolds(null);
  await layerHolds(null, NODE, 'N');
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = ANY($2::text[]))',
    [ARCHAEOLOGY, [SULCI, ...OTHERS]],
  );
}

const dropLayer = async () => {
  await pool.query('DELETE FROM osm_layer_builds WHERE build_id = $1', [build]);
  await pool.query('DELETE FROM dump_builds WHERE id = $1', [build]);
};
const buildLayer = async () => {
  build = (await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id")).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261228.osm.pbf', now()::date, '2026-12-28T00:00:00Z', 1, 0, NULL)`, [build],
  );
};

const NOW = { historic: 'archaeological_site', name: 'Necropoli Is Pirixeddus' };

beforeAll(buildLayer);
beforeEach(async () => {
  await clear();
  await writes(SULCI, note());
  await layerHolds(NOW);
});
afterAll(async () => {
  await clear();
  await dropLayer();
  await pool.end();
});

describe('the object that once showed a site (ADR-0359)', () => {
  it('is found by its id under its name of today and another item, drawing nothing, as of the layer', async () => {
    expect((await reads()).get(SULCI)).toEqual({
      object: {
        ref: `way/${WAY}`, kind: 'way', tags: NOW, geometryType: null, wkt: null, keptFrom: true,
        source: { door: 'local', asOf: '2026-12-28T00:00:00.000Z' },
      },
      standing: 'held', tier: 'surroundings',
    });
  });

  it.each([
    ['deleted', null],
    ['a town alone now', { place: 'town', name: 'Sant\'Antioco' }],
    ['said not to be in ruins', { ruins: 'no', name: 'Sulci' }],
  ])('is none where it is %s', async (_what, tags) => {
    await layerHolds(tags as Record<string, string> | null);
    expect((await reads()).has(SULCI)).toBe(false);
  });

  it('is found again from what a run writes of a site it kept, drawing it no more', async () => {
    await writes(SULCI, note({ extentFrom: null }), { code: 'stays-surroundings', evidence: { keptObject: NOW.name, element: `way/${WAY}` } });
    expect((await reads()).get(SULCI)?.object.ref).toBe(`way/${WAY}`);
  });

  it('is the ruin under its name, of a site shown by one, which its evidence remembers (ADR-0188)', async () => {
    await writes(OTHERS[0], note({ verdict: 'none', object: null, tag: null, extentFrom: null }),
      { code: 'admitted-surroundings', evidence: { namedRuin: 'Area archeologica', element: `node/${NODE}` } });
    await layerHolds({ historic: 'ruins' }, NODE, 'N');
    expect((await reads()).get(OTHERS[0])?.object).toMatchObject({ ref: `node/${NODE}`, kind: 'node' });
  });

  it('is none of a site the map showed by a village, and of one it showed by nothing', async () => {
    await writes(OTHERS[0], note({ verdict: 'living', tag: 'place=village', extentFrom: null }), null, 'world');
    await writes(OTHERS[1], note({ verdict: 'none', object: null, tag: null, extentFrom: null }), null, 'world');
    const kept = await reads();
    expect(OTHERS.filter((qid) => kept.has(qid))).toEqual([]);
  });

  it('is read of a site refused for want of a ruin, and not where a curator had their word or another reason refused it', async () => {
    await refused(SULCI, 'no-ruin');
    expect((await reads()).get(SULCI)).toMatchObject({ standing: 'refused', tier: 'surroundings' });

    await refused(SULCI, 'no-ruin', ", curated_fields = '{admission}'");
    expect((await reads()).has(SULCI)).toBe(false);
    const user = (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
    )).rows[0].id;
    await refused(SULCI, 'no-ruin', `, curated_fields = '{}', admission_decided_by = ${user}, admission_decided_at = now()`);
    expect((await reads()).has(SULCI)).toBe(false);
    await refused(SULCI, 'no-class', ', admission_decided_by = NULL, admission_decided_at = NULL');
    expect((await reads()).has(SULCI)).toBe(false);
  });

  it('is answered as last read of a held site where no layer is in place, and not of a refused one', async () => {
    await writes(SULCI, note({ extentFrom: null }), { code: 'stays-surroundings', evidence: { keptObject: NOW.name, element: `way/${WAY}` } });
    await dropLayer();
    try {
      expect((await reads()).get(SULCI)?.object).toEqual({
        ref: `way/${WAY}`, kind: 'way', tags: NOW, geometryType: null, wkt: null, keptFrom: true, source: { door: 'local', asOf: READ_AT },
      });
      await writes(OTHERS[0], note({ verdict: 'none', object: null, tag: null, extentFrom: null }),
        { code: 'admitted-surroundings', evidence: { namedRuin: 'Area archeologica', element: `node/${NODE}` } });
      expect((await reads()).get(OTHERS[0])?.lastNamed).toEqual({ ref: `node/${NODE}`, name: 'Area archeologica' });
      await refused(SULCI, 'no-ruin');
      expect((await reads()).has(SULCI)).toBe(false);
    } finally {
      await buildLayer();
    }
  });
});
