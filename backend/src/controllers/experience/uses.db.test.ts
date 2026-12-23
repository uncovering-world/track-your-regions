import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writePlacePeriods, writeRecordPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import type { DatedFactChange } from '../../types/index.js';
import { changeDatedFact, getDatedFacts } from './datedFactsController.js';

/**
 * A curator adds, changes and takes off a place's uses (#3133, ADR-0274),
 * executed against PostgreSQL, since the list is written whole by the
 * place's period writer under its lock.
 *
 * The Mosque-Cathedral of Córdoba, built as a mosque from 786 and consecrated
 * a cathedral in 1236, is in Places of worship as a cathedral; its source
 * dates no use. A curator adds "a mosque from 786 until 1236" and "a
 * cathedral since 1236", corrects the first, and takes it off; a hospital,
 * which is no type of its kind, and World Heritage's Cultural are refused. A
 * use read from a source keeps its class through a change of its years, one
 * that ended on a day not known stays ended, and a source's asked uses stay
 * asked until the curator's list holds them all. Ids and items are the
 * fixture's own.
 */

const CORDOBA = 9552;
const USER_UUID = '00000000-0000-4000-8000-000000009552';

let userId = 0;

const caller = () => ({ id: userId, role: 'admin' }) as Express.User;
const day = (year: number) => ({ year, month: null, day: null });
/** A use as the curator sends it, ended where it has a last day. */
const said = (what: string, from: number, until: number | null) =>
  ({ what, from: day(from), ended: until !== null, until: until === null ? null : day(until) });
type Act = DatedFactChange extends infer Change ? Change extends unknown ? Omit<Change, 'fact'> : never : never;
const change = (body: Act) => changeDatedFact({ params: { id: CORDOBA }, body: { ...body, fact: 'used' } as DatedFactChange, caller: caller() });
const read = async () => (await getDatedFacts({ params: { id: CORDOBA }, caller: caller() })).facts.find(({ fact }) => fact === 'used')!;

/** The place's uses as rows: what, from, until, and whose word. */
async function rows() {
  const { rows: held } = await pool.query<{ what: string | null; from_year: number | null; until_year: number | null; source_id: number; decided_by: number | null }>(
    `SELECT what, from_year, until_year, source_id, decided_by FROM place_periods
      WHERE experience_id = $1 AND says = 'used' ORDER BY ordinal`, [CORDOBA]);
  return held;
}

const sourced = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: 'P580', statement: null });
const mosqueRead: SourcedPeriod = { from: sourced(786), ended: true, until: sourced(1236), ending: null, what: 'mosque', useClass: 'Q32815' };

/** The Places of worship record, and the source that runs it. */
async function worshipRecord(): Promise<{ id: number; source_id: number }> {
  return (await pool.query<{ id: number; source_id: number }>(
    `SELECT r.id, r.source_id FROM source_records r JOIN experience_sources s ON s.id = r.source_id
      WHERE r.experience_id = $1 AND s.name = 'Places of worship'`, [CORDOBA])).rows[0];
}

/** Whether the Places of worship record's uses are still asked on the review page. */
async function usesAsked(): Promise<boolean> {
  const { rows: [question] } = await pool.query<{ open: boolean }>(
    `SELECT q.asked_at IS NOT NULL AND q.refused_at IS NULL AS open FROM record_period_questions q
      WHERE q.record_id = $1 AND NOT q.of_membership AND q.says = 'used'`, [(await worshipRecord()).id]);
  return question.open;
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [CORDOBA]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [CORDOBA]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [USER_UUID]);
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-4.7794, 37.8789), 4326))',
    [CORDOBA, 'Mosque-Cathedral of Córdoba'],
  );
  for (const [name, type] of [['Places of worship', 'cathedral'], ['UNESCO World Heritage Sites', null]] as const) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, type)
       SELECT $1, s.kind_id, s.id, $3, 'auto', NOW(), $4 FROM experience_sources s WHERE s.name = $2`,
      // A World Heritage site's record is its site number, the fixture's own; another's is an item.
      [CORDOBA, name, type ? `Q${CORDOBA}001` : String(CORDOBA), type],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a curator's uses of a place (#3133)", () => {
  it('offers the types of its kinds, adds a mosque and a cathedral in time order, changes one and takes one off', async () => {
    const before = await read();
    expect(before.periods).toEqual([]);
    expect(before.choices.map((choice) => choice.value)).toEqual(expect.arrayContaining(['mosque', 'cathedral', 'church']));
    expect(before.choices.map((choice) => choice.value)).not.toContain('cultural');

    await change({ act: 'add', period: said('cathedral', 1236, null), reasonCode: 'place-history' });
    await change({ act: 'add', period: said('mosque', 785, 1236), reasonCode: 'place-history' });
    expect(await rows()).toEqual([
      { what: 'mosque', from_year: 785, until_year: 1236, source_id: CURATOR_SOURCE_ID, decided_by: userId },
      { what: 'cathedral', from_year: 1236, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId },
    ]);

    const mosque = (await read()).periods[0];
    expect(mosque).toMatchObject({ what: 'mosque', from: { year: 785 }, ended: true, until: { year: 1236 } });
    await change({ act: 'change', seen: mosque, period: said('mosque', 786, 1236), reasonCode: 'official-notice' });
    expect((await rows())[0]).toMatchObject({ what: 'mosque', from_year: 786, until_year: 1236 });
    const after = await read();
    expect(after.source).toBe('Curators');

    await change({ act: 'remove', seen: after.periods[0], reasonCode: 'other', note: 'Testing' });
    expect(await rows()).toEqual([expect.objectContaining({ what: 'cathedral', from_year: 1236 })]);

    const { rows: logged } = await pool.query<{ action: string; details: { use: unknown } }>(
      'SELECT action, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [CORDOBA]);
    expect(logged.map((row) => row.action)).toEqual(['edited', 'edited', 'edited', 'edited']);
    expect(logged[2].details.use).toEqual({
      old: { what: 'mosque', from: day(785), until: day(1236), ended: true }, new: { what: 'mosque', from: day(786), until: day(1236), ended: true },
    });
    expect(logged[3].details.use).toEqual({ old: { what: 'mosque', from: day(786), until: day(1236), ended: true }, new: null });
  });

  it('keeps the class a use was read as through a change of its years, and logs a month it states', async () => {
    const record = await worshipRecord();
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, CORDOBA);
      await writePlacePeriods(client, locked!.lock, 'used', [mosqueRead], { sourceId: record.source_id, decidedBy: null });
    });
    const [held] = (await read()).periods;
    await change({ act: 'change', seen: held, period: { ...said('mosque', 786, 1236), from: { year: 786, month: 6, day: null } }, reasonCode: 'place-history' });
    const classOf = async () => (await pool.query<{ use_class: string | null }>(
      `SELECT use_class FROM place_periods WHERE experience_id = $1 AND says = 'used'`, [CORDOBA])).rows[0].use_class;
    expect(await classOf()).toBe('Q32815');
    const { rows: [logged] } = await pool.query<{ details: { use: unknown } }>(
      'SELECT details FROM experience_curation_log WHERE experience_id = $1', [CORDOBA]);
    expect(logged.details.use).toMatchObject({ old: { from: day(786) }, new: { from: { year: 786, month: 6, day: null } } });

    await change({ act: 'change', seen: (await read()).periods[0], period: said('church', 786, 1236), reasonCode: 'place-history' });
    expect(await classOf()).toBeNull();
  });

  it('keeps a use that ended on a day not known ended through a change', async () => {
    await change({ act: 'add', period: { ...said('church', 1920, null), ended: true }, reasonCode: 'place-history' });
    const [church] = (await read()).periods;
    expect(church).toMatchObject({ ended: true, until: null });
    await change({ act: 'change', seen: church, period: { ...said('church', 1921, null), ended: true }, reasonCode: 'place-history' });
    expect((await read()).periods[0]).toMatchObject({ from: { year: 1921 }, ended: true, until: null });
  });

  it("leaves a source's asked uses asked until the curator's list holds them all", async () => {
    const record = await worshipRecord();
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, CORDOBA);
      await writeRecordPeriods(client, locked!.lock, record.id, { used: [mosqueRead] });
    });
    await pool.query(`INSERT INTO record_period_questions (record_id, of_membership, says, asked_at) VALUES ($1, false, 'used', NOW())`, [record.id]);

    await change({ act: 'add', period: said('cathedral', 1236, null), reasonCode: 'place-history' });
    expect(await usesAsked()).toBe(true);
    await change({ act: 'add', period: said('mosque', 786, 1236), reasonCode: 'place-history' });
    expect(await usesAsked()).toBe(false);
  });

  it('dates a use whose type no kind of the place offers now, and refuses renaming another to it', async () => {
    // A museum from 1931 until 1987, held from before the place left Art Museums.
    const museum: SourcedPeriod = { from: sourced(1931), ended: true, until: sourced(1987), ending: null, what: 'museum' };
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, CORDOBA);
      await writePlacePeriods(client, locked!.lock, 'used', [museum], { sourceId: CURATOR_SOURCE_ID, decidedBy: userId });
    });
    const [held] = (await read()).periods;
    await change({ act: 'change', seen: held, period: said('museum', 1932, 1987), reasonCode: 'place-history' });
    expect(await rows()).toEqual([expect.objectContaining({ what: 'museum', from_year: 1932 })]);
    await change({ act: 'add', period: said('cathedral', 1236, null), reasonCode: 'place-history' });
    const cathedral = (await read()).periods.find((use) => use.what === 'cathedral')!;
    await expect(change({ act: 'change', seen: cathedral, period: said('museum', 1236, null), reasonCode: 'place-history' }))
      .rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses a use no kind of the place names, one no longer there, one already there, and an end before its start, and writes nothing', async () => {
    const refused = async (body: Act) => change(body).then(() => null, (error: unknown) => error);
    const hospital = await refused({ act: 'add', period: said('hospital', 1500, null), reasonCode: 'place-history' });
    expect(hospital).toBeInstanceOf(Refusal);
    expect(hospital).toMatchObject({ statusCode: 400, body: { error: 'That is not a type of any kind this place is in. Nothing was saved. Choose one from the list' } });
    expect(await refused({ act: 'add', period: said('cultural', 1984, null), reasonCode: 'place-history' })).toMatchObject({ statusCode: 400 });
    const mosque = { what: 'mosque', from: { ...day(785), span: null, circa: false }, ended: false, until: null };
    expect(await refused({ act: 'remove', seen: mosque, reasonCode: 'place-history' })).toMatchObject({ statusCode: 409 });

    await change({ act: 'add', period: said('cathedral', 1236, null), reasonCode: 'place-history' });
    expect(await refused({ act: 'add', period: said('cathedral', 1236, null), reasonCode: 'place-history' })).toMatchObject({ statusCode: 409 });
    expect(await refused({ act: 'add', period: said('mosque', 1240, 1236), reasonCode: 'place-history' })).toMatchObject({ statusCode: 400 });
    expect(await rows()).toEqual([expect.objectContaining({ what: 'cathedral', from_year: 1236 })]);
  });
});
