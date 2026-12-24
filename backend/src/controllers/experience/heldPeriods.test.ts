/**
 * A curator's answer to a source's view of a place's time its run held back
 * (#2649): a yes writes the source's list, as it stands or with the day or
 * word the curator gave; a no keeps what readers see and is not asked again
 * until the source says something else.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

import { pool } from '../../db/index.js';
import { OBJECT_LOCK } from '../../db/locks.js';
import type { SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { keyOfUse } from '@tyr/shared/lifetime';
import { answeredList, answerHeldPeriodUnderLock } from './heldPeriods.js';

const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
const CURATOR = 7;
const ASKED_AT = '2026-11-20T10:00:00.123Z';

const on = (year: number, month: number | null = null, day: number | null = null, property = 'P571'): SourcedDate =>
  ({ year, month, day, span: null, circa: false, property, statement: null });

/** Frick Madison: opened as a museum on 18 March 2021, closed on 3 March 2024 by the source's view. */
const FRICK: SourcedPeriod[] = [{ from: on(2021, 3, 18, 'P1619'), ended: true, until: on(2024, 3, 3, 'P3999'), ending: 'closed', what: null }];
const FRICK_ROW = {
  says: 'stood', from_year: 2021, from_month: 3, from_day: 18, from_span: null, from_circa: false, from_property: 'P1619', from_statement: null,
  ended: true, until_year: 2024, until_month: 3, until_day: 3, until_span: null, until_circa: false, until_property: 'P3999', until_statement: null,
  ending: 'closed', what: null, source_id: 2, decided_by: null,
};

describe('answeredList', () => {
  it('writes the source\'s list as it stands where the curator gave nothing of their own', () => {
    expect(answeredList(FRICK, {})).toEqual({ periods: FRICK, changed: false });
  });

  it('writes the curator\'s day or word on the last end, as a list of their own', () => {
    // The Kakhovka Dam, ended by its source with no word: destroyed, on 6 June 2023.
    const dam: SourcedPeriod[] = [{ from: on(1956), ended: true, until: null, ending: null, what: null }];
    const answered = answeredList(dam, { until: { year: 2023, month: 6, day: 6 }, ending: 'destroyed' });
    expect(answered?.changed).toBe(true);
    expect(answered?.periods).toEqual([expect.objectContaining({ ended: true, ending: 'destroyed', until: expect.objectContaining({ year: 2023, month: 6, day: 6 }) })]);
  });

  it('refuses an end given for a list that does not end, and an opening for one that does', () => {
    const open: SourcedPeriod[] = [{ from: on(1900), ended: false, until: null, ending: null, what: null }];
    expect(answeredList(open, { until: { year: 2000, month: null, day: null } })).toBeNull();
    expect(answeredList(FRICK, { from: { year: 2021, month: null, day: null } })).toBeNull();
    expect(answeredList([], { ending: 'destroyed' })).toBeNull();
  });

  it('keeps an opening one where the curator gives its day: a museum its source opens in 2027 opened in 2025 (#3355)', () => {
    const ahead = (property: string): SourcedPeriod[] => [{ from: { ...on(2027), property }, ended: false, until: null, ending: null, what: null }];
    const opened = (property: string) => answeredList(ahead(property), { from: { year: 2025, month: null, day: null } })?.periods[0].from;
    expect(opened('P1619')).toEqual({ ...on(2025), property: 'P1619', statement: null });
    expect(opened('P571')).toEqual({ ...on(2025), property: null, statement: null });
  });

  it('takes both days a curator gives a past position, and no ending, nor an end not known (#2893)', () => {
    // The Arch of Neutrality's old site: from 12 December 1998 until 2010, which a curator reads as 2011.
    const arch: SourcedPeriod[] = [{ from: on(1998, 12, 12), ended: true, until: on(2010), ending: null, what: null, at: { lat: 37.9369, lon: 58.38 } }];
    const answered = answeredList(arch, { from: { year: 1998, month: 12, day: null }, until: { year: 2011, month: null, day: null } }, 'sited');
    expect(answered?.changed).toBe(true);
    expect(answered?.periods).toEqual([expect.objectContaining({
      from: expect.objectContaining({ year: 1998, month: 12, day: null }), until: expect.objectContaining({ year: 2011 }),
      at: { lat: 37.9369, lon: 58.38 },
    })]);
    expect(answeredList(arch, { ending: 'demolished' }, 'sited')).toBeNull();
    expect(answeredList(arch, { until: null }, 'sited')).toBeNull();
    // Any other ended list still takes no opening.
    expect(answeredList(arch, { from: { year: 1999, month: null, day: null } }, 'stood')).toBeNull();
  });
});

function makeClient(open: boolean) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    client: {
      query: vi.fn(async (sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> => {
        queries.push({ sql, params: params ?? [] });
        if (sql.includes(OBJECT_LOCK)) return { rows: [{ id: 5 }] };
        if (sql.includes('SELECT m.kind_id, m.source_id')) return { rows: open ? [{ kind_id: 2, source_id: 2 }] : [] };
        // The place's memberships, which kind 2 alone offers it in (#3093).
        if (sql.includes('AS dated')) return { rows: open ? [{ kind_id: 2, dated: true }] : [] };
        if (sql.includes('FROM record_periods') && sql.trim().startsWith('SELECT')) return { rows: [FRICK_ROW] };
        if (sql.startsWith('SELECT gone FROM experiences')) return { rows: [{ gone: false }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    },
  };
}

const ANSWER = {
  recordId: 31, ofMembership: true, says: 'stood', regionId: undefined, note: undefined,
  expected: { askedAt: ASKED_AT },
} as const;

describe('answerHeldPeriodUnderLock', () => {
  beforeEach(() => mockedConnect.mockReset());

  it('writes the source\'s list as the source\'s, decided by the curator, and stops asking', async () => {
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...ANSWER, answer: 'yes', reasonCode: 'own-website' });

    expect(outcome.result).toEqual({ experienceId: 5, gone: false, ruinWritten: null });
    const write = queries.find(q => q.sql.includes('INSERT INTO place_periods'));
    // The membership's own list (kind 2), the source's (2), with who decided.
    expect(write?.params.slice(0, 5)).toEqual([5, expect.any(String), 2, CURATOR, 2]);
    expect(queries.some(q => q.sql.includes('DELETE FROM record_period_questions'))).toBe(true);
    const log = queries.find(q => q.sql.includes('experience_curation_log'));
    expect(log?.params[2]).toBe('held_period_answered');
  });

  it('keeps what readers see on a no, and writes no period', async () => {
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...ANSWER, answer: 'no', reasonCode: 'own-website' });

    expect(queries.some(q => q.sql.includes('SET refused_at = clock_timestamp()'))).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods'))).toBe(false);
  });

  it('refuses a card the source has said something else on since, or another curator answered', async () => {
    const { client, queries } = makeClient(false);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...ANSWER, answer: 'yes', reasonCode: 'own-website' });

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
    expect(queries.some(q => q.sql.includes('experience_curation_log'))).toBe(false);
  });

  it('refuses with a sentence a day that breaks the list\'s order, and writes nothing', async () => {
    // Frick Madison opened on 18 March 2021: a closing given as 2020 ends before it opened.
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...ANSWER, answer: 'yes', reasonCode: 'own-website', until: { year: 2020, month: null, day: null },
    });

    expect(outcome.refusal).toEqual({ status: 400, error: "That day does not fit the place's other dates. Choose another day" });
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods') || q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('refuses a reason the answer does not offer, before anything is read', async () => {
    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...ANSWER, answer: 'yes', reasonCode: 'never-gone' });
    expect(outcome.refusal).toMatchObject({ status: 400 });
    expect(mockedConnect).not.toHaveBeenCalled();
  });

  it('offers a past position its own reasons, and a list of dates none of them (#2893)', async () => {
    const sited = { ...ANSWER, ofMembership: false, says: 'sited' } as const;
    expect((await answerHeldPeriodUnderLock(5, CURATOR, null, { ...sited, answer: 'no', reasonCode: 'never-gone' })).refusal)
      .toMatchObject({ status: 400 });
    expect((await answerHeldPeriodUnderLock(5, CURATOR, null, { ...ANSWER, answer: 'no', reasonCode: 'same-spot' })).refusal)
      .toMatchObject({ status: 400 });
    expect(mockedConnect).not.toHaveBeenCalled();
  });
});

describe('answerHeldPeriodUnderLock on a place\'s uses (#3133)', () => {
  beforeEach(() => mockedConnect.mockReset());

  // The museum, Archaeology's type of the museum class, a use the run names as it names the mosque.
  const MUSEUM = 'museum';
  /** A use as the record holds it, read from its class: a type of a kind. */
  const useRow = (what: string, item: string, from: number, until: number | null) => ({
    says: 'used', from_year: from, from_month: null, from_day: null, from_span: null, from_circa: false, from_property: 'P31',
    from_statement: null, ended: until !== null, until_year: until, until_month: null, until_day: null, until_span: null,
    until_circa: false, until_property: until !== null ? 'P31' : null, until_statement: null, ending: null, what, use_class: item,
    lat: null, lon: null,
  });
  // Hagia Sophia as a record holds it: a mosque from 1453 until 1931, a museum from 1935 until 2020, a mosque
  // since 2020, and the upper gallery's museum since 2024.
  const HAGIA_SOPHIA = [
    useRow('mosque', 'Q32815', 1453, 1931), useRow(MUSEUM, 'Q33506', 1935, 2020),
    useRow('mosque', 'Q32815', 2020, null), useRow(MUSEUM, 'Q33506', 2024, null),
  ];

  /** The end of a use no source names, as a source's record or the place holds it: the Registan's of 1420. */
  const unnamedEnd = (until: number) => ({ ...useRow('', '', 0, until), from_year: null, from_property: null, what: null, use_class: null });
  /** A row's use as the card names it (`keyOfUse`). */
  const keyOf = (row: Record<string, unknown>) => {
    const day = (year: unknown) => (year == null ? null : { year: year as number, month: null, day: null, span: null, circa: false });
    return keyOfUse({
      what: row.what as string | null, useClass: (row.use_class as string | null) ?? undefined, ended: row.ended as boolean,
      from: day(row.from_year), until: day(row.until_year),
    });
  };
  /** The card's answer to each use the place holds, as it showed them. */
  const said = (rows: Record<string, unknown>[], keep: boolean[]) => rows.map((row, index) => ({ use: keyOf(row), keep: keep[index] }));

  /**
   * A client over one place: the uses it holds (`place`), each record's uses
   * by its id (`records`, record 31 the one answered), and the other records
   * whose uses are asked of it (`asked`).
   */
  function usesClient(
    { place = [], records = { 31: HAGIA_SOPHIA }, asked = [] }:
      { place?: Record<string, unknown>[]; records?: Record<number, Record<string, unknown>[]>; asked?: number[] } = {},
  ) {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    return {
      queries,
      client: {
        query: vi.fn(async (sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> => {
          queries.push({ sql, params: params ?? [] });
          if (sql.includes(OBJECT_LOCK)) return { rows: [{ id: 5 }] };
          if (sql.includes('SELECT m.kind_id, m.source_id')) return { rows: [{ kind_id: 3, source_id: 4 }] };
          if (sql.includes('SELECT q.record_id FROM record_period_questions')) return { rows: asked.map((id) => ({ record_id: id })) };
          if (sql.includes('FROM record_periods') && sql.trim().startsWith('SELECT')) return { rows: records[params?.[0] as number] ?? [] };
          if (sql.includes('FROM place_periods WHERE experience_id')) {
            return { rows: place.map((row) => ({ ...row, source_id: 4, decided_by: null, proposal_id: null })) };
          }
          if (sql.startsWith('SELECT gone FROM experiences')) return { rows: [{ gone: false }] };
          return { rows: [] };
        }),
        release: vi.fn(),
      },
    };
  }

  const USES = {
    recordId: 31, ofMembership: false, says: 'used', regionId: undefined, note: undefined, reasonCode: 'place-history',
    expected: { askedAt: ASKED_AT },
  } as const;
  const CHURCH = { what: 'church', from: { year: 537, month: null, day: null }, until: { year: 1453, month: 5, day: 29 } };
  const written = (queries: Array<{ sql: string; params: unknown[] }>) => queries.find((q) => q.sql.includes('INSERT INTO place_periods'));
  const logged = (queries: Array<{ sql: string; params: unknown[] }>) => {
    const details = queries.find((q) => q.sql.includes('experience_curation_log'))?.params[4];
    return (typeof details === 'string' ? JSON.parse(details) : details) as Record<string, unknown>;
  };

  it('writes the uses said yes to and those added, in time order, as the place\'s list, the curator\'s', async () => {
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...USES, answer: 'yes', uses: { current: [], confirmed: [2, 0, 1], added: [CHURCH] },
    });

    expect(outcome.result).toEqual({ experienceId: 5, gone: false, ruinWritten: null });
    const write = written(queries);
    // The place's own list (no kind), the curator's source, decided by the curator.
    expect(write?.params.slice(2, 5)).toEqual([11, CURATOR, null]);
    const rows = JSON.parse(write?.params[1] as string) as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.what, row.use_class, row.from_year, row.until_year])).toEqual([
      ['church', null, 537, 1453], ['mosque', 'Q32815', 1453, 1931], [MUSEUM, 'Q33506', 1935, 2020], ['mosque', 'Q32815', 2020, null],
    ]);
    expect(queries.some((q) => q.sql.includes('DELETE FROM record_period_questions'))).toBe(true);
    expect(logged(queries)).toMatchObject({
      answer: 'yes', says: 'used',
      uses: {
        kept: [], takenOff: [],
        confirmed: [
          { what: 'mosque', item: 'Q32815', from: 1453, until: 1931 }, { what: MUSEUM, item: 'Q33506', from: 1935, until: 2020 },
          { what: 'mosque', item: 'Q32815', from: 2020, until: null },
        ],
        refused: [{ what: MUSEUM, item: 'Q33506', from: 2024, until: null }],
        added: [CHURCH],
      },
    });
  });

  it('keeps the end of use another source read, which the curator kept: the Registan\'s 1420 beside a museum since 1950', async () => {
    const REGISTAN = [useRow(MUSEUM, 'Q33506', 1950, null)];
    const place = [unnamedEnd(1420)];
    const { client, queries } = usesClient({ place, records: { 31: REGISTAN } });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: said(place, [true]), confirmed: [0], added: [] } });

    expect(outcome.result).toBeDefined();
    const rows = JSON.parse(written(queries)?.params[1] as string) as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.what, row.from_year, row.until_year])).toEqual([[null, null, 1420], [MUSEUM, 1950, null]]);
  });

  it('refuses an answer that does not say yes or no to every use the place holds, and writes nothing', async () => {
    // An old card, which never showed the Registan's end of 1420, answers as if the place held none.
    const { client, queries } = usesClient({ place: [unnamedEnd(1420)], records: { 31: [useRow(MUSEUM, 'Q33506', 1950, null)] } });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0], added: [] } });

    expect(outcome.refusal).toEqual({ status: 409, error: "The place's uses or the source's have changed since. Reload to see them" });
    expect(written(queries)).toBeUndefined();
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('refuses a yes or no to a use the place no longer holds, though the list is as long, and writes nothing', async () => {
    // The card showed the Registan's end of 1420; another curator has since put an end of 1500 in its place.
    const { client, queries } = usesClient({ place: [unnamedEnd(1500)], records: { 31: [useRow(MUSEUM, 'Q33506', 1950, null)] } });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...USES, answer: 'yes', uses: { current: said([unnamedEnd(1420)], [false]), confirmed: [0], added: [] },
    });

    expect(outcome.refusal).toEqual({ status: 409, error: "The place's uses or the source's have changed since. Reload to see them" });
    expect(written(queries)).toBeUndefined();
    expect(queries.some((q) => q.sql.includes('DELETE FROM place_periods'))).toBe(false);
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('takes off a use the place holds where the curator says no to it, and settles the source\'s view where none is left', async () => {
    const place = [unnamedEnd(1420)];
    const { client, queries } = usesClient({ place, records: { 31: [useRow(MUSEUM, 'Q33506', 1950, null)] } });
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: said(place, [false]), confirmed: [], added: [] } });

    expect(written(queries)).toBeUndefined();
    expect(queries.some((q) => q.sql.includes('DELETE FROM place_periods'))).toBe(true);
    // An empty list is no curator's: the view is refused, so the next run does not ask it again.
    expect(queries.some((q) => q.sql.includes('SET refused_at = clock_timestamp()') && q.params[0] === 31)).toBe(true);
  });

  it('keeps the church a curator added on one source\'s question when answering another\'s', async () => {
    // Two memberships ask Hagia Sophia's uses: the first answer added the church and kept the mosque until 1931;
    // the second source names the mosque until 1931 and a museum from 1935 until 2020.
    const CHURCH_ROW = { ...useRow('church', '', 537, 1453), use_class: null };
    const place = [CHURCH_ROW, useRow('mosque', 'Q32815', 1453, 1931)];
    const SECOND = [useRow('mosque', 'Q32815', 1453, 1931), useRow(MUSEUM, 'Q33506', 1935, 2020)];
    const { client, queries } = usesClient({ place, records: { 31: SECOND } });
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: said(place, [true, true]), confirmed: [0, 1], added: [] } });

    const rows = JSON.parse(written(queries)?.params[1] as string) as Array<Record<string, unknown>>;
    // The mosque the place already holds is written once.
    expect(rows.map((row) => [row.what, row.from_year, row.until_year])).toEqual([
      ['church', 537, 1453], ['mosque', 1453, 1931], [MUSEUM, 1935, 2020],
    ]);
  });

  it('settles another source\'s question whose every use the list now holds, and keeps one that holds another', async () => {
    const SETTLED = [useRow('mosque', 'Q32815', 1453, 1931), useRow(MUSEUM, 'Q33506', 1935, 2020)];
    const OPEN = [useRow(MUSEUM, 'Q33506', 2024, null)];
    // Source A's unnamed end of use, which the curator never answered: no named use makes it settled.
    const UNNAMED = [unnamedEnd(1420)];
    const { client, queries } = usesClient({ records: { 31: HAGIA_SOPHIA, 32: SETTLED, 33: OPEN, 34: UNNAMED }, asked: [32, 33, 34] });
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0, 1, 2], added: [] } });

    const refused = queries.filter((q) => q.sql.includes('SET refused_at = clock_timestamp()')).map((q) => q.params[0]);
    expect(refused).toEqual([32]);
  });

  it('settles another source\'s unnamed end of use once the list keeps it: the Registan\'s 1420', async () => {
    const place = [unnamedEnd(1420)];
    const { client, queries } = usesClient({
      place, records: { 31: [useRow(MUSEUM, 'Q33506', 1950, null)], 34: [unnamedEnd(1420)] }, asked: [34],
    });
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: said(place, [true]), confirmed: [0], added: [] } });

    const refused = queries.filter((q) => q.sql.includes('SET refused_at = clock_timestamp()')).map((q) => q.params[0]);
    expect(refused).toEqual([34]);
  });

  it('logs each use the place held, kept or taken off, and leaves out of the refused a source\'s use the place holds', async () => {
    const place = [unnamedEnd(1420), useRow('mosque', 'Q32815', 1453, 1931)];
    const SOURCE = [useRow('mosque', 'Q32815', 1453, 1931), useRow(MUSEUM, 'Q33506', 1935, 2020)];
    const { client, queries } = usesClient({ place, records: { 31: SOURCE } });
    mockedConnect.mockResolvedValue(client);

    // The curator keeps the mosque on the place's row, takes the end of 1420 off and says yes to the museum.
    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: said(place, [false, true]), confirmed: [1], added: [] } });

    expect(logged(queries).uses).toEqual({
      kept: [{ what: 'mosque', item: 'Q32815', from: 1453, until: 1931 }],
      takenOff: [{ what: null, item: null, from: null, until: 1420 }],
      confirmed: [{ what: MUSEUM, item: 'Q33506', from: 1935, until: 2020 }],
      refused: [],
      added: [],
    });
  });

  it('writes an unnamed end of use answered yes on the dates card: the Registan\'s 1420, as the source\'s', async () => {
    const { client, queries } = usesClient({ records: { 31: [unnamedEnd(1420)] } });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes' });

    expect(outcome.result).toBeDefined();
    const write = written(queries);
    expect(write?.params.slice(2, 4)).toEqual([4, CURATOR]);
    const rows = JSON.parse(write?.params[1] as string) as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.what, row.from_year, row.until_year])).toEqual([[null, null, 1420]]);
    expect(logged(queries)).not.toHaveProperty('uses');
  });

  it('refuses a bare yes to a list that names uses, and uses on one that names none, writing nothing', async () => {
    const named = usesClient();
    mockedConnect.mockResolvedValue(named.client);
    expect((await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes' })).refusal)
      .toEqual({ status: 400, error: "This place's uses are asked one by one. Answer each of them: reload to see them" });
    expect(written(named.queries)).toBeUndefined();

    const unnamed = usesClient({ records: { 31: [unnamedEnd(1420)] } });
    mockedConnect.mockResolvedValue(unnamed.client);
    expect((await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0], added: [] } })).refusal)
      .toEqual({ status: 400, error: 'Neither this source nor the place names a use. Answer its dates: reload to see them' });
    expect(written(unnamed.queries)).toBeUndefined();
  });

  it('refuses a dates yes to another source\'s unnamed end where the place holds named uses, so none is replaced unseen', async () => {
    // A curator confirmed Hagia Sophia's mosque from 1453 until 1931; another source reads only an end of use of 1420.
    const { client, queries } = usesClient({ place: [useRow('mosque', 'Q32815', 1453, 1931)], records: { 31: [unnamedEnd(1420)] } });
    mockedConnect.mockResolvedValue(client);

    expect((await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes' })).refusal)
      .toEqual({ status: 400, error: "This place's uses are asked one by one. Answer each of them: reload to see them" });
    expect(written(queries)).toBeUndefined();
    expect(queries.some((q) => q.sql.includes('DELETE FROM place_periods'))).toBe(false);
  });

  it('answers that end use by use beside the mosque the place holds: the mosque kept, the 1420 end confirmed', async () => {
    const place = [useRow('mosque', 'Q32815', 1453, 1931)];
    const { client, queries } = usesClient({ place, records: { 31: [unnamedEnd(1420)] } });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...USES, answer: 'yes', uses: { current: said(place, [true]), confirmed: [0], added: [] },
    });

    expect(outcome.result).toBeDefined();
    const rows = JSON.parse(written(queries)?.params[1] as string) as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.what, row.from_year, row.until_year])).toEqual([[null, null, 1420], ['mosque', 1453, 1931]]);
  });

  it('refuses an added use none the card offers beside the uses it shows, and writes nothing', async () => {
    // Hagia Sophia's card shows a place of worship's uses: a bridge is none of them.
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...USES, answer: 'yes', uses: { current: [], confirmed: [0], added: [{ ...CHURCH, what: 'bridge' }] },
    });

    expect(outcome.refusal).toEqual({ status: 400, error: 'That use is none of those offered beside these uses. Reload to see them' });
    expect(written(queries)).toBeUndefined();
  });

  it('refuses a list of more uses than an answer can name, and writes nothing', async () => {
    // Not an item: a place holding 100 uses, every other year from 1801, kept, and a church added before them.
    const place = Array.from({ length: 100 }, (_, at) => useRow('mosque', 'Q32815', 1801 + 2 * at, 1802 + 2 * at));
    const { client, queries } = usesClient({ place });
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, {
      ...USES, answer: 'yes', uses: { current: said(place, place.map(() => true)), confirmed: [], added: [CHURCH] },
    });

    expect(outcome.refusal).toEqual({ status: 400, error: 'A place holds at most 100 uses. Say no to some, or add fewer' });
    expect(written(queries)).toBeUndefined();
  });

  it('adds a span not in worship beside a place of worship\'s types', async () => {
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);
    const span = { what: MUSEUM, from: { year: 1931, month: null, day: null }, until: { year: 1934, month: null, day: null } };

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0], added: [span] } });

    expect(outcome.result).toBeDefined();
    const rows = JSON.parse(written(queries)?.params[1] as string) as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.what, row.from_year, row.until_year])).toEqual([['mosque', 1453, 1931], [MUSEUM, 1931, 1934]]);
  });

  it('refuses a use past the end of the source\'s list, and writes nothing', async () => {
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0, 4], added: [] } });

    expect(outcome.refusal).toEqual({ status: 409, error: "The place's uses or the source's have changed since. Reload to see them" });
    expect(queries.some((q) => /(INSERT INTO|DELETE FROM) place_periods/.test(q.sql) || q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('refuses an added use that ends before it starts, and writes nothing', async () => {
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);

    const backwards = { ...CHURCH, from: CHURCH.until, until: CHURCH.from };
    const outcome = await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'yes', uses: { current: [], confirmed: [0], added: [backwards] } });

    expect(outcome.refusal).toEqual({ status: 400, error: 'Those years do not fit: a use ends after it starts, and not in a year still ahead' });
    expect(written(queries)).toBeUndefined();
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('keeps what the place holds on a no, and logs no uses', async () => {
    const { client, queries } = usesClient();
    mockedConnect.mockResolvedValue(client);

    await answerHeldPeriodUnderLock(5, CURATOR, null, { ...USES, answer: 'no' });

    expect(queries.some((q) => q.sql.includes('SET refused_at = clock_timestamp()'))).toBe(true);
    expect(queries.some((q) => q.sql.includes('place_periods'))).toBe(false);
    expect(logged(queries)).not.toHaveProperty('uses');
  });
});
