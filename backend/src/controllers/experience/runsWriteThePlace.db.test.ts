import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../../services/sync/experienceUpsert.js';
import { writeExperienceLocations } from '../../services/sync/locationWriter.js';
import { mergePlaces, undoMerge } from './placeMerge.js';

/**
 * A run writes the place and its record, never a point (#2652), against
 * PostgreSQL, on the places the slice was checked by:
 *
 * - Haghpat Monastery, a part of site 405 whose component record carries the
 *   monastery's item, and its Places of worship record: one place, by the item;
 * - Cologne Cathedral, a World Heritage site of one point and a place of
 *   worship on one item: one place, two kinds;
 * - the Cave of Altamira, two records 752 m apart on two places, merged and the
 *   merge undone: each place keeps its own coordinate throughout.
 *
 * Ids, references and items are the fixture's own, deleted before and after.
 */

const HAGHPAT_SITE = 9405;
const HAGHPAT_ITEM = 'Q9405001';
const HAGHPAT = { name: 'Haghpat Monastery', externalRef: '9405-001', lon: 44.71194, lat: 41.09389 };
const SANAHIN = { name: 'Sanahin Monastery', externalRef: '9405-002', lon: 44.66556, lat: 41.08722 };
const COLOGNE = 9292;
const COLOGNE_ITEM = 'Q9292001';
const DOM = { lon: 6.958, lat: 50.9413 };
const ALTAMIRA_ART = 9470;
const ALTAMIRA_DIG = 9471;
const ALTAMIRA_ITEM = 'Q9470001';
const ROUNDED = { lon: -4.11667, lat: 43.38333 };
const PRECISE = { lon: -4.11975, lat: 43.376944 };

const sources: Record<string, { id: number; kind_id: number }> = {};
const CURATOR = '00000000-0000-4000-8000-000000009470';
let curator = 0;

const worshipRecord = (externalId: string, at: { lon: number; lat: number }, name: string): ExperienceUpsertParams => ({
  sourceId: sources['Places of worship'].id,
  externalId,
  name,
  nameLocal: { en: name },
  subtitle: null,
  description: null,
  type: 'church',
  tags: [],
  ...at,
  imageUrl: null,
  metadata: { wikidataQid: externalId },
});

async function clear(): Promise<void> {
  const places = [HAGHPAT_SITE, COLOGNE, ALTAMIRA_ART, ALTAMIRA_DIG];
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query(
    `DELETE FROM experiences
      WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)
         OR id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($2))`,
    [HAGHPAT_SITE, [HAGHPAT_ITEM, COLOGNE_ITEM, ALTAMIRA_ITEM]],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The places that hold a record of `item`, and how many points any of them was given by a record of another source than World Heritage. */
async function placesOf(item: string): Promise<{ places: number[]; foreignPoints: number }> {
  const places = (await pool.query<{ id: number }>(
    `SELECT DISTINCT rec.experience_id AS id FROM source_records rec
      WHERE rec.external_id = $1 OR rec.wikidata_items @> ARRAY[$1]::text[] ORDER BY 1`,
    [item],
  )).rows.map(row => row.id);
  const points = (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM experience_location_placements pl
       JOIN source_records rec ON rec.id = pl.membership_id
      WHERE rec.experience_id = ANY($1) AND rec.source_id NOT IN (1, 10)`,
    [places],
  )).rows[0].n;
  return { places, foreignPoints: points };
}

async function coordinate(id: number): Promise<{ lon: number; lat: number }> {
  return (await pool.query<{ lon: number; lat: number }>(
    'SELECT ST_X(location) AS lon, ST_Y(location) AS lat FROM experiences WHERE id = $1', [id],
  )).rows[0];
}

beforeEach(async () => {
  await clear();
  const rows = await pool.query<{ id: number; kind_id: number; name: string }>(
    `SELECT id, kind_id, name FROM experience_sources
      WHERE name IN ('UNESCO World Heritage Sites', 'Places of worship', 'Public art', 'Archaeology')`,
  );
  for (const row of rows.rows) sources[row.name] = row;
  curator = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a run joins the place an item names, and writes no point on it', () => {
  it('makes Haghpat Monastery and its component of site 405 one place, by the item', async () => {
    const heritage = sources['UNESCO World Heritage Sites'];
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location)
       VALUES ($1, $2, '9405', 'Monasteries of Haghpat and Sanahin (fixture)', ST_SetSRID(ST_MakePoint(44.69, 41.09), 4326))`,
      [HAGHPAT_SITE, heritage.id],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, '9405', 'auto', NOW())`,
      [HAGHPAT_SITE, heritage.kind_id, heritage.id],
    );
    await writeExperienceLocations(HAGHPAT_SITE, [HAGHPAT, SANAHIN], { syncLogId: null, sourceId: heritage.id });
    await pool.query(
      'UPDATE source_records SET wikidata_items = ARRAY[$3] WHERE whole_id = $1 AND source_id = 10 AND external_id = $2',
      [HAGHPAT_SITE, HAGHPAT.externalRef, HAGHPAT_ITEM],
    );
    const part = (await placesOf(HAGHPAT_ITEM)).places;
    expect(part).toHaveLength(1);

    const outcome = await upsertExperienceRecord(
      worshipRecord(HAGHPAT_ITEM, { lon: HAGHPAT.lon + 0.0004, lat: HAGHPAT.lat }, 'Haghpat Monastery'), { syncLogId: null },
    );

    expect(outcome.experienceId).toBe(part[0]);
    expect(await placesOf(HAGHPAT_ITEM)).toEqual({ places: part, foreignPoints: 0 });
    const view = await pool.query<{ lon: number }>(
      'SELECT ST_X(reported_location) AS lon FROM source_records WHERE experience_id = $1 AND source_id = $2',
      [part[0], sources['Places of worship'].id],
    );
    expect(view.rows[0].lon).toBeCloseTo(HAGHPAT.lon + 0.0004, 6);
  });

  it('makes Cologne Cathedral one place of two kinds, at one coordinate', async () => {
    const heritage = sources['UNESCO World Heritage Sites'];
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location)
       VALUES ($1, $2, '9292', 'Cologne Cathedral (fixture)', ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
      [COLOGNE, heritage.id, DOM.lon, DOM.lat],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at,
                                   reported_location)
       VALUES ($1, $2, $3, '9292', ARRAY[$4], 'auto', NOW(), ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
      [COLOGNE, heritage.kind_id, heritage.id, COLOGNE_ITEM, DOM.lon, DOM.lat],
    );
    // The site's one point, which the registry reads its item by.
    await writeExperienceLocations(COLOGNE, [{ name: null, externalRef: null, ...DOM }], { syncLogId: null, sourceId: heritage.id });

    const outcome = await upsertExperienceRecord(
      worshipRecord(COLOGNE_ITEM, { lon: DOM.lon + 0.0003, lat: DOM.lat }, 'Cologne Cathedral'), { syncLogId: null },
    );

    expect(outcome.experienceId).toBe(COLOGNE);
    expect(await placesOf(COLOGNE_ITEM)).toEqual({ places: [COLOGNE], foreignPoints: 0 });
    const kinds = await pool.query<{ kind_id: number }>(
      'SELECT kind_id FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL ORDER BY kind_id', [COLOGNE],
    );
    expect(kinds.rows.map(row => row.kind_id)).toEqual(
      [heritage.kind_id, sources['Places of worship'].kind_id].sort((a, b) => a - b),
    );
    // One coordinate, within a short move of the site's.
    const at = await coordinate(COLOGNE);
    expect(Math.abs(at.lon - DOM.lon)).toBeLessThan(0.0005);
  });
});

describe('a merge and its undo move records, never a coordinate', () => {
  async function altamira(id: number, source: string, at: { lon: number; lat: number }): Promise<void> {
    await pool.query(
      `INSERT INTO experiences (id, source_id, external_id, name, location)
       VALUES ($1, $2, $3, 'Cave of Altamira (fixture)', ST_SetSRID(ST_MakePoint($4, $5), 4326))`,
      [id, sources[source].id, `${ALTAMIRA_ITEM}-${id}`, at.lon, at.lat],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
       VALUES ($1, $2, $3, $4, 'auto', NOW(), ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
      [id, sources[source].kind_id, sources[source].id, ALTAMIRA_ITEM, at.lon, at.lat],
    );
  }

  it("keeps each of Altamira's two places at its own coordinate, and its records' views, through a merge and its undo", async () => {
    await altamira(ALTAMIRA_ART, 'Public art', ROUNDED);
    await altamira(ALTAMIRA_DIG, 'Archaeology', PRECISE);
    /** Each source's record of the cave: the place it is on, and its view's longitude. */
    const views = async () => Object.fromEntries((await pool.query<{ experience_id: number; source_id: number; lon: number }>(
      `SELECT experience_id, source_id, ST_X(reported_location) AS lon FROM source_records WHERE external_id = $1`,
      [ALTAMIRA_ITEM],
    )).rows.map(view => [view.source_id, [view.experience_id, Number(view.lon.toFixed(6))]]));
    const art = sources['Public art'].id;
    const dig = sources.Archaeology.id;

    const merged = await mergePlaces({ survivorId: ALTAMIRA_ART, foldedId: ALTAMIRA_DIG, mergedBy: null, reason: 'equal_wikidata_item' });

    expect(merged.refusal).toBeUndefined();
    expect((await coordinate(ALTAMIRA_ART)).lon).toBeCloseTo(ROUNDED.lon, 6);
    expect((await coordinate(ALTAMIRA_DIG)).lon).toBeCloseTo(PRECISE.lon, 6);
    expect(await views()).toEqual({ [art]: [ALTAMIRA_ART, ROUNDED.lon], [dig]: [ALTAMIRA_ART, PRECISE.lon] });
    const points = await pool.query('SELECT 1 FROM experience_locations WHERE experience_id = ANY($1)', [[ALTAMIRA_ART, ALTAMIRA_DIG]]);
    expect(points.rowCount).toBe(0);

    const undone = await undoMerge(merged.result!.mergeId, curator);

    expect(undone.refusal).toBeUndefined();
    expect((await coordinate(ALTAMIRA_ART)).lon).toBeCloseTo(ROUNDED.lon, 6);
    expect((await coordinate(ALTAMIRA_DIG)).lon).toBeCloseTo(PRECISE.lon, 6);
    expect(await views()).toEqual({ [art]: [ALTAMIRA_ART, ROUNDED.lon], [dig]: [ALTAMIRA_DIG, PRECISE.lon] });
  });
});
