import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Maker } from '@tyr/shared/makers';
import { pool } from '../../db/index.js';
import { placeMakers } from '../../db/makerWriter.js';
import { shownIfAccepted } from '../../db/shownReading.js';
import { upsertExperienceRecord } from '../../services/sync/experienceUpsert.js';
import { insertChange } from '../../testSupport/changes.js';
import { repoFile } from '../../testSupport/repoFile.js';
import { publishUnderLock } from './publishController.js';

/**
 * What a curator's publication makes of the makers and the website a run read
 * (#3549), executed against PostgreSQL: the list a source gives is shown once
 * its record accepts it, with the marks it came with (ADR-0320), and a website
 * held before the records kept one is shown once published. The fixture is a place
 * two gated sources read by one item, Art Museums reading no makers.
 */

const PLACE = 93490;
const ITEM = 'Q93490001';
const CURATOR = '00000000-0000-4000-8000-000000093490';
const BUILDER: Maker = { item: 'Q93490101', label: 'Fixture Builder', role: 'architect' };
const DOUBTED: Maker = { item: 'Q93490102', label: 'Fixture Sculptor', role: 'creator', attributed: true };

let curatorId = 0;
let sources: Record<string, number> = {};
const logs: number[] = [];

const run = (source: string, makers: Maker[] | undefined, syncLogId: number | null = null) => upsertExperienceRecord({
  sourceId: sources[source], externalId: ITEM, name: 'Fixture Memorial', nameLocal: {}, subtitle: null, description: null, type: null, tags: [],
  lon: 2.3376, lat: 48.8606, imageUrl: null, metadata: { wikidataQid: ITEM }, ...(makers ? { makers } : {}),
}, { syncLogId });

const recordOf = async (source: string) => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = $2', [PLACE, sources[source]],
)).rows[0].id;

/** What of its makers Archaeology's record holds as accepted. */
const accepted = async () => (await pool.query<{ makers: Maker[] | null }>(
  'SELECT accepted_makers AS makers FROM source_records WHERE id = $1', [await recordOf('Archaeology')],
)).rows[0].makers;

async function publish(source: string, expectedSyncLogId?: number): Promise<void> {
  const { refusal } = await publishUnderLock(PLACE, curatorId, null, { membershipId: await recordOf(source), expectedSyncLogId });
  expect(refusal).toBeUndefined();
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [PLACE]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query("DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])", [logs.splice(0)]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

beforeEach(async () => {
  await clear();
  sources = Object.fromEntries((await pool.query<{ id: number; name: string }>('SELECT id, name FROM experience_sources')).rows
    .map(row => [row.name, row.id]));
  curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
  await pool.query(
    "INSERT INTO experiences (id, name, location) VALUES ($1, 'Fixture Memorial', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326))", [PLACE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
     SELECT $1, s.kind_id, s.id, $2, 'pending' FROM experience_sources s WHERE s.name = 'Archaeology'`, [PLACE, ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('publishing what a run read of the makers (#3549)', () => {
  it('shows a held list with its marks once a curator takes it, and asks nothing at the next run', async () => {
    await run('Archaeology', [BUILDER]);
    await publish('Archaeology');
    const log = (await pool.query<{ id: number }>(
      "INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id", [sources.Archaeology],
    )).rows[0].id;
    logs.push(log);
    const { changeSet } = await run('Archaeology', [DOUBTED, BUILDER], log);
    expect(changeSet.heldFields).toEqual([expect.objectContaining({ field: 'makers', new: [DOUBTED, BUILDER] })]);
    expect(await placeMakers(pool, PLACE)).toEqual([BUILDER]);

    await insertChange(pool, { syncLogId: log, experienceId: PLACE, externalId: ITEM, changeType: 'updated', fields: changeSet.heldFields });
    await publish('Archaeology', log);
    expect(await placeMakers(pool, PLACE)).toEqual([DOUBTED, BUILDER]);
    expect((await run('Archaeology', [BUILDER, DOUBTED])).changeSet).toMatchObject({ heldFields: [], changedFields: [] });
    expect(await placeMakers(pool, PLACE)).toEqual([DOUBTED, BUILDER]);
  });

  it('keeps the makers one item gave whatever its source that reads none does, whichever is published first (ADR-0085)', async () => {
    await run('Archaeology', [BUILDER]);
    await run('Art Museums', undefined);
    await publish('Art Museums');
    expect(await placeMakers(pool, PLACE)).toEqual([]);
    await publish('Archaeology');
    expect(await placeMakers(pool, PLACE)).toEqual([BUILDER]);
    expect(await accepted()).toEqual([BUILDER]);
    // The museum brought again would show them still, whatever its own record holds.
    await pool.query('UPDATE source_records SET accepted_makers = NULL WHERE id = $1', [await recordOf('Art Museums')]);
    const reading = { name: 'Fixture Memorial', subtitle: null, imageUrl: null, imageCredit: null, wikipediaUrl: null, website: null, makers: null, lon: 2.3376, lat: 48.8606 };
    const would = await shownIfAccepted(pool, PLACE, { sourceId: sources['Art Museums'], externalId: ITEM, reading, arrivesPending: false });
    expect(would?.makers).toEqual([BUILDER]);
  });

  it('keeps the makers accepted before a pass that could not read the item\'s', async () => {
    await run('Archaeology', [BUILDER]);
    await run('Archaeology', undefined);
    await run('Art Museums', undefined);
    await publish('Art Museums');
    expect(await accepted()).toEqual([BUILDER]);
    await publish('Archaeology');
    expect(await accepted()).toEqual([BUILDER]);
    expect(await placeMakers(pool, PLACE)).toEqual([BUILDER]);
  });
});

describe('publishing a website held before the records kept one (migration 368)', () => {
  const FILL = readFileSync(repoFile('db', 'migrations', '368-each-record-keeps-its-website-and-makers.sql'), 'utf8');
  const [OLD, NEW] = ['http://old.example/', 'https://new.example/'];
  const website = async () => (await pool.query<{ website: string | null }>(
    "SELECT metadata ->> 'website' AS website FROM experiences WHERE id = $1", [PLACE],
  )).rows[0].website;

  it.each([['another address', OLD, NEW], ['a first address', null, NEW], ['a removal', OLD, null]])('shows %s, and still does once the place is settled again', async (_what, old, proposed) => {
    await run('Archaeology', undefined);
    await publish('Archaeology');
    const record = await recordOf('Archaeology');
    await pool.query('UPDATE source_records SET reported_website = NULL, accepted_website = NULL WHERE id = $1', [record]);
    const log = (await pool.query<{ id: number }>(
      "INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id", [sources.Archaeology],
    )).rows[0].id;
    logs.push(log);
    await insertChange(pool, { syncLogId: log, experienceId: PLACE, externalId: ITEM, fields: [{ field: 'metadata.website', old, new: proposed ?? undefined, held: true }] });
    await pool.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE id = $1', [record, log]);
    // The place as an older run left it, before the fill.
    await pool.query("UPDATE experiences SET metadata = metadata || jsonb_build_object('website', $2::text) WHERE id = $1", [PLACE, old]);
    await pool.query(FILL);
    expect(await website()).toBe(old);

    await publish('Archaeology', log);
    expect(await website()).toBe(proposed);
    await pool.query('SELECT settle_shown_values(ARRAY[$1::int])', [PLACE]);
    expect(await website()).toBe(proposed);
  });
});
