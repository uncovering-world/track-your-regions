import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { LAYER_SELECTION } from '../../dumps/osm/layerSelection.js';
import { layerDeckReader, type DeckLayerRead } from './deckLayer.js';

/**
 * What the OpenStreetMap layer maps beside a skyscraper that could be its
 * deck (#3075), against PostgreSQL. The layer holds, as mapped beside:
 * - the Shard (Q18536): the View from the Shard, a named viewpoint 4 m from
 *   its point, a restaurant inside it, and a viewpoint 100 m north;
 * - Taipei 101 (Q83101): its outdoor deck, a building part named in Chinese;
 * - the Empire State Building (Q9188): an unnamed viewpoint 33 m north;
 * - Rockefeller Center (Q11277): the object carrying its item stands 200 m
 *   from the item's point, and Top of the Rock 6 m from that object.
 * The read answers every candidate; which is a deck is `decks.ts`'s rule.
 */

const SHARD = { qid: 'Q18536', lat: 51.5045, lon: -0.0865 };
const TAIPEI_101 = { qid: 'Q83101', lat: 25.034, lon: 121.5645 };
const EMPIRE_STATE = { qid: 'Q9188', lat: 40.7484, lon: -73.9857 };
const ROCKEFELLER_CENTER = { qid: 'Q11277', lat: 40.7587, lon: -73.9787 };
const ASKED = [SHARD, TAIPEI_101, EMPIRE_STATE, ROCKEFELLER_CENTER];

async function clearLayer(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
}

/** A layer swapped in, cut with `selection` (null: one that recorded none). */
async function layerCutWith(selection: readonly string[] | null): Promise<void> {
  await clearLayer();
  const build = (await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id")).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, selection)
     VALUES ($1, 'planet.osm.pbf', '2026-12-14', '2026-12-14T00:00:00Z', 8, 0, $2)`,
    [build, selection],
  );
  const objects: Array<[string, number, Record<string, string>, string | null, number, number]> = [
    ['N', 3060887211, { tourism: 'viewpoint', name: 'View from the Shard' }, null, 51.50454, -0.0865],
    ['N', 11, { amenity: 'restaurant', name: 'Aqua Shard' }, null, 51.50452, -0.08652],
    ['N', 12, { tourism: 'viewpoint', name: 'Tower Bridge view' }, null, 51.5054, -0.0865],
    ['W', 615183621, { 'building:part': 'yes', name: '臺北101戶外觀景臺' }, null, 25.03405, 121.5645],
    ['N', 13306330095, { tourism: 'viewpoint' }, null, 40.7487, -73.9857],
    ['N', 15, { tourism: 'viewpoint', access: 'private', name: 'Residents\' terrace' }, null, 40.7486, -73.9857],
    ['W', 14, { building: 'yes', wikidata: 'Q11277' }, 'Q11277', 40.759, -73.981],
    ['N', 5844051585, { tourism: 'viewpoint', name: 'Top of the Rock' }, null, 40.75905, -73.981],
  ];
  for (const [type, id, tags, wikidata, lat, lon] of objects) {
    await pool.query(
      'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))',
      [type, id, JSON.stringify(tags), wikidata, lon, lat],
    );
  }
}

const refsOf = (read: DeckLayerRead, qid: string) => (read.unread === undefined ? read.byItem.get(qid)?.map((object) => object.ref) : undefined);

beforeAll(clearLayer);

afterAll(async () => {
  await clearLayer();
  await pool.end();
});

describe('the objects the layer maps beside a skyscraper (#3075)', () => {
  it('answers the viewpoints and the objects whose name names a deck within 60 m, each once, and nothing farther', async () => {
    await layerCutWith(LAYER_SELECTION);
    const read = await layerDeckReader()(ASKED);
    expect(read.unread).toBeUndefined();
    expect(refsOf(read, SHARD.qid)).toEqual(['node/3060887211']);
    expect(refsOf(read, TAIPEI_101.qid)).toEqual(['way/615183621']);
    if (read.unread !== undefined) return;
    expect(read.byItem.get(SHARD.qid)![0]).toEqual({
      ref: 'node/3060887211', metres: 4, tourism: 'viewpoint', viewpoint: null, access: null, name: 'View from the Shard',
    });
    // The unnamed viewpoint and the private one are answered too: the rule, not the read, sets them aside.
    expect(read.byItem.get(EMPIRE_STATE.qid)).toEqual([
      expect.objectContaining({ ref: 'node/15', tourism: 'viewpoint', access: 'private', name: 'Residents\' terrace' }),
      { ref: 'node/13306330095', metres: 33, tourism: 'viewpoint', viewpoint: null, access: null, name: null },
    ]);
  });

  it('reads beside the object that carries the item, where the item\'s point stands apart', async () => {
    await layerCutWith(LAYER_SELECTION);
    const read = await layerDeckReader()([ROCKEFELLER_CENTER]);
    expect(refsOf(read, ROCKEFELLER_CENTER.qid)).toEqual(['node/5844051585']);
    expect(read.unread === undefined && read.byItem.get(ROCKEFELLER_CENTER.qid)![0].metres).toBe(6);
  });

  it('reads nothing from a layer cut without its viewpoints, from one that recorded no selection, or with no layer in place', async () => {
    await layerCutWith(LAYER_SELECTION.filter((entry) => entry !== 'tourism'));
    expect((await layerDeckReader()(ASKED)).unread).toMatch(/cut without its viewpoints/);
    await layerCutWith(null);
    expect((await layerDeckReader()(ASKED)).unread).toMatch(/cut without its viewpoints/);
    await clearLayer();
    expect((await layerDeckReader()(ASKED)).unread).toMatch(/No OpenStreetMap layer is in place/);
  });
});
