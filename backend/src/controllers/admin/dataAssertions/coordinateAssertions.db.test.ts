import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { coordinateAssertions, itemCoordinateAssertions } from './coordinateAssertions.js';

/**
 * The checks on a place's coordinate (ADR-0204), against PostgreSQL: a site
 * whose item's two coordinates, 4 km apart, nothing tells apart (Seleucia on
 * the Tigris as the development catalogue held it), and a place whose pin
 * stands 6.5 km from its own coordinate (Nemrut Dag); and places two sources'
 * records put apart, as Virunga National Park's two views 114 km apart and a
 * pair within a short move, which is one spot. Ids are the fixture's own,
 * deleted before and after.
 */

const UNDECIDED = 9621;
const PIN_AWAY = 9622;
const FAR = 9623;
const NEAR = 9624;
const SITE = 9625;
const PART = 9626;
const PLACES = [UNDECIDED, PIN_AWAY, FAR, NEAR, SITE, PART];
const COMPONENTS_SOURCE = 10;
const WORLD_HERITAGE_SOURCE = 1;
const UNDECIDED_ITEM = 'Q9621001';
const PIN_AWAY_ITEM = 'Q9622001';
const ITEMS = [UNDECIDED_ITEM, PIN_AWAY_ITEM];

let archaeology: { id: number; kind_id: number };
let worship: { id: number; kind_id: number };

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
}

/** An Archaeology place shown at `at`, its record published, its one point published at `pointAt`. */
async function place(id: number, item: string, at: { lon: number; lat: number }, pointAt = at): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, archaeology.id, item, `Coordinate fixture ${id}`, at.lon, at.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     VALUES ($1, $2, $3, $4, 'auto', NOW(), ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, archaeology.kind_id, archaeology.id, item, at.lon, at.lat],
  );
  await pool.query(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326), 'auto')`,
    [id, `Coordinate fixture ${id}`, item, pointAt.lon, pointAt.lat],
  );
}

/** The item's coordinates as the local Wikidata copy holds them, at normal rank. */
async function coordinates(item: string, points: Array<{ lon: number; lat: number }>): Promise<void> {
  for (const [i, point] of points.entries()) {
    await pool.query(
      `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value)
       VALUES ($1, 'P625', $1 || '$p625-' || $2, 0, $3::jsonb)`,
      [item, i, JSON.stringify({ latitude: point.lat, longitude: point.lon, globe: 'http://www.wikidata.org/entity/Q2' })],
    );
  }
}

/** A place standing at `at`, holding no record yet. */
async function bare(id: number, at: { lon: number; lat: number }): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, archaeology.id, `coordinate-fixture:${id}`, `Coordinate fixture ${id}`, at.lon, at.lat],
  );
}

/** A published record of the place in the source's kind, its source's view of the coordinate at `at`. */
async function kindRecord(id: number, source: { id: number; kind_id: number }, item: string,
  at: { lon: number; lat: number }): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_location)
     VALUES ($1, $2, $3, $4, 'auto', NOW(), ST_SetSRID(ST_MakePoint($5, $6), 4326)) RETURNING id`,
    [id, source.kind_id, source.id, item, at.lon, at.lat],
  )).rows[0].id;
}

beforeEach(async () => {
  await clear();
  const source = async (name: string) => (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
  archaeology = await source('Archaeology');
  worship = await source('Places of worship');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the checks on a place's coordinate", () => {
  it("list a place shown to readers whose item's coordinates nothing tells apart, until a curator sets it", async () => {
    // No outline, no other source: 4 km apart.
    await place(UNDECIDED, UNDECIDED_ITEM, { lon: 44.52, lat: 33.1 });
    await coordinates(UNDECIDED_ITEM, [{ lon: 44.52, lat: 33.1 }, { lon: 44.5172, lat: 33.1372 }]);
    const rule = itemCoordinateAssertions.find(assertion => assertion.id === 'item-coordinates-disagree')!;
    const listed = async () => (await rule.collect()).rows.filter(row => PLACES.includes(Number(row.experience_id)));

    const rows = await listed();
    expect(rows.map(row => row.experience_id)).toEqual([UNDECIDED]);
    expect(rule.describe(rows[0])).toMatch(/: Q9621001 gives coordinates up to 4\.\d km apart$/);

    await pool.query(`UPDATE experiences SET curated_fields = '{location}' WHERE id = $1`, [UNDECIDED]);
    expect(await listed()).toEqual([]);
  });

  it('list a place whose pin stands a kilometre from where its row and card send a reader', async () => {
    await place(PIN_AWAY, PIN_AWAY_ITEM, { lon: 38.76369, lat: 38.03661 }, { lon: 38.7409837, lat: 37.9807940 });
    const rule = coordinateAssertions.find(assertion => assertion.id === 'pin-away-from-its-place')!;
    const rows = (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => PLACES.includes(Number(row.experience_id)));

    expect(rows.map(row => row.experience_id)).toEqual([PIN_AWAY]);
    expect(rule.describe(rows[0])).toMatch(/its pin stands 6\.5 km from where its row and card send a reader$/);
  });

  describe('a source that puts a place far from where it stands', () => {
    const rule = coordinateAssertions.find(assertion => assertion.id === 'coordinate-disagrees-with-a-source')!;
    const listed = async () => (await pool.query<Record<string, unknown>>(rule.sql)).rows
      .filter(row => PLACES.includes(Number(row.experience_id)));
    const here = { lon: 29.25, lat: -0.5 };
    // 1.03 degrees of latitude at the equator: 114 km on the spheroid.
    const away = { lon: 29.25, lat: 0.53 };

    it('lists the record that puts the place 114 km away, and not the one that agrees', async () => {
      await bare(FAR, here);
      await kindRecord(FAR, archaeology, 'Q9623001', here);
      await kindRecord(FAR, worship, 'Q9623002', away);

      const rows = await listed();
      expect(rows.map(row => [row.experience_id, row.kind_name])).toEqual([[FAR, 'Places of worship']]);
      expect(rule.describe(rows[0])).toMatch(
        new RegExp(`^Coordinate fixture ${FAR} \\(#${FAR}\\): the Places of worship record puts it 11[34] km from where the place stands$`),
      );
    });

    it('leaves a record within a short move, which stands on the same spot', async () => {
      await bare(NEAR, here);
      await kindRecord(NEAR, archaeology, 'Q9624001', here);
      // 0.001 degrees of latitude: about 110 m.
      await kindRecord(NEAR, worship, 'Q9624002', { lon: here.lon, lat: here.lat + 0.001 });

      expect(await listed()).toEqual([]);
    });

    it('leaves a place whose coordinate a curator set', async () => {
      await bare(FAR, here);
      await kindRecord(FAR, archaeology, 'Q9623001', here);
      await kindRecord(FAR, worship, 'Q9623002', away);
      await pool.query(`UPDATE experiences SET curated_fields = '{location}' WHERE id = $1`, [FAR]);

      expect(await listed()).toEqual([]);
    });

    it('leaves a view a curator weighed, until its source sends another', async () => {
      await bare(FAR, here);
      const kept = await kindRecord(FAR, archaeology, 'Q9623001', here);
      const weighed = await kindRecord(FAR, worship, 'Q9623002', away);
      // The curator chose Archaeology's view over Places of worship's, as the sources card records it.
      await pool.query(
        `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views)
         SELECT $1, 'location', $2, jsonb_object_agg(r.id::text, ST_AsText(r.reported_location))
           FROM source_records r WHERE r.id = ANY($3::int[])`,
        [FAR, kept, [kept, weighed]],
      );
      expect(await listed()).toEqual([]);

      await pool.query(
        'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint($2, $3), 4326) WHERE id = $1',
        [weighed, away.lon, away.lat + 0.1],
      );
      expect((await listed()).map(row => row.experience_id)).toEqual([FAR]);
    });

    it("never lists a part's record in its whole, which is the list's line and no kind's", async () => {
      await bare(SITE, here);
      await pool.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
         SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = $3`,
        [SITE, String(SITE), WORLD_HERITAGE_SOURCE],
      );
      await bare(PART, here);
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_location)
         VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
        [PART, SITE, COMPONENTS_SOURCE, `${SITE}-001`, away.lon, away.lat],
      );

      expect(await listed()).toEqual([]);
    });
  });
});
