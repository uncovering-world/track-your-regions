import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PLACE_RUINED } from '@tyr/shared/lifetime';
import { inTransaction, pool } from './index.js';
import { lockExperience } from './experienceWriter.js';
import { marksOf, marksOfPlace } from '../controllers/experience/closureMarks.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import {
  heldPeriodsOf, conditionsOf, setPlaceStanding, writePlacePeriods, writeConditions, type SourcedDate, type SourcedPeriod,
} from './placePeriodsWriter.js';

/**
 * A place's ruins (#3135, ADR-0267), against PostgreSQL: a ruin is a
 * condition the place stood in, never an end. The Church of Our Lady in
 * Dresden stood from 1726, was destroyed on 15 February 1945, stood in ruins
 * until it was consecrated again on 30 October 2005, and a trip of 1980 to its
 * ruin is a trip to it. The Kaiser-Wilhelm-Gedächtniskirche in Berlin has
 * stood in ruins since 22 November 1943. The curator's screens that write
 * them are `controllers/experience/conditions.db.test.ts`'s.
 */

const PLACE = 9895;
const CURATOR = '00000000-0000-4000-8000-000000009895';

let curator = 0;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const period = (from: SourcedDate | null, until: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: until !== null, until, ending, what: null });
const DESTROYED = on(1945, 2, 15);
const CONSECRATED = on(2005, 10, 30);

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** The fixture place, standing as `stood` says. */
async function seed(name: string, stood: SourcedPeriod[]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(13.7416, 51.0519), 4326))`,
    [PLACE, `${name} (ruins fixture)`],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9895001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Places of worship'`,
    [PLACE],
  );
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, PLACE);
    await writePlacePeriods(client, locked!.lock, 'stood', stood, { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
  });
}

const written = (ruins: SourcedPeriod[]) => inTransaction(async (client) => {
  const locked = await lockExperience(client, PLACE);
  return writeConditions(client, locked!.lock, PLACE_RUINED, ruins, { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
});
const standing = async () => (await heldPeriodsOf(pool, PLACE)).stood?.periods ?? [];
const stoodIn = async (year: number) => (await pool.query<{ fits: boolean }>(
  'SELECT trip_misfit($1, NULL, NULL, date_first($2, NULL, NULL, NULL), date_last($2, NULL, NULL, NULL)) IS NULL AS fits', [PLACE, year],
)).rows[0].fits;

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

describe('the Church of Our Lady in Dresden, in ruins from 1945 until 2005', () => {
  beforeEach(async () => {
    await seed('Church of Our Lady', [period(on(1726), DESTROYED, 'destroyed'), period(CONSECRATED, null)]);
  });

  it('closes the gap in its standing, so a trip of 1980 to its ruin is a trip to it', async () => {
    expect(await stoodIn(1980)).toBe(false);
    expect(await written([period(DESTROYED, CONSECRATED)])).toEqual({ bridged: true });
    expect(await standing()).toMatchObject([{ from: { year: 1726 }, ended: false }]);
    expect(await stoodIn(1980)).toBe(true);
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([
      { sourceId: CURATOR_SOURCE_ID, period: { from: { year: 1945, month: 2, day: 15 }, until: { year: 2005, month: 10, day: 30 } } },
    ]);
  });

  it('shows no mark once the ruin has ended: the church stands whole today, and stood in ruins in 1980 (#3254)', async () => {
    await written([period(DESTROYED, CONSECRATED)]);
    expect((await marksOf([PLACE])).get(PLACE)?.ruin ?? null).toBeNull();
    // A list read as of a year reads the mark on that year's days.
    expect((await marksOf([PLACE], { year: 1980 })).get(PLACE)?.ruin).toEqual({ since: { year: 1945, month: 2, day: 15, span: null, circa: false } });
    expect((await marksOf([PLACE], { year: 1930 })).get(PLACE)?.ruin ?? null).toBeNull();
  });

  it('keeps the gap where the ruin\'s start is not known, since nothing says it spans it', async () => {
    expect(await written([period(null, CONSECRATED)])).toEqual({ bridged: false });
    expect(await standing()).toHaveLength(2);
    expect(await stoodIn(1980)).toBe(false);
  });
});

describe('the Kaiser-Wilhelm-Gedächtniskirche, in ruins since 1943', () => {
  beforeEach(async () => {
    await seed('Kaiser-Wilhelm-Gedächtniskirche', [period(on(1895), null)]);
  });

  it('holds an open ruin while the place stands', async () => {
    expect(await written([period(on(1943, 11, 22), null)])).toEqual({ bridged: false });
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toMatchObject([{ period: { from: { year: 1943, month: 11, day: 22 }, ended: false } }]);
    expect(await standing()).toMatchObject([{ ended: false }]);
  });

  it('marks its row "since 22 November 1943", by the ruin in force today, and leaves the card to its dates line (#3135)', async () => {
    expect((await marksOf([PLACE])).get(PLACE)?.ruin ?? null).toBeNull();
    await written([period(on(1943, 11, 22), null)]);
    const since = { year: 1943, month: 11, day: 22, span: null, circa: false };
    expect((await marksOf([PLACE])).get(PLACE)).toEqual({ closure: null, season: null, ruin: { since }, secular: null });
    // The card's dates line says it (`time.ruined`), so the card's marks read no ruin.
    expect((await marksOfPlace(PLACE)).ruin).toBeNull();
  });

  it('refuses a ruin before the place stood, two that overlap, and one ahead, writing nothing', async () => {
    expect(await written([period(on(1880), on(1890))])).toEqual({ fault: 'it lies outside the time the place stood' });
    // A ruin that has not ended can be followed by none: the one of 1950 would lie inside it.
    expect(await written([period(on(1943), null), period(on(1950), on(1960))])).toEqual({ fault: 'a period that has not ended is followed by another' });
    expect(await written([period(on(1943), on(1955)), period(on(1950), on(1960))])).toEqual({ fault: 'two periods overlap' });
    expect(await written([period(on(2999), null)])).toMatchObject({ fault: expect.any(String) });
    expect(await conditionsOf(pool, PLACE, PLACE_RUINED)).toEqual([]);
  });

  it('refuses to mark the place gone while its ruin is still open, and takes it once the ruin ended', async () => {
    await written([period(on(1943), null)]);
    const gone = (year = 1961) => inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      return setPlaceStanding(client, locked!.lock, { gone: true, end: { until: on(year), ending: 'demolished' } }, curator);
    });
    expect(await gone()).toEqual({
      stranded: 'This place has been in ruins since 1943. Those dates would leave its ruin outside the time it stood. Change or remove the ruin under Dates first',
    });
    expect(await standing()).toMatchObject([{ ended: false }]);
    await written([period(on(1943), on(1959))]);
    expect(await gone(1950)).toEqual({
      stranded: 'This place stood in ruins from 1943 until 1959. Those dates would leave its ruin outside the time it stood. Change or remove the ruin under Dates first',
    });
    expect(await gone()).toBeNull();
  });

  it('is written by writeConditions alone, never as a list of standing periods', async () => {
    await expect(inTransaction(async (client) => {
      const locked = await lockExperience(client, PLACE);
      await writePlacePeriods(client, locked!.lock, 'ruined', [period(on(1943), null)], { sourceId: CURATOR_SOURCE_ID, decidedBy: curator });
    })).rejects.toThrow(/writeConditions/);
  });
});
