import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { why } from '@tyr/shared/admission';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { admittedExternalIds, countAdmitted, markRefused, restoreAdmission } from './admission.js';
import { createSyncLog, lastLiveRunSql, updateSyncLog } from './syncUtils.js';
import { keepSurroundingsPool, keepWorldBars, readWorldMemory } from './places/worldMemory.js';

/**
 * What admitted a membership (#2650, ADR-0225 decisions 12 and 13), executed
 * against PostgreSQL: the tier the run wrote, what its rule read, the item it
 * admitted a museum for, the bars a run admitted by and whether the run wrote
 * anything at all, as the real statements and the domain file's CHECKs hold
 * them.
 *
 * - The Archaeological Museum of Delphi, admitted at 15 sitelinks for the
 *   Charioteer of Delphi (Q1230882): its rule reads and the item it was
 *   admitted for, one row.
 * - Turin Cathedral, admitted to Places of worship over the world bars, and a
 *   chapel its neighbours admitted in the surroundings tier: one tier each.
 * - Aqua Claudia, refused below the bars: the refusal keeps the tier and what
 *   the rule read.
 * - A preview run and a live run of Places of worship, each keeping its bars:
 *   the source's last run, and the bars it holds by, are the live one's.
 *
 * The external ids are the fixture's own, never a real item's, and every row
 * is deleted before and after.
 */

const DELPHI_MUSEUM = 'Q9452001';
const TURIN_CATHEDRAL = 'Q9452002';
const CHAPEL = 'Q9452003';
const AQUA_CLAUDIA = 'Q9452004';
const FIXTURE_IDS = [DELPHI_MUSEUM, TURIN_CATHEDRAL, CHAPEL, AQUA_CLAUDIA];
const CHARIOTEER = { qid: 'Q1230882', label: 'Charioteer of Delphi' };

let archaeology = 0;
let worship = 0;
const logIds: number[] = [];

const params = (sourceId: number, externalId: string, name: string, lon: number, lat: number): ExperienceUpsertParams => ({
  sourceId,
  externalId,
  name,
  nameLocal: { en: name },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon,
  lat,
  imageUrl: null,
  metadata: { wikidataQid: externalId },
});

async function sourceId(name: string): Promise<number> {
  const result = await pool.query<{ id: number }>('SELECT id FROM experience_sources WHERE name = $1', [name]);
  expect(result.rowCount).toBe(1);
  return result.rows[0].id;
}

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($1::text[]))`,
    [FIXTURE_IDS],
  );
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logIds]);
  logIds.length = 0;
}

/** The membership `externalId` holds, with what its rule read beside it. */
async function membershipOf(externalId: string) {
  const result = await pool.query<{
    tier: string | null; admission: string; wikidata_classes: string[] | null; archaeology_nature: string | null;
    artwork_count: number | null; admitted_for_item: string | null; admitted_for_label: string | null;
  }>(
    `SELECT m.tier, m.admission, r.wikidata_classes, r.archaeology_nature, r.artwork_count,
            r.admitted_for_item, r.admitted_for_label
       FROM source_records m LEFT JOIN record_rule_reads r ON r.record_id = m.id
      WHERE m.external_id = $1 AND m.kind_id IS NOT NULL`,
    [externalId],
  );
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

beforeEach(async () => {
  await clear();
  archaeology = await sourceId('Archaeology');
  worship = await sourceId('Places of worship');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what admitted a membership', () => {
  it('keeps what the rule read and the item it admitted a museum for, and drops the row when the record reads nothing', async () => {
    await upsertExperienceRecord({
      ...params(archaeology, DELPHI_MUSEUM, 'Archaeological Museum of Delphi', 22.5011, 38.4802),
      tier: 'world',
      ruleReads: { wikidataClasses: ['Q3329412'], archaeologyNature: 'archaeological', artworkCount: 1, totalArtworkSitelinks: 61 },
      admittedFor: CHARIOTEER,
    });

    expect(await membershipOf(DELPHI_MUSEUM)).toEqual({
      tier: 'world', admission: 'admitted', wikidata_classes: ['Q3329412'], archaeology_nature: 'archaeological',
      artwork_count: 1, admitted_for_item: 'Q1230882', admitted_for_label: 'Charioteer of Delphi',
    });

    // A later run that read nothing of it and admitted it for nothing: the row goes whole.
    await upsertExperienceRecord({ ...params(archaeology, DELPHI_MUSEUM, 'Archaeological Museum of Delphi', 22.5011, 38.4802), tier: 'world' });
    expect(await membershipOf(DELPHI_MUSEUM)).toMatchObject({ wikidata_classes: null, admitted_for_item: null });
  });

  it('refuses a class that is no Wikidata item, and an item without its label', async () => {
    const turin = await upsertExperienceRecord({ ...params(worship, TURIN_CATHEDRAL, 'Turin Cathedral', 7.6857, 45.0734), tier: 'world' });
    const record = (await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = $2', [turin.experienceId, worship],
    )).rows[0].id;

    await expect(pool.query(`INSERT INTO record_rule_reads (record_id, wikidata_classes) VALUES ($1, '{cathedral}')`, [record]))
      .rejects.toThrow(/record_rule_reads_wikidata_classes_check/);
    await expect(pool.query(`INSERT INTO record_rule_reads (record_id, admitted_for_item) VALUES ($1, 'Q1230882')`, [record]))
      .rejects.toThrow(/record_rule_reads_admitted_for_pair/);
  });

  it('holds each membership in the tier that admitted it, and a world read never takes a surroundings row', async () => {
    await upsertExperienceRecord({
      ...params(worship, TURIN_CATHEDRAL, 'Turin Cathedral', 7.6857, 45.0734),
      tier: 'world', ruleReads: { wikidataClasses: ['Q2977'] },
    });
    await upsertExperienceRecord({
      ...params(worship, CHAPEL, 'A chapel among the famous churches of Turin', 7.69, 45.07),
      tier: 'surroundings', ruleReads: { wikidataClasses: ['Q108325'] },
    });

    expect((await membershipOf(TURIN_CATHEDRAL)).tier).toBe('world');
    expect((await membershipOf(CHAPEL)).tier).toBe('surroundings');
    const world = await admittedExternalIds(worship, undefined, 'world');
    expect(world.has(TURIN_CATHEDRAL)).toBe(true);
    expect(world.has(CHAPEL)).toBe(false);
    expect((await admittedExternalIds(worship, undefined, 'surroundings')).has(CHAPEL)).toBe(true);
    // A run that did not read the surroundings tier counts the world's alone.
    expect(await countAdmitted(worship, 'surroundings')).toBe(await countAdmitted(worship) - (await admittedExternalIds(worship, undefined, 'surroundings')).size);

    await expect(pool.query(`UPDATE source_records SET tier = 'regional' WHERE external_id = $1`, [CHAPEL]))
      .rejects.toThrow(/source_records_tier_check/);
  });

  it('keeps the tier and what the rule read on a membership the run refused', async () => {
    await upsertExperienceRecord({
      ...params(archaeology, AQUA_CLAUDIA, 'Aqua Claudia', 12.5581, 41.8536),
      tier: 'world', ruleReads: { wikidataClasses: ['Q474'] },
    });

    const refused = await markRefused(archaeology, [{ externalId: AQUA_CLAUDIA, why: why('below-world-bars', { editions: 24 }) }], false, null);

    expect(refused.map((row) => row.externalId)).toEqual([AQUA_CLAUDIA]);
    expect(await membershipOf(AQUA_CLAUDIA)).toMatchObject({ tier: 'world', admission: 'refused', wikidata_classes: ['Q474'] });
  });

  it('holds why as a code and its figures, the run\'s door kept when a refusal is given back and a refusal\'s code not (#2650)', async () => {
    const codeOf = async (externalId: string) => (await pool.query<{ admission: string; admission_code: string | null; admission_evidence: unknown }>(
      'SELECT admission, admission_code, admission_evidence FROM source_records WHERE external_id = $1', [externalId],
    )).rows[0];
    // The Archaeological Museum of Delphi, held for the Charioteer alone: the question a curator is asked.
    const door = why('held-work', { item: CHARIOTEER.qid, label: CHARIOTEER.label });
    const delphi = { ...params(archaeology, DELPHI_MUSEUM, 'Archaeological Museum of Delphi', 22.5011, 38.4802), tier: 'world' as const, admissionWhy: door };
    await upsertExperienceRecord(delphi);
    expect(await codeOf(DELPHI_MUSEUM)).toEqual({ admission: 'admitted', admission_code: 'held-work', admission_evidence: door.evidence });

    // Refused by one run and admitted by the next for the same door: the door is what stands.
    await markRefused(archaeology, [{ externalId: DELPHI_MUSEUM, why: why('below-line', { sitelinks: 9, line: 12 }) }], false, null);
    expect(await codeOf(DELPHI_MUSEUM)).toMatchObject({ admission: 'refused', admission_code: 'below-line' });
    await upsertExperienceRecord(delphi);
    // Aqua Claudia, refused below the bars and given back with no door of its own.
    await upsertExperienceRecord({ ...params(archaeology, AQUA_CLAUDIA, 'Aqua Claudia', 12.5581, 41.8536), tier: 'world' });
    await markRefused(archaeology, [{ externalId: AQUA_CLAUDIA, why: why('below-world-bars', { editions: 24 }) }], false, null);
    await restoreAdmission(archaeology, [DELPHI_MUSEUM, AQUA_CLAUDIA], false);

    expect(await codeOf(DELPHI_MUSEUM)).toEqual({ admission: 'admitted', admission_code: 'held-work', admission_evidence: door.evidence });
    expect(await codeOf(AQUA_CLAUDIA)).toEqual({ admission: 'admitted', admission_code: null, admission_evidence: null });
  });
});

describe("a run's mode and its bars", () => {
  it('reads the source\'s last run and the bars it holds by from the newest live run, never from a preview', async () => {
    const live = await createSyncLog(worship, null, false);
    const preview = await createSyncLog(worship, null, true);
    logIds.push(live, preview);
    const modes = await pool.query<{ id: number; mode: string }>(
      'SELECT id, mode FROM experience_sync_logs WHERE id = ANY($1::int[]) ORDER BY id', [[live, preview]],
    );
    expect(modes.rows).toEqual([{ id: live, mode: 'live' }, { id: preview, mode: 'preview' }]);

    // Places of worship's run 1054, as the keeper read it: 16 editions, 48,299 readers, 10,351 guided.
    await keepWorldBars(live, { editions: 16, readers: 48_299, guidedReaders: 10_351, pool: 56_990, year: '2025-11 to 2026-10' });
    await keepWorldBars(preview, { editions: 9, readers: 1_000, guidedReaders: 500, pool: 56_990, year: '2025-11 to 2026-10' });
    // The surroundings pool the run measured its surroundings tier in, kept beside the world's (#3095): three items here.
    const surroundingsPool = { rows: new Map([['Q1', {}], ['Q2', {}], ['Q3', {}]]), around: new Map(), seconds: 0, year: '2025-11 to 2026-10' };
    await keepSurroundingsPool(live, surroundingsPool as never);
    await keepSurroundingsPool(live, { ...surroundingsPool, rows: new Map([['Q1', {}], ['Q2', {}]]) } as never);
    const closed = { fetched: 0, created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0 };
    await updateSyncLog(live, 'success', closed as never);
    await updateSyncLog(preview, 'success', closed as never);

    const last = await pool.query<{ run_id: number | null }>(
      `SELECT last_run.run_id FROM experience_sources s
         LEFT JOIN LATERAL ${lastLiveRunSql('s')} AS last_run ON true
        WHERE s.id = $1`,
      [worship],
    );
    expect(last.rows[0].run_id).toBe(live);

    const memory = await readWorldMemory(worship);
    expect(memory.bars).toEqual({ readers: 48_299, guidedReaders: 10_351, year: '2025-11 to 2026-10', logId: live });
    const pools = await pool.query<{ tier: string; pool_size: number; readers_from: string; readers_until: string }>(
      `SELECT tier, pool_size, to_char(readers_from, 'YYYY-MM-DD') AS readers_from, to_char(readers_until, 'YYYY-MM-DD') AS readers_until
         FROM experience_sync_pools WHERE sync_log_id = $1 ORDER BY tier`,
      [live],
    );
    // One row a tier: a second keep of the surroundings pool replaces the first, and no bar goes with it.
    expect(pools.rows).toEqual([
      { tier: 'surroundings', pool_size: 2, readers_from: '2025-11-01', readers_until: '2026-10-01' },
      { tier: 'world', pool_size: 56_990, readers_from: '2025-11-01', readers_until: '2026-10-01' },
    ]);
    const bars = await pool.query('SELECT 1 FROM experience_sync_bars WHERE sync_log_id = $1 AND tier = $2', [live, 'surroundings']);
    expect(bars.rowCount).toBe(0);

    await expect(pool.query(`UPDATE experience_sync_logs SET mode = 'dry' WHERE id = $1`, [live]))
      .rejects.toThrow(/experience_sync_logs_mode_check/);
  });
});
