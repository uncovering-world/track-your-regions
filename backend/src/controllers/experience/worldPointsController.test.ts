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
 * **One row per point**, whichever arm reads it: a part that is a place of
 * another kind too is read by its own arm and by its whole's, and two rows
 * would be two pins on one spot, with the heat counting it twice.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import { offeredLocationSql, publishedContentSql } from '../../db/readerPredicates.js';
import { placeKindsSql, placeShownSql, shownKindsByPlaceSql } from '../../db/membership.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceReadRoutes } from '../../routes/experienceRoutes.js';
import { pointRoughSql } from '../../db/placePoints.js';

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
      ['the source still offers the point, and it stands', () => offeredLocationSql('el')],
      ['a curator has looked at the point', () => publishedContentSql('el')],
      ['some membership of it is admitted, passed, standing and not crowded out', () => placeShownSql('e')],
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
      // Once per arm of the union: a place's own points and its parts' (ADR-0100).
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

    it('rounds an overview coordinate to two decimals and a marker to five', async () => {
      // Two decimals is a sixth of a screen pixel at zoom 4.5, where this tier
      // hands over to the pins — the zoom that decides it, not the zoom the map
      // opens on, where it is a seventieth. Worth 10.4 kB: the overview of every
      // kind measured 47.6 kB at three decimals and 37.2 at two, which is what
      // kept the map root inside its total-size budget.
      expect((await ask()).sql).toContain('::numeric, 2)');
      expect((await ask({ detail: 'markers' })).sql).toContain('::numeric, 5)');
    });

    it('sends a marker what a pin needs: its identity, its name, its colour', async () => {
      const { sql } = await ask({ detail: 'markers' });
      for (const column of ['id AS location_id', 'experience_id', 'AS location_name',
        'e.name AS experience_name', 'm.kind_id', 'm.type']) {
        expect(sql).toContain(column);
      }
    });

    it("reads a marker's every kind, and the overview none (#1262)", async () => {
      expect((await ask({ detail: 'markers' })).sql).toContain(placeKindsSql('e', true));
      expect((await ask()).sql).not.toContain(placeKindsSql('e', true));
    });

    it("reads a serial site's kinds once a site for its parts' markers, not once a point (#2301)", async () => {
      const [own, parts] = (await ask({ detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain(placeKindsSql('e', true));
      expect(parts).not.toContain(placeKindsSql('e', true));
      expect(parts).toContain(`LEFT JOIN ${shownKindsByPlaceSql('SELECT whole_id FROM whole_leaves')} wk ON wk.experience_id = e.id`);
      expect(parts).toContain(`COALESCE(wk.kinds, '[]'::json) AS kinds`);
      expect((await ask()).sql).not.toContain(' wk ');
    });

    it("reads whether a marker's point is placed only roughly, and an overview one's never (#1912)", async () => {
      expect((await ask({ detail: 'markers' })).sql).toContain(`${pointRoughSql('el')} IS NOT NULL AS approximate`);
      expect((await ask()).sql).not.toContain('approximate');
    });
  });

  describe('one row per point', () => {
    it("reads the point on both tiers, and on the markers the arm, own points first", async () => {
      for (const detail of ['overview', 'markers']) {
        const [own, parts] = (await ask({ detail })).sql.split('UNION ALL');
        expect(own).toContain('el.id AS location_id');
        expect(parts).toContain('el.id AS location_id');
      }
      const [own, parts] = (await ask({ detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain('0 AS arm');
      expect(parts).toContain('1 AS arm');
      expect((await ask()).sql).not.toContain('AS arm');
    });

    it('streams the arms as the database plans them: no collected union, no sort by point', async () => {
      // Resolving the doubled points in the statement collected the union and
      // sorted it by point, a fifth of the overview's time for 2 % of its rows.
      for (const detail of ['overview', 'markers']) {
        const { sql } = await ask({ detail });
        expect(sql).not.toContain('MATERIALIZED');
        expect(sql).not.toContain('DISTINCT ON (d.');
        expect(sql).toMatch(/\)\s+LIMIT 20001$/);
      }
    });

    const seville = { lng: -5.99, lat: 37.39, location_id: 13546, location_name: 'Seville Cathedral', approximate: false };
    const ownRow = { ...seville, arm: 0, experience_id: 13223, experience_name: 'Seville Cathedral', kind_id: 4,
      type: 'cathedral', kinds: [{ kind_id: 4, type: 'cathedral', kind_priority: 4 }] };
    const siteRow = { ...seville, arm: 1, experience_id: 9001, experience_name: 'Cathedral, Alcázar and Archivo de Indias in Seville',
      kind_id: 1, type: 'cultural', kinds: [{ kind_id: 1, type: 'cultural', kind_priority: 1 }] };

    it("draws a point both arms read once, as the place's own, with the kinds of both in the kinds' order", async () => {
      // Seville Cathedral, a place of worship and a part of its World Heritage
      // site: the site's row comes first here, and the cathedral's still wins.
      const body = await answer([siteRow, { lng: 1, lat: 2, location_id: 7, arm: 0, experience_id: 5, experience_name: 'Another place', kinds: [] }, ownRow],
        { detail: 'markers' });
      expect(body.count).toBe(2);
      expect(body.locationId).toEqual([13546, 7]);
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

    it('draws a place standing on its line at its pin, once, however many points it shows (#2652)', async () => {
      // The Øresund Bridge pinned on its deck: each of its points is drawn at
      // that pin, so one row of the place's own arm stands for them all.
      const deck = { lng: 12.8298, lat: 55.57468, arm: 0, experience_id: 40698, grounded_place: 40698,
        experience_name: 'Øresund Bridge', kinds: [] };
      const body = await answer([{ ...deck, location_id: 81001 }, { ...deck, location_id: 81002 },
        { lng: 1, lat: 2, location_id: 7, arm: 0, experience_id: 5, grounded_place: null, experience_name: 'Another place', kinds: [] }],
      { detail: 'markers' });
      expect(body.locationId).toEqual([81001, 7]);

      // And a whole's row of its second point joins the pin, with the whole's kinds.
      const whole = { lng: 12.85, lat: 55.57, location_id: 81002, arm: 1, experience_id: 9100, grounded_place: null,
        experience_name: 'A whole the bridge is a part of', kinds: [{ kind_id: 1, type: 'cultural', kind_priority: 1 }] };
      const joined = await answer([{ ...deck, location_id: 81001, kinds: [{ kind_id: 8, type: 'bridge', kind_priority: 8 }] },
        { ...deck, location_id: 81002 }, whole], { detail: 'markers' });
      expect(joined.locationId).toEqual([81001]);
      expect(joined.experienceId).toEqual([40698]);
      expect(joined.kinds).toEqual([[{ kindId: 1, type: 'cultural' }, { kindId: 8, type: 'bridge' }]]);

      // Whichever arm streams first: the whole's row ahead of the bridge's own.
      const wholeFirst = await answer([whole, { ...deck, location_id: 81001, kinds: [{ kind_id: 8, type: 'bridge', kind_priority: 8 }] },
        { ...deck, location_id: 81002 }], { detail: 'markers' });
      expect(wholeFirst.experienceId).toEqual([40698]);
      expect(wholeFirst.lng).toEqual([deck.lng]);
      expect(wholeFirst.kinds).toEqual([[{ kindId: 1, type: 'cultural' }, { kindId: 8, type: 'bridge' }]]);
      const heatWholeFirst = await answer([{ lng: 12.85, lat: 55.57, location_id: 81001, grounded_place: null },
        { lng: 12.83, lat: 55.57, location_id: 81001, grounded_place: 40698 }]);
      expect(heatWholeFirst.lng).toEqual([12.83]);
      const heat = await answer([{ lng: 12.83, lat: 55.57, location_id: 81001, grounded_place: 40698 },
        { lng: 12.83, lat: 55.57, location_id: 81002, grounded_place: 40698 }, { lng: 1, lat: 2, location_id: 7, grounded_place: null }]);
      expect(heat.count).toBe(2);
    });

    it("asks the box of where the place's own row is drawn, its pin when it stands on its ground (#2652)", async () => {
      const [own, parts] = (await ask({ bbox: '12,55,13.5,56', detail: 'markers' })).sql.split('UNION ALL');
      expect(own).toContain('ST_Intersects(CASE WHEN e.extent IS NOT NULL THEN e.pin ELSE el.location END, ST_MakeEnvelope');
      expect(own).toMatch(/CASE WHEN e\.extent IS NOT NULL THEN el\.experience_id END AS grounded_place/);
      expect(parts).toContain('ST_Intersects(el.location, ST_MakeEnvelope');
      expect(parts).toContain('NULL::int AS grounded_place');
    });

    it('counts a point both arms read once in the heat too', async () => {
      const body = await answer([{ lng: -5.99, lat: 37.39, location_id: 13546 }, { lng: 1, lat: 2, location_id: 7 },
        { lng: -5.99, lat: 37.39, location_id: 13546 }]);
      expect(body.count).toBe(2);
      expect(body.lng).toEqual([-5.99, 1]);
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
      expect((await ask()).sql).toMatch(/LIMIT 20001$/);
      expect((await ask({ detail: 'markers' })).sql).toMatch(/LIMIT 20001$/);
    });

    it('caps each arm as it caps the read, which keeps the arms out of parallel workers', async () => {
      // Postgres hands no subquery with a LIMIT to a worker. Uncapped, the
      // overview's arms were run by two workers per request, slower through a
      // client than the serial plan.
      for (const detail of ['overview', 'markers']) {
        const [own, leaves] = (await ask({ detail })).sql.split('UNION ALL');
        expect(own).toMatch(/LIMIT 20001\)\s*$/);
        expect(leaves).toMatch(/LIMIT 20001\)\s+LIMIT 20001$/);
      }
    });

    it('asks for one more than the cap, so hitting it is not mistaken for filling it', async () => {
      const { sql } = await ask();
      const cap = Number(/LIMIT (\d+)/.exec(sql)![1]);
      expect(cap).toBe(20001);
    });

    it('says so when it truncates, rather than drawing part of the world in silence', async () => {
      // A density picture built from a subset is wrong rather than incomplete,
      // so this can never be a silent LIMIT.
      const rows = Array.from({ length: 20001 }, (_unused, index) => ({ lng: index / 1000, lat: 1, location_id: index }));
      const body = await answer(rows);
      expect(body.truncated).toBe(true);
      expect(body.count).toBe(20000);
      expect((body.lng as number[])).toHaveLength(20000);
    });

    it('carries no truncated flag on an answer that is whole', async () => {
      const body = await answer([{ lng: 1, lat: 2 }]);
      // On the wire: the answer writes the key as `undefined`, which JSON drops.
      expect(JSON.parse(JSON.stringify(body))).not.toHaveProperty('truncated');
    });
  });

  describe('the answer', () => {
    it('is columnar — one array per field, not an object per point', async () => {
      const body = await answer([{ lng: 1.5, lat: 2.5, location_id: 1 }, { lng: 3.5, lat: 4.5, location_id: 2 }]);
      expect(body).toEqual({
        detail: 'overview', count: 2, lng: [1.5, 3.5], lat: [2.5, 4.5],
      });
    });

    it('answers no fold, and refuses one asked for: every point is its own pin', async () => {
      const body = await answer([{ lng: 1, lat: 2 }]);
      expect(body).not.toHaveProperty('folded');
      expect(body).not.toHaveProperty('locationCount');
      await expect(answer([{ lng: 1, lat: 2 }], { folded: 'true' })).rejects.toThrow(/folded/);
    });

    it('keeps a missing point name as null rather than dropping the column out of step', async () => {
      // The arrays are read by index, so a hole is a null, never a short array.
      const body = await answer(
        [{ lng: 1, lat: 2, location_id: 9, experience_id: 4, location_name: null, experience_name: 'Victory Arch', kind_id: 1, type: 'cultural' }],
        { detail: 'markers' },
      );
      expect(body.name).toEqual([null]);
      expect(body.locationId).toEqual([9]);
      expect(body.experienceName).toEqual(['Victory Arch']);
    });

    it('names every kind of a place in several, and null for a place in one (#1262)', async () => {
      // The Capitoline Museums, once merged, in Art Museums and Archaeology;
      // the Victory Arch in Public Art & Monuments alone.
      const body = await answer([
        { lng: 12.48, lat: 41.89, location_id: 1, experience_id: 6214, location_name: null,
          experience_name: 'Capitoline Museums', kind_id: 2, type: null,
          kinds: [{ kind_id: 2, kind_name: 'Art Museums', type: null }, { kind_id: 5, kind_name: 'Archaeology', type: 'museum' }] },
        { lng: 1, lat: 2, location_id: 9, experience_id: 4, location_name: null,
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
