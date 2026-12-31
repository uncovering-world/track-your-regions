import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { pinRoughSql } from '../../db/placePins.js';
import { findPointHints } from './pointHints.js';

/**
 * Where a component the list placed only roughly may stand (#1853), worked out
 * against PostgreSQL. The fixture is Echmiatsin: the Church of Saint Gayaneh on
 * the point three components share, with OpenStreetMap's church carrying its
 * reference 341 m off, its own Wikidata item a little further, an object named
 * like it, and an item that copies the shared point. The church is a part of
 * the site, asked about by its record in it: the list's rough coordinate is
 * the part's own. Ids are the fixture's own, deleted before and after.
 */

const SITE = 9855;
const OWN_ITEM = 'Q9855-gayane';
const SHARED = { lon: 44.2951388889, lat: 40.1593055556 };

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id = $1 OR id IN (SELECT experience_id FROM source_records WHERE whole_id = $1)', [SITE],
  );
  await pool.query("DELETE FROM osm_objects WHERE osm_type = 'W' AND osm_id BETWEEN 985500 AND 985599");
  await pool.query('DELETE FROM wikidata_claims WHERE subject = $1', [OWN_ITEM]);
}

/**
 * A part of the site where the list placed it, and the part's record in the
 * site saying the list gave it on a shared coordinate, as a run writes both.
 * Answers the record and the part.
 */
async function component(ref: string, name: string, at: { lon: number; lat: number }): Promise<{ record: number; part: number }> {
  const part = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
    [name, at.lon, at.lat],
  )).rows[0].id;
  const record = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 reported_location_rough, curation_state, published_at)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), 'shared', 'auto', NOW()) RETURNING id`,
    [part, SITE, ref, name, at.lon, at.lat],
  )).rows[0].id;
  return { record, part };
}

async function osm(id: number, tags: Record<string, string>, at: { lon: number; lat: number }): Promise<void> {
  await pool.query(
    `INSERT INTO osm_objects (osm_type, osm_id, tags, geom) VALUES ('W', $1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, JSON.stringify(tags), at.lon, at.lat],
  );
}

const hintsOf = async (recordId: number) => (await pool.query<{ source: string; ref: string; label: string | null; metres: number }>(
  'SELECT source, ref, label, metres FROM experience_point_hints WHERE record_id = $1 ORDER BY source, metres', [recordId],
)).rows;

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Echmiatsin hints fixture', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [SITE, SHARED.lon, SHARED.lat],
  );
  await osm(985501, { name: 'Saint Gayane Church', 'ref:whc': '9855-002' }, { lon: 44.2925, lat: 40.1587 });
  await osm(985502, { name: 'Church Saint Gayaneh' }, { lon: 44.2960, lat: 40.1600 });
  // A village named like the component is the place it is named after, never a hint (#1903).
  await osm(985504, { name: 'Church Saint Gayaneh', place: 'village' }, { lon: 44.2980, lat: 40.1610 });
  // Nor is a café named after it, nearer than the church and alike enough to pass the
  // similarity bar, so only the venue exclusion keeps it out (ADR-0191).
  await osm(985505, { name: 'Church Saint Gayaneh Cafe', amenity: 'cafe' }, { lon: 44.2950, lat: 40.1596 });
  // Nor is a street's line (ADR-0194) named like it, nearer than the church: a point on
  // a line that runs for its length is not where the component stands.
  await pool.query(
    `INSERT INTO osm_objects (osm_type, osm_id, tags, geom, street_item)
     VALUES ('W', 985506, $1, ST_SetSRID(ST_MakeLine(ST_MakePoint(44.2945, 40.1597), ST_MakePoint(44.2975, 40.1599)), 4326), 'Q9855-street')`,
    [JSON.stringify({ name: 'Church Saint Gayaneh', highway: 'pedestrian' })],
  );
  // A copy of the shared point, named like the component: not a measurement.
  await osm(985503, { name: 'Church Saint Gayaneh and surrounding buildings' }, SHARED);
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value)
     VALUES ($1, 'P625', 'fixture-statement', 0, '{"latitude": 40.1575, "longitude": 44.2919}')`,
    [OWN_ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('where a roughly placed component may stand', () => {
  it('keeps the object with its reference, its own item and a nearby namesake, each with its distance', async () => {
    const { record: gayaneh } = await component('9855-002', 'Church Saint Gayaneh and surrounding buildings', SHARED);
    // Its item, on its record in the site (ADR-0200).
    await pool.query('UPDATE source_records SET wikidata_items = ARRAY[$2] WHERE id = $1', [gayaneh, OWN_ITEM]);

    expect(await findPointHints(SITE)).toEqual({ points: 1, hints: 3 });
    const hints = await hintsOf(gayaneh);
    expect(hints.map(h => [h.source, h.ref])).toEqual([
      ['item', OWN_ITEM], ['osm-name', 'W985502'], ['osm-ref', 'W985501'],
    ]);
    expect(hints.find(h => h.source === 'osm-ref')).toMatchObject({ label: 'Saint Gayane Church' });
    expect(hints.find(h => h.source === 'osm-ref')!.metres).toBeGreaterThan(200);
  });

  it("leaves out an item that repeats the coordinate the list gave before it was read from an old meridian (ADR-0360)", async () => {
    const { record: gayaneh } = await component('9855-002', 'Church Saint Gayaneh and surrounding buildings', SHARED);
    await pool.query('UPDATE source_records SET wikidata_items = ARRAY[$2] WHERE id = $1', [gayaneh, OWN_ITEM]);
    await pool.query("UPDATE source_records SET reported_meridian = 'Madrid', published_longitude = 40.5 WHERE id = $1", [gayaneh]);
    await pool.query("UPDATE wikidata_claims SET value = jsonb_build_object('latitude', $2::float8, 'longitude', 40.5) WHERE subject = $1", [OWN_ITEM, SHARED.lat]);

    await findPointHints(SITE);
    expect((await hintsOf(gayaneh)).map(h => h.source)).toEqual(['osm-name', 'osm-ref']);
  });

  it("keeps a State Party's row as a party hint, and the last pass's where its table could not be read (#3110)", async () => {
    const { record: gayaneh } = await component('9855-002', 'Church Saint Gayaneh and surrounding buildings', SHARED);
    const row = {
      recordId: gayaneh, ref: 'https://ran.example/sel.asp?codran=9855.02', label: 'Saint Gayane (RAN 9855.02)',
      latitude: 40.1586, longitude: 44.2927,
    };
    const party = async () => (await hintsOf(gayaneh)).filter(h => h.source === 'party');

    await findPointHints(SITE, { hints: [row], reports: [], unread: [] });
    expect(await party()).toEqual([{ source: 'party', ref: row.ref, label: row.label, metres: expect.any(Number) }]);
    expect((await party())[0].metres).toBeGreaterThan(200);

    // The table could not be read in this pass: the row the last one kept stands.
    await findPointHints(SITE, { hints: [], reports: [], unread: [SITE] });
    expect(await party()).toHaveLength(1);
    // Read, and the row is no longer matched: it goes.
    await findPointHints(SITE, { hints: [], reports: [], unread: [] });
    expect(await party()).toEqual([]);
  });

  it('replaces what an earlier pass kept, and works out nothing for a component a curator placed', async () => {
    const { record: gayaneh, part } = await component('9855-002', 'Church Saint Gayaneh and surrounding buildings', SHARED);
    await findPointHints(SITE);
    await findPointHints(SITE);
    expect(await hintsOf(gayaneh)).toHaveLength(2);

    // A curator's claim on the part's coordinate answers the question.
    await pool.query(`UPDATE experiences SET curated_fields = '{location}' WHERE id = $1`, [part]);
    expect(await findPointHints()).toMatchObject({ points: expect.any(Number) });
    expect(await hintsOf(gayaneh)).toEqual([]);
  });

  it('asks nothing about a component another source places precisely, and still asks where that source is rough too', async () => {
    const { record: gayaneh, part } = await component('9855-002', 'Church Saint Gayaneh and surrounding buildings', SHARED);
    // The ring a visitor's map draws round the pin reads the same rule as the card.
    const ring = async () => (await pool.query<{ rough: string | null }>(
      `SELECT ${pinRoughSql('e')} AS rough FROM experiences e WHERE e.id = $1`, [part],
    )).rows[0].rough;
    expect(await ring()).toBe('shared');
    // Places of worship's record of the church, with its own precise coordinate:
    // the place stands where that source says, and the list's rough one is no question.
    const worship = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, reported_location, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q98550001', ST_SetSRID(ST_MakePoint(44.2925, 40.1587), 4326), 'auto', NOW()
         FROM experience_sources s WHERE s.id = 4 RETURNING id`, [part],
    )).rows[0].id;
    // A part holding a kind of its own answers for its record itself.
    expect(await findPointHints(part)).toEqual({ points: 0, hints: 0 });
    expect(await hintsOf(gayaneh)).toEqual([]);
    expect(await ring()).toBeNull();

    // A coordinate that source gives only roughly places nothing precisely: asked again.
    await pool.query(`UPDATE source_records SET reported_location_rough = 'whole-minute' WHERE id = $1`, [worship]);
    expect(await findPointHints(part)).toMatchObject({ points: 1 });
    expect(await hintsOf(gayaneh)).toHaveLength(2);
    expect(await ring()).toBe('shared');
  });
});
