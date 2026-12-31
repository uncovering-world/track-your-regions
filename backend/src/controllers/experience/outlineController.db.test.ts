import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord } from '../../services/sync/experienceUpsert.js';
import { outlinesSettled } from '../../services/sync/osm/outlinesAfterCommit.js';
import { readPartOutlines } from '../../services/sync/osm/partOutlines.js';
import { writeSiteOutlines } from '../../services/sync/osm/siteOutlines.js';
import { getExperience } from './experienceQueryController.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { correctOutline, foretellRemoval, handBackOutline, lookAtOutline, previewOutline } from './outlineController.js';
import { correctPlace } from './placeCorrectionController.js';
import { mergePlaces, undoMerge } from './placeMerge.js';

/**
 * A curator's word on a place's outline (#2471, ADR-0354), against PostgreSQL:
 * removed, replaced and handed back, each kept by the next run of the source
 * and the next build of the layer; the whole correction of a place that stood
 * at another's outline, as Al-Hirah (way 1155256213, 70.8 ha, 9,983 m from
 * it); and what a merge, its undo and a separation do to the word.
 *
 * The objects are read off a small OpenStreetMap layer, so nothing is asked of
 * a service but the one Commons file, whose answer is written here. Ids are
 * the fixture's own, deleted before and after.
 */

const DIG = 947101;
const SQUARE = 947102;
const SITE = 947103;
const PART = 947104;
const PART_TWO = 947105;
const TWIN = 947106;
const PLACES = [DIG, SQUARE, SITE, PART, PART_TWO, TWIN];
const DIG_ITEM = 'Q947101001';
const SQUARE_ITEM = 'Q947102001';
const CURATOR = '00000000-0000-4000-8000-000000947101';
const AT = new Date('2026-12-14T00:00:00Z');

const ARCHAEOLOGY = 5;
const SQUARES = 9;
const WORLD_HERITAGE = 1;

/** A degree of latitude, in metres. */
const DEGREE_M = 111_320;
const HIRAH = { lon: 44.39, lat: 31.98 };
/** `metres` north of the outline's corner, which is where its point stands. */
const north = (metres: number) => ({ lon: HIRAH.lon, lat: HIRAH.lat + metres / DEGREE_M });

/** A square of `side` metres whose south-west corner is `at`. */
function square(at: { lon: number; lat: number }, side: number): string {
  const [lat, lon] = [side / DEGREE_M, side / DEGREE_M / Math.cos(at.lat * Math.PI / 180)];
  return `POLYGON((${at.lon} ${at.lat}, ${at.lon + lon} ${at.lat}, ${at.lon + lon} ${at.lat + lat}, ${at.lon} ${at.lat + lat}, ${at.lon} ${at.lat}))`;
}

const WHOLE = 'relation/94710001';
const PIECE = 'way/94710002';

// No test here reaches a service: one that would has its answer written, or fails.
const asked = vi.spyOn(globalThis, 'fetch');

let admin: Express.User;
let stranger: Express.User;

async function clear(): Promise<void> {
  await pool.query('TRUNCATE osm_layer_builds, osm_objects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'osm-planet'");
  const made = (await pool.query<{ id: number }>(
    'SELECT separated_id AS id FROM experience_separations WHERE original_id = ANY($1)', [PLACES],
  )).rows.map(row => row.id);
  const all = [...PLACES, ...made];
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1)', [all]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [all]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE id = ANY($1)', [all]);
  await pool.query('DELETE FROM place_identifier_verdicts WHERE experience_id = ANY($1)', [all]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [all]);
  await pool.query('DELETE FROM users WHERE uuid::text = $1', [CURATOR]);
}

async function object(ref: string, wkt: string, tags: Record<string, string> = {}): Promise<void> {
  const [type, id] = ref.split('/');
  await pool.query(
    'INSERT INTO osm_objects (osm_type, osm_id, tags, wikidata, geom) VALUES ($1, $2, $3, $4, ST_GeomFromText($5, 4326))',
    [type === 'way' ? 'W' : 'R', id, tags, tags.wikidata ?? null, wkt],
  );
}

/** One pass of Archaeology's run over the dig: the point its item gives, and the outline the map draws for it. */
const digRun = (outline: string | null, at = HIRAH, tags: Record<string, string> | null = null) => upsertExperienceRecord({
  sourceId: ARCHAEOLOGY, externalId: DIG_ITEM, name: 'Al-Hirah (fixture)', nameLocal: {}, subtitle: null, description: null,
  type: 'site', tags: [], ...at, imageUrl: null, metadata: outline ? { osm: { extentFrom: 'way/1155256213', verdict: 'ruin' } } : {},
  boundaryWkt: outline, boundaryTags: tags, readsExtents: true,
});

interface Ground { lon: number | null; lat: number | null; shape: string; ref: string | null; claims: string[]; curated: number }

/** What the place holds: its coordinate to about a metre, its shape, what its outline was read from, and what curators hold of it. */
const ground = async (id: number): Promise<Ground> => (await pool.query<Ground>(
  `SELECT round(ST_X(e.location)::numeric, 5)::float AS lon, round(ST_Y(e.location)::numeric, 5)::float AS lat, e.shape,
          (SELECT g.object_refs[1] FROM record_geometries g WHERE g.id = e.boundary_view_id) AS ref,
          ARRAY(SELECT unnest(e.curated_fields) ORDER BY 1) AS claims,
          (SELECT count(*)::int FROM record_geometries g WHERE g.experience_id = e.id AND g.record_id IS NULL) AS curated
     FROM experiences e WHERE e.id = $1`, [id],
)).rows[0];
/** How many metres the pin lies off the outline the place shows. */
const offOutline = async (id: number): Promise<number> => (await pool.query<{ metres: number }>(
  'SELECT round(ST_Distance(pin::geography, boundary::geography))::int AS metres FROM experiences WHERE id = $1', [id],
)).rows[0].metres;
const rounded = ({ lon, lat }: { lon: number; lat: number }) => ({ lon: Number(lon.toFixed(5)), lat: Number(lat.toFixed(5)) });

const say = (id: number, named: string | null, caller = admin) => correctOutline({ params: { id }, body: { object: named }, caller });
const handBack = (id: number) => handBackOutline({ params: { id }, caller: admin });
const move = (id: number, to: { lon: number; lat: number }) =>
  correctPlace({ params: { id }, body: { longitude: to.lon, latitude: to.lat, imageUrl: undefined }, caller: admin });
const history = async (id: number) => (await pool.query<{ action: string; details: Record<string, unknown> }>(
  `SELECT action, details FROM experience_curation_log WHERE experience_id = $1 AND action LIKE 'outline%' ORDER BY id`, [id],
)).rows;

/** The dig as its source first brought it, at the corner of the outline `outline` draws. */
async function dig(outline: string | null): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [DIG, 'Al-Hirah (fixture)', HIRAH.lon, HIRAH.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location, accepted_location)
     SELECT $1, s.kind_id, s.id, $2, 'site', 'auto', NOW(), p.at, p.at
       FROM experience_sources s, (SELECT ST_SetSRID(ST_MakePoint($4, $5), 4326) AS at) p WHERE s.id = $3`,
    [DIG, DIG_ITEM, ARCHAEOLOGY, HIRAH.lon, HIRAH.lat],
  );
  await digRun(outline);
}

beforeEach(async () => {
  asked.mockReset().mockRejectedValue(new Error('this spec asks no service'));
  await clear();
  const curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
  admin = { id: curatorId, role: 'admin' } as Express.User;
  stranger = { id: curatorId, role: 'curator' } as Express.User;
  const build = (await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('osm-planet', 'local', 'success') RETURNING id",
  )).rows[0].id;
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, drawn)
     VALUES ($1, 'planet-261214.osm.pbf', $2::date, $2, 1, 0, NULL)`, [build, AT],
  );
  await object(WHOLE, square(north(-500), 1200), { name: 'الحيرة', 'name:en': 'Al-Hirah, the whole city' });
  await object(PIECE, square(north(300), 60), { name: 'A church of Al-Hirah' });
});

afterAll(async () => {
  await outlinesSettled();
  await clear();
  await pool.end();
});

describe("a curator's word on an outline (ADR-0354 decision 2)", () => {
  it('takes the outline off, which the next run leaves off, and hands it back', async () => {
    await dig(square(HIRAH, 800));
    expect(await ground(DIG)).toMatchObject({ shape: 'area', ref: 'way/1155256213', lon: null });

    expect(await say(DIG, null)).toMatchObject({ placeId: DIG, drawn: false });
    const without = { shape: 'point', ref: null, claims: ['boundary'], curated: 0, ...rounded(HIRAH) };
    expect(await ground(DIG)).toEqual(without);
    await digRun(square(HIRAH, 900));
    expect(await ground(DIG)).toEqual(without);

    expect(await handBack(DIG)).toMatchObject({ placeId: DIG, drawn: true });
    expect(await ground(DIG)).toMatchObject({ shape: 'area', ref: 'way/1155256213', claims: [], lon: null });
    expect(await history(DIG)).toEqual([
      { action: 'outline_removed', details: { placeId: DIG, was: ['way/1155256213'], wasCalled: [null] } },
      { action: 'outline_handed_back', details: { placeId: DIG, shows: ['way/1155256213'], showsCalled: [null] } },
    ]);
  });

  it('puts the whole in the stead of a piece, which the next run leaves, and hands the piece back', async () => {
    await dig(square(HIRAH, 60));
    expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: 'way/1155256213' });

    expect(await say(DIG, 'https://www.openstreetmap.org/relation/94710001')).toMatchObject({ placeId: DIG, drawn: true });
    const whole = { shape: 'area', ref: WHOLE, claims: ['boundary'], curated: 1, lon: null, lat: null };
    expect(await ground(DIG)).toEqual(whole);
    await digRun(square(HIRAH, 70));
    await digRun(null);
    expect(await ground(DIG)).toEqual(whole);
    // The run wrote its own view under the word all the while, so there is one to hand back to.
    await digRun(square(HIRAH, 70));
    await handBack(DIG);
    expect(await ground(DIG)).toEqual({ shape: 'point', ref: 'way/1155256213', claims: [], curated: 0, ...rounded(HIRAH) });
    expect(await history(DIG)).toEqual([
      { action: 'outline_replaced', details: {
        placeId: DIG, object: WHOLE, name: 'Al-Hirah, the whole city',
        was: ['way/1155256213'], wasCalled: [null], shows: [WHOLE], showsCalled: ['Al-Hirah, the whole city'],
      } },
      { action: 'outline_handed_back', details: {
        placeId: DIG, was: [WHOLE], wasCalled: ['Al-Hirah, the whole city'], shows: ['way/1155256213'], showsCalled: [null],
      } },
    ]);
  });

  it("keeps one curator's outline a place, the last one named, and takes it off with the word", async () => {
    await dig(null);
    await say(DIG, WHOLE);
    await say(DIG, PIECE);
    expect(await ground(DIG)).toMatchObject({ ref: PIECE, curated: 1 });
    await say(DIG, null);
    expect(await ground(DIG)).toMatchObject({ ref: null, curated: 0, claims: ['boundary'] });
  });

  it("is kept by a layer build, on a place whose outline the layer draws", async () => {
    await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
      [SQUARE, 'A square (outline fixture)', HIRAH.lon, HIRAH.lat]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location, accepted_location)
       SELECT $1, s.kind_id, s.id, $2, 'square', 'auto', NOW(), p.at, p.at
         FROM experience_sources s, (SELECT ST_SetSRID(ST_MakePoint($4, $5), 4326) AS at) p WHERE s.id = $3`,
      [SQUARE, SQUARE_ITEM, SQUARES, HIRAH.lon, HIRAH.lat],
    );
    await object('relation/94710003', square(HIRAH, 200), { type: 'multipolygon', place: 'square', wikidata: SQUARE_ITEM });
    await writeSiteOutlines(AT);
    expect(await ground(SQUARE)).toMatchObject({ ref: 'relation/94710003', shape: 'area' });

    await say(SQUARE, null);
    await writeSiteOutlines(new Date('2026-12-21T00:00:00Z'));
    expect(await ground(SQUARE)).toMatchObject({ ref: null, claims: ['boundary'], ...rounded(HIRAH) });
    await say(SQUARE, PIECE);
    await writeSiteOutlines(new Date('2026-12-28T00:00:00Z'));
    expect(await ground(SQUARE)).toMatchObject({ ref: PIECE, curated: 1 });
    await handBack(SQUARE);
    expect(await ground(SQUARE)).toMatchObject({ ref: 'relation/94710003', claims: [], curated: 0 });
  });

  it("makes the outline the place's own at any distance, where a source's 5 km off would be a drawing beside its pin (decision 5)", async () => {
    await dig(square(north(5000), 800));
    expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: 'way/1155256213', ...rounded(HIRAH) });
    await object('way/94710004', square(north(5000), 800));
    await say(DIG, 'way/94710004');
    expect(await ground(DIG)).toMatchObject({ shape: 'area', ref: 'way/94710004', lon: null });
    // A shape a curator pinned still decides.
    await pool.query("UPDATE experiences SET shape = 'point', shape_pinned_at = now() WHERE id = $1", [DIG]);
    expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: 'way/94710004' });
    expect(await offOutline(DIG)).toBe(0);
  });

  it('stands the pin on an outline too small for an area, 5 km off and of another name, and takes it back with it (ADR-0352)', async () => {
    await dig(null);
    await object('way/94710005', square(north(5000), 60), { name: 'A mound' });
    await say(DIG, 'way/94710005');
    expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: 'way/94710005' });
    expect(await offOutline(DIG)).toBe(0);
    await digRun(null);
    expect(await offOutline(DIG)).toBe(0);
    await say(DIG, null);
    expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: null, ...rounded(HIRAH) });
  });

  it.each([['small', 60], ['of 70 ha', 840]])(
    "sends the pin back to its source's point where the outline %s that carries the place's name is taken off (ADR-0352)",
    async (_what, side) => {
      await dig(null);
      const named = () => digRun(square(north(7800), side), HIRAH, { name: 'Ruins of Al-Hirah Kingdom' });
      await named();
      expect(await offOutline(DIG)).toBe(0);
      await say(DIG, null);
      const without = { shape: 'point', ref: null, claims: ['boundary'], curated: 0, ...rounded(HIRAH) };
      expect(await ground(DIG)).toEqual(without);
      await named();
      expect(await ground(DIG)).toEqual(without);
      await handBack(DIG);
      expect(await offOutline(DIG)).toBe(0);
    },
  );

  it('gives back the point it replaced where no source holds one', async () => {
    const at = 'ST_SetSRID(ST_MakePoint($3, $4), 4326)';
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, $2, ${at})`, [DIG, 'A campus no source lists (fixture)', HIRAH.lon, HIRAH.lat]);
    const before = await ground(DIG);
    for (const takeOff of [() => handBack(DIG), () => say(DIG, null)]) {
      await say(DIG, WHOLE);
      expect(await ground(DIG)).toMatchObject({ shape: 'area', ref: WHOLE, lon: null });
      await takeOff();
      expect(await ground(DIG)).toMatchObject({ shape: 'point', ref: null, ...rounded(HIRAH) });
    }
    await handBack(DIG);
    expect(await ground(DIG)).toEqual(before);
  });

  it('goes with the claim, whoever releases it', async () => {
    await dig(null);
    await say(DIG, WHOLE);
    await pool.query("UPDATE experiences SET curated_fields = '{}' WHERE id = $1", [DIG]);
    expect(await ground(DIG)).toMatchObject({ ref: null, curated: 0, ...rounded(HIRAH) });
  });
});

describe('what a curator is told before a removal (#3883)', () => {
  const look = (id: number, caller = admin) => lookAtOutline({ params: { id }, caller });
  const foretell = (id: number, caller = admin) => foretellRemoval({ params: { id }, caller });
  const everything = async () => (await pool.query<{ row: string }>(
    `SELECT e::text AS row FROM experiences e WHERE e.id = $1 UNION ALL SELECT g::text FROM record_geometries g WHERE g.experience_id = $1
     UNION ALL SELECT l::text FROM experience_curation_log l WHERE l.experience_id = $1`, [DIG],
  )).rows;

  it.each([['small', 60], ['of 70 ha', 840]])('is how far the removal then moves the marker, of an outline %s, and nothing is written', async (_what, side) => {
    await dig(null);
    await digRun(square(north(7800), side), HIRAH, { name: 'Ruins of Al-Hirah Kingdom' });
    await object('way/1155256213', square(north(7800), side), { name: 'اثار مملكة الحيرة', 'name:en': 'Ruins of Al-Hirah Kingdom' });
    const before = await everything();
    expect(await look(DIG)).toEqual({ objects: [{ object: 'way/1155256213', called: 'Ruins of Al-Hirah Kingdom' }], holdsMarker: true });
    const removal = await foretell(DIG);
    expect(await everything()).toEqual(before);
    expect(removal.refusal).toBeNull();
    expect(removal.movesMetres).toBeGreaterThan(7700);
    expect((await say(DIG, null)).movedMetres).toBeCloseTo(removal.movesMetres!, 3);
    expect((await history(DIG))[0].details).toMatchObject({ wasCalled: ['Ruins of Al-Hirah Kingdom'] });
    expect((await handBack(DIG)).movedMetres).toBeCloseTo(removal.movesMetres!, 3);
  });

  it('is that the marker stays, where the outline does not hold it, and what an object with no name is', async () => {
    await dig(square(HIRAH, 60));
    await object('way/1155256213', square(HIRAH, 60), { barrier: 'wall' });
    expect(await look(DIG)).toEqual({ objects: [{ object: 'way/1155256213', called: 'an unnamed wall' }], holdsMarker: false });
    expect(await foretell(DIG)).toEqual({ movesMetres: 0, refusal: null });
  });

  it('is why it cannot be taken off, where nothing else puts the place on the map', async () => {
    await dig(square(HIRAH, 800));
    await pool.query('UPDATE source_records SET reported_location = NULL, accepted_location = NULL WHERE experience_id = $1', [DIG]);
    expect(await foretell(DIG)).toEqual({ movesMetres: null, refusal: expect.stringMatching(/all that puts the place on the map/) });
  });

  it('calls an object the layer no longer holds as it was called when a curator named it', async () => {
    await dig(null);
    await say(DIG, WHOLE);
    await pool.query('TRUNCATE osm_objects');
    expect((await look(DIG)).objects).toEqual([{ object: WHOLE, called: 'Al-Hirah, the whole city' }]);
  });

  it('is told to nobody outside their scope', async () => {
    await dig(square(HIRAH, 800));
    await expect(look(DIG, stranger)).rejects.toMatchObject({ statusCode: 403 });
    await expect(foretell(DIG, stranger)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('gives up where a run is writing the place, and writes nothing', async () => {
    await dig(square(HIRAH, 800));
    const run = await pool.connect();
    try {
      await run.query('BEGIN');
      await run.query('SELECT 1 FROM experiences WHERE id = $1 FOR UPDATE', [DIG]);
      await expect(foretell(DIG)).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await run.query('ROLLBACK');
      run.release();
    }
    expect(await ground(DIG)).toMatchObject({ ref: 'way/1155256213' });
  });
});

describe('a pin that stands at the outline of another place (Al-Hirah)', () => {
  it.each([
    ['70 ha, 10 km from the right point', 840, 9983],
    ['70 ha, 900 m from the right point', 840, 1740],
    ['0.5 ha, 10 km from the right point', 70, 9983],
    ['0.5 ha, 500 m from the right point', 70, 570],
  ])('is moved, the outline of %s taken off, and both stay after the next run', async (_what, side, metres) => {
    const right = north(metres);
    const corrected = { shape: 'point', ref: null, claims: ['boundary', 'location'], curated: 0, ...rounded(right) };
    for (const pinFirst of [true, false]) {
      await pool.query('DELETE FROM experiences WHERE id = $1', [DIG]);
      await dig(square(HIRAH, side));
      const acts = [() => move(DIG, right), () => say(DIG, null)];
      for (const act of pinFirst ? acts : acts.reverse()) await act();
      expect(await ground(DIG)).toEqual(corrected);
      await digRun(square(HIRAH, side + 5));
      expect(await ground(DIG)).toEqual(corrected);
      // Handing the outline back leaves the curator's coordinate the curator's.
      await handBack(DIG);
      await say(DIG, null);
      expect(await ground(DIG)).toEqual(corrected);
    }
  });
});

describe("a serial site and its parts", () => {
  beforeEach(async () => {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, 'A serial site (outline fixture)', ST_SetSRID(ST_MakePoint($4, $5), 4326)),
         ($2, 'Its first part', ST_SetSRID(ST_MakePoint($4, $5), 4326)), ($3, 'Its second part', ST_SetSRID(ST_MakePoint($4, $6), 4326))`,
      [SITE, PART, PART_TWO, HIRAH.lon, HIRAH.lat, HIRAH.lat + 0.2],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '947103', 'auto', NOW() FROM experience_sources s WHERE s.id = $2`, [SITE, WORLD_HERITAGE],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location)
       SELECT p.id, $1, 10, '947103-00' || p.n, e.name, e.location
         FROM (VALUES ($2::int, 1), ($3::int, 2)) p(id, n) JOIN experiences e ON e.id = p.id`,
      [SITE, PART, PART_TWO],
    );
    await object('way/94710005', square(HIRAH, 300), { 'ref:whc': '947103-001' });
    await readPartOutlines(AT);
  });

  it("takes a part's outline off, which puts it at its line's point again, whatever the layer draws", async () => {
    expect(await ground(PART)).toMatchObject({ shape: 'area', ref: 'way/94710005', lon: null });
    await say(PART, null);
    const without = { shape: 'point', ref: null, claims: ['boundary'], curated: 0, ...rounded(HIRAH) };
    expect(await ground(PART)).toEqual(without);
    await readPartOutlines(new Date('2026-12-21T00:00:00Z'));
    expect(await ground(PART)).toEqual(without);
    await handBack(PART);
    expect(await ground(PART)).toMatchObject({ shape: 'area', ref: 'way/94710005', claims: [] });
    // Said of the part, and kept in the history of the site it answers under.
    expect((await history(SITE)).map(row => row.details)).toMatchObject([{ placeId: PART, placeName: 'Its first part' }, { placeId: PART }]);
  });

  it('stands a part on its own small outline again once a merge that took it off is undone (decision 6)', async () => {
    const small = square(north(300), 60);
    await pool.query('DELETE FROM osm_objects WHERE osm_id = 94710005');
    await object('way/1155256213', small, { 'ref:whc': '947103-001' });
    await readPartOutlines(AT);
    const before = await ground(PART);
    expect(before).toMatchObject({ shape: 'point', ref: 'way/1155256213' });
    expect(before.lat).toBeGreaterThan(HIRAH.lat);
    await dig(small);
    await say(DIG, null);
    const { result } = await mergePlaces({ survivorId: PART, foldedId: DIG, mergedBy: admin.id, reason: 'curator' });
    expect(await ground(PART)).toMatchObject({ ref: null, claims: ['boundary'] });
    expect((await undoMerge(result!.mergeId, admin.id)).refusal).toBeUndefined();
    expect(await ground(PART)).toEqual(before);
  });

  it('takes no outline on the site itself, which its parts draw', async () => {
    expect((await ground(SITE)).shape).toBe('none');
    await expect(say(SITE, WHOLE)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/shown by its parts/) });
    await expect(previewOutline({ params: { id: SITE }, body: { object: WHOLE }, caller: admin })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('a merge, its undo and a separation (decision 6)', () => {
  let twinRecord = 0;
  let digRecord = 0;

  beforeEach(async () => {
    await dig(square(HIRAH, 800));
    await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
      [TWIN, 'Al-Hirah as a square (fixture)', HIRAH.lon, HIRAH.lat]);
    twinRecord = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, curation_state, published_at, reported_location, accepted_location)
       SELECT $1, s.kind_id, s.id, 'Q947106001', 'square', 'auto', NOW(), p.at, p.at
         FROM experience_sources s, (SELECT ST_SetSRID(ST_MakePoint($3, $4), 4326) AS at) p WHERE s.id = $2 RETURNING id`,
      [TWIN, SQUARES, HIRAH.lon, HIRAH.lat],
    )).rows[0].id;
    digRecord = (await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1', [DIG])).rows[0].id;
  });

  const merge = async () => {
    const { result, refusal } = await mergePlaces({ survivorId: TWIN, foldedId: DIG, mergedBy: admin.id, reason: 'curator' });
    expect(refusal).toBeUndefined();
    return result!.mergeId;
  };
  const undo = async (mergeId: number) => expect((await undoMerge(mergeId, admin.id)).refusal).toBeUndefined();

  it('brings the outline a curator named to the place that stays, and the undo takes it off again', async () => {
    await say(DIG, WHOLE);
    const mergeId = await merge();
    expect(await ground(TWIN)).toMatchObject({ ref: WHOLE, claims: ['boundary'], curated: 1, shape: 'area' });
    await undo(mergeId);
    expect(await ground(TWIN)).toMatchObject({ ref: null, claims: [], curated: 0, ...rounded(HIRAH) });
    expect(await ground(DIG)).toMatchObject({ ref: WHOLE, claims: ['boundary'], curated: 1 });
  });

  it('keeps out of the place that stays the outline a curator took off', async () => {
    await say(DIG, null);
    const mergeId = await merge();
    expect(await ground(TWIN)).toMatchObject({ ref: null, claims: ['boundary'], ...rounded(HIRAH) });
    await undo(mergeId);
    expect(await ground(TWIN)).toMatchObject({ ref: null, claims: [] });
    expect(await ground(DIG)).toMatchObject({ ref: null, claims: ['boundary'] });
  });

  const drawTwin = (ref: string, wkt: string) => pool.query(
    `INSERT INTO record_geometries (record_id, experience_id, role, geom, object_refs, door, read_at)
     VALUES ($1, $2, 'outline', ST_Multi(ST_GeomFromText($3, 4326)), ARRAY[$4], 'local', now())`,
    [twinRecord, TWIN, wkt, ref],
  );
  const choices = async (id: number) => (await pool.query(
    "SELECT chosen_membership_id AS chosen FROM experience_view_choices WHERE experience_id = $1 AND field = 'outline'", [id],
  )).rows;

  it("keeps another outline the place that stays shows as its source's, so one far off never moves the pin", async () => {
    await drawTwin('way/94710009', square(north(5000), 500));
    const before = await ground(TWIN);
    expect(before).toMatchObject({ ref: 'way/94710009', claims: [], ...rounded(HIRAH) });
    await say(DIG, null);
    const mergeId = await merge();
    expect(await ground(TWIN)).toEqual(before);
    expect(await choices(TWIN)).toEqual([{ chosen: twinRecord }]);
    await undo(mergeId);
    expect(await ground(TWIN)).toEqual(before);
    expect(await choices(TWIN)).toEqual([]);
    expect(await ground(DIG)).toMatchObject({ ref: null, claims: ['boundary'] });
  });

  it('takes the same object off the place that stays too, and the undo gives it back', async () => {
    await drawTwin('way/1155256213', square(north(5000), 500));
    await say(DIG, null);
    const mergeId = await merge();
    expect(await ground(TWIN)).toMatchObject({ ref: null, claims: ['boundary'], ...rounded(HIRAH) });
    await undo(mergeId);
    expect(await ground(TWIN)).toMatchObject({ ref: 'way/1155256213', claims: [] });
  });

  it('leaves the word a curator gave on the place that stays, and one given since the merge stays after its undo', async () => {
    await say(DIG, WHOLE);
    await say(TWIN, PIECE);
    await undo(await merge());
    expect(await ground(TWIN)).toMatchObject({ ref: PIECE, claims: ['boundary'], curated: 1 });

    await handBack(TWIN);
    const mergeId = await merge();
    await say(TWIN, null);
    // Its transaction may have begun before the merge's and waited for the place.
    await pool.query("UPDATE experience_curation_log SET created_at = '2026-01-01' WHERE experience_id = $1 AND action = 'outline_removed'", [TWIN]);
    await undo(mergeId);
    expect(await ground(TWIN)).toMatchObject({ ref: null, claims: ['boundary'] });
  });

  it("carries nothing where no curator spoke, so the place shows its records' outline", async () => {
    const mergeId = await merge();
    expect(await ground(TWIN)).toMatchObject({ ref: 'way/1155256213', claims: [], curated: 0 });
    await undo(mergeId);
    expect(await ground(DIG)).toMatchObject({ ref: 'way/1155256213' });
  });

  it("leaves the word with the place a kind is separated from, whose record takes its own outline along", async () => {
    await merge();
    await say(TWIN, WHOLE);
    const { result, refusal } = await separateMembership({ placeId: TWIN, membershipId: digRecord, separatedBy: admin.id });
    expect(refusal).toBeUndefined();
    expect(await ground(TWIN)).toMatchObject({ ref: WHOLE, claims: ['boundary'], curated: 1 });
    expect(await ground(result!.separatedId)).toMatchObject({ ref: 'way/1155256213', curated: 0 });
    expect((await ground(result!.separatedId)).claims).not.toContain('boundary');
    expect((await undoSeparation(result!.separationId, admin.id)).refusal).toBeUndefined();
    expect(await ground(TWIN)).toMatchObject({ ref: WHOLE, claims: ['boundary'], curated: 1 });
  });
});

describe('what a curator is answered', () => {
  it('previews an object with its name, area and distance from the pin, and keeps nothing', async () => {
    await dig(square(HIRAH, 60));
    const seen = await previewOutline({ params: { id: DIG }, body: { object: PIECE }, caller: admin });
    expect(seen).toMatchObject({ origin: 'osm', object: PIECE, name: 'A church of Al-Hirah', licence: null });
    expect(seen.areaKm2).toBeCloseTo(0.0036, 4);
    expect(seen.distanceKm).toBeCloseTo(0.3, 1);
    expect(seen.geometry.type).toBe('MultiPolygon');
    expect(await ground(DIG)).toMatchObject({ ref: 'way/1155256213', claims: [], curated: 0 });
  });

  it("credits a Commons outline by its file and licence, never as OpenStreetMap's", async () => {
    await dig(square(HIRAH, 60));
    const file = { license: 'CC-BY-SA-4.0', data: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {},
      geometry: { type: 'Polygon', coordinates: [[[44.38, 31.97], [44.4, 31.97], [44.4, 31.99], [44.38, 31.97]]] } }] } };
    asked.mockImplementation(async () => new Response(JSON.stringify(
      { query: { pages: [{ title: 'Data:Al-Hirah.map', revisions: [{ slots: { main: { content: JSON.stringify(file) } } }] }] } },
    )));
    await say(DIG, 'Data:al-Hirah.map');
    const detail = await getExperience({ params: { id: DIG }, caller: admin } as Parameters<typeof getExperience>[0]);
    expect(detail.outline).toEqual({ origin: 'commons', objects: ['Data:Al-Hirah.map'], licence: 'CC-BY-SA-4.0', by_curator: true });
    expect(detail.outline_claimed).toBe(true);
  });

  it.each([
    ['removes no outline where there is none', null, null, 409, /shows no outline/],
    ['takes no line for an outline', 'way/94710006', null, 422, /a line or a point/],
  ])('%s', async (_what, named, outline, statusCode, message) => {
    await object('way/94710006', 'GEOMETRYCOLLECTION(POLYGON((44 32, 44.1 32, 44 32, 44 32)), LINESTRING(44 32, 44.1 32))');
    await dig(outline);
    await expect(say(DIG, named)).rejects.toMatchObject({ statusCode, message: expect.stringMatching(message) });
    expect(await ground(DIG)).toMatchObject({ claims: [], curated: 0 });
    expect(await history(DIG)).toEqual([]);
  });

  it('leaves the outline of a place that nothing else puts on the map', async () => {
    await dig(square(HIRAH, 800));
    await pool.query('UPDATE source_records SET reported_location = NULL, accepted_location = NULL WHERE experience_id = $1', [DIG]);
    await expect(say(DIG, null)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/Set its coordinates first/) });
    expect(await ground(DIG)).toMatchObject({ ref: 'way/1155256213', shape: 'area', claims: [] });
  });

  it('hands back nothing no curator holds', async () => {
    await dig(square(HIRAH, 60));
    await expect(handBack(DIG)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('refuses a curator whose scope does not reach the place, before anything is read', async () => {
    await dig(square(HIRAH, 60));
    for (const act of [
      () => say(DIG, WHOLE, stranger), () => say(DIG, null, stranger),
      () => previewOutline({ params: { id: DIG }, body: { object: 'node/1' }, caller: stranger }),
      () => handBackOutline({ params: { id: DIG }, caller: stranger }),
    ]) await expect(act()).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('the table holds one word a place, and only of a kind it can credit', () => {
  const insert = (over: Record<string, unknown>) => {
    const row = {
      experience_id: DIG, role: 'outline', origin: 'commons', object_refs: ['Data:A.map'], licence: 'CC0-1.0', door: 'commons',
      read_at: AT, curated_at: AT, ...over,
    };
    const names = Object.keys(row);
    return pool.query(
      `INSERT INTO record_geometries (geom, ${names.join(', ')})
       VALUES (ST_Multi(ST_GeomFromText('${square(HIRAH, 60)}', 4326)), ${names.map((_, i) => '$' + String(i + 1)).join(', ')})`,
      Object.values(row),
    );
  };

  it.each([
    ['a licence that lets nobody change it', { licence: 'CC-BY-ND-4.0' }, 'record_geometries_licence_free'],
    ['a Commons file with no licence', { licence: null }, 'record_geometries_commons_file'],
    ['a licence on OpenStreetMap', { origin: 'osm', door: 'local', object_refs: ['way/1'] }, 'record_geometries_commons_file'],
    ['an outline nobody named and no source drew', { curated_at: null }, 'record_geometries_a_source_or_a_curator'],
  ])('refuses %s', async (_what, over, constraint) => {
    await dig(null);
    await expect(insert(over)).rejects.toMatchObject({ constraint });
  });

  it("refuses a second curator's outline", async () => {
    await dig(null);
    await insert({});
    await expect(insert({})).rejects.toMatchObject({ constraint: 'record_geometries_one_curators' });
  });
});
