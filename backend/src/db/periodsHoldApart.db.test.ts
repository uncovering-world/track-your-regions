import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { comesBefore, PLACE_STOOD, periodsFault, type PlaceDate, type PlacePeriod } from '@tyr/shared/lifetime';
import { pool } from './index.js';

/**
 * One rule holds the periods of a list apart, in every table that keeps lists
 * of periods (#3352, ADR-0283 decision 2): `periods_hold_apart()`, the twin of
 * `comesBefore` in `@tyr/shared/lifetime`. The same cases are written to each
 * table past its writer, so the schema's own refusal is what is asked. A table
 * of periods that comes without the rule fails the first two tests.
 *
 * Everything is written in one transaction that is never committed.
 */

const MUSEUM = 975301;
const SHRINE = 975302;

const on = (year: number, month: number | null = null, day: number | null = null): PlaceDate =>
  ({ year, month, day, span: null, circa: false });
const century = (year: number): PlaceDate => ({ ...on(year), span: 'century' });
const ended = (from: PlaceDate | null, until: PlaceDate | null): PlacePeriod => ({ from, ended: true, until });
const open = (from: PlaceDate | null): PlacePeriod => ({ from, ended: false, until: null });

/** Two periods of one list in the order it holds them, and whether they hold apart. */
const CASES: Array<[name: string, first: PlacePeriod, second: PlacePeriod, apart: boolean]> = [
  ['blown up in 1931, open again from 2000', ended(on(1883), on(1931, 12, 5)), open(on(2000)), true],
  ['stolen on a day nobody knows, back in 1995', ended(on(1892), null), open(on(1995)), true],
  ['gone from 1990, back on a day nobody knows', ended(on(1892), on(1990, 3, 18)), open(null), true],
  ['gone and back with no date known', ended(null, null), open(null), true],
  ['gone and back within 2010', ended(on(1900), on(2010)), open(on(2010)), true],
  ['until 1981, and again from 1958', ended(on(1939), on(1981)), open(on(1958)), false],
  ['until May 2010, and again from April 2010', ended(on(1900), on(2010, 5)), open(on(2010, 4)), false],
  ['still open, and followed by another', open(on(1883)), ended(on(2000), on(2004)), false],
  ['the later one first', ended(on(2000), on(2004)), ended(on(1990), on(1991)), false],
  ['the later one first, its end not known', ended(on(2000), null), ended(on(1990), on(1991)), false],
  ['from 2000, before one that ended by 1950', ended(on(2000), null), ended(null, on(1950)), false],
  ['until some year of the century of 1900, and from 1950', ended(on(1700), century(1900)), open(on(1950)), true],
];

interface PeriodTable { name: string; list: Record<string, unknown>; extra?: Record<string, unknown> }

let client: PoolClient;
let tables: PeriodTable[] = [];

const one = async (sql: string, values: unknown[] = []): Promise<number> =>
  (await client.query<{ id: number }>(sql, values)).rows[0].id;

const dates = (prefix: 'from' | 'until', date: PlaceDate | null) => ({
  [`${prefix}_year`]: date?.year ?? null, [`${prefix}_month`]: date?.month ?? null,
  [`${prefix}_day`]: date?.day ?? null, [`${prefix}_span`]: date?.span ?? null,
});

/** What the schema says to these periods of one list, written as given: null where it takes them, else the error's code. */
async function verdict({ name, list, extra }: PeriodTable, periods: readonly PlacePeriod[]): Promise<string | null> {
  await client.query('SAVEPOINT asked');
  try {
    for (const [index, period] of periods.entries()) {
      const row = {
        ...list, ...extra, ordinal: index + 1, ended: period.ended, ...dates('from', period.from), ...dates('until', period.until),
      };
      const columns = Object.keys(row);
      const places = columns.map((_, i) => '$' + (i + 1));
      await client.query(`INSERT INTO ${name} (${columns.join(', ')}) VALUES (${places.join(', ')})`, Object.values(row));
    }
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    return null;
  } catch (error) {
    return (error as { code: string }).code;
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT asked');
  }
}

beforeAll(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
  const source = await one("SELECT id FROM experience_sources WHERE name = 'Art Museums'");
  const kind = await one('SELECT kind_id AS id FROM experience_sources WHERE id = $1', [source]);
  for (const [id, name] of [[MUSEUM, 'Isabella Stewart Gardner Museum'], [SHRINE, 'Yasaka Shrine']]) {
    await client.query(
      'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-71.099, 42.338), 4326))', [id, name],
    );
  }
  const member = `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
    SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.id = $3 RETURNING id`;
  const record = await one(member, [MUSEUM, 'Q975301', source]);
  const site = await one(member, [MUSEUM, '975301', 1]);
  const work = await one("INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ('Q975301001', 'The Concert', 'painting', 'auto') RETURNING id");
  const link = await one("INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'auto') RETURNING id", [MUSEUM, work]);
  const relation = await one(`INSERT INTO experience_relations (from_id, to_id, relation, state, source_id, statement_property)
    VALUES ($1, $2, 'held_at', 'standing', $3, 'P276') RETURNING id`, [MUSEUM, SHRINE, source]);
  tables = [
    { name: 'place_periods', list: { experience_id: MUSEUM, kind_id: null, says: 'stood' }, extra: { source_id: source } },
    { name: 'place_periods', list: { experience_id: MUSEUM, kind_id: kind, says: 'stood' }, extra: { source_id: source } },
    { name: 'place_periods', list: { experience_id: MUSEUM, kind_id: null, says: 'ruined' }, extra: { source_id: source } },
    { name: 'place_periods', list: { experience_id: MUSEUM, kind_id: null, says: 'secular' }, extra: { source_id: source } },
    { name: 'record_periods', list: { record_id: record, of_membership: false, says: 'stood' } },
    { name: 'record_listings', list: { record_id: site }, extra: { source_id: 1 } },
    { name: 'record_danger_periods', list: { record_id: site }, extra: { source_id: 1 } },
    { name: 'experience_treasure_periods', list: { link_id: link }, extra: { source_id: source } },
    { name: 'experience_treasure_period_views', list: { link_id: link, source_id: source } },
    { name: 'experience_relation_periods', list: { relation_id: relation } },
  ];
});

afterAll(async () => {
  await client.query('ROLLBACK');
  client.release();
  await pool.end();
});

/** Every table that holds the period block, as the schema has it. */
const PERIOD_TABLES = `SELECT table_name AS name, bool_or(column_name = 'ordinal') AS listed,
    count(*) FILTER (WHERE column_name IN ('from_first', 'until_last') AND is_generated = 'ALWAYS')::int AS generated
  FROM information_schema.columns WHERE table_schema = 'public'
  GROUP BY table_name HAVING count(*) FILTER (WHERE column_name IN ('from_year', 'until_year', 'ended')) = 3 ORDER BY table_name`;

describe('every table of periods (#3352)', () => {
  it('generates the outer days of its dates', async () => {
    const { rows } = await client.query<{ name: string; generated: number }>(PERIOD_TABLES);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.generated !== 2).map((row) => row.name)).toEqual([]);
  });

  it('holds its lists apart by the one rule, and is asked the cases below', async () => {
    const { rows } = await client.query<{ name: string; listed: boolean }>(PERIOD_TABLES);
    const listed = rows.filter((row) => row.listed).map((row) => row.name).sort();
    const held = await client.query<{ name: string }>(
      `SELECT DISTINCT t.tgrelid::regclass::text AS name FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE p.proname = 'periods_hold_apart'`,
    );
    expect(held.rows.map((row) => row.name).sort()).toEqual(listed);
    expect([...new Set(tables.map((table) => table.name))].sort()).toEqual(listed);
  });

  it.each(CASES)('%s', async (_name, first, second, apart) => {
    expect(comesBefore(first, second)).toBe(apart);
    const verdicts: Record<string, string | null> = {};
    for (const table of tables) verdicts[JSON.stringify([table.name, table.list])] = await verdict(table, [first, second]);
    expect(verdicts).toEqual(Object.fromEntries(Object.keys(verdicts).map((name) => [name, apart ? null : '23P01'])));
  });

  it('asks every two periods of a list, not only neighbours, as the writers do', async () => {
    const list = [ended(on(1900), on(1990)), ended(null, null), open(on(1950))];
    expect(periodsFault(PLACE_STOOD, list, { year: 2026, month: 12, day: 23 })).toBe('two periods overlap');
    for (const table of tables) expect(await verdict(table, list), table.name).toBe('23P01');
  });
});

describe('what a place says of itself', () => {
  const says = (what: string): PeriodTable =>
    ({ name: 'place_periods', list: { experience_id: MUSEUM, kind_id: null, says: what }, extra: { source_id: 1 } });

  it.each(['used', 'closed'])('two periods that say %s may overlap', async (what) => {
    expect(await verdict(says(what), [open(on(537)), ended(on(1453), on(1931))])).toBeNull();
  });

  it('past positions hold apart in whichever order they are given', async () => {
    const sited = { ...says('sited'), extra: { source_id: 1, location: 'SRID=4326;POINT(58.38 37.93)' } };
    const [early, late] = [ended(on(1998), on(2003)), ended(on(2004), on(2010))];
    expect(await verdict(sited, [early, late])).toBeNull();
    expect(await verdict(sited, [late, early])).toBeNull();
    expect(await verdict(sited, [ended(on(1998), on(2005)), ended(on(2003), on(2010))])).toBe('23P01');
  });

  it('two lists of one place are two: its own standing, and its standing as a museum', async () => {
    const [own, museum] = tables;
    await client.query('SAVEPOINT own_first');
    await client.query(`INSERT INTO place_periods (experience_id, kind_id, says, ordinal, from_year, source_id)
      VALUES ($1, NULL, 'stood', 1, 1903, 1)`, [own.list.experience_id]);
    expect(await verdict(museum, [ended(on(1903), on(1940)), open(on(1950))])).toBeNull();
    await client.query('ROLLBACK TO SAVEPOINT own_first');
  });
});
