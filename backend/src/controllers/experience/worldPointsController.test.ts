/**
 * `GET /points` (#910): the catalogue's places across the whole world.
 *
 * What these pin is the part of the endpoint a reader cannot see and a bug
 * would not announce.
 *
 * **The four reader guards, composed and whole.** Six predicates in this
 * family were each written as a subset of themselves during ADR-0025's review,
 * which is why the fragments exist and why this test asks for each of them by
 * the text the fragment produces rather than by a regex of its own: a test that
 * spells the SQL is a second copy of the rule, and it would keep passing on the
 * day the fragment changes. This endpoint is the one that most needs it — it
 * answers every reader-visible place of the catalogue at once, to anyone.
 *
 * **The two tiers' shapes**, because the overview's whole reason to exist is
 * that it does not carry names: a marker column leaking into it is 267 kB on
 * the map's first screen instead of 37 kB, and nothing on screen would look
 * wrong.
 *
 * **One row per place**, whichever arm reads it (ADR-0232 decision 3): a part
 * that is a place of another kind too is read by its own arm and by its
 * whole's, and two rows would be two pins on one spot, with the heat counting
 * it twice. No arm reads a stored point: a place holds one coordinate.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import { hasPinSql } from '../../db/readerPredicates.js';
import { placeShownKindsSql, placeShownSql, shownKindsByPlaceSql } from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { namingLivesSql } from '../../db/lifePlaceNames.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceReadRoutes } from '../../routes/experienceRoutes.js';
import { pinRoughSql } from '../../db/placePins.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

async function ask(query: Record<string, unknown> = {}): Promise<{ sql: string; params: unknown[] }> {
  await answerRoute(routeAt(experienceReadRoutes, '/points'), { query } as never, makeRes() as never);
  // The last call, not the first: two asks in one test would otherwise both
  // read the first one's SQL and the second assertion would pass on the
  // wrong query.
  const call = mockedQuery.mock.calls.at(-1) as unknown[];
  return { sql: String(call[0]), params: (call[1] ?? []) as unknown[] };
}

async function answer(rows: Record<string, unknown>[], query: Record<string, unknown> = {}) {
  mockedQuery.mockResolvedValue({ rows });
  const res = makeRes();
  await answerRoute(routeAt(experienceReadRoutes, '/points'), { query } as never, res as never);
  return res.json.mock.calls.at(-1)![0] as Record<string, unknown>;
}

describe('getWorldPoints', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValue({ rows: [] });
  });

  describe('what a stranger may read', () => {
    it.each([
      ['the place holds a pin', () => hasPinSql('e')],
      ['a leaf of a whole is one a reader is shown, as its count counts it', () => `wl.offered AND ${hasPinSql('lf')}`],
      ['some membership of it is admitted, passed, standing and not crowded out', () => placeShownSql('e', TODAY)],
    ])('asks whether %s', async (_question, fragment) => {
      const { sql } = await ask();
      expect(sql).toContain(fragment());
    });
  });

  describe('the kind', () => {
    it('is every kind at once when none is named — no scope goes missing', async () => {
      const { sql, params } = await ask();
      expect(sql).not.toContain('m.kind_id =');
      expect(params).toEqual([]);
    });

    it('is a parameter, never interpolated', async () => {
      const { sql, params } = await ask({ kindId: 5 });
      expect(sql).toContain('m.kind_id = $1');
      expect(params).toEqual([5]);
    });

    it('is a column the point is drawn with, not a predicate — so the join is LEFT', async () => {
      const { sql } = await ask();
      // The kind the place is shown under, read once for every place (#1893).
      expect(sql).toMatch(/LEFT JOIN \(SELECT DISTINCT ON \(shown\.experience_id\) shown\.\* FROM source_records shown/);
      expect(sql).toMatch(/\) m ON m\.experience_id = e\.id/);
    });
  });

  describe('the box', () => {
    it('is absent for the whole world', async () => {
      const { sql, params } = await ask();
      expect(sql).not.toContain('ST_MakeEnvelope');
      expect(params).toEqual([]);
    });

    it('is one envelope for an ordinary box', async () => {
      // Once per arm of the union: a place's own pin and its leaves' (ADR-0211).
      const { sql, params } = await ask({ bbox: '-10,35,30,60' });
      expect(sql.match(/ST_MakeEnvelope/g)).toHaveLength(2);
      expect(params).toEqual([-10, 35, 30, 60]);
    });

    it('is two envelopes across the antimeridian', async () => {
      // One envelope does not fail on `west > east`, it silently normalises
      // into the whole planet except the strip asked for.
      const { sql } = await ask({ bbox: '170,-10,-170,10' });
      expect(sql.match(/ST_MakeEnvelope/g)).toHaveLength(4);
      expect(sql).toContain('180,');
      expect(sql).toContain('-180,');
    });
  });

  describe('the two tiers', () => {
    it('sends the overview coordinates and nothing else', async () => {
      const { sql } = await ask();
      expect(sql).not.toContain('e.name');
      expect(sql).not.toContain('m.kind_id,');
      expect(sql).not.toContain('m.type');
    });

    it("rounds an overview cell's mean to two decimals and a marker to five, and no overview row (#3100)", async () => {
      // Two decimals is a sixth of a screen pixel at zoom 4.5, where this tier
      // hands over to the pins — the zoom that decides it, not the zoom the map
      // opens on, where it is a seventieth. Rounding each pin rather than the
      // cell cost the overview a third of its time.
      const overview = (await ask()).sql;
      expect(overview).toContain('round(avg(lng)::numeric, 2)::float8 AS lng');
      expect(overview).toContain('ST_X(e.pin) AS lng');
      expect(overview).not.toContain('round(ST_X');
      expect((await ask({ detail: 'markers' })).sql).toContain('::numeric, 5)');
    });

    it('sends a marker what a pin needs: its identity, its name, its colour', async () => {
      const { sql } = await ask({ detail: 'markers' });
      for (const column of ['e.id AS place_id', 'AS experience_id', 'AS place_name',
        'e.name AS experience_name', 'm.kind_id', 'm.type']) {
        expect(sql).toContain(column);
      }
    });

    it("reads a marker's every kind, and the overview none (#1262)", async () => {
      expect((await ask({ detail: 'markers' })).sql).toContain(placeShownKindsSql('e', TODAY));
      expect((await ask()).sql).not.toContain(placeShownKindsSql('e', TODAY));
    });

    it("reads a serial site's kinds once a site for its parts' markers, not once a point (#2301)", async () => {
      const [own, parts] = (await ask({ detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain(placeShownKindsSql('e', TODAY));
      expect(parts).not.toContain(placeShownKindsSql('e', TODAY));
      expect(parts).toContain(`LEFT JOIN ${shownKindsByPlaceSql('SELECT whole_id FROM whole_leaves', TODAY)} wk ON wk.experience_id = e.id`);
      expect(parts).toContain(`COALESCE(wk.kinds, '[]'::json) AS kinds`);
      expect((await ask()).sql).not.toContain(' wk ');
    });

    it("reads whether a marker's place is placed only roughly, and an overview one's never (#1912)", async () => {
      expect((await ask({ detail: 'markers' })).sql).toContain(`${pinRoughSql('e')} IS NOT NULL AS approximate`);
      expect((await ask()).sql).not.toContain('approximate');
    });
  });

  describe("what the pins of Famous people's places are called (ADR-0331)", () => {
    const manor = {
      lng: -0.63, lat: 52.81, place_id: 91, arm: 0, experience_id: 91, experience_name: 'Where Isaac Newton was born', kind_id: 11,
      naming_lives: [{ label: 'Isaac Newton', acts: ['born'], near: false }],
    };

    it("is that kind's name for the place on its own map", async () => {
      expect((await answer([manor], { detail: 'markers', kindId: 11 })).experienceName).toEqual(['Isaac Newton: born here']);
      expect((await answer([{ ...manor, experience_name: 'Woolsthorpe Manor' }], { detail: 'markers', kindId: 11 })).experienceName).toEqual(['Woolsthorpe Manor']);
      expect((await ask({ detail: 'markers', kindId: 11 })).sql).toContain(`${namingLivesSql('e')} AS naming_lives`);
    });

    it("is the place's own name on the map of every kind and of another, which read no life", async () => {
      for (const query of [{ detail: 'markers' }, { detail: 'markers', kindId: 6 }]) {
        expect((await answer([manor], query)).experienceName).toEqual(['Where Isaac Newton was born']);
        expect((await ask(query)).sql).not.toContain('naming_lives');
      }
    });
  });

  describe('one row per place', () => {
    it("reads the pin's place on both tiers, and on the markers the arm, own pins first", async () => {
      for (const detail of ['overview', 'markers']) {
        const [own, parts] = (await ask({ detail })).sql.split('UNION ALL');
        expect(own).toContain('e.id AS place_id');
        expect(parts).toContain('lf.id AS place_id');
      }
      const [own, parts] = (await ask({ detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain('0 AS arm');
      expect(parts).toContain('1 AS arm');
      expect((await ask()).sql).not.toContain('AS arm');
    });

    it('streams the arms as the database plans them: no collected union, no sort by point', async () => {
      // Resolving the doubled places in the statement collected the union and
      // sorted it by place, a fifth of the overview's time for 2 % of its rows.
      for (const detail of ['overview', 'markers']) {
        const { sql } = await ask({ detail });
        expect(sql).not.toContain('MATERIALIZED');
        expect(sql).not.toContain('DISTINCT ON (d.');
      }
      expect((await ask({ detail: 'markers' })).sql).toMatch(/\)\s+LIMIT 20001$/);
    });

    const seville = { lng: -5.99, lat: 37.39, place_id: 13223, place_name: 'Seville Cathedral', approximate: false };
    const ownRow = { ...seville, arm: 0, experience_id: 13223, experience_name: 'Seville Cathedral', kind_id: 4,
      type: 'cathedral', kinds: [{ kind_id: 4, type: 'cathedral', kind_priority: 4 }] };
    const siteRow = { ...seville, arm: 1, experience_id: 9001, experience_name: 'Cathedral, Alcázar and Archivo de Indias in Seville',
      kind_id: 1, type: 'cultural', kinds: [{ kind_id: 1, type: 'cultural', kind_priority: 1 }] };

    it("draws a place both arms read once, as its own, with the kinds of both in the kinds' order", async () => {
      // Seville Cathedral, a place of worship and a part of its World Heritage
      // site: the site's row comes first here, and the cathedral's still wins.
      const body = await answer([siteRow, { lng: 1, lat: 2, place_id: 5, arm: 0, experience_id: 5, experience_name: 'Another place', kinds: [] }, ownRow],
        { detail: 'markers' });
      expect(body.count).toBe(2);
      expect(body.placeId).toEqual([13223, 5]);
      expect(body.experienceId).toEqual([13223, 5]);
      expect(body.kindId).toEqual([4, null]);
      expect(body.kinds).toEqual([[{ kindId: 1, type: 'cultural' }, { kindId: 4, type: 'cathedral' }], null]);
    });

    it('draws a part two wholes show, and no kind of its own, for the whole of the lower id', async () => {
      const higher = { ...siteRow, experience_id: 9002, experience_name: 'Higher', kinds: [{ kind_id: 1, type: 'cultural', kind_priority: 1 }] };
      const body = await answer([higher, siteRow], { detail: 'markers' });
      expect(body.experienceId).toEqual([9001]);
      expect(body.kinds).toEqual([null]);
    });

    it('asks the box of the pin itself, on both arms (#2652)', async () => {
      // The Øresund Bridge pinned on its deck is drawn at that pin, and is in a
      // box where its pin is; a part's pin is where its own place is.
      const [own, parts] = (await ask({ bbox: '12,55,13.5,56', detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain('ST_Intersects(e.pin, ST_MakeEnvelope');
      expect(parts).toContain('ST_Intersects(lf.pin, ST_MakeEnvelope');
      expect(own + parts).not.toContain('grounded_place');
    });

    it('counts a place both arms read once in the heat too', async () => {
      // Seville Cathedral is one place in its cell, not two.
      const { sql } = await ask();
      expect(sql).toMatch(/places AS \(SELECT min\(lng\) AS lng, min\(lat\) AS lat,[\s\S]*?FROM pins GROUP BY place_id\)/);
      expect(sql).toMatch(/AS weight[\s\S]*FROM places LEFT JOIN wholes USING \(counted_as\)\s+GROUP BY floor\(lng \/ 0\.1\), floor\(lat \/ 0\.1\)/);
    });
  });

  describe('nothing a caller typed reaches the SQL as text', () => {
    // This endpoint is the widest anonymous read the product has, and its SQL is
    // built by concatenating fragments — so the guard worth pinning is that the
    // concatenation never carries a value. Every interpolation in the module is
    // an alias this file passes, a module constant, or a shared fragment; the
    // two things a caller controls go through `params`.
    it('refuses a hostile kind before any SQL is built', async () => {
      // The route's schema reads the kind as a bounded positive integer, so
      // text never reaches the handler, let alone the statement.
      mockedQuery.mockClear();
      await expect(ask({ kindId: "1); DROP TABLE experiences; --" })).rejects.toThrow();
      expect(mockedQuery).not.toHaveBeenCalled();
    });

    it('parameterises a kind it can read', async () => {
      const { sql, params } = await ask({ kindId: '2' });
      expect(sql).toContain('m.kind_id = $1');
      expect(params).toEqual([2]);
    });

    it('refuses a box it cannot read rather than widening to the whole catalogue', async () => {
      // A segment that is not a number makes `parseBbox` name no box at all,
      // and a box nobody can parse must not quietly become the whole world:
      // the schema refuses it before the handler runs.
      mockedQuery.mockClear();
      await expect(ask({ bbox: '0,0,0,0) OR true --' })).rejects.toThrow();
      expect(mockedQuery).not.toHaveBeenCalled();
    });

    it('parameterises a box it can read, all four numbers', async () => {
      const { sql, params } = await ask({ bbox: '-10,35,30,60' });
      expect(sql).toMatch(/ST_MakeEnvelope\(\$1, \$2, \$3, \$4, 4326\)/);
      expect(params).toEqual([-10, 35, 30, 60]);
      expect(params.every(value => typeof value === 'number')).toBe(true);
    });

    it('rounds to a constant, never to anything a caller named', async () => {
      // `detail` picks a column list and a precision from module constants,
      // and the schema holds it to the two it names.
      for (const detail of ['markers', 'overview']) {
        const { sql } = await ask({ detail });
        expect(sql).toMatch(/::numeric, [25]\)/);
      }
      for (const detail of ['bogus', '2); DROP TABLE x; --']) {
        await expect(ask({ detail })).rejects.toThrow();
      }
    });
  });

  describe('the row bound', () => {
    it('caps both shapes, so no parameter makes the work unbounded', async () => {
      // `bbox` is optional on both tiers, so without this the cost of one
      // anonymous request grows with the catalogue. The rate limiter bounds how
      // often a stranger may ask, not how much each ask costs.
      expect((await ask()).sql).toMatch(/LIMIT 250001\),/);
      expect((await ask({ detail: 'markers' })).sql).toMatch(/LIMIT 20001$/);
    });

    it('caps each arm as it caps the read, which keeps the arms out of parallel workers', async () => {
      // Postgres hands no subquery with a LIMIT to a worker. Uncapped, the
      // overview's arms were run by two workers per request, slower through a
      // client than the serial plan.
      const [own, leaves] = (await ask({ detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toMatch(/LIMIT 20001\)\s*$/);
      expect(leaves).toMatch(/LIMIT 20001\)\s+LIMIT 20001$/);
      const [ownPins, leafPins] = (await ask()).sql.split('UNION ALL');
      expect(ownPins).toMatch(/LIMIT 250001\)\s*$/);
      expect(leafPins).toMatch(/^\s*\(SELECT[\s\S]*LIMIT 250001\)\s+LIMIT 250001\),/);
    });

    it('asks for one more than the cap, so hitting it is not mistaken for filling it', async () => {
      const { sql } = await ask({ detail: 'markers' });
      const cap = Number(/LIMIT (\d+)$/.exec(sql)![1]);
      expect(cap).toBe(20001);
      expect((await ask()).sql).toContain('(SELECT count(*) FROM pins) > 250000 AS truncated');
    });

    it('says so when it truncates, rather than drawing part of the world in silence', async () => {
      // A picture built from a subset is wrong rather than incomplete, so this
      // can never be a silent LIMIT.
      const rows = Array.from({ length: 20001 }, (_unused, index) => ({
        lng: index / 1000, lat: 1, place_id: index, arm: 0, experience_id: index, place_name: null, experience_name: 'A place',
        kind_id: 1, type: null, kinds: [], approximate: false,
      }));
      const body = await answer(rows, { detail: 'markers' });
      expect(body.truncated).toBe(true);
      expect(body.count).toBe(20000);
      expect((body.lng as number[])).toHaveLength(20000);
      expect((await answer([{ lng: 1, lat: 2, weight: 3, truncated: true }])).truncated).toBe(true);
    });

    it('carries no truncated flag on an answer that is whole', async () => {
      const body = await answer([{ lng: 1, lat: 2, weight: 1, truncated: false }]);
      // On the wire: the answer writes the key as `undefined`, which JSON drops.
      expect(JSON.parse(JSON.stringify(body))).not.toHaveProperty('truncated');
    });
  });

  describe('the overview is a grid of weighted cells (#3100)', () => {
    it('answers one point a cell of a tenth of a degree, weighted by its places', async () => {
      const { sql } = await ask();
      expect(sql).toContain('GROUP BY floor(lng / 0.1), floor(lat / 0.1)');
      expect(mockedQuery).toHaveBeenCalledTimes(1);
    });

    it('counts a whole once over the places it is seen by, and a place of its own kind as itself (#3658)', async () => {
      const sql = (await ask()).sql.replace(/\s+/g, ' ');
      expect(sql).toContain('NULL::int AS whole_id');
      expect(sql).toContain('sum(COALESCE(1.0 / seen_by, 1))');
      expect((await ask({ detail: 'markers' })).sql).not.toContain('AS whole_id');
    });

    it('takes a coarser grid only where the cells would pass the cap, so the answer never cuts the world', async () => {
      mockedQuery.mockReset();
      const cells = (count: number) => Array.from({ length: count }, (_unused, index) => ({ lng: index / 100, lat: 1, weight: 1, truncated: false }));
      mockedQuery.mockResolvedValueOnce({ rows: cells(20001) }).mockResolvedValueOnce({ rows: cells(9000) });
      const res = makeRes();
      await answerRoute(routeAt(experienceReadRoutes, '/points'), { query: {} } as never, res as never);
      const body = res.json.mock.calls.at(-1)![0] as Record<string, unknown>;
      expect(mockedQuery).toHaveBeenCalledTimes(2);
      expect(String(mockedQuery.mock.calls[1][0])).toContain('GROUP BY floor(lng / 0.25), floor(lat / 0.25)');
      expect(body.count).toBe(9000);
      expect(JSON.parse(JSON.stringify(body))).not.toHaveProperty('truncated');
    });
  });

  describe('the answer', () => {
    it('is columnar — one array per field, not an object per place', async () => {
      const body = await answer([{ lng: 1.5, lat: 2.5, weight: 1, truncated: false }, { lng: 3.5, lat: 4.5, weight: 97, truncated: false }]);
      expect(JSON.parse(JSON.stringify(body))).toEqual({
        detail: 'overview', count: 2, lng: [1.5, 3.5], lat: [2.5, 4.5], weight: [1, 97],
      });
    });

    it('answers no fold, and refuses one asked for: every place is its own pin', async () => {
      const body = await answer([{ lng: 1, lat: 2, weight: 1, truncated: false }]);
      expect(body).not.toHaveProperty('folded');
      expect(body).not.toHaveProperty('locationCount');
      await expect(answer([{ lng: 1, lat: 2, weight: 1, truncated: false }], { folded: 'true' })).rejects.toThrow(/folded/);
    });

    it('keeps a missing pin name as null rather than dropping the column out of step', async () => {
      // The arrays are read by index, so a hole is a null, never a short array.
      const body = await answer(
        [{ lng: 1, lat: 2, place_id: 9, experience_id: 4, place_name: null, experience_name: 'Victory Arch', kind_id: 1, type: 'cultural' }],
        { detail: 'markers' },
      );
      expect(body.name).toEqual([null]);
      expect(body.placeId).toEqual([9]);
      expect(body.experienceName).toEqual(['Victory Arch']);
    });

    it('names the pins that are casts of one work, and carries no such list without them (#3684)', async () => {
      const row = { lng: -2.93, lat: 43.27, place_id: 9, experience_id: 6977, place_name: 'Bilbao', experience_name: 'Maman', kind_id: 3, type: 'sculpture' };
      expect((await answer([{ ...row, is_cast: true }, { ...row, place_id: 4, is_cast: false }], { detail: 'markers' })).casts).toEqual([9]);
      expect(await answer([{ ...row, is_cast: false }], { detail: 'markers' })).not.toHaveProperty('casts');
    });

    it('names every kind of a place in several, and null for a place in one (#1262)', async () => {
      // The Capitoline Museums, once merged, in Art Museums and Archaeology;
      // the Victory Arch in Public Art & Monuments alone.
      const body = await answer([
        { lng: 12.48, lat: 41.89, place_id: 6214, experience_id: 6214, place_name: null,
          experience_name: 'Capitoline Museums', kind_id: 2, type: null,
          kinds: [{ kind_id: 2, kind_name: 'Art Museums', type: null }, { kind_id: 5, kind_name: 'Archaeology', type: 'museum' }] },
        { lng: 1, lat: 2, place_id: 4, experience_id: 4, place_name: null,
          experience_name: 'Victory Arch', kind_id: 3, type: 'arch',
          kinds: [{ kind_id: 3, kind_name: 'Public Art & Monuments', type: 'arch' }] },
      ], { detail: 'markers' });
      expect(body.kinds).toEqual([
        [{ kindId: 2, type: null }, { kindId: 5, type: 'museum' }],
        null,
      ]);
    });
  });
});
