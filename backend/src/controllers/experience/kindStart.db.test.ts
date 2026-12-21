import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writePlacePeriods, writeRecordPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import { answerKindStartUnderLock } from './kindStart.js';
import { getExperienceStanding } from './standingController.js';

/**
 * A curator sets when a place became what a kind offers it as (#3133,
 * ADR-0273), executed against PostgreSQL, since the start is the kind's own
 * list written under the place's lock beside the place's lists, and settles
 * the source's reading of it.
 *
 * The Genbaku Dome was built in 1915 as an exhibition hall and has been a
 * memorial since 1966, when the city decided to keep its ruin. Its record in
 * Monuments & memorials dates no start, so a curator sets 1966: lists read as
 * of an earlier year leave it out of the kind, its World Heritage list keeps
 * it from 1915. Taken off again, the kind follows the place. The Cathedral of
 * Christ the Saviour stood from 1883 until 1931 and again from 2000: a start
 * falls in its present standing, and its first life is kept. A place that
 * dates no beginning keeps dating none. Ids and items are the fixture's own.
 */

const GENBAKU = 9551;
const CHRIST_THE_SAVIOUR = 9553;
const UNDATED = 9554;
const PLACES = [GENBAKU, CHRIST_THE_SAVIOUR, UNDATED];
const USER_UUID = '00000000-0000-4000-8000-000000009551';
const SCOPED_UUID = '00000000-0000-4000-8000-000000009553';
const ART_MUSEUMS = 2;
const MONUMENTS = 6;
const WORLD_HERITAGE = 1;

let userId = 0;
let heritageSource = 0;

const year = (y: number): SourcedDate => ({ year: y, month: null, day: null, span: null, circa: false, property: 'P571', statement: null });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const shown = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false });
const began = (y: number) => ({ year: y, month: null, day: null });
/** The cathedral blown up on 5 December 1931, rebuilt and consecrated in 2000. */
const DESTROYED: SourcedPeriod = { from: year(1883), ended: true, until: year(1931), ending: 'destroyed', what: null };

/** Each standing list of a place: whose kind, its years, and whose word it is. */
async function lists(id: number) {
  const { rows } = await pool.query<{ kind_id: number | null; from_year: number | null; until_year: number | null; source_id: number; decided_by: number | null }>(
    `SELECT kind_id, from_year, until_year, source_id, decided_by FROM place_periods
      WHERE experience_id = $1 AND says = 'stood' ORDER BY kind_id NULLS FIRST, ordinal`, [id]);
  return rows;
}

/** The questions the place's records hold about their standing: whose view, and whether it is asked or refused. */
async function questions(id: number) {
  const { rows } = await pool.query<{ of_membership: boolean; asked: boolean; refused: boolean }>(
    `SELECT q.of_membership, q.asked_at IS NOT NULL AS asked, q.refused_at IS NOT NULL AS refused
       FROM record_period_questions q JOIN source_records s ON s.id = q.record_id
      WHERE s.experience_id = $1 AND q.says = 'stood' ORDER BY q.of_membership`, [id]);
  return rows;
}

/** The place's record in a kind. */
const recordOf = async (id: number, kindId: number) =>
  (await pool.query<{ id: number }>('SELECT id FROM source_records WHERE experience_id = $1 AND kind_id = $2', [id, kindId])).rows[0].id;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[USER_UUID, SCOPED_UUID]]);
}

/** A place in World Heritage and in Monuments & memorials as a memorial, standing as `stood` says, the World Heritage run's word. */
async function seed(id: number, name: string, stood: SourcedPeriod[]): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(132.4536, 34.3955), 4326))', [id, name]);
  for (const [source, type] of [['UNESCO World Heritage Sites', null], ['Monuments & memorials', 'memorial']] as const) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, type)
       SELECT $1, s.kind_id, s.id, $3, 'auto', NOW(), $4 FROM experience_sources s WHERE s.name = $2`,
      // A World Heritage site's record is its site number, the fixture's own; another's is an item.
      [id, source, type ? `Q${id}001` : String(id), type],
    );
  }
  if (stood.length === 0) return;
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writePlacePeriods(client, locked!.lock, 'stood', stood, { sourceId: heritageSource, decidedBy: null });
  });
}

beforeEach(async () => {
  await clear();
  userId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [USER_UUID],
  )).rows[0].id;
  heritageSource = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'")).rows[0].id;
  await seed(GENBAKU, 'Hiroshima Peace Memorial (Genbaku Dome)', [open(year(1915))]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const caller = () => ({ id: userId, role: 'admin' }) as Express.User;
const startOf = async (id: number, kindId: number) => (await getExperienceStanding({ params: { id }, caller: caller() }))
  .starts.find((one) => one.kindId === kindId);
const setStart = (id: number, y: number | null, saw: number | null = null, by = userId) => answerKindStartUnderLock(id, by, null, {
  kindId: MONUMENTS, began: y === null ? null : began(y), reasonCode: y === null ? 'source-page' : 'place-history',
  expected: { began: saw === null ? null : shown(saw) },
});

/** The Monuments & memorials run's reading of a later start, on the membership, as the gate holds it: asked, or not. */
async function sourceReads(id: number, y: number, asked: boolean): Promise<void> {
  const recordId = await recordOf(id, MONUMENTS);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, id);
    await writeRecordPeriods(client, locked!.lock, recordId, { stood: [open(year(y))] }, true);
  });
  if (asked) {
    await pool.query(`INSERT INTO record_period_questions (record_id, of_membership, says, asked_at) VALUES ($1, true, 'stood', NOW())`, [recordId]);
  }
}

describe("a curator sets a kind's start (#3133)", () => {
  it('sets the Genbaku Dome a memorial since 1966, keeps its building from 1915, and logs the edit with before and after', async () => {
    expect(await startOf(GENBAKU, MONUMENTS)).toMatchObject({ kindName: 'Monuments & memorials', type: 'memorial', since: null, canAnswer: true });

    expect(await setStart(GENBAKU, 1966)).toEqual({ result: { experienceId: GENBAKU, gone: false } });
    expect(await lists(GENBAKU)).toEqual([
      { kind_id: null, from_year: 1915, until_year: null, source_id: heritageSource, decided_by: null },
      { kind_id: MONUMENTS, from_year: 1966, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId },
    ]);
    expect(await startOf(GENBAKU, MONUMENTS)).toMatchObject({ since: { year: 1966 }, source: 'Curators' });

    const { rows: [logged] } = await pool.query<{ action: string; details: Record<string, unknown> }>(
      'SELECT action, details FROM experience_curation_log WHERE experience_id = $1', [GENBAKU]);
    expect(logged).toMatchObject({
      action: 'edited',
      details: { kindStart: { kind: 'Monuments & memorials', old: null, new: { year: 1966, month: null, day: null } } },
    });
  });

  it("settles the source's asked start with a start set, and leaves an end asked of the place standing", async () => {
    await sourceReads(GENBAKU, 1970, true);
    // An end the rule could not settle, asked of the place on the same record (`LifetimeView.asked`).
    await pool.query(`INSERT INTO record_period_questions (record_id, of_membership, says, asked_at) VALUES ($1, false, 'stood', NOW())`,
      [await recordOf(GENBAKU, MONUMENTS)]);
    expect(await setStart(GENBAKU, 1966)).toMatchObject({ result: {} });
    expect(await questions(GENBAKU)).toEqual([
      { of_membership: false, asked: true, refused: false },
      { of_membership: true, asked: true, refused: true },
    ]);
  });

  it("takes the start off as the card's no does: the kind follows the place, and the source's start is refused unasked", async () => {
    await sourceReads(GENBAKU, 1966, false);
    await setStart(GENBAKU, 1966);
    expect((await setStart(GENBAKU, null, 1966)).result).toBeDefined();
    // No list of the kind's own: no copy of the building's 1915 as the curator's.
    expect(await lists(GENBAKU)).toEqual([{ kind_id: null, from_year: 1915, until_year: null, source_id: heritageSource, decided_by: null }]);
    expect(await questions(GENBAKU)).toEqual([{ of_membership: true, asked: false, refused: true }]);
    expect(await startOf(GENBAKU, MONUMENTS)).toMatchObject({ since: null, source: null });
  });

  it('reads a start on the day it was built as since it was built, and refuses a membership read twice only once', async () => {
    // Its building's 1915 changes nothing while the kind follows the place.
    expect((await setStart(GENBAKU, 1915)).refusal).toMatchObject({ status: 409 });
    expect(await lists(GENBAKU)).toHaveLength(1);
    // Set to 1966, then back to 1915: the kind follows the place again, as Since it was built does.
    const recordId = await recordOf(GENBAKU, MONUMENTS);
    await inTransaction(async (client) => {
      const locked = await lockExperience(client, GENBAKU);
      // The source reads its membership twice: a memorial from 1966 until 1990, and again from 2000.
      await writeRecordPeriods(client, locked!.lock, recordId, {
        stood: [{ from: year(1966), ended: true, until: year(1990), ending: null, what: null }, open(year(2000))],
      }, true);
    });
    await setStart(GENBAKU, 1966);
    expect((await setStart(GENBAKU, 1915, 1966)).result).toBeDefined();
    expect(await lists(GENBAKU)).toEqual([{ kind_id: null, from_year: 1915, until_year: null, source_id: heritageSource, decided_by: null }]);
    expect(await questions(GENBAKU)).toEqual([{ of_membership: true, asked: false, refused: true }]);
    expect(await startOf(GENBAKU, MONUMENTS)).toMatchObject({ since: null, source: null });
  });

  it("starts the present standing of a place that stood twice, keeps its first life, and takes the start off again", async () => {
    await seed(CHRIST_THE_SAVIOUR, 'Cathedral of Christ the Saviour', [DESTROYED, open(year(2000))]);
    expect(await setStart(CHRIST_THE_SAVIOUR, 1990)).toMatchObject({
      refusal: { status: 400, error: 'That year is before its present standing, which began in 2000. Choose 2000 or later' },
    });
    expect(await setStart(CHRIST_THE_SAVIOUR, 2005)).toMatchObject({ result: {} });
    const place = [
      { kind_id: null, from_year: 1883, until_year: 1931, source_id: heritageSource, decided_by: null },
      { kind_id: null, from_year: 2000, until_year: null, source_id: heritageSource, decided_by: null },
    ];
    expect(await lists(CHRIST_THE_SAVIOUR)).toEqual([
      ...place,
      { kind_id: MONUMENTS, from_year: 1883, until_year: 1931, source_id: CURATOR_SOURCE_ID, decided_by: userId },
      { kind_id: MONUMENTS, from_year: 2005, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId },
    ]);
    expect(await startOf(CHRIST_THE_SAVIOUR, MONUMENTS)).toMatchObject({ since: { year: 2005 } });
    expect((await setStart(CHRIST_THE_SAVIOUR, null, 2005)).result).toBeDefined();
    expect(await lists(CHRIST_THE_SAVIOUR)).toEqual(place);
  });

  it('never moves the beginning of a place that dates none, also in World Heritage', async () => {
    await seed(UNDATED, 'A memorial no source dates', []);
    expect(await setStart(UNDATED, 1966)).toMatchObject({ result: {} });
    expect(await lists(UNDATED)).toEqual([
      { kind_id: MONUMENTS, from_year: 1966, until_year: null, source_id: CURATOR_SOURCE_ID, decided_by: userId },
    ]);
    expect(await startOf(UNDATED, MONUMENTS)).toMatchObject({ since: { year: 1966 } });
  });

  it('refuses a kind that reads no start, one the place is not in, a curator without its scope, a start before the building, one already changed, and one that changes nothing', async () => {
    expect(await answerKindStartUnderLock(GENBAKU, userId, null, {
      kindId: WORLD_HERITAGE, began: began(1996), reasonCode: 'place-history', expected: { began: null },
    })).toMatchObject({ refusal: { status: 400, error: expect.stringMatching(/^This kind offers the place from the day it was built/) } });
    expect(await answerKindStartUnderLock(GENBAKU, userId, null, {
      kindId: ART_MUSEUMS, began: began(1996), reasonCode: 'place-history', expected: { began: null },
    })).toMatchObject({ refusal: { status: 404, error: 'The place is not offered in that kind' } });
    // A curator whose scope holds no region and no source answers for no kind's start.
    const scoped = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A scoped curator', 'curator') RETURNING id`, [SCOPED_UUID],
    )).rows[0].id;
    expect(await setStart(GENBAKU, 1966, null, scoped)).toMatchObject({ refusal: { status: 403 } });
    expect(await setStart(GENBAKU, 1900)).toMatchObject({ refusal: { status: 400, error: 'That year is before the place itself began. Choose a later year' } });
    expect(await setStart(GENBAKU, 1966, 1970)).toMatchObject({ refusal: { status: 409 } });
    expect(await setStart(GENBAKU, null)).toMatchObject({ refusal: { status: 409, error: 'Already answered: nothing here differs from what is recorded' } });
    // A reason the answer does not offer: a start set "from the source page" is not how a curator knows a later one.
    expect(await answerKindStartUnderLock(GENBAKU, userId, null, {
      kindId: MONUMENTS, began: began(1966), reasonCode: 'source-page', expected: { began: null },
    })).toMatchObject({ refusal: { status: 400 } });
    expect((await lists(GENBAKU)).filter((list) => list.kind_id !== null)).toEqual([]);
    expect((await pool.query('SELECT 1 FROM experience_curation_log WHERE experience_id = $1', [GENBAKU])).rows).toEqual([]);
  });
});
