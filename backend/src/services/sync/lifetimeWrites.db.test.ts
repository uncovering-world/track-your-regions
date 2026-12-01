import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { RecordPeriods, SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { upsertSingleLocation } from './syncUtils.js';

/**
 * A run writes a place's periods through the gate (#2578, ADR-0217
 * decision 3), executed against PostgreSQL: the upsert writes its source's
 * view on its own record and the place's periods the gate lets through, under
 * the place's lock.
 *
 * The fixture is Göbekli Tepe as Archaeology, a gated source, brings it:
 * standing from about the 10th millennium BC, in use until about the 7th. Ids
 * are the fixture's own, deleted before and after.
 */

const QID = 'Q9719101';

let archaeology = 0;
let logId = 0;
let wasGated: boolean | null = null;

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest,
});
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: SourcedDate | null, end: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: true, until: end, ending, what: null });

const BEGAN = on(-9999, { span: 'millennium', circa: true, statement: 'Q9719101$aa01' });
const GOBEKLI: RecordPeriods = {
  stood: [open(BEGAN)],
  used: [until(null, on(-7000, { span: 'millennium', property: 'P576' }))],
};

const record = (): ExperienceUpsertParams => ({
  sourceId: archaeology,
  externalId: QID,
  name: 'Göbekli Tepe',
  nameLocal: { en: 'Göbekli Tepe' },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: 38.9224,
  lat: 37.2233,
  countryCodes: ['TR'],
  countryNames: ['Turkey'],
  imageUrl: null,
  metadata: { wikidataQid: QID },
});

const write = (lifetime: RecordPeriods, dryRun = false) =>
  upsertExperienceRecord(record(), { syncLogId: logId, dryRun, lifetimes: new Map([[QID, { place: lifetime }]]) });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE external_id = $1', [QID]);
  if (logId) {
    await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [logId]);
    await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
  }
}

const placePeriods = async () => (await pool.query(
  `SELECT p.says, p.ordinal, p.from_year, p.from_statement, p.ended, p.until_year, p.source_id = $2 AS own
     FROM place_periods p JOIN experiences e ON e.id = p.experience_id
    WHERE e.external_id = $1 ORDER BY p.says, p.ordinal`,
  [QID, archaeology],
)).rows;
const recordPeriods = async () => (await pool.query(
  `SELECT rp.says, rp.from_year, rp.ended, rp.until_year FROM record_periods rp JOIN source_records m ON m.id = rp.record_id
    WHERE m.source_id = $1 AND m.external_id = $2 ORDER BY rp.says, rp.ordinal`,
  [archaeology, QID],
)).rows;
/** The lists of the record's view its run held for a curator. */
const askedLists = async () => (await pool.query<{ says: string }>(
  `SELECT DISTINCT rp.says FROM record_periods rp JOIN source_records m ON m.id = rp.record_id
    WHERE m.source_id = $1 AND m.external_id = $2 AND rp.asked_at IS NOT NULL ORDER BY rp.says`,
  [archaeology, QID],
)).rows.map((row) => row.says);
const standsToday = async () => (await pool.query<{ stands_today: boolean }>(
  'SELECT stands_today FROM experiences WHERE external_id = $1', [QID],
)).rows[0].stands_today;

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
});

afterAll(async () => {
  await clear();
  if (wasGated !== null) await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [archaeology, wasGated]);
  await pool.end();
});

describe('a run writes a place\'s periods through the gate (#2578)', () => {
  it('fills the periods of a place it creates, and files them as passed', async () => {
    const created = await write(GOBEKLI);
    expect(created.changeSet.changedFields.map((f) => [f.field, f.passedTheGate])).toEqual([
      ['stood', 'first-date'], ['used', 'first-date'],
    ]);
    expect(await placePeriods()).toEqual([
      { says: 'stood', ordinal: 1, from_year: -9999, from_statement: 'Q9719101$aa01', ended: false, until_year: null, own: true },
      { says: 'used', ordinal: 1, from_year: null, from_statement: null, ended: true, until_year: -7000, own: true },
    ]);
    expect(await recordPeriods()).toEqual([
      { says: 'stood', from_year: -9999, ended: false, until_year: null },
      { says: 'used', from_year: null, ended: true, until_year: -7000 },
    ]);
    expect(await standsToday()).toBe(true);
  });

  it('writes the end of a place that arrives already gone, with the arrival', async () => {
    const created = await write({ stood: [until(BEGAN, on(-7000, { span: 'millennium', property: 'P576' }), 'destroyed')] });
    expect(created.changeSet.changedFields.map((f) => [f.field, f.passedTheGate])).toEqual([['stood', undefined]]);
    expect(await placePeriods()).toMatchObject([{ says: 'stood', from_year: -9999, ended: true, until_year: -7000 }]);
    expect(await standsToday()).toBe(false);
  });

  it('holds a moved date and the end of a place a reader sees, for a curator, while its record reports them', async () => {
    const created = await write(GOBEKLI);
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    // The start moved to the 96th century BC, and the place said to be gone since the 7th millennium.
    const changed = await write({
      stood: [until(on(-9600, { span: 'century' }), on(-7000, { span: 'millennium', property: 'P576' }), 'destroyed')],
      used: GOBEKLI.used,
    });
    expect(changed.changeSet.changedFields.filter((f) => ['stood', 'used'].includes(f.field))).toEqual([]);
    expect(changed.changeSet.heldFields).toEqual([]);
    expect((await placePeriods()).map((p) => [p.says, p.from_year, p.ended])).toEqual([['stood', -9999, false], ['used', null, true]]);
    expect(await standsToday()).toBe(true);
    expect(await recordPeriods()).toEqual([
      { says: 'stood', from_year: -9600, ended: true, until_year: -7000 },
      { says: 'used', from_year: null, ended: true, until_year: -7000 },
    ]);
    const membership = (await pool.query<{ state: string; pointer: number | null }>(
      `SELECT curation_state AS state, pending_change_sync_log_id AS pointer FROM source_records
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    )).rows[0];
    expect(membership).toEqual({ state: 'verified', pointer: null });
    // The start moved and the end are one list, asked once.
    expect(await askedLists()).toEqual(['stood']);
  });

  it('fills a gap into the period a seen place holds, and another in front of it, which move no date of it and leave it standing', async () => {
    const created = await write({ stood: [open(on(1883))] });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const filled = await write({ stood: [until(on(1883), on(1931, { month: 12, day: 5, property: 'P576' })), open(on(2000))] });
    expect(filled.changeSet.changedFields.map((f) => [f.field, f.passedTheGate])).toEqual([['stood', 'first-date']]);
    expect((await placePeriods()).map((p) => [p.ordinal, p.from_year, p.until_year])).toEqual([[1, 1883, 1931], [2, 2000, null]]);
    expect(await standsToday()).toBe(true);

    // A gap more, in front of the one the place holds and told by an event: the list is renumbered.
    const earlier = [
      until(on(1812), on(1837, { property: 'P793', statement: 'Q9719101$aa03' }), 'destroyed'),
      until(on(1883), on(1931, { month: 12, day: 5, property: 'P576' })),
      open(on(2000)),
    ];
    const more = await write({ stood: earlier });
    expect(more.changeSet.changedFields.map((f) => [f.field, f.passedTheGate])).toEqual([['stood', 'first-date']]);
    expect((await placePeriods()).map((p) => [p.ordinal, p.from_year, p.until_year])).toEqual([[1, 1812, 1837], [2, 1883, 1931], [3, 2000, null]]);
    // The same list with its last period closed would take the place off today's lists: asked, not written.
    const closed = await write({ stood: [earlier[0], earlier[1], until(on(2000), on(2024, { property: 'P793', statement: 'Q9719101$aa04' }), 'destroyed')] });
    expect(closed.changeSet.changedFields).toEqual([]);
    expect((await placePeriods()).map((p) => [p.ordinal, p.ended])).toEqual([[1, true], [2, true], [3, false]]);
    expect((await recordPeriods()).filter((p) => p.says === 'stood').map((p) => [p.from_year, p.until_year])).toEqual([[1812, 1837], [1883, 1931], [2000, 2024]]);
    expect(await standsToday()).toBe(true);
  });

  it('asks the end of a place a reader sees under a trusted source too, rather than writing it', async () => {
    // ADR-0217 decision 3: whatever the source, the end of a seen place's last standing period is a
    // curator's to confirm, since it takes the place off today's lists.
    await pool.query('UPDATE experience_sources SET requires_curation = FALSE WHERE id = $1', [archaeology]);
    const gone = { stood: [until(BEGAN, on(2024, { month: 1, property: 'P576' }), 'destroyed')] };
    const created = await write({ stood: [open(BEGAN)] });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const asked = await write(gone);
    expect(asked.changeSet.changedFields).toEqual([]);
    expect((await placePeriods()).map((p) => [p.says, p.ended])).toEqual([['stood', false]]);
    expect(await askedLists()).toEqual(['stood']);
    expect(await standsToday()).toBe(true);
  });

  it('says in a preview what a run would fill, and writes nothing', async () => {
    const created = await write(GOBEKLI, true);
    expect(created.changeSet.changedFields.map((f) => [f.field, f.passedTheGate])).toEqual([
      ['stood', 'first-date'], ['used', 'first-date'],
    ]);
    expect(await placePeriods()).toEqual([]);
  });
});

describe('an arrival gone at a dated end enters without the arrival question (#2682, ADR-0228)', () => {
  /** The run's membership, and the state of the point it writes after the upsert, as the run does. */
  const membership = async () => {
    const { rows: [row] } = await pool.query<{ experience_id: number; curation_state: string; published: boolean }>(
      `SELECT experience_id, curation_state, published_at IS NOT NULL AS published FROM source_records
        WHERE source_id = $1 AND external_id = $2`,
      [archaeology, QID],
    );
    await upsertSingleLocation(row.experience_id, QID, 38.9224, 37.2233, { syncLogId: logId, sourceId: archaeology });
    const { rows: [point] } = await pool.query<{ curation_state: string }>(
      'SELECT curation_state FROM experience_locations WHERE experience_id = $1 AND missing_since IS NULL', [row.experience_id],
    );
    return { curation_state: row.curation_state, published: row.published, point: point?.curation_state };
  };
  const acts = async () => (await pool.query(
    `SELECT cl.action, cl.actor, cl.sync_log_id = $3 AS by_the_run, cl.record_id = m.id AS on_the_record, cl.details
       FROM experience_curation_log cl JOIN source_records m ON m.experience_id = cl.experience_id
      WHERE m.source_id = $1 AND m.external_id = $2`,
    [archaeology, QID, logId],
  )).rows;
  const DESTROYED = on(-7000, { span: 'millennium', property: 'P576' });

  it('is let in under a gated source, gone, and the run logs its act with the property and the year', async () => {
    await write({ stood: [until(BEGAN, DESTROYED, 'destroyed')] });
    expect(await membership()).toEqual({ curation_state: 'auto', published: true, point: 'auto' });
    expect(await standsToday()).toBe(false);
    expect(await acts()).toEqual([{
      action: 'published', actor: 'catalogue', by_the_run: true, on_the_record: true,
      details: { catalogue: 'dated-end', endProperty: 'P576', endYear: -7000 },
    }]);
    // The next run finds the membership it let in and logs nothing again.
    await write({ stood: [until(BEGAN, DESTROYED, 'destroyed')] });
    expect(await acts()).toHaveLength(1);
  });

  it('waits for a curator where the end has no date: the Colossus of Rhodes, typed destroyed', async () => {
    await write({ stood: [until(BEGAN, null, 'destroyed')] });
    expect(await membership()).toEqual({ curation_state: 'pending', published: false, point: 'pending' });
    expect(await acts()).toEqual([]);
  });

  it('waits for a curator where the place stands, as every arrival under a gated source does', async () => {
    await write(GOBEKLI);
    expect(await membership()).toEqual({ curation_state: 'pending', published: false, point: 'pending' });
    expect(await acts()).toEqual([]);
  });
});
