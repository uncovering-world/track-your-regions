import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { createSyncLog } from '../../services/sync/syncUtils.js';
import { keepWorldBars } from '../../services/sync/places/worldMemory.js';
import { writeRuleReads } from '../../services/sync/ruleReads.js';
import { readAdmissionFigures } from './admissionFigures.js';

/**
 * The tests a kind's rule weighed a membership by (#2650, #2179), executed
 * against PostgreSQL, on the two cards that show them:
 *
 * - Aqua Claudia, refused by Archaeology under every bar of run 1055's world
 *   tier: 24 editions and 45,185 readers against 34 and 147,700, no guide and
 *   no list naming it. Its figures are the ones the rule read, kept on its
 *   reason, not its fame as measured since.
 * - Turin Cathedral, arriving in Places of worship over run 1054's bars: 33
 *   editions and 89,050 readers against 16 and 48,299, beside the kind's
 *   best-known places among those readers are offered. The kind is filled
 *   with a thousand such places, enough for the best to be read over a kind
 *   rather than a handful, and few enough for the setup to fit its hook. The
 *   cost of a read over the kind at the largest kind's size, about 8,700
 *   places, is recorded on #2680.
 *
 * Ids and items are the fixture's own. Every row but the two runs is written
 * in one transaction the spec rolls back, so the places leave as they came,
 * with no cascade of deletes; the runs, written by the run's own helpers on
 * the pool, are deleted before and after.
 */

const AQUA_CLAUDIA = 9_870_001;
const TURIN = 9_870_002;
const PORTA_MAGGIORE = 9_870_003;
const SAN_MICHELE = 9_870_004;
const HAGIA_SOPHIA = 9_870_005;
const MUSEUM = 9_870_006;
const FIRST_NEIGHBOUR = 9_871_001;
const NEIGHBOURS = 1_000;
const ADMIN = '00000000-0000-4000-8000-000000009870';
const CURATOR = '00000000-0000-4000-8000-000000009871';

let adminId = 0;
let curatorId = 0;
let archaeology = { id: 0, kind_id: 0 };
let worship = { id: 0, kind_id: 0 };
const logIds: number[] = [];
const memberships = { aqua: 0, turin: 0, porta: 0, sanMichele: 0, museum: 0 };
let db: PoolClient;

async function sourceNamed(name: string): Promise<{ id: number; kind_id: number }> {
  return (await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  )).rows[0];
}

async function clearRuns(): Promise<void> {
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logIds]);
}

/** A place and its membership in `source`'s kind, last seen by `logId`; the membership's id. */
async function membership(
  id: number, name: string, source: { id: number; kind_id: number }, logId: number,
  row: { admission: string; state: string; code?: string; evidence?: object; tier?: 'world' | 'surroundings' },
): Promise<number> {
  await db.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location, wikipedia_url)
     VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint(12.5, 41.9), 4326), $5)`,
    [id, source.id, `Q${id}`, name, `https://en.wikipedia.org/wiki/${name.replaceAll(' ', '_')}`],
  );
  return (await db.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, admission_code,
                                 admission_evidence, curation_state, tier, last_seen_sync_log_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) RETURNING id`,
    [id, source.kind_id, source.id, `Q${id}`, row.admission, row.code ?? null, JSON.stringify(row.evidence ?? {}), row.state, row.tier ?? 'world', logId],
  )).rows[0].id;
}

beforeAll(async () => {
  archaeology = await sourceNamed('Archaeology');
  worship = await sourceNamed('Places of worship');
  // A run before the bars were kept, which last saw a refusal later runs upheld.
  const staleRun = await createSyncLog(archaeology.id, null, false);
  const archaeologyRun = await createSyncLog(archaeology.id, null, false);
  logIds.push(staleRun);
  const worshipRun = await createSyncLog(worship.id, null, false);
  logIds.push(archaeologyRun, worshipRun);
  await keepWorldBars(archaeologyRun, { editions: 34, readers: 147_700, guidedReaders: 24_927, pool: 41_000, year: '2025-11 to 2026-10' });
  await pool.query("UPDATE experience_sync_logs SET status = 'success', completed_at = NOW() WHERE id = ANY($1::int[])", [logIds]);
  await keepWorldBars(worshipRun, { editions: 16, readers: 48_299, guidedReaders: 10_351, pool: 56_990, year: '2025-11 to 2026-10' });

  db = await pool.connect();
  await db.query('BEGIN');
  adminId = (await db.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  curatorId = (await db.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;

  memberships.aqua = await membership(AQUA_CLAUDIA, 'Aqua Claudia', archaeology, archaeologyRun, {
    admission: 'refused', state: 'auto', code: 'below-world-bars',
    evidence: {
      editions: 24, readers: 45_185, readersAsLastRead: false, guide: false, atlas: false, heritage: false, guidesAsLastRead: false,
      // Atlas Obscura was not asked: its readers are far from the line a mark opens.
      atlasAsked: false,
      // What the surroundings tier read of it beside the world's refusal (#2179): under the best within 150 km.
      nearby: 'below-surroundings-cut', radius: 150, best: 10, neighbours: 412, guideEditions: 0,
      editionsReference: 61, readersReference: 236_000, guideReference: 4, editionsLine: 61, readersLine: 354_000, guideLine: 1,
    },
  });
  // Its fame as measured since: the card shows what the rule read, not this.
  await db.query(
    `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at, guides_read_at)
     VALUES ($1, 50000, 0, 25, NOW(), NOW())`, [memberships.aqua],
  );
  memberships.porta = await membership(PORTA_MAGGIORE, 'Porta Maggiore', archaeology, staleRun, {
    admission: 'refused', state: 'auto', code: 'below-world-bars', evidence: { editions: 20, readers: 30_000, guide: false, atlas: false, heritage: false },
  });
  memberships.museum = await membership(MUSEUM, 'Archaeology museum fixture', archaeology, archaeologyRun, {
    admission: 'admitted', state: 'pending',
  });
  await writeRuleReads(db, memberships.museum, { archaeologyNature: 'archaeological' }, null);
  memberships.turin = await membership(TURIN, 'Turin Cathedral', worship, worshipRun, { admission: 'admitted', state: 'pending' });
  await db.query(
    `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at, guides_read_at)
     VALUES ($1, 89050, 2, 33, NOW(), NOW())`, [memberships.turin],
  );
  // The kind's best-known place in the world, 2,200 km from Turin, offered to readers: far over every figure the lane holds.
  const hagiaSophia = await membership(HAGIA_SOPHIA, 'Hagia Sophia', worship, worshipRun, { admission: 'admitted', state: 'auto' });
  await db.query('UPDATE source_records SET published_at = NOW() WHERE id = $1', [hagiaSophia]);
  await db.query(
    `INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at, guides_read_at)
     VALUES ($1, 99999999, 99, 999, NOW(), NOW())`, [hagiaSophia],
  );
  // Refused by the surroundings tier, with the best place within 150 km of it by each test as the run kept them (#2783):
  // the Mole Antonelliana by editions and readers, and by guides an item the run read no name of.
  memberships.sanMichele = await membership(SAN_MICHELE, 'Sacra di San Michele', worship, worshipRun, {
    admission: 'refused', state: 'auto', code: 'below-surroundings-cut', tier: 'surroundings',
    evidence: {
      radius: 150, best: 10, neighbours: 380, editions: 28, readers: 61_000, guideEditions: 3,
      editionsReference: 41, readersReference: 120_000, guideReference: 6, editionsLine: 41, readersLine: 180_000, guideLine: 1.5,
      editionsTop: 64, editionsTopItem: 'Q9870007', editionsTopName: 'Mole Antonelliana',
      readersTop: 912_000, readersTopItem: 'Q9870007', readersTopName: 'Mole Antonelliana',
      guidesTop: 14, guidesTopItem: 'Q9870006', guidesTopName: null,
    },
  });

  // The kind, filled with places readers are offered.
  await db.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT i, $1, 'Q' || i, 'Chapel ' || i, ST_SetSRID(ST_MakePoint(7.68, 45.07), 4326)
       FROM generate_series($2::int, $3::int) AS i`,
    [worship.id, FIRST_NEIGHBOUR, FIRST_NEIGHBOUR + NEIGHBOURS - 1],
  );
  await db.query(
    `WITH placed AS (
       INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at, tier)
       SELECT i, $1, $2, 'Q' || i, 'admitted', 'auto', NOW(), 'world'
         FROM generate_series($3::int, $4::int) AS i
       RETURNING id
     )
     INSERT INTO membership_fame (membership_id, readers, guide_editions, wikipedia_editions, readers_read_at)
     SELECT id, 11076, 0, 9, NOW() FROM placed`,
    [worship.kind_id, worship.id, FIRST_NEIGHBOUR, FIRST_NEIGHBOUR + NEIGHBOURS - 1],
  );
  await db.query('ANALYZE source_records');
  await db.query('ANALYZE membership_fame');
}, 120_000);

afterAll(async () => {
  if (db) {
    await db.query('ROLLBACK');
    db.release();
  }
  await clearRuns();
  await pool.end();
}, 60_000);

const admin = () => ({ id: adminId, role: 'admin' } as Express.User);
const curator = () => ({ id: curatorId, role: 'curator' } as Express.User);

describe('the figures a kind\'s rule weighed a membership by', () => {
  it('identifies the recorded museum rule when the source has world bars but no admission code', async () => {
    const figures = await readAdmissionFigures(db, memberships.museum, admin());
    expect(figures?.world).not.toBeNull();
    expect(figures?.decision).toMatchObject({ admitted: true, reason: null, museumRule: true });
  });
  it('reads a refusal under the bars at what the rule read, against its run\'s bars, with its marks', async () => {
    const figures = await readAdmissionFigures(db, memberships.aqua, admin());
    // Archaeology's best-known places are whatever else the lane's database holds of the kind: not this spec's to say.
    expect(figures).toMatchObject({
      decision: { admitted: false, tier: 'world', reason: 'below-world-bars' },
      world: {
        tests: [
          { signal: 'editions', value: 24, line: 34, passed: false },
          { signal: 'readers', value: 45_185, line: 147_700, passed: false },
        ],
        // Not asked is no answer: the card never shows it as unlisted.
        named: { guide: false, guides: 0, atlas: null, atlasUrl: null, heritage: false, readersLine: 24_927, passed: false },
        year: '2025-11 to 2026-10',
      },
      nearby: {
        read: 'read', radiusKm: 150, best: 10, neighbours: 412, tooFew: null, along: false,
        minimums: [
          { signal: 'editions', value: 24, line: null, result: 'passed' },
          { signal: 'readers', value: 45_185, line: null, result: 'passed' },
        ],
        // Kept before runs recorded the best place within the radius: none is drawn to, and the kind's in the world is never borrowed.
        tests: [
          { signal: 'editions', value: 24, median: 61, line: 61, passed: false, floor: false, best: null, bestUnrecorded: true },
          { signal: 'readers', value: 45_185, median: 236_000, line: 354_000, passed: false, floor: false, best: null, bestUnrecorded: true },
          { signal: 'guides', value: 0, median: 4, line: 1, passed: false, floor: false, best: null, bestUnrecorded: true },
        ],
      },
      languages: [],
    });
  });

  it('draws a surroundings test to the best place within the radius as the run kept it, never the kind\'s best in the world', async () => {
    const figures = await readAdmissionFigures(db, memberships.sanMichele, admin());
    expect(figures?.nearby).toMatchObject({
      read: 'read', radiusKm: 150, best: 10, neighbours: 380,
      tests: [
        { signal: 'editions', value: 28, median: 41, line: 41, best: { value: 64, name: 'Mole Antonelliana' }, bestUnrecorded: false },
        { signal: 'readers', value: 61_000, median: 120_000, line: 180_000, best: { value: 912_000, name: 'Mole Antonelliana' }, bestUnrecorded: false },
        // The run read no name of it: the strip names its item.
        { signal: 'guides', value: 3, median: 6, line: 1.5, best: { value: 14, name: 'Q9870006' }, bestUnrecorded: false },
      ],
    });
    // The world strips keep the kind's best, Hagia Sophia, which no nearby strip runs to.
    expect(figures?.world?.tests.map((test) => test.best)).toEqual([
      { value: 999, name: 'Hagia Sophia' }, { value: 99_999_999, name: 'Hagia Sophia' },
    ]);
    expect(figures?.nearby?.tests.map((test) => test.best?.name)).not.toContain('Hagia Sophia');
  });

  it('keeps a failed minimum separate from comparisons with neighbours', async () => {
    const floored = await membership(9_870_008, 'Chapel of the Floor', worship, logIds[2], {
      admission: 'refused', state: 'auto', code: 'under-surroundings-editions', tier: 'surroundings', evidence: { editions: 1, floor: 2 },
    });
    const nearby = (await readAdmissionFigures(db, floored, admin()))?.nearby;
    expect(nearby?.minimums).toEqual([
      { signal: 'editions', value: 1, line: 2, result: 'failed' },
      { signal: 'readers', value: null, line: null, result: 'notRead' },
    ]);
    expect(nearby?.tests).toEqual([]);
  });

  it('reads a refusal its last-seen run read no bars for against the bars a later live run of its source read', async () => {
    const figures = await readAdmissionFigures(db, memberships.porta, admin());
    expect(figures?.world).toMatchObject({
      tests: [{ signal: 'editions', value: 20, line: 34 }, { signal: 'readers', value: 30_000, line: 147_700 }],
      // Kept before runs said whether they asked Atlas Obscura: its "no" is no answer.
      named: { readersLine: 24_927, atlas: null },
      year: '2025-11 to 2026-10',
    });
    // No surroundings reading was kept on it: the card says so rather than show nothing.
    expect(figures?.nearby).toMatchObject({ read: 'unread', tests: [] });
  });

  it('lists the place\'s Wikipedia languages, each linking its article', async () => {
    await db.query(
      `INSERT INTO wikipedia_editions (item, wiki, title) VALUES ($1, 'itwiki', 'Acquedotto Claudio'), ($1, 'zh_min_nanwiki', 'Aqua Claudia')`,
      [`Q${AQUA_CLAUDIA}`],
    );
    expect((await readAdmissionFigures(db, memberships.aqua, admin()))?.languages).toEqual([
      { host: 'it', title: 'Acquedotto Claudio', url: 'https://it.wikipedia.org/wiki/Acquedotto_Claudio' },
      { host: 'zh-min-nan', title: 'Aqua Claudia', url: 'https://zh-min-nan.wikipedia.org/wiki/Aqua_Claudia' },
    ]);
  });

  it('reads an arrival at its fame as measured, against its run\'s bars and the kind\'s best-known places', async () => {
    const figures = await readAdmissionFigures(db, memberships.turin, admin());
    expect(figures).toMatchObject({
      world: {
        tests: [
          // The arrival itself is unread, so it is no place readers are offered and never the kind's best.
          { signal: 'editions', value: 33, line: 16, passed: true, best: expect.objectContaining({ value: expect.any(Number) }) },
          { signal: 'readers', value: 89_050, line: 48_299, passed: true },
        ],
        named: { guide: true, guides: 2, atlas: null, readersLine: 10_351, passed: true },
        year: '2025-11 to 2026-10',
      },
      // The world tier let it in: its surroundings were not needed.
      nearby: { read: 'notNeeded', tests: [] },
    });
    expect(figures?.world?.tests[0].best?.name).not.toBe('Turin Cathedral');
  });

  it('answers nothing for a place a curator out of scope may not be shown', async () => {
    // Aqua Claudia is refused, so no reader is offered it, and the curator holds no scope over it.
    expect(await readAdmissionFigures(db, memberships.aqua, curator())).toBeNull();
  });

  it('answers within a curator\'s click over a filled kind', async () => {
    const timings: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      await readAdmissionFigures(db, memberships.turin, admin());
      timings.push(performance.now() - started);
    }
    const best = Math.min(...timings);
    // A note for the reader of the log; the bound only catches a plan gone wrong, a timing on a shared runner being noise.
    console.info(`admission figures over ${NEIGHBOURS} places of worship: best ${best.toFixed(1)} ms of ${timings.map((t) => t.toFixed(1)).join(', ')}`);
    expect(best).toBeLessThan(1_000);
  });
});
