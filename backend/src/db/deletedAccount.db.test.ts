import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from './index.js';
import { foldVisits } from './visitWriter.js';

/**
 * An account deleted with a plain DELETE (#1176, ADR-0225), against
 * PostgreSQL: everything recorded about the person goes with it, and every act
 * they took stays as it was, naming no one. The keys are read from the
 * catalogue of the database itself, so a column that comes to reference
 * `users` fails here until it says which of the two it is and this fixture
 * holds a row of it. Deleted before and after.
 */

const ART = 912710;
const OTHER = 912711;
const SITE = 912712;
const PART = 912713;
const FOLDED = 912714;
const PLACES = [ART, OTHER, SITE, PART, FOLDED];
const LEAVER = '00000000-0000-4000-8000-000000912710';
const STAYS = '00000000-0000-4000-8000-000000912711';
const EMAIL = 'leaver-912710@example.org';
const VIEW = 'Deleted account fixture (#1176)';
const WORK = 'Q912710001';
const CHECK = 'fixture-912710';
const PLANET = 'fixture-912710';

interface UsersKey { tbl: string; col: string; action: string; nullable: boolean }

/** Every key that references `users`, as the database holds it. */
const usersKeys = async (): Promise<UsersKey[]> => (await pool.query<UsersKey>(
  `SELECT c.conrelid::regclass::text AS tbl, a.attname::text AS col, c.confdeltype::text AS action, NOT a.attnotnull AS nullable
     FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass ORDER BY 1, 2`,
)).rows;

const id = async (sql: string, params: unknown[] = []): Promise<number> => (await pool.query<{ id: number }>(sql, params)).rows[0].id;
const count = async (from: string, params: unknown[] = []): Promise<number> =>
  Number((await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${from}`, params)).rows[0].n);

async function clear(): Promise<void> {
  await pool.query('DELETE FROM user_visits WHERE user_id IN (SELECT id FROM users WHERE uuid = ANY($1::varchar[]))', [[LEAVER, STAYS]]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM unplaced_works WHERE item = $1', [WORK]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM data_assertion_acceptances WHERE assertion_id = $1', [CHECK]);
  await pool.query('DELETE FROM dump_builds WHERE dump = $1', [PLANET]);
  await pool.query('DELETE FROM experience_sync_logs WHERE detection_skipped_reason = $1', [CHECK]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::varchar[]) OR email = $2', [[LEAVER, STAYS], EMAIL]);
}

let leaver = 0;
let stays = 0;
let region = 0;
let art = 0;

async function account(uuid: string, email: string | null): Promise<number> {
  return id(`INSERT INTO users (uuid, email, display_name, role) VALUES ($1, $2, 'Ana', 'curator') RETURNING id`, [uuid, email]);
}

beforeEach(async () => {
  await clear();
  leaver = await account(LEAVER, EMAIL);
  stays = await account(STAYS, null);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     SELECT i, 'Place ' || i || ' (deleted account)', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326) FROM unnest($1::int[]) i`, [PLACES],
  );
  const record = (place: number, source: number, key: string) => id(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2 RETURNING id`, [place, source, key],
  );
  art = await record(ART, 2, `Q${ART}001`);
  const site = await record(SITE, 1, String(SITE));
  const line = await id(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id) VALUES ($1, $2, 10, $3) RETURNING id`,
    [PART, SITE, `${SITE}-001`],
  );
  const view = await id('INSERT INTO world_views (name) VALUES ($1) RETURNING id', [VIEW]);
  region = await id(`INSERT INTO regions (world_view_id, name) VALUES ($1, 'Berlin (fixture)') RETURNING id`, [view]);
  const work = await id(`INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, 'A work', 'painting') RETURNING id`, [WORK]);
  const link = await id('INSERT INTO experience_treasures (experience_id, treasure_id) VALUES ($1, $2) RETURNING id', [ART, work]);
  const run = await id(
    `INSERT INTO experience_sync_logs (source_id, status, triggered_by, detection_skipped_reason) VALUES (1, 'success', $1, $2) RETURNING id`,
    [leaver, CHECK],
  );

  // The person's own rows.
  const visit = await id(`INSERT INTO user_visits (user_id, experience_id, notes, rating) VALUES ($1, $2, 'With Ben', 5) RETURNING id`, [leaver, ART]);
  await pool.query('INSERT INTO user_visit_trips (visit_id) VALUES ($1)', [visit]);
  await pool.query('INSERT INTO user_visits (user_id, treasure_id) VALUES ($1, $2)', [leaver, work]);
  await pool.query('INSERT INTO user_visits (user_id, region_id) VALUES ($1, $2)', [leaver, region]);
  await pool.query('INSERT INTO user_new_badge_views (user_id, experience_id) VALUES ($1, $2)', [leaver, ART]);
  await pool.query(`INSERT INTO user_auth_providers (user_id, provider, provider_id) VALUES ($1, 'google', $2)`, [leaver, LEAVER]);
  await pool.query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW())`, [leaver, LEAVER]);
  await pool.query(`INSERT INTO password_reset_links (user_id, token_hash, expires_at) VALUES ($1, $2, NOW())`, [leaver, LEAVER]);
  await pool.query('INSERT INTO curator_queue_set_aside (user_id, sync_log_id) VALUES ($1, $2)', [leaver, run]);
  await pool.query(`INSERT INTO curator_assignments (user_id, scope_type, assigned_by) VALUES ($1, 'global', $2), ($2, 'global', $1)`, [leaver, stays]);

  // What they decided: one act of every kind the schema holds.
  await pool.query(`UPDATE experiences SET created_by = $1, shape = 'point', shape_pinned_by = $1, shape_pinned_at = NOW() WHERE id = $2`, [leaver, ART]);
  await pool.query(
    `UPDATE source_records SET admission_decided_by = $1, admission_decided_at = NOW(), refused_by = $1, refused_at = NOW(),
            visitor_finds_decided_by = $1, visitor_finds_decided_at = NOW() WHERE id = $2`, [leaver, art],
  );
  await pool.query('INSERT INTO data_assertion_acceptances (assertion_id, accepted_count, accepted_by) VALUES ($1, 3, $2)', [CHECK, leaver]);
  await pool.query(`INSERT INTO dump_builds (dump, mode, status, started_by) VALUES ($1, 'local', 'success', $2)`, [PLANET, leaver]);
  await pool.query(
    `INSERT INTO experience_border_answers (experience_id, answer, location, leaves, region_id, answered_by)
     VALUES ($2, 'stands', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326), '[]', $3, $1)`, [leaver, ART, region],
  );
  await pool.query(
    `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_by, answered_at)
     VALUES ($2, 'Q912713001', 'A part', 5, 1, 'near', 'accepted', $1, NOW())`, [leaver, line],
  );
  await pool.query(`INSERT INTO experience_conflict_decisions (experience_id, field, declined, decided_by) VALUES ($2, 'name', '"A"', $1)`, [leaver, ART]);
  await pool.query(`INSERT INTO experience_curation_log (experience_id, curator_id, action, region_id) VALUES ($2, $1, 'edited', $3)`, [leaver, ART, region]);
  await pool.query(`INSERT INTO experience_held_decisions (experience_id, field, answer, value, decided_by) VALUES ($2, 'name', 'refused', '"A"', $1)`, [leaver, ART]);
  await pool.query(
    `INSERT INTO experience_merge_proposals (place_a, place_b, distance_m, name_similarity, reach_m, answer, answered_by, answered_at)
     VALUES ($2, $3, 5, 1, 50, 'two', $1, NOW())`, [leaver, ART, OTHER],
  );
  const merge = await id(
    `INSERT INTO experience_merges (survivor_id, folded_id, merged_by, reason, moved, undone_by, undone_at)
     VALUES ($2, $3, $1, 'curator', '{}', $1, NOW()) RETURNING id`, [leaver, ART, FOLDED],
  );
  await pool.query(
    `INSERT INTO record_geometries (experience_id, role, geom, origin, object_refs, door, read_at, curated_at, curated_by)
     VALUES ($2, 'outline', ST_GeomFromText('MULTIPOLYGON(((13 52, 13.01 52, 13.01 52.01, 13 52)))', 4326), 'osm', '{way/912711001}', 'local', NOW(), NOW(), $1)`,
    [leaver, OTHER],
  );
  await pool.query(`INSERT INTO experience_planned_kind_answers (experience_id, planned_kind, belongs, curator_id) VALUES ($2, 'fixture', true, $1)`, [leaver, ART]);
  await pool.query(
    `INSERT INTO experience_point_name_asks (record_id, asked_name, asked_location, asked_by)
     VALUES ($2, 'A part', ST_SetSRID(ST_MakePoint(13.4, 52.5), 4326), $1)`, [leaver, line],
  );
  await pool.query(`INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by) VALUES ($2, $3, 'manual', $1)`, [leaver, ART, region]);
  await pool.query('INSERT INTO experience_rejections (experience_id, region_id, rejected_by) VALUES ($2, $3, $1)', [leaver, OTHER, region]);
  await pool.query(
    `INSERT INTO experience_relations (from_id, to_id, relation, source_id, state, decided_by, decided_at, refused_by, refused_at)
     VALUES ($2, $3, 'replica_of', 2, 'refused', $1, NOW(), $1, NOW())`, [leaver, ART, OTHER],
  );
  const separation = await id(
    `INSERT INTO experience_separations (original_id, separated_id, moved, separated_by, undone_by, undone_at, merge_id)
     VALUES ($2, $3, '{}', $1, $1, NOW(), $4) RETURNING id`, [leaver, ART, OTHER, merge],
  );
  await pool.query('INSERT INTO separated_visit_questions (separation_id, visit_id, user_id) VALUES ($1, $2, $3)', [separation, visit, leaver]);
  await pool.query(
    `INSERT INTO experience_series_proposals (experience_id, found_by, answer, answered_by, answered_at)
     VALUES ($2, 'far_parts', 'not_series', $1, NOW())`, [leaver, ART],
  );
  await pool.query(
    `INSERT INTO experience_time_proposals (experience_id, what, osm_ref, opening_hours, layer_as_of, fingerprint, from_year, decided_by, decided_at)
     VALUES ($2, 'closure', 'node/912710', 'off', NOW(), 'a', 2024, $1, NOW())`, [leaver, ART],
  );
  await pool.query(
    `INSERT INTO experience_time_proposals (experience_id, what, osm_ref, opening_hours, layer_as_of, fingerprint, from_year, refused_by, refused_at)
     VALUES ($2, 'closure', 'node/912711', 'off', NOW(), 'b', 2023, $1, NOW())`, [leaver, ART],
  );
  await pool.query('INSERT INTO experience_treasure_periods (link_id, ordinal, source_id, decided_by, decided_at) VALUES ($2, 1, 11, $1, NOW())', [leaver, link]);
  await pool.query(`INSERT INTO experience_view_choices (experience_id, field, views, decided_by) VALUES ($2, 'name', '{}', $1)`, [leaver, ART]);
  await pool.query(
    `INSERT INTO experience_visit_questions (membership_id, reading, confidence, answer, answered_by, answered_at)
     VALUES ($2, 'nothing', 0.9, 'kept', $1, NOW())`, [leaver, art],
  );
  await pool.query(`INSERT INTO find_site_links (treasure_id, site_id, state, origin, decided_by, decided_at) VALUES ($2, $3, 'confirmed', 'curator', $1, NOW())`, [leaver, work, SITE]);
  await pool.query(`INSERT INTO geometry_computations (world_view_id, status, started_by) VALUES ($2, 'success', $1)`, [leaver, view]);
  await pool.query(`INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict, curator_id) VALUES ($2, 'wikidata', 'Q912711001', 'refers', $1)`, [leaver, OTHER]);
  await pool.query(`INSERT INTO place_periods (experience_id, says, ordinal, source_id, decided_by, decided_at) VALUES ($2, 'stood', 1, 11, $1, NOW())`, [leaver, ART]);
  await pool.query('INSERT INTO place_seasons (experience_id, from_month, until_month, decided_by, decided_at) VALUES ($2, 4, 9, $1, NOW())', [leaver, ART]);
  await pool.query(`UPDATE source_records SET curated_fields = '{heritage.danger}' WHERE id = $1`, [site]);
  await pool.query('INSERT INTO record_danger_periods (record_id, ordinal, source_id, decided_by, decided_at) VALUES ($2, 1, 11, $1, NOW())', [leaver, site]);
  await pool.query(
    `INSERT INTO record_listings (record_id, ordinal, source_id, decided_by, decided_at) VALUES ($2, 1, 11, $1, NOW())
     ON CONFLICT (record_id, ordinal) DO UPDATE SET source_id = 11, decided_by = $1, decided_at = NOW()`, [leaver, line],
  );
  await pool.query(`INSERT INTO record_period_questions (record_id, of_membership, says, refused_by, refused_at) VALUES ($2, false, 'used', $1, NOW())`, [leaver, art]);
  await pool.query(
    `INSERT INTO region_changes (world_view_id, region_name, kind, act, decided_by, decided_at) VALUES ($2, 'Berlin', 'redrawn', 'deleted', $1, NOW())`,
    [leaver, view],
  );
  await pool.query(
    `INSERT INTO unplaced_works (item, source_id, name, work_type, sitelinks_count, answer, answered_by, answered_at)
     VALUES ($2, 2, 'A work', 'painting', 30, 'nowhere', $1, NOW())`, [leaver, WORK],
  );
  await pool.query(
    `INSERT INTO region_image_overlays (region_id, image, image_type, image_name, image_width, image_height, corners, opacity, updated_by)
     VALUES ($2, '\\x00', 'image/png', 'a.png', 1, 1, '[0,0,0,0]', 1, $1)`, [leaver, region],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what references an account', () => {
  it("is the person's own row, or an act that outlives them", async () => {
    const keys = await usersKeys();
    expect(keys.length).toBeGreaterThan(0);
    // c: ON DELETE CASCADE; n: ON DELETE SET NULL, which a NOT NULL column would refuse.
    expect(keys.filter((key) => !(key.action === 'c' || (key.action === 'n' && key.nullable)))).toEqual([]);
  });
});

describe('an account deleted', () => {
  it('takes every row of its own, leaves every act as it was with no one named, and frees its address', async () => {
    const keys = await usersKeys();
    const acts = new Map<string, string[]>();
    for (const key of keys) {
      // A key this fixture holds no row of is one nothing here proves.
      expect(await count(`${key.tbl} WHERE ${key.col} = $1`, [leaver]), `${key.tbl}.${key.col}`).toBeGreaterThan(0);
      if (key.action === 'n') acts.set(key.tbl, [...(acts.get(key.tbl) ?? []), key.col]);
    }
    /** Each act as it should read afterwards: the same row, the leaver's columns null. */
    const kept: { tbl: string; row: string }[] = [];
    for (const [tbl, cols] of acts) {
      const cleared = cols.map((col) => `'${col}', NULLIF(t.${col}, $1)`).join(', ');
      const { rows } = await pool.query<{ row: string }>(
        `SELECT (to_jsonb(t) || jsonb_build_object(${cleared}))::text AS row FROM ${tbl} t WHERE $1 IN (${cols.map((col) => 't.' + col).join(', ')})`,
        [leaver],
      );
      kept.push(...rows.map(({ row }) => ({ tbl, row })));
    }

    await pool.query('DELETE FROM users WHERE id = $1', [leaver]);

    for (const key of keys) expect(await count(`${key.tbl} WHERE ${key.col} = $1`, [leaver]), `${key.tbl}.${key.col}`).toBe(0);
    for (const { tbl, row } of kept) {
      expect(await count(`${tbl} t WHERE to_jsonb(t) = $1::jsonb`, [row]), `${tbl}: ${row}`).toBe(1);
    }
    expect(await count('user_visits WHERE experience_id = $1 OR region_id = $2', [ART, region])).toBe(0);
    expect(await account(LEAVER, EMAIL)).toBeGreaterThan(leaver);
  });

  it("takes the notes a merge copied of its visits, and leaves another traveller's", async () => {
    const visitOf = (user: number, notes: string) => id(
      `INSERT INTO user_visits (user_id, experience_id, notes) VALUES ($1, $2, $3) RETURNING id`, [user, OTHER, notes],
    );
    const mine = await visitOf(leaver, 'With Ben');
    const theirs = await visitOf(stays, 'In the rain');
    const snapshot = (visit: number, notes: string) => ({ id: visit, visited_at: '2019-05-01', notes, rating: null });
    const visits = {
      inserted: [snapshot(mine, 'With Ben'), snapshot(theirs, 'In the rain'), snapshot(99, 'Taken off since')],
      updated: [[mine, 'With Ben'] as const, [theirs, 'In the rain'] as const].map(([visit, notes]) =>
        ({ before: snapshot(visit, notes), after: snapshot(visit, `${notes}, again`) })),
      trips: [7],
    };
    const merge = await id(
      `INSERT INTO experience_merges (survivor_id, folded_id, merged_by, reason, moved) VALUES ($1, $2, $3, 'curator', $4) RETURNING id`,
      [OTHER, FOLDED, stays, JSON.stringify({ links: [1], visits })],
    );

    await pool.query('DELETE FROM users WHERE id = $1', [leaver]);

    const { rows: [{ moved }] } = await pool.query<{ moved: unknown }>('SELECT moved FROM experience_merges WHERE id = $1', [merge]);
    expect(moved).toEqual({ links: [1], visits: { inserted: [visits.inserted[1]], updated: [visits.updated[1]], trips: [7] } });
  });

  it('takes the notes of a merge that was still being written when the delete began', async () => {
    for (const [place, notes] of [[OTHER, 'With Ben'], [FOLDED, 'Again, alone']] as const) {
      await pool.query('INSERT INTO user_visits (user_id, experience_id, notes) VALUES ($1, $2, $3)', [leaver, place, notes]);
    }
    const merging = await pool.connect();
    let merge: number;
    try {
      await merging.query('BEGIN');
      const visits = await foldVisits(merging, FOLDED, OTHER);
      expect(visits.updated).toHaveLength(1);
      const { rows: [{ pid }] } = await merging.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const deleted = pool.query('DELETE FROM users WHERE id = $1', [leaver]);
      await vi.waitFor(async () => {
        const { rows: [{ waiting }] } = await pool.query<{ waiting: boolean }>(
          'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting', [pid],
        );
        expect(waiting).toBe(true);
      }, { timeout: 5000, interval: 25 });
      ({ rows: [{ id: merge }] } = await merging.query<{ id: number }>(
        `INSERT INTO experience_merges (survivor_id, folded_id, merged_by, reason, moved) VALUES ($1, $2, $3, 'curator', $4) RETURNING id`,
        [OTHER, FOLDED, stays, JSON.stringify({ visits })],
      ));
      await merging.query('COMMIT');
      await deleted;
    } finally {
      merging.release();
    }
    const { rows: [{ moved }] } = await pool.query<{ moved: unknown }>('SELECT moved FROM experience_merges WHERE id = $1', [merge]);
    expect(moved).toMatchObject({ visits: { inserted: [], updated: [] } });
  });
});

describe('a new act', () => {
  it("names its curator, and the catalogue's names no one", async () => {
    const log = (actor: string, curator: number | null, action: string) => pool.query(
      'INSERT INTO experience_curation_log (experience_id, actor, curator_id, action) VALUES ($1, $2, $3, $4)', [ART, actor, curator, action],
    );
    await expect(log('curator', null, 'edited')).rejects.toThrow(/names no curator/);
    await expect(log('catalogue', null, 'edited')).rejects.toThrow(/experience_curation_log_curator_check/);
    await expect(log('catalogue', stays, 'merged')).rejects.toThrow(/experience_curation_log_curator_check/);
    await log('curator', stays, 'edited');
    await log('catalogue', null, 'merged');
  });
});
