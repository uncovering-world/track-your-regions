import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED, PLACE_SECULAR } from '@tyr/shared/lifetime';
import { inTransaction, pool } from './index.js';
import { lockExperience } from './experienceWriter.js';
import { marksOf, marksOfPlace } from '../controllers/experience/closureMarks.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import {
  conditionsOf, heldPeriodsOf, setPlaceStanding, writeConditions, writePlacePeriods, type PeriodsBy, type SourcedDate, type SourcedPeriod,
} from './placePeriodsWriter.js';

/**
 * A place of worship not in worship (#3254, ADR-0274), against PostgreSQL: a
 * condition of the place, written as a ruin is and beside it. The Great
 * Synagogue in Tykocin, built in 1642, has not been in worship since 1941.
 * Hagia Sophia was not in worship from 1935 until 2020. The Church of Our Lady
 * in Dresden, held as gone from 1945 until 2005, shows that a span not in
 * worship closes no gap, which a ruin does.
 */

const PLACE = 9899;
const CURATOR = '00000000-0000-4000-8000-000000009899';

let curator = 0;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The fixture place of worship, standing as `stood` says. */
async function seed(name: string, stood: SourcedPeriod[]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(22.7346, 53.2030), 4326))`,
    [PLACE, `${name} (not in worship fixture)`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9899001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
    [PLACE],
  );
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    await writePlacePeriods(client, locked!.lock, 'stood', stood, { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
}

const written = (says: typeof PLACE_SECULAR | typeof PLACE_RUINED, periods: SourcedPeriod[], by?: PeriodsBy) =>
  inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    return writeConditions(client, locked!.lock, says, periods, by ?? { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
/** The Places of worship source, whose run fills a span in. */
const worshipSource = async () => (await pool.query<{ id: number }>(
  "SELECT id FROM experience_sources WHERE name = 'Places of worship'",
)).rows[0].id;
const spans = async () => (await conditionsOf(pool, PLACE, PLACE_SECULAR)).map(({ period: { from, ended, until } }) => ({
  from: from?.year ?? null, ended, until: until?.year ?? null,
}));
const claims = async () => (await pool.query<{ curated_fields: string[] }>(
  'SELECT curated_fields FROM experiences WHERE id = $1', [PLACE],
)).rows[0].curated_fields;

beforeEach(async () => {
  await clear();
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the Great Synagogue in Tykocin, not in worship since 1941', () => {
  beforeEach(async () => {
    await seed('Great Synagogue', [period(on(1642), null)]);
  });

  it('holds an open span while the place stands, as the curator\'s word, and claims it', async () => {
    expect(await written(PLACE_SECULAR, [period(on(1941), null)])).toEqual({ bridged: false });
    expect(await spans()).toEqual([{ from: 1941, ended: false, until: null }]);
    expect((await conditionsOf(pool, PLACE, PLACE_SECULAR))[0].sourceId).toBe(CURATOR_SOURCE_ID);
    expect(await claims()).toContain(PLACE_SECULAR);
    // A ruin is another condition: the span leaves the ruins as they were.
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toEqual([]);
  });

  it('holds it beside a ruin, each its own list', async () => {
    await written(PLACE_RUINED, [period(on(1941), null)]);
    await written(PLACE_SECULAR, [period(on(1941), null)]);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toHaveLength(1);
    expect(await spans()).toEqual([{ from: 1941, ended: false, until: null }]);
    expect(await claims()).toEqual(expect.arrayContaining([PLACE_RUINED, PLACE_SECULAR]));
  });

  it('refuses a span before the place stood, two that overlap, and one ahead, writing nothing', async () => {
    expect(await written(PLACE_SECULAR, [period(on(1600), on(1620))])).toEqual({ fault: 'it lies outside the time the place stood' });
    expect(await written(PLACE_SECULAR, [period(on(1941), on(1960)), period(on(1950), null)])).toEqual({ fault: 'two periods overlap' });
    expect(await written(PLACE_SECULAR, [period(on(2999), null)])).toMatchObject({ fault: expect.any(String) });
    expect(await spans()).toEqual([]);
  });

  it('takes the span off where the curator empties the list, and keeps the claim, so no run fills it again', async () => {
    await written(PLACE_SECULAR, [period(on(1941), null)]);
    await written(PLACE_SECULAR, []);
    expect(await spans()).toEqual([]);
    expect(await claims()).toContain(PLACE_SECULAR);
  });

  it('claims nothing on a run\'s fill, which is its source\'s', async () => {
    const source = await worshipSource();
    await written(PLACE_SECULAR, [period(on(1941), null)], { sourceId: source, decidedBy: null });
    expect(await conditionsOf(pool, PLACE, PLACE_SECULAR)).toMatchObject([{ sourceId: source, period: { from: { year: 1941 }, ended: false } }]);
    expect(await claims()).not.toContain(PLACE_SECULAR);
  });

  it('refuses to mark the place gone while a span is open, in words that name the span', async () => {
    await written(PLACE_SECULAR, [period(on(1941), null)]);
    const gone = await inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      return setPlaceStanding(client, locked!.lock, { gone: true, end: { until: on(1990), ending: 'demolished' } }, curator);
    });
    expect(gone).toEqual({
      stranded: 'This place has not been in worship since 1941. Those dates would leave that span outside the time it stood. Change or remove it under Dates first',
    });
  });

  it('is written by writeConditions alone, never as a list of standing periods or uses', async () => {
    await expect(inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      await writePlacePeriods(client, locked!.lock, PLACE_SECULAR, [period(on(1941), null)], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
    })).rejects.toThrow(/writeConditions/);
  });
});

describe('the mark of Hagia Sophia, not in worship from 1935 until 2020 (ADR-0274 decision 5)', () => {
  const since = (year: number) => ({ since: { year, month: null, day: null, span: null, circa: false } });
  const marks = async (year?: number) => (await marksOf([PLACE], { year })).get(PLACE);

  beforeEach(async () => {
    await seed('Hagia Sophia', [period(on(537), null)]);
    await written(PLACE_SECULAR, [period(on(1935), on(2020, 7, 24))]);
  });

  it('marks its row as of 1950 and as of 2020, the year its span ended, and not today, a mosque again', async () => {
    expect(await marks(1950)).toEqual({ closure: null, season: null, ruin: null, secular: since(1935) });
    expect((await marks(2020))?.secular).toEqual(since(1935));
    expect(await marks(1934)).toBeUndefined();
    expect(await marks()).toBeUndefined();
  });

  it('leaves the card to its dates line, as of no year', async () => {
    await written(PLACE_SECULAR, [period(on(1935), null)]);
    expect((await marks())?.secular).toEqual(since(1935));
    expect((await marksOfPlace(PLACE)).secular).toBeNull();
  });
});

describe('the marks of the Aegidienkirche in Hanover, in ruins since 1943 and a memorial since 1952', () => {
  it('marks the ruin and the span side by side today, and the ruin alone as of 1950', async () => {
    await seed('Aegidienkirche', [period(on(1347), null)]);
    await written(PLACE_RUINED, [period(on(1943, 10, 9), null)]);
    await written(PLACE_SECULAR, [period(on(1952), null)]);
    const ruin = { since: { year: 1943, month: 10, day: 9, span: null, circa: false } };
    const secular = { since: { year: 1952, month: null, day: null, span: null, circa: false } };
    expect((await marksOf([PLACE])).get(PLACE)).toEqual({ closure: null, season: null, ruin, secular });
    expect((await marksOf([PLACE], { year: 1950 })).get(PLACE)).toEqual({ closure: null, season: null, ruin, secular: null });
  });
});

describe('the Church of Our Lady in Dresden, held as gone from 1945 until 2005', () => {
  beforeEach(async () => {
    await seed('Church of Our Lady', [period(on(1726), on(1945, 2, 15), 'destroyed'), period(on(2005, 10, 30), null)]);
  });

  it('closes no gap with a span not in worship, where a ruin over the same years does', async () => {
    const overTheGap = [period(on(1945, 2, 15), on(2005, 10, 30))];
    expect(await written(PLACE_SECULAR, overTheGap)).toEqual({ fault: 'it lies outside the time the place stood' });
    expect((await heldPeriodsOf(pool, PLACE)).stood?.periods).toHaveLength(2);
    expect(await written(PLACE_RUINED, overTheGap)).toEqual({ bridged: true });
    expect((await heldPeriodsOf(pool, PLACE)).stood?.periods).toHaveLength(1);
    // Once the ruin closed the gap, the span lies within the place's standing.
    expect(await written(PLACE_SECULAR, overTheGap)).toEqual({ bridged: false });
  });
});
