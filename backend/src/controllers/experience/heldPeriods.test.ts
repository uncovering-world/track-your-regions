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
