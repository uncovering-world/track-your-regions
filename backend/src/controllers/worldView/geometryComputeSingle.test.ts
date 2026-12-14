import { describe, it, expect, vi, beforeEach } from 'vitest';

const client = { query: vi.fn(), release: vi.fn() };
const poolQuery = vi.fn();

vi.mock('../../db/index.js', () => ({
  pool: { connect: vi.fn(async () => client), query: (...args: unknown[]) => poolQuery(...args) },
}));

import { computeRegionGeometryCore } from './geometryComputeSingle.js';
import { UNION_SHAPE, coarseningProblems } from './unionGeomToleranceGuard.js';
import { droppedMemberProblems } from './unionKeepsMembersGuard.js';

function respond(sql: string) {
  if (sql.includes('SELECT is_custom_boundary')) {
    return { rows: [{ is_custom_boundary: false, name: 'Bavaria', has_geom: false }] };
  }
  if (sql.includes('member_points')) {
    return { rows: [{ member_points: '5000', child_points: '0', child_count: '0', child_row_count: '0', member_count: '1' }] };
  }
  if (sql.includes('UPDATE regions')) {
    return { rows: [{ points: 5000 }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

describe('computeRegionGeometryCore fast path', () => {
  beforeEach(() => {
    client.query.mockReset();
    client.query.mockImplementation(async (sql: string) => respond(String(sql)));
  });

  it('copies the member geometry for a region that is exactly one division', async () => {
    const result = await computeRegionGeometryCore(42);

    expect(result).toMatchObject({ computed: true, points: 5000 });

    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE regions') && s.includes('region_members'))).toBe(true);
    // The union machinery must not run at all.
    expect(sqls.some((s) => s.includes('ST_Collect'))).toBe(false);
  });

  it('falls through to the union path when the region has children', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) {
        return { rows: [{ member_points: '5000', child_points: '900', child_count: '3', child_row_count: '3', member_count: '1' }] };
      }
      return respond(s);
    });

    await computeRegionGeometryCore(42);

    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('ST_Collect'))).toBe(true);
    // The fast path's direct-copy update must not have run.
    expect(sqls.some((s) => s.includes('UPDATE regions') && s.includes('region_members'))).toBe(false);
  });

  it('falls through to the union path when a child region exists but has no geometry yet', async () => {
    // Regression test: the fast-path guard must use a
    // structural child-row count, not the geometry-bearing `child_count`
    // (which is 0 here precisely because the child hasn't been computed
    // yet). One member + one geometry-less child must NOT be treated as a
    // single-division leaf, or the child's eventual geometry would never
    // be unioned in.
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) {
        return { rows: [{ member_points: '5000', child_points: '0', child_count: '0', child_row_count: '1', member_count: '1' }] };
      }
      return respond(s);
    });

    await computeRegionGeometryCore(42);

    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('ST_Collect'))).toBe(true);
    // The fast path's direct-copy update must not have run.
    expect(sqls.some((s) => s.includes('UPDATE regions') && s.includes('region_members'))).toBe(false);
  });

  it('falls through to the union path when the region has several members', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) {
        return { rows: [{ member_points: '5000', child_points: '0', child_count: '0', member_count: '2' }] };
      }
      return respond(s);
    });

    await computeRegionGeometryCore(42);

    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('ST_Collect'))).toBe(true);
    // The fast path's direct-copy update must not have run.
    expect(sqls.some((s) => s.includes('UPDATE regions') && s.includes('region_members'))).toBe(false);
  });

  it('leaves a hand-drawn boundary alone', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('SELECT is_custom_boundary')) {
        return { rows: [{ is_custom_boundary: true, name: 'Drawn', has_geom: true }] };
      }
      return respond(s);
    });

    const result = await computeRegionGeometryCore(42);

    // Turned away before anything is computed or written (#439): no fast-path
    // copy, no union, no write to regions at all.
    expect(result).toEqual({ computed: false, error: 'Region has a hand-drawn boundary, which is kept' });
    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE regions'))).toBe(false);
    expect(sqls.some((s) => s.includes('ST_Collect'))).toBe(false);
  });
});

describe('computeRegionGeometryCore answers a failed pipeline softly', () => {
  beforeEach(() => {
    client.query.mockReset();
    poolQuery.mockReset();
    poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it('still answers softly when the pipeline itself failed, since nothing was written', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) {
        return { rows: [{ member_points: '900000', child_points: '900000', child_count: '4', child_row_count: '4', member_count: '9' }] };
      }
      if (s.includes('ST_Collect')) throw new Error('Connection terminated unexpectedly');
      return respond(s);
    });

    const result = await computeRegionGeometryCore(42);
    expect(result).toMatchObject({ computed: false, failed: true });
    expect(result.timedOut).toBeUndefined();
    expect(result.error).toContain('Connection terminated');
  });

  /**
   * A union of full-resolution inputs that outruns the worker's bound leaves
   * no outline older than its members standing, and says so (#459): the
   * region's geometry is cleared, and the run counts an error.
   */
  it('clears the region and answers a timeout when a statement outruns the worker bound (#459)', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) {
        return { rows: [{ member_points: '2400000', child_points: '2000000', child_count: '50', child_row_count: '50', member_count: '0' }] };
      }
      if (s.includes('ST_UnaryUnion')) {
        throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
      }
      if (s.includes('direct_member_geoms')) return { rows: [{ geom_count: '50', has_geometry: true }] };
      return respond(s);
    });

    const result = await computeRegionGeometryCore(6737, { skipSnapping: true });

    expect(result).toMatchObject({ computed: false, timedOut: true });
    expect(result.error).toContain('30-minute bound');
    const sqls = client.query.mock.calls.map((c) => [String(c[0]), c[1]] as const);
    expect(client.release).toHaveBeenLastCalledWith(undefined);
    expect(sqls.some(([s]) => s === "SET statement_timeout = '1800000'")).toBe(true);
    expect(sqls).toContainEqual(['UPDATE regions SET geom = NULL WHERE id = $1 AND is_custom_boundary IS NOT TRUE', [6737]]);
  });
});

/**
 * `regions.geom` is the authoritative shape every derived column is made from
 * (rule 1 of `docs/tech/geometry-columns.md`), so nothing may apply a tolerance
 * between the union and the column. A cleaning step ending in
 * `ST_SimplifyPreserveTopology(geom, 0.0001)` bakes roughly 11 m at the
 * equator into a column no rung can recover it from, while the fast path
 * and the two smaller union writers store the shape they computed (#443).
 *
 * The guard binds the **sink**, not the file. Four statements of the writer can
 * put a geometry into that column — the collect step, the neighbour snap (whose
 * output replaces what the union reads), the union, the cleaning step — and the
 * write itself; each is identified by what it *is* rather than by its position,
 * and none may carry a coarsening call. Naming the sink is what makes it fail
 * for a tolerance reintroduced under another name, or moved one statement
 * earlier.
 *
 * The rule and the whole assertion sequence live in `unionGeomToleranceGuard.ts`,
 * shared with the SSE writer's guard, so a widening reaches both writers or
 * neither.
 */
describe('the union path writes regions.geom with no tolerance of its own', () => {

  function respondUnion(sql: string) {
    const s = String(sql);
    if (s.includes('member_points')) return { rows: [UNION_SHAPE] };
    if (s.includes('direct_member_geoms')) {
      return { rows: [{ geom_count: '4', has_geometry: true }] };
    }
    if (s.includes('ST_UnaryUnion')) {
      return { rows: [{ union_geom: { sentinel: 'unioned' } }] };
    }
    if (s.includes('holes_filtered')) {
      return {
        rows: [{
          holes_before: '4',
          num_polygons: '2', num_rings: '3', num_points: '7000',
        }],
      };
    }
    return respond(s);
  }

  /** Asserts the whole path from the union to the column carries no coarsening. */
  function expectNoCoarsening() {
    const calls = client.query.mock.calls as Array<[unknown, unknown[]?]>;
    expect(coarseningProblems(calls)).toEqual([]);
  }

  beforeEach(() => {
    client.query.mockReset();
    client.query.mockImplementation(async (sql: string) => respondUnion(String(sql)));
    poolQuery.mockReset();
    poolQuery.mockImplementation(async () => ({ rows: [], rowCount: 0 }));
  });

  it('refuses at the write a boundary drawn by hand while the union ran (#439)', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      // The region was checked as not drawn; by the time of the write it is,
      // so the guarded UPDATE matches no row.
      if (s.includes('SET geom = validate_multipolygon(w.collected)')) return { rows: [], rowCount: 0 };
      return respondUnion(s);
    });

    const result = await computeRegionGeometryCore(42, { skipSnapping: true });

    expect(result).toEqual({ computed: false, error: 'Region was drawn by hand while it was computed; the drawing is kept' });
    const writes = client.query.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('SET geom'));
    expect(writes.length).toBeGreaterThan(0);
    for (const write of writes) expect(write).toContain('is_custom_boundary IS NOT TRUE');
  });

  it('stores what the cleaning step produced, and nothing on the way simplifies', async () => {
    // `skipSnapping: false` because this writer's default is to skip it, and the
    // snap is one of the statements the guard is about: its result replaces the
    // geometry the union reads, so a tolerance there reaches the column. The
    // default-skip path is covered by the fall-through cases above.
    await computeRegionGeometryCore(42, { skipSnapping: false });
    expectNoCoarsening();
  });

  it('drops the union_work table once the region is stored, a temporary table being never vacuumed', async () => {
    await computeRegionGeometryCore(42, { skipSnapping: true });

    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    const write = sqls.findIndex((s) => s.includes('SET geom = validate_multipolygon(w.collected)'));
    const drop = sqls.indexOf('DROP TABLE IF EXISTS pg_temp.union_work');
    expect(write).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(write);
  });

  it('drops the union_work table on a region with nothing to merge', async () => {
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('direct_member_geoms')) return { rows: [{ geom_count: '0', has_geometry: false }] };
      return respondUnion(s);
    });

    const result = await computeRegionGeometryCore(42, { skipSnapping: true });

    expect(result).toEqual({ computed: false, error: 'No geometries to merge' });
    expect(client.query.mock.calls.map((c) => String(c[0]))).toContain('DROP TABLE IF EXISTS pg_temp.union_work');
  });
});

/**
 * The collect step gathers two kinds of shape — the region's direct members and
 * its child regions — and the neighbour snap that may run before the union
 * reads only the second. Its result was assigned straight back over the
 * collected geometry, so on a region holding both, the members' territory never
 * reached the union: Andorra stored 439.3 km² of its member division's 451.1,
 * and North America's member held 9,843,418 km² — Canada — that no child of it
 * held, because Canada's own region row had no geometry yet (#736).
 *
 * Snapping aligns the children's shared borders; it does not decide which
 * inputs the union is made of. The check is the chain, not one statement: the
 * members the collect step gathered reach the snap, the snap reads them, and
 * what the snap hands back is what the union gets. It lives in
 * `unionKeepsMembersGuard.ts`, shared with the SSE writer's guard, because this
 * defect existed in three copies of one statement.
 */
describe('the snap keeps the direct members a mixed region holds', () => {

  function respondMixed(sql: string) {
    const s = String(sql);
    if (s.includes('member_points')) return { rows: [UNION_SHAPE] };
    if (s.includes('direct_member_geoms')) {
      return { rows: [{ geom_count: '4', has_geometry: true }] };
    }
    if (s.includes('ST_Snap(')) {
      return {
        rows: [{
          id: 7, name: 'Encamp', neighbor_count: '2',
          original_points: '100', new_points: '104', added_points: '4',
          total_snapped_points: '104',
        }],
      };
    }
    if (s.includes('ST_UnaryUnion')) return { rows: [{ union_geom: { sentinel: 'unioned' } }] };
    if (s.includes('holes_filtered')) {
      return {
        rows: [{
          holes_before: '4',
          num_polygons: '2', num_rings: '3', num_points: '7000',
        }],
      };
    }
    return respond(s);
  }

  function expectMembersKept() {
    const calls = client.query.mock.calls as Array<[unknown, unknown[]?]>;
    expect(droppedMemberProblems(calls)).toEqual([]);
  }

  beforeEach(() => {
    client.query.mockReset();
    client.query.mockImplementation(async (sql: string) => respondMixed(String(sql)));
    poolQuery.mockReset();
    poolQuery.mockImplementation(async () => ({ rows: [], rowCount: 0 }));
  });

  it('carries the members through the snap into the union', async () => {
    await computeRegionGeometryCore(42, { skipSnapping: false });
    expectMembersKept();
  });
});

/**
 * The worker's stop reaches a statement in flight (#459): a union may run up
 * to the half-hour bound, and waiting it out would leave it running beside the
 * next worker's if this one were killed meanwhile.
 */
describe('computeRegionGeometryCore under the worker stop', () => {
  beforeEach(() => {
    client.query.mockReset();
    client.release.mockReset();
    poolQuery.mockReset();
    poolQuery.mockResolvedValue({ rows: [], rowCount: 1 });
  });

  it('cancels its statement in the database, writes nothing and closes the connection', async () => {
    const stop = new AbortController();
    Object.assign(client, { processID: 4242 });
    client.query.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('member_points')) return { rows: [UNION_SHAPE] };
      if (s.includes('direct_member_geoms')) {
        stop.abort();
        throw Object.assign(new Error('canceling statement due to user request'), { code: '57014' });
      }
      return respond(s);
    });

    const result = await computeRegionGeometryCore(6737, { signal: stop.signal });

    expect(result).toMatchObject({ computed: false, stopped: true });
    expect(poolQuery).toHaveBeenCalledWith('SELECT pg_cancel_backend($1)', [4242]);
    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('SET geom'))).toBe(false);
    // A stopped client is closed, never pooled, and its temporary table goes with it.
    expect(sqls).not.toContain('DROP TABLE IF EXISTS pg_temp.union_work');
    expect(client.release).toHaveBeenCalledWith(true);
  });

  it('cancels at once a stop that landed before it took its client, and starts no statement after a stop', async () => {
    const stop = new AbortController();
    stop.abort();
    Object.assign(client, { processID: 4343 });
    client.query.mockImplementation(async (sql: string) => respond(String(sql)));

    const result = await computeRegionGeometryCore(6737, { signal: stop.signal });

    expect(result).toMatchObject({ computed: false, stopped: true });
    expect(poolQuery).toHaveBeenCalledWith('SELECT pg_cancel_backend($1)', [4343]);
    const sqls = client.query.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('direct_member_geoms') || s.includes('SET geom'))).toBe(false);
  });
});
