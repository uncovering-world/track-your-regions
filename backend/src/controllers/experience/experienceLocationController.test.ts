/**
 * Where a reader finds a place, as the SQL each handler sends and the answer
 * it shapes (ADR-0232 decision 3): a place is one pin, and a whole is its
 * leaves' pins. `placePins.db.test.ts` holds the same reads to real rows; here
 * what a mocked query can tell, the gates a statement carries and the keys an
 * answer sends.
 *
 * And the two things a read no longer carries: a stored point, since a curator
 * corrects the place itself (#2652), and a tick on a point, which is a tick on
 * its place.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

// The grounds have a database spec of their own (placeGrounds.db.test.ts); here
// only which places the batch asks them for.
vi.mock('./placeGrounds.js', () => ({
  groundsOf: vi.fn(async () => ({})),
  drawnGroundsOf: vi.fn(async () => ({})),
  groundShapesInView: vi.fn(async () => ({})),
}));

import { pool } from '../../db/index.js';
import { drawnGroundsOf, groundShapesInView, groundsOf } from './placeGrounds.js';
import type { DrawnGround, PlaceGround } from '../../api/responses/experiences.js';
import { ExperienceLocationDetail, RegionExperienceLocation, RegionExperienceLocationsResponse } from '../../api/responses/experiences.js';
import { placeShownSql } from '../../db/membership.js';
import { pinRoughSql } from '../../db/placePins.js';
import { tickableSql } from '../../db/visits.js';
import { placeOrPartOfferedSql, readableByIdSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes, experienceReadRoutes } from '../../routes/experienceRoutes.js';
import { userRoutes } from '../../routes/userRoutes.js';

const placeRead = routeAt(experienceReadRoutes, '/:id/locations');
const regionRead = routeAt(experienceReadRoutes, '/by-region/:regionId/locations');
const postPlaces = routeAt(userRoutes, '/me/visited-experiences/:experienceId/places', 'post');
const deletePlaces = routeAt(userRoutes, '/me/visited-experiences/:experienceId/places', 'delete');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
/** The same mock, in its callable shape: `vi.fn()`'s own type is not callable. */
const answer = mockedQuery as unknown as (sql: string, params?: unknown[]) => Promise<unknown>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

/**
 * A pin as the driver hands it to either read: float8 as a number, the claims
 * as an array. It carries the columns of both reads; each maps only its own,
 * and `respond()` holds the answer to its schema in this lane.
 */
function pinRow(over: Record<string, unknown> = {}) {
  return {
    id: 42, experience_id: 42, name: 'Bodensee', external_ref: null,
    longitude: 9.4, latitude: 47.5, curated_fields: [], in_region: true, region_path: null,
    approximate: null, image_url: null, image_credit: null, wikipedia_url: null, website: null,
    description: null, wikidata_item: null, is_part: false, unread: false, refused: false,
    ...over,
  };
}

/** Answers the pin reads with a pin, and every other statement with the object's own row. */
function answerPinsAndObject() {
  mockedQuery.mockImplementation(async (sql: string) => (/UNION ALL/.test(sql)
    ? { rows: [pinRow()], rowCount: 1 }
    : { rows: [{ id: 42, name: 'Bodensee' }], rowCount: 1 }));
}

/** Every statement the handler sent, in order. */
function sentSql(): string[] {
  return mockedQuery.mock.calls.map(call => String(call[0]));
}

/** The one statement that reads the pins. */
function pinRead(): string {
  const reads = sentSql().filter(sql => /UNION ALL/.test(sql));
  expect(reads).toHaveLength(1);
  return reads[0];
}

/** The client a handler pins for its transaction (#532), its statements answered by the pool's mock. */
function pinClient() {
  const client = {
    query: vi.fn((sql: string, params?: unknown[]) => answer(sql, params)),
    release: vi.fn(),
  };
  mockedConnect.mockReset();
  mockedConnect.mockResolvedValue(client);
  return client;
}

/** Keys a read must never send a reader: a stored point's. */
const POINT_KEYS = ['ordinal', 'point_id', 'location_id', 'created_at', 'curation_state', 'own_point'];

describe('the pins a reader is shown', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    answerPinsAndObject();
  });

  it("sends a place's pin and no point's id, on the object read and on the batch", async () => {
    // The row's id is the place the pin is of, and nothing names a stored
    // point (#2652).
    const read = makeRes();
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, read as never);
    const [row] = JSON.parse(JSON.stringify(read.json.mock.calls[0][0])).locations;
    // A pin whose website stands at one address leaves `websites` out (#1799), and one of no part its dates.
    expect(Object.keys(row).sort())
      .toEqual(Object.keys(ExperienceLocationDetail.shape).filter(key => !['websites', 'time', 'kind_ids'].includes(key)).sort());
    for (const key of POINT_KEYS) expect(row).not.toHaveProperty(key);

    const batch = makeRes();
    await answerRoute(regionRead, { params: { regionId: '7' }, query: {} } as never, batch as never);
    const [pin] = JSON.parse(JSON.stringify(batch.json.mock.calls[0][0])).locationsByExperience[42];
    // An own pin with no reference or picture leaves its row's keys to its row (#657).
    const rowKeys = ['name', 'external_ref', 'image_url', 'image_credit'];
    expect(Object.keys(pin).sort())
      .toEqual(Object.keys(RegionExperienceLocation.shape).filter(key => !rowKeys.includes(key)).sort());
    for (const key of POINT_KEYS) expect(pin).not.toHaveProperty(key);
  });

  it("leaves on the batch's own pin only what its row in the list does not say (#657)", async () => {
    // Seville Cathedral's own pin under the cathedral, and Lagozza di Besnate
    // under the Pile Dwellings: an own pin names nothing its row names, a
    // part's pin keeps every key, and a key the row cannot say stays.
    const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Hungary%2C%20Pest.jpg';
    const credit = (detailsUrl: string) => ({
      author: 'A', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', detailsUrl,
      attributionRequired: true,
    });
    mockedQuery.mockResolvedValue({
      rows: [
        pinRow({ longitude: 9.123456789012345, latitude: 47.000000449 }),
        pinRow({ id: 7, experience_id: 7, name: null }),
        pinRow({ id: 8, experience_id: 8, external_ref: '1363-001', image_url: PICTURE,
          image_credit: credit('https://commons.wikimedia.org/wiki/File:Hungary%2C_Pest.jpg') }),
        pinRow({ id: 9, experience_id: 1363, name: 'Lagozza di Besnate', image_url: PICTURE,
          image_credit: credit('https://example.org/elsewhere') }),
      ],
      rowCount: 4,
    });
    const batch = makeRes();
    await answerRoute(regionRead, { params: { regionId: '7' }, query: {} } as never, batch as never);
    const pins = JSON.parse(JSON.stringify(batch.json.mock.calls[0][0])).locationsByExperience;
    expect(pins[42][0]).toEqual({
      id: 42, experience_id: 42, longitude: 9.123457, latitude: 47, approximate: null, in_region: true, own_pin: true,
    });
    expect(pins[7][0]).toMatchObject({ name: null });
    expect(pins[8][0]).not.toHaveProperty('name');
    expect(pins[8][0]).toMatchObject({ external_ref: '1363-001', image_url: PICTURE });
    expect(pins[8][0].image_credit).not.toHaveProperty('detailsUrl');
    expect(pins[1363][0]).toMatchObject({
      name: 'Lagozza di Besnate', external_ref: null, image_url: PICTURE,
      image_credit: { detailsUrl: 'https://example.org/elsewhere' },
    });
    expect(pins[1363][0]).not.toHaveProperty('own_pin');
    expect(RegionExperienceLocationsResponse.safeParse(batch.json.mock.calls[0][0]).success).toBe(true);
  });

  it("orders a whole's pins by the list's reference, then the name, on every read", async () => {
    // Via Appia's sections, 1708-001 before 1708-002, whatever order the arms read them in.
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, makeRes() as never);
    expect(pinRead()).toMatch(/ORDER BY external_ref, name, id\s*$/);
    for (const query of [{}, { includeChildren: 'false' }]) {
      mockedQuery.mockClear();
      await answerRoute(regionRead, { params: { regionId: '7' }, query } as never, makeRes() as never);
      expect(pinRead()).toMatch(/ORDER BY experience_id, external_ref, name, id\s*$/);
    }
  });

  it("carries how roughly a source placed each place (#1912) on the object read and the batch, its claims on the object read alone", async () => {
    // The Longmen Grottoes, given to the whole minute, its name a curator's:
    // the map draws a ring. A claimed location would answer no ring
    // (`pinRoughSql`), so the claim here is the name's, which only the card's
    // list of places says, from the object's own read (#657).
    mockedQuery.mockResolvedValue({ rows: [pinRow({ curated_fields: ['name'], approximate: 'whole-minute' })], rowCount: 1 });
    let res = makeRes();
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, res as never);
    for (const pin of ['e', 'lf']) expect(pinRead()).toContain(`${pinRoughSql(pin)} AS approximate`);
    expect(res.json.mock.calls[0][0].locations[0]).toMatchObject({ curated_fields: ['name'], approximate: 'whole-minute' });

    for (const query of [{}, { includeChildren: 'false' }]) {
      mockedQuery.mockClear();
      res = makeRes();
      await answerRoute(regionRead, { params: { regionId: '7' }, query } as never, res as never);
      for (const pin of ['e', 'lf']) expect(pinRead()).toContain(`${pinRoughSql(pin)} AS approximate`);
      const [pin] = res.json.mock.calls[0][0].locationsByExperience[42];
      expect(pin).toMatchObject({ approximate: 'whole-minute' });
      expect(pin).not.toHaveProperty('curated_fields');
    }
  });

  it("writes a place's region path on the object read only where a region is asked about (#657)", async () => {
    // The card of the Pile Dwellings in Switzerland writes "Europe > Italy >
    // Lombardia" under a part outside it: the region's world view names the path.
    await answerRoute(placeRead, { params: { id: '42' }, query: { regionId: '7' } } as never, makeRes() as never);
    expect(pinRead()).toContain('WHERE id = $2');
    expect(pinRead()).toMatch(/\) AS region_path/);
    mockedQuery.mockClear();
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, makeRes() as never);
    expect(pinRead()).toContain('NULL::text AS region_path');
    // The batch draws pins and asks no path of any of them.
    for (const query of [{}, { includeChildren: 'false' }]) {
      mockedQuery.mockClear();
      await answerRoute(regionRead, { params: { regionId: '7' }, query } as never, makeRes() as never);
      expect(pinRead()).not.toContain('region_path');
    }
  });

  it("sends own_pin only on a place's own pin, as the last key (#2534)", async () => {
    // Last, so the keys every row repeats stay in one run for compression, and
    // absent where false, so a leaf's pin carries no key at all (ADR-0211).
    mockedQuery.mockResolvedValue({ rows: [pinRow({ id: 42 }), pinRow({ id: 43 })], rowCount: 2 });
    const res = makeRes();
    await answerRoute(regionRead, { params: { regionId: '7' }, query: {} } as never, res as never);
    const sent = JSON.parse(JSON.stringify(res.json.mock.calls[0][0])).locationsByExperience[42];
    expect(Object.keys(sent[0]).at(-1)).toBe('own_pin');
    expect(sent[0].own_pin).toBe(true);
    expect(sent[1]).not.toHaveProperty('own_pin');
  });

  it('draws a pin in a region only for a place the list shows, a leaf only while a reader is shown it', async () => {
    for (const query of [{}, { includeChildren: 'false' }]) {
      mockedQuery.mockClear();
      await answerRoute(regionRead, { params: { regionId: '7' }, query } as never, makeRes() as never);
      const sql = pinRead();
      // The rows the list shows (#521), and a pin only while its place is shown.
      expect(sql).toMatch(/e\.id IN \(SELECT experience_id FROM region_places\)/);
      expect(sql).toContain(placeShownSql('e', TODAY));
      // The whole's leaves a reader is shown, as its "k of N" counts them, with no relaxation.
      expect(sql).toContain('wl.offered AND lf.pin IS NOT NULL');
      expect(sql).not.toMatch(/::boolean/);
    }
  });

  it('asks the grounds of the places it answers for, and sends them beside their pins without their outline (#2652, ADR-0241)', async () => {
    // Naqsh-e Jahan Square, from zoom 11, as the pins read sends it.
    const square: PlaceGround = {
      shape: 'area', pin: [51.6774, 32.6581], extent: [51.6762, 32.6555, 51.6787, 32.6602], shape_min_zoom: 11,
    };
    const outline: DrawnGround = {
      ...square,
      geometry: { type: 'MultiPolygon', coordinates: [[[[51.6762, 32.6555], [51.6787, 32.6555], [51.6787, 32.6602], [51.6762, 32.6555]]]] },
    };
    vi.mocked(groundsOf).mockResolvedValueOnce({ 42: square });
    const res = makeRes();
    await answerRoute(regionRead, { params: { regionId: '7' }, query: {} } as never, res as never);
    expect(groundsOf).toHaveBeenLastCalledWith([42]);
    expect(res.json.mock.calls[0][0].groundsByExperience[42]).toEqual(square);

    // The schema refuses an outline in the pins read: it is the view's to read.
    vi.mocked(groundsOf).mockResolvedValueOnce({ 42: outline });
    await expect(answerRoute(regionRead, { params: { regionId: '7' }, query: {} } as never, makeRes() as never)).rejects.toThrow();

    // A crowded-out place's card is read on its own, and carries its ground there, outline and all.
    vi.mocked(drawnGroundsOf).mockResolvedValueOnce({ 42: outline });
    const card = makeRes();
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, card as never);
    expect(drawnGroundsOf).toHaveBeenLastCalledWith([42]);
    expect(card.json.mock.calls[0][0].ground).toEqual(outline);

    const plain = makeRes();
    await answerRoute(placeRead, { params: { id: '42' }, query: {} } as never, plain as never);
    expect(plain.json.mock.calls[0][0]).not.toHaveProperty('ground');
  });

  it('reads the grounds in view for the region, the box and the whole zoom asked (ADR-0241)', async () => {
    const parks = { type: 'MultiPolygon' as const, coordinates: [[[[13.02, 52.40], [13.04, 52.40], [13.04, 52.41], [13.02, 52.40]]]] };
    vi.mocked(groundShapesInView).mockResolvedValueOnce({ 559: parks });
    const route = routeAt(experienceReadRoutes, '/by-region/:regionId/grounds');
    const res = makeRes();
    await answerRoute(route, { params: { regionId: '6737' }, query: { bbox: '12.9,52.3,13.2,52.5', zoom: '12' } } as never, res as never);
    expect(groundShapesInView).toHaveBeenLastCalledWith({
      regionId: 6737, includeChildren: true, box: { west: 12.9, south: 52.3, east: 13.2, north: 52.5 }, zoom: 12, withRejected: false,
    });
    expect(res.json.mock.calls[0][0]).toEqual({ shapesByExperience: { 559: parks } });

    await answerRoute(route, { params: { regionId: '6737' }, query: { bbox: '170,-20,-170,-10', zoom: '5', includeChildren: 'false' } } as never, makeRes() as never);
    expect(groundShapesInView).toHaveBeenLastCalledWith({
      regionId: 6737, includeChildren: false, box: { west: 170, south: -20, east: -170, north: -10 }, zoom: 5, withRejected: false,
    });
  });

  it.each([
    ['no box', { zoom: '12' }],
    ['a box of three numbers', { bbox: '12.9,52.3,13.2', zoom: '12' }],
    ['no zoom', { bbox: '12.9,52.3,13.2,52.5' }],
    ['a fractional zoom', { bbox: '12.9,52.3,13.2,52.5', zoom: '12.5' }],
    ['a zoom past the map\'s', { bbox: '12.9,52.3,13.2,52.5', zoom: '25' }],
  ])('refuses a grounds read with %s, rather than sending every ground of the region', async (_case, query) => {
    vi.mocked(groundShapesInView).mockClear();
    await expect(answerRoute(routeAt(experienceReadRoutes, '/by-region/:regionId/grounds'),
      { params: { regionId: '6737' }, query } as never, makeRes() as never)).rejects.toMatchObject({ name: 'ZodError' });
    expect(groundShapesInView).not.toHaveBeenCalled();
  });
});

describe('the by-id read and a refused row', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('stops before reading pins when the check rejects the row', async () => {
    // The British Museum, refused by its kind: one query, not two, so a
    // refactor that read the pins first and 404ed afterwards fails here.
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();
    await answerRoute(placeRead, { params: { id: '6205' }, query: {} } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('asks for the object with the refusal predicate', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Museo del Prado' }] }).mockResolvedValueOnce({ rows: [] });
    await answerRoute(placeRead, { params: { id: '1' }, query: {} } as never, makeRes() as never);
    expect(sentSql()[0]).toMatch(/admission <> 'refused'/);
  });
});

/**
 * `/:id/locations` is one of the by-id reads ADR-0025 relaxes the gate for: a
 * curator whose scope reaches the whole is shown its unread leaves too.
 * `maySeeUnreadExperience` resolves the boolean; these pin how it is bound.
 */
describe('the by-id relaxation on /:id/locations', () => {
  beforeEach(() => mockedQuery.mockReset());

  it('binds the gate closed for an anonymous caller, and asks the list only what a reader is shown', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Museo del Prado' }] }).mockResolvedValueOnce({ rows: [] });
    await answerRoute(placeRead, { params: { id: '1' }, query: {} } as never, makeRes() as never);

    expect(mockedQuery).toHaveBeenCalledTimes(2);
    const [existenceSql, existenceParams] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(existenceSql).toContain(readableByIdSql('$2::boolean'));
    expect(existenceParams).toEqual([1, false]);
    const [listSql, listParams] = mockedQuery.mock.calls[1] as [string, unknown[]];
    // A leaf a reader is shown, and no curator's relaxation in the statement.
    expect(listSql).toContain('wl.whole_id = $1 AND wl.offered AND lf.pin IS NOT NULL');
    expect(listParams).toEqual([1]);
  });

  it('opens the gate for an admin on both queries, without asking the database about scope', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Museo del Prado' }] }).mockResolvedValueOnce({ rows: [] });
    await answerRoute(placeRead, { params: { id: '1' }, query: {}, user: { id: 1, role: 'admin' } } as never, makeRes() as never);
    expect(mockedQuery).toHaveBeenCalledTimes(2);
    expect((mockedQuery.mock.calls[0] as [string, unknown[]])[1]).toEqual([1, true]);
    const [listSql, listParams] = mockedQuery.mock.calls[1] as [string, unknown[]];
    // A leaf a reader is shown, or an unread one that still stands: never one
    // gone from the world, nor one whose every record in a whole is withdrawn.
    expect(listSql).toContain(`(wl.offered AND lf.pin IS NOT NULL OR lf.pin IS NOT NULL AND ${placeStandsSql('lf', TODAY)}`);
    expect(listSql).toContain("lf_rec.admission <> 'refused' AND lf_rec.source_membership = 'present'");
    expect(listParams).toEqual([1]);
  });

  it('binds the region second, where one is asked', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Museo del Prado' }] }).mockResolvedValueOnce({ rows: [] });
    await answerRoute(placeRead, { params: { id: '1' }, query: { regionId: '7' } } as never, makeRes() as never);
    const [listSql, listParams] = mockedQuery.mock.calls[1] as [string, unknown[]];
    expect(listSql).toContain('er.region_id = $2');
    expect(listParams).toEqual([1, 7]);
  });
});

describe('a stored point', () => {
  it('is served by no route: a place is corrected and read by its own id (#2652)', () => {
    expect([...experienceCurationRoutes, ...experienceReadRoutes].some(r => r.path === '/:id/points')).toBe(false);
  });
});

describe('"mark all": a tick on every place an object shows', () => {
  const traveller = { id: 5, role: 'user' };

  beforeEach(() => mockedQuery.mockReset());

  it('marks only the places a reader may claim, of the whole object or of it in one region', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await answerRoute(postPlaces, { params: { experienceId: '42' }, query: {}, user: traveller } as never, makeRes() as never);
    const [whole, wholeParams] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(whole).toContain(placeOrPartOfferedSql());
    // A whole's offered leaves, as its count counts them: never an unread one (#520).
    expect(whole).toContain('wl.offered AND lf.pin IS NOT NULL');
    expect(wholeParams).toEqual([42]);

    mockedQuery.mockReset();
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    await answerRoute(postPlaces, { params: { experienceId: '42' }, query: { regionId: '7' }, user: traveller } as never, makeRes() as never);
    const [region, regionParams] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(region).toContain('er.experience_id = pp.pin_id AND er.region_id = $2');
    expect(regionParams).toEqual([42, 7]);
  });

  it('answers 404 where the object shows no place to mark', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();
    await answerRoute(postPlaces, { params: { experienceId: '42' }, query: {}, user: traveller } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('writes the places in one statement, each read again under a share lock as it is written', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 43 }, { id: 44 }] })
      .mockResolvedValueOnce({ rows: [{ marked: 2, ticked: [] }] });
    const res = makeRes();
    await answerRoute(postPlaces, { params: { experienceId: '42' }, query: {}, user: traveller } as never, res as never);
    const [write, params] = mockedQuery.mock.calls[1] as [string, unknown[]];
    // A place a merge folded meanwhile, or one that did not stand since 1900, takes no tick (#2653).
    expect(write).toContain(`e.merged_into_id IS NULL AND ${tickableSql('e.id')}`);
    expect(write).toMatch(/FOR SHARE OF e/);
    expect(write).toMatch(/ON CONFLICT \(user_id, experience_id\) WHERE experience_id IS NOT NULL DO NOTHING/);
    expect(params).toEqual([5, [43, 44]]);
    expect(res.json.mock.calls[0][0]).toMatchObject({ experienceId: 42, regionId: null, placesMarked: 2, ticked: [] });
  });

  it('answers 404 where a merge folded every place before the write read them', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 43 }] })
      .mockResolvedValueOnce({ rows: [{ marked: 0, ticked: [] }] });
    const res = makeRes();
    await answerRoute(postPlaces, { params: { experienceId: '42' }, query: {}, user: traveller } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('takes the visits back on one pinned client, locking them before the delete, BEGIN through COMMIT', async () => {
    const client = pinClient();
    mockedQuery.mockImplementation(async (sql: string) => (/DELETE FROM user_visits/.test(sql)
      ? { rows: [{ taken_visits: 0, taken_trips: 0, experience_id: null }] }
      : { rows: [] }));
    const res = makeRes();
    await answerRoute(deletePlaces, { params: { experienceId: '42' }, query: { regionId: '7' }, user: traveller } as never, res as never);
    const sent = client.query.mock.calls.map(call => String(call[0]));
    expect(sent[0]).toBe('BEGIN');
    expect(sent.at(-1)).toBe('COMMIT');
    const lock = sent.findIndex(sql => /FOR UPDATE OF v/.test(sql));
    const remove = sent.findIndex(sql => /DELETE FROM user_visits/.test(sql));
    expect(lock).toBeGreaterThan(0);
    expect(remove).toBeGreaterThan(lock);
    // The places a reader may claim, in the region asked and only there.
    expect(sent[lock]).toContain(placeOrPartOfferedSql());
    expect(sent[lock]).toMatch(/er\.experience_id = pp\.pin_id AND er\.region_id = \$3/);
    expect(client.query.mock.calls[lock][1]).toEqual([5, 42, 7]);
    // In one region, the object's own row is not asked for at all.
    expect(sent[lock]).not.toMatch(/place AS \(/);
    // A place a merge folded while the lock waited is no place to clear.
    expect(sent[lock]).toMatch(/AND e\.merged_into_id IS NULL FOR SHARE OF e/);
    expect(client.release).toHaveBeenCalledWith(undefined);
    expect(res.json.mock.calls[0][0]).toMatchObject({ placesUnmarked: 0, removed: [] });
  });

  it('rolls back and hands the connection back when a statement fails', async () => {
    const client = pinClient();
    mockedQuery.mockImplementation(async (sql: string) => {
      if (/FOR UPDATE OF v/.test(sql)) throw new Error('deadlock detected');
      return { rows: [] };
    });
    await expect(answerRoute(deletePlaces, { params: { experienceId: '42' }, query: {}, user: traveller } as never,
      makeRes() as never)).rejects.toThrow('deadlock detected');
    expect(client.query.mock.calls.map(call => String(call[0]))).toContain('ROLLBACK');
    expect(client.release).toHaveBeenCalledWith(undefined);
  });
});
