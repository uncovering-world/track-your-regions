import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { unplacedAssertions } from './unplacedAssertions.js';

/**
 * An object no region holds names the region a curator would put it in (#469),
 * against PostgreSQL. The fixture is two leaf regions across a strait, "Coast
 * Fixture" from 44.70° east and "Cape Fixture" west of it, a neighbouring place
 * on the coast, so the world view counts as placed, and an island between them,
 * about 850 m off the one and 950 m off the other. A place that near to both is
 * placed in neither (ADR-0207), so a curator is asked.
 */

const assertion = unplacedAssertions.find(a => a.id === 'held-by-no-region')!;
const ISLAND = 9981;
const NEIGHBOUR = 9982;
const VIEW = 'Unplaced fixture (#469)';
let worldView = 0;
let coast = 0;

const square = (west: number, east: number) =>
  `ST_Multi(ST_MakeEnvelope(${west}, 40.10, ${east}, 40.20, 4326))`;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[ISLAND, NEIGHBOUR]]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
}

/** An offered World Heritage place at a longitude, the way a run leaves one. */
async function offer(id: number, name: string, longitude: number, latitude = 40.15): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1::int, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
    [id, name, longitude, latitude],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1::int, s.kind_id, s.id, $1::text, 'auto', NOW() FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [id],
  );
}

beforeEach(async () => {
  await clear();
  worldView = (await pool.query<{ id: number }>(`INSERT INTO world_views (name) VALUES ($1) RETURNING id`, [VIEW])).rows[0].id;
  coast = (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Coast Fixture', ${square(44.70, 44.82)}) RETURNING id`,
    [worldView],
  )).rows[0].id;
  // Across a strait from the coast: a place between them is near both, so its commit places it in neither.
  await pool.query(
    `INSERT INTO regions (world_view_id, name, geom) VALUES ($1, 'Cape Fixture', ${square(44.67, 44.6788)})`,
    [worldView],
  );
  await offer(NEIGHBOUR, 'Unplaced fixture harbour', 44.75);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

type Suggestion = { view: string; region: string; metres: number; next: string | null; next_metres: number | null };

/** The island's row, if it is asked about, and what it suggests in the fixture's world view. */
async function island(): Promise<{ row: Record<string, unknown>; ours?: Suggestion } | undefined> {
  const row = (await pool.query(assertion.sql)).rows.find(r => r.experience_id === ISLAND);
  if (!row) return undefined;
  return { row, ours: (row.suggestions as Suggestion[] | null)?.find(s => s.view === VIEW) };
}

describe('an object no region holds, and the region it is near (#469)', () => {
  it('names the nearest leaf and the next, nearest first', async () => {
    // 44.69 is about 850 m west of the coast at 40.15° N, and 950 m east of the cape.
    await offer(ISLAND, 'Unplaced fixture island', 44.69);
    const found = await island();
    expect(found?.ours).toMatchObject({ region: 'Coast Fixture', next: 'Cape Fixture' });
    expect(found!.ours!.metres).toBeGreaterThan(800);
    expect(found!.ours!.metres).toBeLessThan(900);
    expect(found!.ours!.next_metres).toBeGreaterThan(900);
    expect(found!.ours!.next_metres).toBeLessThan(1_000);
    expect(assertion.describe(found!.row)).toContain(`nearest Coast Fixture (${VIEW}) at ${found!.ours!.metres} m, next Cape Fixture at`);
  });

  it('ranks the leaves by their distance on the sphere, not by degrees', async () => {
    // At 55° N a degree of longitude is 0.57 of a degree of latitude: a leaf
    // 0.12° north is 13.3 km away, one 0.15° east is 9.6 km away.
    await pool.query(
      `INSERT INTO regions (world_view_id, name, geom) VALUES
         ($1, 'North Fixture', ST_Multi(ST_MakeEnvelope(9.95, 55.12, 10.05, 55.20, 4326))),
         ($1, 'East Fixture', ST_Multi(ST_MakeEnvelope(10.15, 54.95, 10.25, 55.05, 4326)))`,
      [worldView],
    );
    await offer(ISLAND, 'Unplaced fixture island', 10.0, 55.0);
    const ours = (await island())?.ours;
    expect(ours).toMatchObject({ region: 'East Fixture', next: 'North Fixture' });
    expect(ours!.metres).toBeLessThan(ours!.next_metres!);
  });

  it('suggests nothing past the reach, and nothing in a world view no run has placed into', async () => {
    // 44.30 is about 31 km west of the cape.
    await offer(ISLAND, 'Unplaced fixture island', 44.30);
    expect((await island())?.ours).toBeUndefined();

    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(44.69, 40.15), 4326) WHERE id = $1', [ISLAND]);
    expect((await island())?.ours).toBeDefined();
    await pool.query('DELETE FROM experience_regions WHERE experience_id = $1', [NEIGHBOUR]);
    expect((await island())?.ours).toBeUndefined();
  });

  it('is silent once a curator has added the object to a region by hand', async () => {
    await offer(ISLAND, 'Unplaced fixture island', 44.69);
    expect(await island()).toBeDefined();
    await pool.query(`INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')`, [ISLAND, coast]);
    expect(await island()).toBeUndefined();
  });
});

describe('a place a change of the regions left behind (#494)', () => {
  const outOfStep = unplacedAssertions.find(a => a.id === 'place-regions-out-of-step')!;
  /** What the check says of the harbour in the coast region. */
  const said = async () => (await pool.query(outOfStep.sql)).rows
    .filter(row => row.experience_id === NEIGHBOUR && row.region_id === coast).map(row => outOfStep.describe(row));
  const WAITS = 'It waits to be placed again, since regions of its world view changed';

  it('is said to wait while its world view is marked, and to be wrong once no mark explains it', async () => {
    // The coast is redrawn 4 km east of the harbour.
    await pool.query(`UPDATE regions SET geom = ${square(44.80, 44.82)} WHERE id = $1`, [coast]);
    const waiting = await said();
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every(words => words.includes(WAITS))).toBe(true);

    await pool.query('DELETE FROM region_change_marks WHERE world_view_id = $1', [worldView]);
    const wrong = await said();
    expect(wrong).toHaveLength(waiting.length);
    expect(wrong.some(words => words.includes(WAITS))).toBe(false);
  });
});
