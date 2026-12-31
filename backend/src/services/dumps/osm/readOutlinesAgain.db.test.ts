import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { readPartOutlines } from '../../sync/osm/partOutlines.js';
import { writeNamedOutlines } from '../../sync/osm/namedOutlines.js';
import { writeSiteOutlines } from '../../sync/osm/siteOutlines.js';
import { readOutlinesAgain } from './layerBuild.js';

vi.mock('../../sync/osm/namedOutlines.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../sync/osm/namedOutlines.js')>();
  return { ...actual, writeNamedOutlines: vi.fn(actual.writeNamedOutlines) };
});
vi.mock('../../sync/osm/siteOutlines.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../sync/osm/siteOutlines.js')>();
  return { ...actual, writeSiteOutlines: vi.fn(actual.writeSiteOutlines) };
});
vi.mock('../../sync/osm/partOutlines.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../sync/osm/partOutlines.js')>();
  return { ...actual, readPartOutlines: vi.fn(actual.readPartOutlines) };
});

/**
 * The OpenStreetMap layer's outlines read again from the layer in place,
 * cutting nothing (#3293), against PostgreSQL: the admin's *Read the outlines
 * again*, which the dump worker runs as a re-derive of the layer.
 *
 * A World Heritage site that is not serial, standing in an area tagged with
 * its number, holds no outline: the area came into the layer after the read
 * that would have given it one. Read again, it takes it; over a layer that
 * holds no object, as a crash of the database leaves it, nothing is read and
 * nothing taken away; and a read cancelled before it starts writes nothing.
 * Fixture numbers below the lane's floor, deleted before and after, and the
 * layer's tables emptied as every spec with a layer of its own does
 * (`docs/tech/development-guide.md`).
 */

const SITE = 97350;
const AREA = 97350001;
const AT = new Date('2026-12-14T00:00:00Z');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
}

/** A square polygon `metres` from its centre each way, as WKT. */
function square(lon: number, lat: number, metres: number): string {
  const dlat = metres / 111_320;
  const dlon = dlat / Math.cos(lat * Math.PI / 180);
  return `POLYGON((${lon - dlon} ${lat - dlat}, ${lon + dlon} ${lat - dlat}, ${lon + dlon} ${lat + dlat}, ${lon - dlon} ${lat + dlat}, ${lon - dlon} ${lat - dlat}))`;
}

const outline = async () => (await pool.query<{ object_refs: string[]; read_at: Date }>(
  `SELECT object_refs, read_at FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [SITE],
)).rows;

const phases: string[] = [];
const options = (signal = new AbortController().signal) => ({ signal, onPhase: (message: string) => { phases.push(message); } });

beforeEach(async () => {
  phases.length = 0;
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Outline fixture site', ST_SetSRID(ST_MakePoint(77.185, 28.5245), 4326))`,
    [SITE],
  );
  await pool.query(
    `WITH r AS (
       INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = 1
       RETURNING id)
     INSERT INTO record_heritage_inscriptions (record_id, area_ha) SELECT id, 100 FROM r`,
    [SITE, String(SITE)],
  );
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, NULL, ST_GeomFromText($4, 4326))',
    ['W', AREA, { 'ref:whc': String(SITE), historic: 'yes' }, square(77.185, 28.5245, 200)],
  );
  const build = (await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id",
  )).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261214.osm.pbf', $2::date, $2, 1, 0, NULL)`,
    [build, AT],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("the layer's outlines read again, cutting nothing (#3293)", () => {
  it('gives a site the outline the layer in place holds for it, and says what it read', async () => {
    expect(await outline()).toEqual([]);

    const said = await readOutlinesAgain(options());

    expect(said).toMatch(/^[\d,]+ World Heritage sites and squares hold an outline, and [\d,]+ outlines changed\./);
    expect(await outline()).toEqual([{ object_refs: [`way/${AREA}`], read_at: AT }]);
    expect(phases).toEqual([
      'Reading the outlines of the World Heritage sites and the squares...',
      'Reading the outlines of the parts of serial World Heritage sites...',
      'Reading the outlines of the places OpenStreetMap maps away from their points...',
    ]);
  });

  it('names in a note the places whose border is broken on OpenStreetMap, at every read (#3875)', async () => {
    await pool.query(`UPDATE osm_objects SET osm_type = 'R', tags = tags || '{"type": "boundary"}' WHERE osm_id = $1`, [AREA]);
    await readOutlinesAgain(options());
    await pool.query('UPDATE osm_objects SET geom = NULL WHERE osm_id = $1', [AREA]);
    for (let read = 0; read < 2; read += 1) {
      const notes: string[] = [];
      await readOutlinesAgain({ ...options(), onNote: note => notes.push(note) });
      expect(notes).toEqual([
        `the outline read before is kept where the border is broken on OpenStreetMap now: Outline fixture site (${SITE})`,
      ]);
    }
    expect(await outline()).toEqual([{ object_refs: [`relation/${AREA}`], read_at: AT }]);
  });

  it('reads nothing over a layer that holds no object, and takes no outline away', async () => {
    await readOutlinesAgain(options());
    await pool.query('TRUNCATE osm_objects');

    await expect(readOutlinesAgain(options())).rejects.toThrow(/No OpenStreetMap layer with objects is in place/);
    expect(await outline()).toEqual([{ object_refs: [`way/${AREA}`], read_at: AT }]);
    expect(phases.filter(phase => phase.startsWith('Reading the outlines of the World Heritage'))).toHaveLength(1);
  });

  it('fails when no read step read an outline, and says why in its notes', async () => {
    vi.mocked(writeSiteOutlines).mockRejectedValueOnce(new Error('sites refused'));
    vi.mocked(readPartOutlines).mockRejectedValueOnce(new Error('parts refused'));
    vi.mocked(writeNamedOutlines).mockRejectedValueOnce(new Error('places refused'));
    const notes: string[] = [];

    await expect(readOutlinesAgain({ ...options(), onNote: note => { notes.push(note); } }))
      .rejects.toThrow(/No outline was read from the layer in place/);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toContain('sites refused');
    expect(notes[1]).toContain('parts refused');
    expect(notes[2]).toContain('places refused');
    expect(await outline()).toEqual([]);
  });

  it('closes as read when some of the steps read its outlines', async () => {
    vi.mocked(readPartOutlines).mockRejectedValueOnce(new Error('parts refused'));

    const said = await readOutlinesAgain(options());

    expect(said).toMatch(/^[\d,]+ World Heritage sites and squares hold an outline/);
    expect(await outline()).toEqual([{ object_refs: [`way/${AREA}`], read_at: AT }]);
  });

  it('writes nothing once cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(readOutlinesAgain(options(controller.signal))).rejects.toThrow();
    expect(await outline()).toEqual([]);
  });
});
