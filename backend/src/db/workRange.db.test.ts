import { afterAll, describe, expect, it } from 'vitest';
import type { PlaceDate } from '@tyr/shared/lifetime';
import { pool } from './index.js';
import { MADE_COLUMNS, madeBinds, madeJsonSql, madeParams } from './workColumns.js';

/**
 * The range a work is dated to, as its table holds it (#3354, ADR-0306),
 * against PostgreSQL: both ends read back as they were written, and an end the
 * writer would refuse is refused by the table. Every write is rolled back.
 */

const on = (year: number, rest: Partial<Omit<PlaceDate, 'year'>> = {}): PlaceDate =>
  ({ year, month: null, day: null, span: null, circa: false, ...rest });

/** What a work of these dates reads back as, or the constraint that refuses it. */
async function held(first: PlaceDate | null, until?: PlaceDate): Promise<unknown> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // The values as given, so that the table is asked and not `madeDateFrom`.
    const values = [...madeParams(first).slice(0, 5), ...madeParams(until ?? null).slice(0, 5)];
    const { rows: [row] } = await client.query<{ made: unknown }>(
      `INSERT INTO treasures (external_id, name, treasure_type, ${MADE_COLUMNS.join(', ')})
       VALUES ('Q9554354', 'The Last Supper of the fixture', 'painting', ${madeBinds(1).join(', ')})
       RETURNING ${madeJsonSql('treasures')} AS made`, values,
    );
    return row.made;
  } catch (error) {
    return (error as { constraint?: string }).constraint;
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

afterAll(async () => {
  await pool.end();
});

describe('the range a work is dated to', () => {
  it.each<[string, PlaceDate, PlaceDate]>([
    ['the Last Supper, 1494 to 1498', on(1494), on(1498)],
    ['the Venus de Milo, 150 to 125 BC', on(-150), on(-125)],
    ['Augustus of Prima Porta, across the eras', on(-20, { circa: true }), on(37, { circa: true })],
    ['the Iron Crown, between two centuries', on(400, { span: 'century' }), on(1000, { span: 'century' })],
    ['a century until a year within it', on(1501, { span: 'century' }), on(1590)],
  ])('reads back as written: %s', async (_name, first, until) => {
    expect(await held(first, until)).toEqual({ ...first, until });
  });

  it('reads back as one date where there is no last, and as none where there is no date', async () => {
    expect(await held(on(-196))).toEqual(on(-196));
    expect(await held(null)).toBeNull();
  });

  it.each<[string, PlaceDate | null, PlaceDate]>([
    ['a last date before the first', on(1498), on(1494)],
    ['one before the first across the eras', on(37), on(-20)],
    ['a last date with no first', null, on(1498)],
    ['a day of no month', on(1494), on(1498, { day: 30 })],
    ['a year zero', on(-20), on(0)],
  ])('refuses %s', async (_name, first, until) => {
    expect(await held(first, until)).toBe('treasures_made_until_ok');
  });
});
