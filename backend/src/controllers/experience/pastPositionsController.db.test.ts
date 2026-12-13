import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import {
  heldPeriodsOf, pastPositionsOf, setPlaceStanding, setRecordAsked, writePlacePeriods, writeRecordPeriods,
  type SourcedDate, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { answerHeldPeriodUnderLock } from './heldPeriods.js';
import { changePlacePastPosition } from './pastPositionsController.js';

/**
 * A curator's own list of a place's past positions (#2893), against
 * PostgreSQL: the Arch of Neutrality in Ashgabat, which stood in the city's
 * centre from 12 December 1998 until 2010 and stands 7 km south since. A list
 * the curator changed settles the sources' views of it, and a site taken off
 * is named by an id no other site is ever given.
 */

const ARCH = 9894;
const CURATOR = '00000000-0000-4000-8000-000000009894';
const OLD_SITE = { lat: 37.9369, lon: 58.38 };
const TODAY = { lat: 37.8822, lon: 58.3333 };

let curator = 0;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const site = (from: SourcedDate | null, until: SourcedDate, at = OLD_SITE): SourcedPeriod =>
  ({ from, ended: true, until, ending: null, what: null, at });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [ARCH]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Arch of Neutrality (curator list fixture)', ST_SetSRID(ST_MakePoint($2, $3), 4326))`,
    [ARCH, TODAY.lon, TODAY.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9894001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Monuments & memorials'`,
    [ARCH],
  );
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, ARCH);
    await writePlacePeriods(client, locked!.lock, 'stood', [{ from: on(1998, 12, 12), ended: false, until: null, ending: null, what: null }],
      { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a curator\'s own list of past positions (#2893)', () => {
  const caller = () => ({ id: curator, role: 'admin' }) as Express.User;
  const add = (at: { lat: number; lon: number }, from: number, until: number) => changePlacePastPosition({
    params: { id: ARCH }, caller: caller(),
    body: { act: 'add', latitude: at.lat, longitude: at.lon, from: { year: from, month: null, day: null },
      until: { year: until, month: null, day: null }, reasonCode: 'place-history' },
  });
  const remove = (positionId: number) => changePlacePastPosition({
    params: { id: ARCH }, caller: caller(), body: { act: 'remove', positionId, reasonCode: 'never-there' },
  });
  const ids = async () => (await pastPositionsOf(pool, ARCH)).map((one) => one.id);
  /** Whether the record's view of the past positions is open on the review page: asked and not refused. */
  const askedOpen = async (recordId: number) => (await pool.query<{ open: boolean }>(
    `SELECT asked_at IS NOT NULL AND refused_at IS NULL AS open FROM record_period_questions
      WHERE record_id = $1 AND NOT of_membership AND says = 'sited'`, [recordId],
  )).rows[0]?.open ?? false;

  it('keeps the last site taken off from being asked again by the next run of the same view', async () => {
    const { rows: [record] } = await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1', [ARCH]);
    // Wikidata dates the Arch's old site, and the run asks about it.
    const asked = async () => inTransaction(async (client) => {
      const locked = await lockExperience(client, ARCH);
      await writeRecordPeriods(client, locked!.lock, record.id, { sited: [site(on(1998, 12, 12), on(2010))] });
      await setRecordAsked(client, locked!.lock, { recordId: record.id, ofMembership: false, says: 'sited' }, true);
    });
    await asked();
    expect(await askedOpen(record.id)).toBe(true);
    await add(OLD_SITE, 1999, 2010);
    expect(await askedOpen(record.id)).toBe(false);
    await remove((await ids())[0]);
    expect(await pastPositionsOf(pool, ARCH)).toEqual([]);
    await asked();
    expect(await askedOpen(record.id)).toBe(false);
    // Wikidata's inception of the Arch changes later; that list is a new view, the positions are not.
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, ARCH);
      await writeRecordPeriods(client, locked!.lock, record.id, {
        stood: [{ from: on(1998), ended: false, until: null, ending: null, what: null }],
        sited: [site(on(1998, 12, 12), on(2010))],
      });
      await setRecordAsked(client, locked!.lock, { recordId: record.id, ofMembership: false, says: 'sited' }, true);
    });
    expect(await askedOpen(record.id)).toBe(false);
  });

  it('settles a second source\'s view of the positions once a curator says yes to the first\'s', async () => {
    // The Arch is a tower too, and that membership's record states the same old site.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9894002', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Towers'`,
      [ARCH],
    );
    const { rows: records } = await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1 ORDER BY id', [ARCH]);
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, ARCH);
      for (const record of records) {
        await writeRecordPeriods(client, locked!.lock, record.id, { sited: [site(on(1998, 12, 12), on(2010))] });
        await setRecordAsked(client, locked!.lock, { recordId: record.id, ofMembership: false, says: 'sited' }, true);
      }
    });
    const [first, second] = records;
    const { rows: [question] } = await pool.query<{ asked_at: Date }>(
      `SELECT asked_at FROM record_period_questions WHERE record_id = $1 AND says = 'sited'`, [first.id],
    );
    const answered = await answerHeldPeriodUnderLock(ARCH, curator, null, {
      recordId: first.id, ofMembership: false, says: 'sited', answer: 'yes', reasonCode: 'place-history',
      expected: { askedAt: question.asked_at.toISOString() },
    });
    expect(answered.refusal).toBeUndefined();
    expect(await pastPositionsOf(pool, ARCH)).toHaveLength(1);
    expect(await askedOpen(second.id)).toBe(false);
  });

  it('refuses to mark the place gone before its old site ended, naming the site, and writes nothing', async () => {
    await add(OLD_SITE, 1999, 2010);
    const answer = (year: number) => inTransaction(async (client) => {
      const locked = await lockExperience(client, ARCH);
      return setPlaceStanding(client, locked!.lock, { gone: true, end: { until: on(year), ending: 'removed' } }, curator);
    });
    expect(await answer(2005)).toEqual({ stranded: expect.stringContaining('37.9369, 58.3800') });
    expect((await heldPeriodsOf(pool, ARCH)).stood?.periods).toMatchObject([{ ended: false }]);
    expect(await answer(2012)).toBeNull();
  });

  it('never hands a removed site\'s id to another, so a stale Remove is refused rather than taking the wrong site off', async () => {
    await add(OLD_SITE, 1999, 2005);
    const [first] = await ids();
    await add({ lat: 37.95, lon: 58.39 }, 2006, 2010);
    expect(await ids()).not.toContain(first);
    await expect(remove(first)).rejects.toSatisfy((error) => error instanceof Refusal && error.statusCode === 409);
    expect(await pastPositionsOf(pool, ARCH)).toHaveLength(2);
  });

  it('names the site it took off in the place\'s history', async () => {
    await add(OLD_SITE, 1999, 2010);
    await remove((await ids())[0]);
    const { rows } = await pool.query<{ details: Record<string, unknown> }>(
      `SELECT details FROM experience_curation_log WHERE experience_id = $1 AND action = 'past_position_changed' ORDER BY id`, [ARCH],
    );
    expect(rows.at(-1)?.details).toMatchObject({
      act: 'remove', latitude: OLD_SITE.lat, longitude: OLD_SITE.lon, until: { year: 2010, month: null, day: null },
    });
  });
});
