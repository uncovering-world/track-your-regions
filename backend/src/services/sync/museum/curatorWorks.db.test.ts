import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../../db/index.js';
import { followCuratorWorks } from './curatorWorks.js';
import { fetchWorksByIds } from './venueSideQueries.js';

/**
 * What Wikidata corrects of a work only a curator hung somewhere (#3741), read
 * by the run of the source it was hung under, against PostgreSQL. The museum is
 * the Egyptian Museum in Cairo and the work the statues of Rahotep and Nofret;
 * Wikidata's answer is given here, and the ids are the fixture's own.
 */

vi.mock('./venueSideQueries.js', async (original) => ({ ...await original<object>(), fetchWorksByIds: vi.fn() }));
vi.mock('./workArticles.js', () => ({ withArticles: vi.fn() }));
vi.mock('../commonsCredits.js', async (original) => ({ ...await original<object>(), creditsForRun: vi.fn().mockResolvedValue(new Map()) }));

const CAIRO = 939740;
const STATUES = 'Q939740001';
const TYPED = 'curator-1-939740';
let source: { id: number; kind_id: number; requires_curation: boolean };
let log: number;

const clear = async () => {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1)', [[STATUES, TYPED]]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [CAIRO]);
  await pool.query("DELETE FROM experience_sync_logs WHERE id = $1", [log ?? 0]);
};
const hang = async (item: string, evidence = 'curator', claims: string[] = []) => pool.query(
  `WITH work AS (INSERT INTO treasures (external_id, name, treasure_type, artists, curated_fields, curation_state, updated_at)
                 VALUES ($1, 'Rahotep', 'statue', '{}', $4, 'verified', NOW() - interval '1 day') RETURNING id),
        link AS (INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) SELECT $2, id, 'verified' FROM work RETURNING id)
   INSERT INTO experience_treasure_placements (link_id, membership_id, evidence)
   SELECT link.id, m.id, $3 FROM link, source_records m WHERE m.experience_id = $2`, [item, CAIRO, evidence, claims]);
const door = vi.fn();
const follow = (dryRun = false) => followCuratorWorks(
  { id: source.id, logPrefix: '[test]' }, door, { statusMessage: '' } as never, { dryRun, syncLogId: log, readAt: '2026-12-28' });
const stored = async (item = STATUES) => (await pool.query(
  'SELECT name, treasure_type, artists, sitelinks_count FROM treasures WHERE external_id = $1', [item])).rows[0];

// Once: each case changes the setting, and the specs after this file need the one it had.
beforeAll(async () => {
  source = (await pool.query("SELECT id, kind_id, requires_curation FROM experience_sources WHERE name = 'Art Museums'")).rows[0];
});

beforeEach(async () => {
  await clear();
  await pool.query('UPDATE experience_sources SET requires_curation = false WHERE id = $1', [source.id]);
  log = (await pool.query("INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id", [source.id])).rows[0].id;
  await pool.query(
    "INSERT INTO experiences (id, name, location) VALUES ($1, 'Egyptian Museum', ST_SetSRID(ST_MakePoint(31.2336, 30.0478), 4326))", [CAIRO]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     VALUES ($1, $2, $3, 'Q939740', 'admitted', 'verified', NOW())`, [CAIRO, source.kind_id, source.id]);
  door.mockReset().mockResolvedValue(vi.fn());
  vi.mocked(fetchWorksByIds).mockReset().mockResolvedValue(new Map([[STATUES, {
    work: { qid: STATUES, label: 'Rahotep and Nofret', sitelinks: 7, imageUrl: null, creators: ['A sculptor'], made: null, type: 'statue group', typeQid: null },
    classes: new Map(),
  }]]) as never);
});

afterAll(async () => {
  await clear();
  await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [source.id, source.requires_curation]);
  await pool.end();
});

describe('followCuratorWorks (#3741)', () => {
  it('writes what Wikidata says now, keeps the type and leaves the work where it hangs', async () => {
    await hang(STATUES);
    const [answer] = await follow();
    expect(await stored()).toEqual({ name: 'Rahotep and Nofret', treasure_type: 'statue', artists: ['A sculptor'], sitelinks_count: 7 });
    expect(answer).toMatchObject({ experienceId: CAIRO, externalId: 'Q939740', contents: { treasures: { added: [], withdrawn: [], changed: [{ item: { ref: STATUES } }] } } });
    const { rows } = await pool.query(
      `SELECT et.missing_since, p.evidence FROM experience_treasures et JOIN experience_treasure_placements p ON p.link_id = et.id
        WHERE et.experience_id = $1`, [CAIRO]);
    expect(rows).toEqual([{ missing_since: null, evidence: 'curator' }]);
  });

  it('keeps what a curator wrote', async () => {
    await hang(STATUES, 'curator', ['name']);
    await follow();
    expect(await stored()).toMatchObject({ name: 'Rahotep', artists: ['A sculptor'] });
  });

  it('asks a curator where the source is curated, and points the place at the run', async () => {
    await pool.query('UPDATE experience_sources SET requires_curation = true WHERE id = $1', [source.id]);
    await hang(STATUES);
    const [answer] = await follow();
    expect(await stored()).toMatchObject({ name: 'Rahotep' });
    expect(answer).toMatchObject({ contents: { treasures: { changed: [{ fields: expect.arrayContaining([expect.objectContaining({ field: 'name', held: true })]) }] } } });
    const { rows } = await pool.query('SELECT pending_change_sync_log_id AS run FROM source_records WHERE experience_id = $1', [CAIRO]);
    expect(rows).toEqual([{ run: log }]);
  });

  it.each([
    ['its question is gone once Wikidata says what the catalogue holds', STATUES, null],
    ['a question about another work stands', 'Q939740002', 'earlier'],
  ])('%s', async (_what, asked, left) => {
    await pool.query('UPDATE experience_sources SET requires_curation = true WHERE id = $1', [source.id]);
    await hang(STATUES);
    await pool.query("UPDATE treasures SET name = 'Rahotep and Nofret', artists = '{A sculptor}' WHERE external_id = $1", [STATUES]);
    const { rows: [earlier] } = await pool.query(
      "INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'success', NOW() - interval '2 days', 'live') RETURNING id", [source.id]);
    try {
      await pool.query(
        `INSERT INTO experience_sync_changes (sync_log_id, experience_id, external_id, change_type, name_snapshot, contents)
         VALUES ($1, $2, 'Q939740', 'updated', 'Egyptian Museum', $3)`,
        [earlier.id, CAIRO, JSON.stringify({ treasures: { added: [], withdrawn: [], returned: [], changed: [
          { item: { ref: asked, name: 'A work' }, fields: [{ field: 'name', old: 'a', new: 'b', held: true, curatedConflict: false, significance: 'major' }] }] } })]);
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE experience_id = $1', [CAIRO, earlier.id]);
      await follow();
      const pointer = async () => (await pool.query('SELECT pending_change_sync_log_id AS run FROM source_records WHERE experience_id = $1', [CAIRO])).rows;
      expect(await pointer()).toEqual([{ run: left && earlier.id }]);
      // Something new to ask of the statues waits while the other work's question is open.
      await pool.query("UPDATE treasures SET name = 'Rahotep', updated_at = NOW() - interval '1 day' WHERE external_id = $1", [STATUES]);
      const [answer] = await follow();
      expect(JSON.stringify(answer).includes('"held":true')).toBe(left === null);
      expect(await pointer()).toEqual([{ run: left ? earlier.id : log }]);
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [CAIRO]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [earlier.id]);
    }
  });

  it.each([
    ['a work a run places', () => hang(STATUES, 'statement')],
    ['a typed-in work', () => hang(TYPED)],
    ['a work this run has written at the same place', async () => {
      await hang(STATUES);
      await pool.query('UPDATE treasures SET updated_at = NOW() WHERE external_id = $1', [STATUES]);
    }],
  ])('asks Wikidata nothing of %s', async (_what, prepare) => {
    await prepare();
    expect(await follow()).toEqual([]);
    expect(door).not.toHaveBeenCalled();
  });

  it('asks nothing in a trial run', async () => {
    await hang(STATUES);
    expect(await follow(true)).toEqual([]);
    expect(door).not.toHaveBeenCalled();
  });

  it('leaves a work Wikidata does not answer for as it is', async () => {
    await hang(STATUES);
    vi.mocked(fetchWorksByIds).mockResolvedValue(new Map());
    expect(await follow()).toEqual([]);
    expect(await stored()).toMatchObject({ name: 'Rahotep' });
  });
});
