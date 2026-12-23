import { afterAll, describe, expect, it } from 'vitest';
import { latestDayOnEarth, periodOf, statedAfter, type PlaceDate } from '@tyr/shared/lifetime';
import { pool } from './index.js';

/**
 * The day arithmetic's two statements held to each other (#1719, ADR-0217):
 * `periodOf` in `@tyr/shared/lifetime`, by which the writers write a trip's
 * outer days, and its SQL twins `date_first()`, `date_last()`
 * and `current_day_index()`, by which the schema generates a period's and the
 * standing derivation reads today. A date the two count differently would be
 * refused by the schema as the writer writes it.
 */

const on = (year: number, rest: Partial<Omit<PlaceDate, 'year'>> = {}): PlaceDate =>
  ({ year, month: null, day: null, span: null, circa: false, ...rest });

/** The dates the catalogue holds, each at the precision its source gives. */
const DATES: Array<[string, PlaceDate]> = [
  ['Nelson\'s Pillar blown up, 8 March 1966', on(1966, { month: 3, day: 8 })],
  ['the Cathedral of Christ the Saviour consecrated, 1883', on(1883)],
  ['the cathedral blown up, December 1931', on(1931, { month: 12 })],
  ['Frick Madison closed, 3 March 2024', on(2024, { month: 3, day: 3 })],
  ['a leap day, 29 February 2000', on(2000, { month: 2, day: 29 })],
  ['Göbekli Tepe begun, c. 9500 BC to the millennium', on(-9500, { span: 'millennium', circa: true })],
  ['the Pons Sublicius, the 7th century BC', on(-700, { span: 'century' })],
  ['a museum founded in the 1880s', on(1880, { span: 'decade' })],
  ['the year 1 BC', on(-1)],
  ['the year AD 1', on(1)],
  ['the Odeon of Herodes Atticus destroyed, 267', on(267)],
];

afterAll(async () => {
  await pool.end();
});

describe('date_first() and date_last() are periodOf (#1719)', () => {
  it.each(DATES)('%s', async (_name, date) => {
    const { rows: [row] } = await pool.query<{ first: number; last: number }>(
      'SELECT date_first($1, $2, $3, $4) AS first, date_last($1, $2, $3, $4) AS last',
      [date.year, date.month, date.day, date.span],
    );
    expect(row).toEqual(periodOf(date));
  });

  it('gives no day for a date that is not known', async () => {
    const { rows: [row] } = await pool.query(
      'SELECT date_first(NULL, NULL, NULL, NULL) AS first, date_last(NULL, NULL, NULL, NULL) AS last',
    );
    expect(row).toEqual({ first: null, last: null });
  });
});

describe('current_day_index() is the latest day on Earth (#1719)', () => {
  it('counts the day it is at UTC+14 at the server\'s clock', async () => {
    const { rows: [row] } = await pool.query<{ today: number; at: Date }>('SELECT current_day_index() AS today, now() AS at');
    const day = latestDayOnEarth(row.at);
    expect(row.today).toBe(periodOf(on(day.year, { month: day.month, day: day.day })).first);
  });
});

describe('date_stated_after() is statedAfter (#3352)', () => {
  const PAIRS = DATES.flatMap(([, a]) => DATES.map(([, b]) => [a, b] as const));

  it('orders every two of the dates the same way', async () => {
    const { rows } = await pool.query<{ later: boolean }>(
      `SELECT date_stated_after((p.a ->> 'year')::int, (p.a ->> 'month')::smallint, (p.a ->> 'day')::smallint, p.a ->> 'span',
                                (p.b ->> 'year')::int, (p.b ->> 'month')::smallint, (p.b ->> 'day')::smallint, p.b ->> 'span') AS later
         FROM jsonb_to_recordset($1::jsonb) AS p(at int, a jsonb, b jsonb) ORDER BY p.at`,
      [JSON.stringify(PAIRS.map(([a, b], at) => ({ at, a, b })))],
    );
    expect(rows.map((row) => row.later)).toEqual(PAIRS.map(([a, b]) => statedAfter(a, b)));
  });

  it('says nothing of a date that is not known', async () => {
    const { rows: [row] } = await pool.query('SELECT date_stated_after(NULL, NULL, NULL, NULL, 1990, NULL, NULL, NULL) AS later');
    expect(row).toEqual({ later: null });
  });
});
