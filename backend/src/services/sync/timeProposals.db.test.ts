import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { proposeOpeningTimes } from './timeProposals.js';
import type { SyncProgress } from './types.js';

/**
 * The run's proposal pass over the OpenStreetMap layer (#2649), against
 * PostgreSQL: which objects a source's places are read from is the schema's
 * own rule of what an item names (`place_identifier_claims`, ADR-0143
 * decision 2), and what one source's run takes back must not undo another's.
 *
 * Three places, the fixture's own:
 * - 9915, offered in Archaeology under its item, whose object reads `off`:
 *   proposed;
 * - 9916, a World Heritage site of two items, one of whose churches reads
 *   `off`: the church is not the site, so nothing is proposed for it;
 * - 9917, offered in Archaeology under one item and on the World Heritage
 *   List under another, whose Archaeology object reads `off`: the World
 *   Heritage run reads the same object and takes nothing back;
 * - 9918, a one-item site with one point, whose object's `off` is proposed
 *   until a curator says the item only refers to it, and is then taken back.
 *
 * The layer's tables are emptied before and after, as the other layer specs
 * do: their one writer is the layer build's swap.
 */

const PLACES = [9915, 9916, 9917, 9918];

let archaeology = { id: 0, kind_id: 0 };
let heritage = { id: 0, kind_id: 0 };

async function clearLayer(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await clearLayer();
}

async function place(id: number, source: { id: number }, externalId: string): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326))`,
    [id, source.id, externalId, `Place ${id} (opening hours fixture)`],
  );
}

async function membership(placeId: number, source: { id: number; kind_id: number }, externalId: string, items: string[] | null = null) {
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at, admission)
     VALUES ($1, $2, $3, $4, $5, 'auto', NOW(), 'admitted')`,
    [placeId, source.kind_id, source.id, externalId, items],
  );
}

/** A layer current to today, holding these objects, each with its item and its tags. */
async function layer(objects: Array<[id: number, item: string, hours: string]>): Promise<void> {
  for (const [id, item, hours] of objects) {
    await pool.query(
      "INSERT INTO osm_objects VALUES ('N', $1, $2, $3, NULL, ST_GeomFromText('POINT(13.4 52.5)', 4326))",
      [id, { name: `Object ${id}`, opening_hours: hours, wikidata: item }, item],
    );
  }
  const build = (await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id",
  )).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261128.osm.pbf', now()::date, now(), $2, 0, NULL)`,
    [build, objects.length],
  );
}

const run = (): SyncProgress => ({ dryRun: false, logId: null } as unknown as SyncProgress);

async function proposals(): Promise<Array<{ experience_id: number; osm_ref: string }>> {
  const result = await pool.query<{ experience_id: number; osm_ref: string }>(
    `SELECT experience_id, osm_ref FROM experience_time_proposals
      WHERE experience_id = ANY($1::int[]) AND decided_at IS NULL AND refused_at IS NULL ORDER BY experience_id`,
    [PLACES],
  );
  return result.rows;
}

beforeEach(async () => {
  await clear();
  const source = async (name: string) => (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
  archaeology = await source('Archaeology');
  heritage = await source('UNESCO World Heritage Sites');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the runs' proposal pass (#2649)", () => {
  it("proposes a place's closure from its own object", async () => {
    await place(9915, archaeology, 'Q9915001');
    await membership(9915, archaeology, 'Q9915001');
    await layer([[99150, 'Q9915001', 'off']]);

    const progress = run();
    await proposeOpeningTimes(archaeology.id, progress);
    expect(await proposals()).toEqual([{ experience_id: 9915, osm_ref: 'node/99150' }]);
    expect(progress.timeProposals).toEqual({ objects: 1, proposed: 1, withdrawn: 0 });
  });

  it("never proposes a serial site closed because one of its parts' objects is", async () => {
    await place(9916, heritage, '9916');
    await membership(9916, heritage, '9916', ['Q9916001', 'Q9916002']);
    await layer([[99160, 'Q9916001', 'off']]);

    await proposeOpeningTimes(heritage.id, run());
    expect(await proposals()).toEqual([]);
  });

  it("reads every offered membership's items, so another source's run takes nothing back", async () => {
    await place(9917, archaeology, 'Q9917001');
    await membership(9917, archaeology, 'Q9917001');
    await membership(9917, heritage, '9917', ['Q9917002']);
    await layer([[99170, 'Q9917001', 'off']]);

    await proposeOpeningTimes(archaeology.id, run());
    expect(await proposals()).toEqual([{ experience_id: 9917, osm_ref: 'node/99170' }]);

    const heritageRun = run();
    await proposeOpeningTimes(heritage.id, heritageRun);
    expect(await proposals()).toEqual([{ experience_id: 9917, osm_ref: 'node/99170' }]);
    expect(heritageRun.timeProposals).toEqual({ objects: 1, proposed: 0, withdrawn: 0 });
  });

  it("follows a curator's word that an item only refers to the place", async () => {
    // One item and one standing point: the site's item claims it until a curator says otherwise.
    await place(9918, heritage, '9918');
    await pool.query(
      `INSERT INTO experience_locations (experience_id, name, external_ref, location)
       VALUES ($1, 'Site 9918', '9918', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326))`,
      [9918],
    );
    await membership(9918, heritage, '9918', ['Q9918001']);
    await layer([[99180, 'Q9918001', 'off']]);
    await proposeOpeningTimes(heritage.id, run());
    expect(await proposals()).toEqual([{ experience_id: 9918, osm_ref: 'node/99180' }]);

    await pool.query(
      "INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'refers')",
      [9918, 'Q9918001'],
    );
    const afterWord = run();
    await proposeOpeningTimes(heritage.id, afterWord);
    expect(await proposals()).toEqual([]);
    expect(afterWord.timeProposals).toEqual({ objects: 0, proposed: 0, withdrawn: 1 });
  });
});
