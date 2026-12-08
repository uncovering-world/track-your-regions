import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { RecordPeriods, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from '../../services/sync/experienceUpsert.js';
import { recordItemOutcome } from '../../services/sync/itemOutcome.js';
import type { ChangeRecord } from '../../services/sync/changeRecorder.js';
import { makeConfig, makeProgress } from '../../services/sync/syncOrchestrator.fixtures.js';
import { answerHeldPeriodUnderLock, queryHeldPeriods } from './heldPeriods.js';

/**
 * A view emptied of a list is asked like any other held list (#2865,
 * ADR-0217 decision 3), executed against PostgreSQL.
 *
 * The case is the Historic Sanctuary of Machu Picchu (item Q3331815): its
 * source once read a designation's year, 1981, as when its ground began to
 * stand, and now reports no period at all. On a place readers see under a
 * gated source the run must not take the date off silently, and must not
 * lose the question either: the held-period card asks the place's list
 * against no date, and the run counts the place as held. Archaeology is the
 * gated source here; ids are the fixture's own, deleted before and after.
 */

const QID = 'Q3331815';
const CURATOR_UUID = '2865a1b2-0000-4000-8000-000000002865';

let archaeology = 0;
let logId = 0;
let curator = 0;
let wasGated: boolean | null = null;

const SINCE_1981: SourcedPeriod = {
  from: { year: 1981, month: null, day: null, span: null, circa: false, property: 'P571', statement: null },
  ended: false, until: null, ending: null, what: null,
};

const record = (): ExperienceUpsertParams => ({
  sourceId: archaeology,
  externalId: QID,
  name: 'Historic Sanctuary of Machu Picchu',
  nameLocal: { en: 'Historic Sanctuary of Machu Picchu' },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: -72.545,
  lat: -13.163,
  imageUrl: null,
  metadata: { wikidataQid: QID },
});

const write = (lifetime: RecordPeriods) =>
  upsertExperienceRecord(record(), { syncLogId: logId, lifetimes: new Map([[QID, { place: lifetime }]]) });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = $1)', [QID]);
  if (logId) {
    await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [logId]);
    await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
  }
}

/** The place's standing as the place holds it: each period's start, and whose list it is. */
const placeStood = async () => (await pool.query<{ from_year: number | null; own: boolean }>(
  `SELECT p.from_year, p.source_id = $2 AS own
     FROM place_periods p JOIN source_records m ON m.experience_id = p.experience_id
    WHERE m.source_id = $2 AND m.external_id = $1 AND p.says = 'stood' ORDER BY p.ordinal`,
  [QID, archaeology],
)).rows;

/** The run's record of the place. */
const recordId = async () => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE source_id = $1 AND external_id = $2', [archaeology, QID],
)).rows[0].id;

/** The held-period cards of the place, as the review queue hydrates them. */
const cards = async (placeId: number) => (await queryHeldPeriods([placeId], {
  params: [curator], membershipSourceFilter: '', membershipScopeFilter: 'TRUE',
})).rows.map((row) => row.held_period as { says: string; askedAt: string; proposed: unknown[]; current: Array<{ from: { year: number } | null }> });

/** A place the run created with its 1981 list and a curator published: readers see it. */
async function published(): Promise<number> {
  const created = await write({ stood: [SINCE_1981] });
  await pool.query(
    `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
      WHERE experience_id = $1 AND source_id = $2`,
    [created.experienceId, archaeology],
  );
  return created.experienceId;
}

const answer = async (placeId: number, said: 'yes' | 'no', askedAt: string) => answerHeldPeriodUnderLock(placeId, curator, null, {
  recordId: await recordId(), ofMembership: false, says: 'stood', answer: said,
  reasonCode: said === 'yes' ? 'place-history' : 'source-page', expected: { askedAt },
});

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; requires_curation: boolean }>(
    "SELECT id, requires_curation FROM experience_sources WHERE name = 'Archaeology'",
  )).rows[0];
  archaeology = source.id;
  wasGated ??= source.requires_curation;
  await pool.query('UPDATE experience_sources SET requires_curation = TRUE WHERE id = $1', [archaeology]);
  logId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
     VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
  )).rows[0].id;
  curator ||= (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator')
     ON CONFLICT (uuid) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`, [CURATOR_UUID],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.query('DELETE FROM experience_curation_log WHERE curator_id = $1', [curator]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR_UUID]);
  if (wasGated !== null) await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [archaeology, wasGated]);
  await pool.end();
});

describe('a view emptied of a list is asked (#2865)', () => {
  it('asks the place\'s list against no date on the held-period card, keeps the date, and counts the place as held', async () => {
    const placeId = await published();
    const emptied = await write({});

    expect(await placeStood()).toEqual([{ from_year: 1981, own: true }]);
    expect(emptied.changeSet.changedFields.filter((f) => f.field === 'stood')).toEqual([]);
    expect(emptied.changeSet.periodsAsked).toBe(1);
    const [card, ...more] = await cards(placeId);
    expect(more).toEqual([]);
    expect(card).toMatchObject({ says: 'stood', proposed: [], current: [{ from: { year: 1981 } }] });

    // The run counts it as held, and records the row that says so.
    const progress = makeProgress({ logId });
    const changes: ChangeRecord[] = [];
    recordItemOutcome(makeConfig(), { id: QID, name: 'Historic Sanctuary of Machu Picchu' }, {
      outcome: emptied.changeSet.changeType,
      experienceId: placeId, nameSnapshot: emptied.nameSnapshot, changeSet: emptied.changeSet, returnedFromMissing: false,
    }, progress, changes);
    expect(progress).toMatchObject({ held: 1, unchanged: 1, updated: 0 });
    expect(changes.map((change) => change.changeType)).toEqual(['held']);

    // The next run reads the same nothing: the same question, asked since the same moment.
    await write({});
    const [again] = await cards(placeId);
    expect(again.askedAt).toBe(card.askedAt);
  });

  it('takes the date off on a curator\'s yes, and the next run asks nothing', async () => {
    const placeId = await published();
    await write({});
    const [card] = await cards(placeId);

    const outcome = await answer(placeId, 'yes', card.askedAt);
    expect(outcome.refusal).toBeUndefined();
    expect(await placeStood()).toEqual([]);
    expect(await cards(placeId)).toEqual([]);

    const next = await write({});
    expect(next.changeSet.periodsAsked).toBeUndefined();
    expect(await cards(placeId)).toEqual([]);
  });

  it('keeps the date on a curator\'s no, which the next run does not ask again until the source reads another view', async () => {
    const placeId = await published();
    await write({});
    const [card] = await cards(placeId);

    expect((await answer(placeId, 'no', card.askedAt)).refusal).toBeUndefined();
    await write({});
    expect(await placeStood()).toEqual([{ from_year: 1981, own: true }]);
    expect(await cards(placeId)).toEqual([]);

    // The source reads 1450 instead: a new view, asked again.
    const moved = { ...SINCE_1981, from: { ...SINCE_1981.from!, year: 1450 } };
    await write({ stood: [moved] });
    expect((await cards(placeId)).map((one) => one.proposed)).toEqual([[expect.objectContaining({ from: expect.objectContaining({ year: 1450 }) })]]);
  });

  it('writes nothing and asks nothing of a place the run creates with no period', async () => {
    const created = await write({});
    expect(created.changeSet.periodsAsked).toBeUndefined();
    expect(await placeStood()).toEqual([]);
    expect(await cards(created.experienceId)).toEqual([]);
  });
});
