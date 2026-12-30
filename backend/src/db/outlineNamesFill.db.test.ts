import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { repoFile } from '../testSupport/repoFile.js';
import { pool } from './index.js';

/**
 * Migration 381's fill of what OpenStreetMap calls the objects of each outline
 * held (ADR-0352), executed against PostgreSQL over outlines as the runs before
 * it left them: with no names. Goes with the migration's file when it is folded
 * into db/init (db/migrations/README.md § The baseline).
 */

const FILL = readFileSync(repoFile('db', 'migrations', '381-outline-object-names.sql'), 'utf8');

/** The one pass over the places that show such an outline, which the domain file makes where the old functions still stand. */
const SETTLE = readFileSync(repoFile('db', 'init', '17-shown-values.sql'), 'utf8')
  .split(/^(?=DO \$\$$)/m).find(block => block.includes("to_regprocedure('public.part_stands_at("))!.split(/^DROP /m)[0];

const PLACE = 93810;
const PART = 93811;
/** The fixture's own item and World Heritage number, and the OpenStreetMap ids it uses, all deleted before and after. */
const ITEM = 'Q93810001';
const SITE_NUMBER = '93810';
const [WAY, OTHER, GROUP] = [938_100_001, 938_100_002, 938_100_003];
const POINT = { lon: 34.979, lat: 29.568 };

/** A square of 40 m, `km` east of the source's point. */
const square = (km: number) => `ST_Buffer(ST_SetSRID(ST_MakePoint(${POINT.lon + km / 96.9}, ${POINT.lat}), 4326)::geography, 20, 'quad_segs=1')::geometry`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[PART, PLACE]]);
  await pool.query('DELETE FROM osm_objects WHERE osm_id = ANY($1::bigint[])', [[WAY, OTHER, GROUP]]);
}

/** The place with a record of the source named, and its outline `km` from its point, read from `way/WAY`. */
async function place(source: string, km: number, tagRead: string | null = null): Promise<void> {
  await pool.query(
    "INSERT INTO experiences (id, name, location) VALUES ($1, 'Ayla', ST_SetSRID(ST_MakePoint($2, $3), 4326))", [PLACE, POINT.lon, POINT.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                 reported_name, accepted_name, reported_location, accepted_location)
     SELECT e.id, s.kind_id, s.id, $3, 'auto', now(), e.name, e.name, e.location, e.location
       FROM experiences e, experience_sources s WHERE e.id = $1 AND s.name = $2`,
    [PLACE, source, source === 'Archaeology' ? ITEM : SITE_NUMBER],
  );
  await outline(PLACE, km, tagRead);
}

const outline = (of: number, km: number, tagRead: string | null) => pool.query(
  `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, tag_read, door, read_at)
   SELECT r.id, r.experience_id, 'outline', ST_Multi(${square(km)}), $2, $3, 'local', now() FROM source_records r WHERE r.experience_id = $1`,
  [of, [`way/${WAY}`], tagRead],
);

/** An object `km` from the point: a node there, or the square of an area. */
const object = (type: 'N' | 'W' | 'R', id: number, tags: Record<string, string>, km: number, relations: string[] | null = null) => pool.query(
  `INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom, site_relations)
   SELECT $1::text, $2::bigint, $3::jsonb, $4, CASE WHEN $1::text = 'N' THEN ST_Centroid(area) ELSE area END, $5::text[] FROM (SELECT ${square(km)} AS area) drawn`,
  [type, id, JSON.stringify(tags), tags.wikidata ?? null, relations],
);

/** The names the outline holds once the migration has run, and how far the place's pin then lies from its source's point. */
async function filled(of = PLACE) {
  await pool.query(FILL);
  return (await pool.query<{ names: string[] | null; moved: number }>(
    `SELECT g.object_names AS names, round(ST_Distance(e.pin::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography))::int AS moved
       FROM record_geometries g JOIN experiences e ON e.id = g.experience_id WHERE e.id = $1`, [of, POINT.lon, POINT.lat],
  )).rows[0];
}

const RUIN = { historic: 'archaeological_site', wikidata: ITEM };

beforeEach(clear);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the fill of the names of each outline's objects (migration 381)", () => {
  it('gives an Archaeology outline the two names its run reads, once, and the place stands on it', async () => {
    await place('Archaeology', 4.4);
    await object('W', WAY, { ...RUIN, name: 'آيلة', 'name:en': 'Ayla', 'name:fr': 'Aïla', alt_name: 'Old Aqaba' }, 4.4);
    const first = await filled();
    expect(first.names?.sort()).toEqual(['Ayla', 'آيلة']);
    expect(first.moved).toBeGreaterThan(4_000);

    // A run writes the names it read since, and a second pass leaves them.
    await pool.query("UPDATE record_geometries SET object_names = '{Aila}' WHERE experience_id = $1", [PLACE]);
    expect((await filled()).names).toEqual(['Aila']);
  });

  it("gives a World Heritage outline its object's names in every language, or its site relation's where it was read from the members", async () => {
    await place('UNESCO World Heritage Sites', 0.1, `ref:whc=${SITE_NUMBER}`);
    await object('W', WAY, { name: 'Ayla; Aila', 'name:zh-Hant': '艾拉', 'name:etymology': 'Elath', old_name: 'Berenice' }, 0.1, [`relation/${GROUP}`]);
    await object('R', GROUP, { type: 'site', 'ref:whc': SITE_NUMBER, name: 'Ruins of Ayla' }, 0.1);
    expect((await filled()).names?.sort()).toEqual(['Aila', 'Ayla', '艾拉']);

    await pool.query('UPDATE record_geometries SET object_names = NULL, tag_read = $2 WHERE experience_id = $1', [PLACE, `type=site ref:whc=${SITE_NUMBER}`]);
    expect((await filled()).names).toEqual(['Ruins of Ayla']);
  });

  it('gives no name to a far outline while another ruin of the item stands at the point: Llaqtapata', async () => {
    await place('Archaeology', 17.8);
    await object('W', WAY, { ...RUIN, name: 'Ayla' }, 17.8);
    await object('W', OTHER, { ...RUIN, name: 'Ayla' }, 0);
    expect(await filled()).toEqual({ names: null, moved: 0 });
  });

  it('names a far outline where what stands at the point is no outline of a ruin, or stands over 1 km off', async () => {
    await place('Archaeology', 17.8);
    await object('W', WAY, { ...RUIN, name: 'Ayla' }, 17.8);
    // A node, as the monument of Gerf Hussein under Lake Nasser; an area that is no ruin; a ruin too far off.
    const others: Array<[Parameters<typeof object>[0], Record<string, string>, number]> = [
      ['N', RUIN, 0], ['W', { building: 'museum', wikidata: ITEM }, 0], ['W', { ruins: 'no', wikidata: ITEM }, 0], ['W', RUIN, 1.2],
    ];
    for (const [type, tags, km] of others) {
      await pool.query('UPDATE record_geometries SET object_names = NULL WHERE experience_id = $1', [PLACE]);
      await pool.query('DELETE FROM osm_objects WHERE osm_id = $1', [OTHER]);
      await object(type, OTHER, tags, km);
      expect((await filled()).names).toEqual(['Ayla']);
    }
  });

  it('passes over an outline a curator named from Wikimedia Commons, whose file is no number', async () => {
    await place('Archaeology', 4.4);
    await object('W', WAY, { ...RUIN, name: 'Ayla' }, 4.4);
    await pool.query(
      `INSERT INTO record_geometries (record_id, experience_id, role, geom, origin, object_refs, door, read_at, licence, curated_at)
       VALUES (NULL, $1, 'outline', ST_Multi(${square(2)}), 'commons', '{Data:Ayla.map}', 'commons', now(), 'CC0-1.0', now())`, [PLACE],
    );
    // The two are joined to the map's objects before the records are, as on the whole catalogue.
    const client = await pool.connect();
    try {
      await client.query('SET enable_hashjoin = off; SET enable_nestloop = off');
      await client.query(FILL);
    } finally {
      client.release(true);
    }
    const { rows } = await pool.query<{ ref: string; names: string[] | null }>(
      'SELECT object_refs[1] AS ref, object_names AS names FROM record_geometries WHERE experience_id = $1 ORDER BY 1', [PLACE],
    );
    expect(rows).toEqual([{ ref: 'Data:Ayla.map', names: null }, { ref: `way/${WAY}`, names: ['Ayla'] }]);
  });

  it('settles a place on a small outline a curator named before the migration, which holds no name', async () => {
    await place('Archaeology', 4.4);
    const client = await pool.connect();
    const moved = async () => (await client.query<{ moved: number }>(
      'SELECT round(ST_Distance(pin::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography))::int AS moved FROM experiences WHERE id = $1',
      [PLACE, POINT.lon, POINT.lat],
    )).rows[0].moved;
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO record_geometries (experience_id, role, geom, object_refs, door, read_at, curated_at)
         VALUES ($1, 'outline', ST_Multi(${square(2)}), $2, 'local', now(), now())`, [PLACE, [`way/${OTHER}`]],
      );
      await client.query("UPDATE experiences SET curated_fields = '{boundary}' WHERE id = $1", [PLACE]);
      // Its pin as the functions before ADR-0352 left it: on the source's point.
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query('UPDATE experiences SET location = at.point, pin = at.point FROM (SELECT ST_SetSRID(ST_MakePoint($2, $3), 4326) AS point) at WHERE id = $1',
        [PLACE, POINT.lon, POINT.lat]);
      await client.query('SET LOCAL session_replication_role = origin');
      await client.query("CREATE FUNCTION public.part_stands_at(integer, public.geometry, public.geometry) RETURNS void LANGUAGE sql AS ''");
      expect(await moved()).toBe(0);
      await client.query(SETTLE);
      expect(await moved()).toBeGreaterThan(1_900);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it("gives a part's outline in its serial site none", async () => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Site', ST_SetSRID(ST_MakePoint($2, $3), 4326)), ($4, 'Ayla', ST_SetSRID(ST_MakePoint($2, $3), 4326))",
      [PLACE, POINT.lon, POINT.lat, PART]);
    await pool.query('INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3)', [PART, PLACE, `${SITE_NUMBER}-001`]);
    await outline(PART, 0, `ref:whc=${SITE_NUMBER}-001`);
    await object('W', WAY, { name: 'Ayla' }, 0);
    expect((await filled(PART)).names).toBeNull();
  });
});
