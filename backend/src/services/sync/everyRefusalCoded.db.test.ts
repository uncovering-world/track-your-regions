import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { markNotAdmitted, markRefused, unnamedRows } from './admission.js';
import { recordFilteredEntities, withStandingRefusals } from './itemOutcome.js';
import { recordSyncChanges, type ChangeRecord } from './changeRecorder.js';
import { createSyncLog } from './syncUtils.js';
import { readWorldMemory } from './places/worldMemory.js';
import { belowWorldBars, worldStanding, type WorldBars, type WorldRead } from './places/worldBars.js';
import type { FilteredEntity } from './syncContract.js';
import type { SyncProgress } from './types.js';

/**
 * Every refused membership a run holds in a kind carries this run's code
 * (#2650), executed against PostgreSQL in one transaction that is rolled back:
 * the statements are the run's own, and `inTransaction`'s are savepoints in it.
 *
 * A source of the spec's own, filled as Places of worship is, holds
 *
 * - a chapel the surroundings cut refused and a wayside shrine the world bars
 *   refused, both with no code, as migration 276 left the refusals it could
 *   not read: the run names them again, with their figures, as refusals that
 *   stand;
 * - a hermitage refused with no code that the run no longer reads at all, and
 *   a parish church it admitted and now selects nothing of: the sweep says why
 *   of both, and only the church is a change;
 * - a cathedral the run admits, and a monastery a curator kept out, which no
 *   run writes.
 *
 * The external ids are the fixture's own, never a real item's.
 */

const CHAPEL = 'Q9870111';
const SHRINE = 'Q9870112';
const HERMITAGE = 'Q9870113';
const PARISH_CHURCH = 'Q9870114';
const CATHEDRAL = 'Q9870115';
const MONASTERY = 'Q9870116';
const ABBEY = 'Q9870117';
const FIXTURE_IDS = [CHAPEL, SHRINE, HERMITAGE, PARISH_CHURCH, CATHEDRAL, MONASTERY, ABBEY];

// Places of worship's bars as the review read them on 2026-11-02.
const BARS: WorldBars = { editions: 16, readers: 49_634, guidedReaders: 10_577, pool: 56_962 };

let client: PoolClient;
let sourceId = 0;

/** `inTransaction`'s client: its transaction is a savepoint of the spec's. */
const savepointed = () => ({
  query: (text: string, params?: unknown[]) => {
    const verb = typeof text === 'string' ? text.trim().toUpperCase() : '';
    if (verb === 'BEGIN') return client.query('SAVEPOINT run_step');
    if (verb === 'COMMIT') return client.query('RELEASE SAVEPOINT run_step');
    if (verb === 'ROLLBACK') return client.query('ROLLBACK TO SAVEPOINT run_step');
    return client.query(text, params);
  },
  release: () => undefined,
});

const params = (externalId: string, name: string): ExperienceUpsertParams => ({
  sourceId,
  externalId,
  name,
  nameLocal: { en: name },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: 7.6857,
  lat: 45.0734,
  imageUrl: null,
  metadata: { wikidataQid: externalId },
});

/** A membership as a run before the reasons were codes left it: refused, of `tier`, with no code. */
async function refusedWithNoCode(externalId: string, name: string, tier: 'world' | 'surroundings', pinned = false): Promise<void> {
  await upsertExperienceRecord({ ...params(externalId, name), tier });
  await client.query(
    `UPDATE source_records
        SET admission = 'refused', admission_code = NULL, admission_evidence = NULL,
            curated_fields = CASE WHEN $3 THEN ARRAY['admission']::varchar(40)[] ELSE curated_fields END
      WHERE source_id = $1 AND external_id = $2`,
    [sourceId, externalId, pinned],
  );
}

async function codes(): Promise<Map<string, { admission: string; code: string | null; evidence: Record<string, unknown> | null }>> {
  const result = await client.query<{ external_id: string; admission: string; admission_code: string | null; admission_evidence: Record<string, unknown> | null }>(
    `SELECT external_id, admission, admission_code, admission_evidence FROM source_records
      WHERE source_id = $1 AND kind_id IS NOT NULL AND external_id = ANY($2::text[])`,
    [sourceId, FIXTURE_IDS],
  );
  return new Map(result.rows.map((row) => [row.external_id, { admission: row.admission, code: row.admission_code, evidence: row.admission_evidence }]));
}

beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
  vi.spyOn(pool, 'query').mockImplementation(((text: string, values?: unknown[]) => client.query(text, values)) as never);
  vi.spyOn(pool, 'connect').mockImplementation((async () => savepointed()) as never);
  const source = await client.query<{ id: number }>(
    `INSERT INTO experience_sources (name, description, display_priority, kind_id, id_scheme)
     SELECT 'Every refusal coded (spec)', 'A source for this spec', 99, kind_id, id_scheme FROM experience_sources
      WHERE name = 'Places of worship' RETURNING id`,
  );
  sourceId = source.rows[0].id;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await client.query('ROLLBACK');
  client.release();
});

afterAll(async () => {
  await pool.end();
});

describe('a run of a kind that recomputes its membership', () => {
  it('leaves no refused membership without a code, each with its rule\'s figures where a tier read it (#2650)', async () => {
    await refusedWithNoCode(CHAPEL, 'A chapel among the famous churches of Turin', 'surroundings');
    await refusedWithNoCode(SHRINE, 'A wayside shrine', 'world');
    await refusedWithNoCode(HERMITAGE, 'A hermitage no class names any more', 'world');
    await refusedWithNoCode(MONASTERY, 'A monastery a curator kept out', 'world', true);
    await upsertExperienceRecord({ ...params(PARISH_CHURCH, 'A parish church'), tier: 'world' });
    await upsertExperienceRecord({ ...params(CATHEDRAL, 'Turin Cathedral'), tier: 'world' });
    const logId = await createSyncLog(sourceId, null, false);

    // What the source holds refused is read by the tier that last admitted it.
    const memory = await readWorldMemory(sourceId);
    expect(memory.refused?.surroundings.has(CHAPEL)).toBe(true);
    expect([SHRINE, HERMITAGE, MONASTERY].every((qid) => memory.refused?.world.has(qid))).toBe(true);
    // The world tier reads the shrine under the bars to enter, and names it as a refusal that stands.
    const read: WorldRead = { readers: new Map([[SHRINE, 900]]), guided: new Set(), atlas: new Set(), memory };
    const shrine = { qid: SHRINE, editions: 3 };
    const fell = worldStanding(shrine, read, BARS, false);
    expect(fell).toEqual({ fell: belowWorldBars(shrine, read), standing: true });
    const filtered: FilteredEntity[] = [
      { externalId: SHRINE, name: 'A wayside shrine', why: belowWorldBars(shrine, read), standing: true },
      // The surroundings cut's reason for the chapel, as `surroundingsArrivals` names it.
      { externalId: CHAPEL, name: 'A chapel among the famous churches of Turin', why: why('below-surroundings-cut', { radius: 150, groupSize: 0 }), standing: true },
    ];

    // The run's admission, in its order: the named refusals, then the sweep of the rest.
    const refusedRows = await markRefused(sourceId, filtered, false, logId);
    const swept = await markNotAdmitted(sourceId, [CATHEDRAL], why('not-in-run'), false, logId, undefined, filtered.map((f) => f.externalId));

    const after = await codes();
    // No refused membership of the kind is left without a code but the curator's, which no run writes.
    expect([...after].filter(([, row]) => row.admission === 'refused' && row.code === null).map(([qid]) => qid)).toEqual([MONASTERY]);
    expect(after.get(SHRINE)).toEqual({
      admission: 'refused', code: 'below-world-bars',
      evidence: { editions: 3, readers: 900, readersAsLastRead: false, guide: false, atlas: false, heritage: false, guidesAsLastRead: false },
    });
    expect(after.get(CHAPEL)).toEqual({ admission: 'refused', code: 'below-surroundings-cut', evidence: { radius: 150, groupSize: 0 } });
    expect(after.get(HERMITAGE)).toEqual({ admission: 'refused', code: 'not-in-run', evidence: {} });
    expect(after.get(PARISH_CHURCH)).toEqual({ admission: 'refused', code: 'not-in-run', evidence: {} });
    expect(after.get(CATHEDRAL)?.admission).toBe('admitted');

    // Only the parish church changed: it alone is answered by the sweep, and the act logged is its own.
    expect(swept.map((row) => row.externalId)).toEqual([PARISH_CHURCH]);
    const acts = await client.query<{ external_id: string }>(
      `SELECT m.external_id FROM experience_curation_log l
         JOIN source_records m ON m.experience_id = l.experience_id AND m.source_id = $1
        WHERE l.action = 'admission_changed' AND m.external_id = ANY($2::text[])`,
      [sourceId, FIXTURE_IDS],
    );
    expect(acts.rows.map((row) => row.external_id)).toEqual([PARISH_CHURCH]);

    // The changeset keeps no row for a refusal that stands.
    const progress = { logId, filtered: 0 } as SyncProgress;
    const changes: ChangeRecord[] = [];
    recordFilteredEntities(filtered, progress, changes, refusedRows);
    await recordSyncChanges(changes);
    const rows = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM experience_sync_changes WHERE sync_log_id = $1 AND external_id = ANY($2::text[])`,
      [logId, [SHRINE, CHAPEL]],
    );
    expect(rows.rows[0].count).toBe(0);
    expect(progress.filtered).toBe(0);

    // A second run that says the same writes nothing again: an update would leave a new row version.
    const version = async () => (await client.query<{ ctid: string }>(
      'SELECT ctid::text FROM source_records WHERE source_id = $1 AND external_id = $2', [sourceId, HERMITAGE],
    )).rows[0].ctid;
    const before = await version();
    await markNotAdmitted(sourceId, [CATHEDRAL], why('not-in-run'), false, logId, undefined, filtered.map((f) => f.externalId));
    expect(await version()).toBe(before);
  });
});

describe('why a row the run did not name is out (#3887)', () => {
  it('is what the run says of it, kept over two passes while it holds, and corrected once it does not', async () => {
    await refusedWithNoCode(HERMITAGE, 'A hermitage', 'world');
    await upsertExperienceRecord({ ...params(PARISH_CHURCH, 'A parish church'), tier: 'world' });
    await upsertExperienceRecord({ ...params(CATHEDRAL, 'Turin Cathedral'), tier: 'world' });
    const pass = async (reasons: Map<string, AdmissionWhy>) => {
      const asked = await unnamedRows(sourceId, [CATHEDRAL]);
      const swept = await markNotAdmitted(sourceId, [CATHEDRAL], why('not-in-run'), false, null, undefined, [], reasons);
      return { asked, swept: swept.map((row) => row.externalId), after: await codes() };
    };

    const classGone = why('gone-from-source', { source: 'wikidata', what: 'class' });
    const first = await pass(new Map([[HERMITAGE, why('below-line', { sitelinks: 4 })], [PARISH_CHURCH, classGone]]));
    expect(first.asked).toEqual([
      { externalId: HERMITAGE, type: null, refusedFor: null }, { externalId: PARISH_CHURCH, type: null, refusedFor: null },
    ]);
    expect(first.swept).toEqual([PARISH_CHURCH]);
    expect(first.after.get(HERMITAGE)).toEqual({ admission: 'refused', code: 'below-line', evidence: { sitelinks: 4 } });
    expect(first.after.get(PARISH_CHURCH)).toEqual({ admission: 'refused', code: 'gone-from-source', evidence: { source: 'wikidata', what: 'class' } });

    // The next pass is handed what each was refused for: one still holds, of the other nothing is known.
    const second = await pass(new Map([[PARISH_CHURCH, classGone]]));
    expect(second.asked.map((row) => row.refusedFor)).toEqual([why('below-line', { sitelinks: 4 }), classGone]);
    expect(second.swept).toEqual([]);
    expect(second.after.get(PARISH_CHURCH)?.code).toBe('gone-from-source');
    expect(second.after.get(HERMITAGE)).toEqual({ admission: 'refused', code: 'not-in-run', evidence: {} });
  });
});

describe('a rule refusal on the next pass (#2688)', () => {
  /** One pass of the run's refusal step, as `syncOrchestrator` takes it: the rows' rows in the changeset. */
  async function pass(filtered: FilteredEntity[]): Promise<number> {
    const logId = await createSyncLog(sourceId, null, false);
    const rows = await markRefused(sourceId, filtered, false, logId);
    const progress = { logId, filtered: 0 } as SyncProgress;
    const changes: ChangeRecord[] = [];
    recordFilteredEntities(withStandingRefusals(filtered, rows), progress, changes, rows);
    await recordSyncChanges(changes);
    const written = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM experience_sync_changes
        WHERE sync_log_id = $1 AND external_id = $2 AND change_type = 'filtered'`,
      [logId, ABBEY],
    );
    return written.rows[0].count;
  }
  const refusal = (groupSize: number): FilteredEntity => ({
    externalId: ABBEY, name: 'An abbey outside the town', why: why('below-surroundings-cut', { radius: 150, groupSize }),
  });

  it('writes a refusal once, and again only when its reason changes', async () => {
    await upsertExperienceRecord({ ...params(ABBEY, 'An abbey outside the town'), tier: 'surroundings' });

    // The first refusal of an admitted membership is a change.
    expect(await pass([refusal(0)])).toBe(1);
    // The same code and figures on the next pass stand: the membership is rewritten, and nothing is logged.
    expect(await pass([refusal(0)])).toBe(0);
    expect((await codes()).get(ABBEY)).toEqual({ admission: 'refused', code: 'below-surroundings-cut', evidence: { radius: 150, groupSize: 0 } });
    // New figures are a new reason, and are written.
    expect(await pass([refusal(1)])).toBe(1);
    expect((await codes()).get(ABBEY)?.evidence).toEqual({ radius: 150, groupSize: 1 });
  });

  it('keeps writing the refusal of a membership a curator pinned, which the run does not rewrite', async () => {
    await refusedWithNoCode(ABBEY, 'An abbey outside the town', 'surroundings', true);
    expect(await pass([refusal(0)])).toBe(1);
    expect(await pass([refusal(0)])).toBe(1);
  });
});

