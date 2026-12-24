import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mergePlaces, undoMerge } from '../controllers/experience/placeMerge.js';
import { repoFile } from '../testSupport/repoFile.js';
import { pool } from './index.js';

/**
 * Migration 360 on a database that holds hand placements and a merge recorded
 * before each placement held its own list of the regions it gives (#3351): the
 * record names the listings the merge copied (`named`, `namedAdded`), and the
 * undo, which reads them no more, still gives each place back its own. Goes
 * with the migration's file when it is folded into db/init
 * (db/migrations/README.md § The baseline).
 */

const MIGRATION = readFileSync(repoFile('db', 'migrations', '360-a-placement-keeps-its-own-listings.sql'), 'utf8');
const [ADMIN, VOYAGE] = [98760, 98761];
const [SENEGAL, MALI, SENEGAMBIA, SAHEL] = [98762, 98763, 98764, 98765];
const [SURVIVOR, FOLDED] = [98766, 98767];
const CURATOR = '00000000-0000-4000-8000-000000098760';
let curatorId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = $1', [SURVIVOR]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SURVIVOR, FOLDED]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[ADMIN, VOYAGE]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Fill, administrative', false), ($2, 'Fill, Wikivoyage', false)`,
    [ADMIN, VOYAGE],
  );
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name) VALUES ($1, $5, 'Senegal'), ($2, $5, 'Mali'), ($3, $6, 'Senegambia'), ($4, $6, 'Sahel')`,
    [SENEGAL, MALI, SENEGAMBIA, SAHEL, ADMIN, VOYAGE],
  );
  await pool.query("INSERT INTO experiences (id, name) VALUES ($1, 'Thieboudienne'), ($2, 'Ceebu jen')", [SURVIVOR, FOLDED]);
  // Both asked about, each kept where its placement had put it in the Administrative view.
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type, former_region_name, offered_region_ids)
     VALUES ($1, $3, 'manual', 'Mopti', '{}'), ($2, $4, 'manual', 'Dakar', '{}')`,
    [SURVIVOR, FOLDED, SAHEL, SENEGAMBIA],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const named = async (id: number) => (await pool.query<{ region_id: number }>(
  "SELECT region_id FROM experience_shape_regions WHERE experience_id = $1 AND basis = 'named' ORDER BY 1", [id],
)).rows.map((row) => row.region_id);

describe('migration 360, on placements that hold no list yet', () => {
  it('gives each place its own listings back when a merge recorded before it is undone', async () => {
    const mergeId = (await mergePlaces({
      survivorId: SURVIVOR, foldedId: FOLDED, mergedBy: curatorId, reason: 'curator',
    })).result!.mergeId;
    // As such a merge left it: the survivor lists what both did, and the record says which it added.
    await pool.query("UPDATE experience_merges SET moved = moved || $2::jsonb WHERE id = $1",
      [mergeId, JSON.stringify({ named: [SENEGAL], namedAdded: [SENEGAL] })]);
    await pool.query('UPDATE experience_regions SET listed_region_ids = NULL WHERE experience_id = $1', [SURVIVOR]);
    await pool.query(
      "INSERT INTO experience_shape_regions (experience_id, region_id, basis) VALUES ($1, $2, 'named'), ($1, $3, 'named')",
      [SURVIVOR, SENEGAL, MALI],
    );

    await pool.query(MIGRATION);
    expect((await pool.query(
      'SELECT region_id, listed_region_ids AS listed FROM experience_regions WHERE experience_id = $1 ORDER BY 1', [SURVIVOR],
    )).rows).toEqual([{ region_id: SENEGAMBIA, listed: [SENEGAL] }, { region_id: SAHEL, listed: [MALI] }]);
    expect(await named(SURVIVOR)).toEqual([SENEGAL, MALI]);

    await undoMerge(mergeId, curatorId);
    expect(await named(SURVIVOR)).toEqual([MALI]);
    expect(await named(FOLDED)).toEqual([SENEGAL]);
  });
});
