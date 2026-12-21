/**
 * A curator's word on whether a place still stands (#2649): written as the
 * curator's standing periods under the place's lock, compared with what the
 * curator saw, asked why from the reasons its answer offers, and logged. The
 * listing is another answer (`lifecycleController.test.ts`).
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
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceTimeRoutes } from '../../routes/experienceTimeRoutes.js';
import { answerStandingUnderLock } from './standingController.js';
import { answerFoundingUnderLock } from './placeFounding.js';

const postStanding = routeAt(experienceTimeRoutes, '/:id/standing', 'post');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;

const ADMIN = { id: 1, role: 'admin' as const };

/** The place as the lock finds it (`gone` before, the standing periods it holds), and as the write leaves it (`after`). */
function makeClient(gone: boolean, after: boolean = !gone, held: Record<string, unknown>[] = []) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    client: {
      query: vi.fn(async (sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> => {
        queries.push({ sql, params: params ?? [] });
        if (sql.includes(OBJECT_LOCK)) return { rows: [{ gone }] };
        if (sql.startsWith('SELECT gone FROM experiences')) return { rows: [{ gone: after }] };
        if (sql.includes('FROM place_periods WHERE experience_id')) return { rows: held };
        return { rows: [] };
      }),
      release: vi.fn(),
    },
  };
}

/** A standing period as `place_periods` holds it: standing since 2000, read off P571. */
const STOOD_ROW = {
  says: 'stood', from_year: 2000, from_month: null, from_day: null, from_span: null, from_circa: false, from_property: 'P571', from_statement: null,
  ended: false, until_year: null, until_month: null, until_day: null, until_span: null, until_circa: false, until_property: null, until_statement: null,
  ending: null, what: null, source_id: 4, decided_by: null,
};

const logOf = (queries: Array<{ sql: string; params: unknown[] }>) => queries.find(q => q.sql.includes('experience_curation_log'));

describe('setExperienceStanding', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedConnect.mockReset();
  });

  it('writes gone as the curator\'s end of the place\'s standing, under the lock, on the day and in the word given', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1 }] });
    const { client, queries } = makeClient(false);
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postStanding, { user: ADMIN, params: { id: '5' }, body: {
      answer: 'gone', until: { year: 2023, month: 6, day: 6 }, ending: 'destroyed',
      reasonCode: 'missing-from-rule', note: 'Breached on 6 June 2023', expected: { gone: false },
    } } as never, { json: vi.fn(), status: vi.fn().mockReturnThis() } as never);

    // The Kakhovka Dam with no period held: one that ended on 6 June 2023, destroyed,
    // written whole as the curator's (source 11), with who decided.
    const lock = queries.findIndex(q => q.sql.includes(OBJECT_LOCK));
    const write = queries.findIndex(q => q.sql.includes('INSERT INTO place_periods'));
    expect(write).toBeGreaterThan(lock);
    const [placeId, rows, sourceId, decidedBy] = queries[write].params;
    expect([placeId, sourceId, decidedBy]).toEqual([5, 11, ADMIN.id]);
    expect(JSON.parse(rows as string)).toEqual([expect.objectContaining({
      says: 'stood', ended: true, until_year: 2023, until_month: 6, until_day: 6, ending: 'destroyed',
    })]);
    // The source's held views of its standing are answered by this one, so none stays asked.
    expect(queries.findIndex(q => q.sql.includes('UPDATE record_period_questions q SET refused_at'))).toBeGreaterThan(write);
    expect(logOf(queries)?.params[2]).toBe('marked_lost');
    expect(logOf(queries)?.params[8]).toBe('missing-from-rule');
    expect(JSON.parse(logOf(queries)?.params[4] as string)).toMatchObject({
      gone: { old: false, new: true }, until: { year: 2023, month: 6, day: 6 }, ending: 'destroyed',
      note: 'Breached on 6 June 2023',
    });
  });

  it('refuses with a sentence an end that falls before the place began, and writes nothing', async () => {
    // The Cathedral of Christ the Saviour as rebuilt, standing since 2000: an end of 1931 is the
    // earlier church's, and the list it would make ends before it starts.
    const { client, queries } = makeClient(false, true, [STOOD_ROW]);
    mockedConnect.mockResolvedValue(client);
    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, {
      answer: 'gone', until: { year: 1931, month: 12, day: 5 }, reasonCode: 'missing-from-rule', expected: { gone: false },
    } as never);
    expect(outcome.refusal).toEqual({ status: 400, error: "That day does not fit the place's dates. Choose a day after it began, or none" });
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods') || q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('takes a gone place back with a reason of its own', async () => {
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { answer: 'stands', reasonCode: 'rebuilt', expected: { gone: true } });

    expect(outcome.result).toEqual({ experienceId: 5, gone: false });
    expect(logOf(queries)?.params[2]).toBe('state_restored');
  });

  it('corrects the end of a place already gone, asking why it differs from the source', async () => {
    // Nelson's Pillar, gone on its run's reading; the curator gives its day and word.
    const { client, queries } = makeClient(true, true);
    mockedConnect.mockResolvedValue(client);
    const correction = { answer: 'gone', until: { year: 1966, month: 3, day: 8 }, ending: 'destroyed', expected: { gone: true } } as const;

    expect((await answerStandingUnderLock(5, ADMIN.id, null, { ...correction, reasonCode: 'missing-from-rule' })).refusal)
      .toMatchObject({ status: 400 });
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods'))).toBe(false);

    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { ...correction, reasonCode: 'place-history' });
    expect(outcome.result).toEqual({ experienceId: 5, gone: true });
  });

  it('refuses an answer about a place that no longer looks as the curator saw it', async () => {
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false } });

    expect(outcome.refusal).toMatchObject({ status: 409, gone: true });
    expect(queries.some(q => q.sql.includes('place_periods'))).toBe(false);
    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
  });

  it('refuses an answer that changes nothing: a standing place that stands, a gone one gone again with nothing new', async () => {
    for (const [gone, answer] of [[false, 'stands'], [true, 'gone']] as const) {
      const { client, queries } = makeClient(gone, gone, [{ ...STOOD_ROW, ended: true }]);
      mockedConnect.mockResolvedValue(client);
      const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { answer, reasonCode: 'other', expected: { gone } });
      expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining('Already answered') });
      expect(logOf(queries)).toBeUndefined();
    }
  });

  it('takes a gone place\'s end back to a day not known', async () => {
    // Old St. Peter's Basilica read as ended in 1506, the year its successor was
    // begun over it: the curator knows it went, but not that it went then.
    const begun = { ...STOOD_ROW, from_year: 326, ended: true, until_year: 1506, until_property: 'P576', ending: 'demolished' };
    const { client, queries } = makeClient(true, true, [begun]);
    mockedConnect.mockResolvedValue(client);
    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { answer: 'gone', until: null, ending: null, reasonCode: 'place-history', expected: { gone: true } } as never);
    expect(outcome.result).toEqual({ experienceId: 5, gone: true });
    const write = queries.find(q => q.sql.includes('INSERT INTO place_periods'));
    expect(JSON.parse(write?.params[1] as string)).toEqual([expect.objectContaining({ ended: true, until_year: null, ending: null })]);
  });

  it('asks each answer\'s own reasons of the schema, and a day only of a gone answer', () => {
    const parse = (body: object) => postStanding.body!.safeParse({ expected: { gone: false }, ...body }).success;
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule' })).toBe(true);
    expect(parse({ answer: 'gone' })).toBe(false);
    expect(parse({ answer: 'stands', reasonCode: 'never-gone', until: { year: 2000, month: null, day: null } })).toBe(false);
    // The Colossus of Rhodes fell in 226 BC; no place ends on a day still ahead, or on 31 February.
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', until: { year: -226, month: null, day: null } })).toBe(true);
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', until: { year: 3000, month: null, day: null } })).toBe(false);
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', until: { year: 1966, month: 2, day: 31 } })).toBe(false);
    // A place does not close: a kind's standing does, as the Rodin Gallery closed as a museum in 2016.
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', ending: 'closed' })).toBe(false);
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', ending: 'closed', kindId: 2 })).toBe(true);
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', ending: 'closed', kindId: null })).toBe(false);
    // A kind is a row: one past the integer column's last is refused before any lookup.
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', kindId: 2147483647 })).toBe(true);
    expect(parse({ answer: 'gone', reasonCode: 'missing-from-rule', kindId: 2147483648 })).toBe(false);
  });

  it('takes a founding only with a founded answer, with the founding the curator saw, and never a kind\'s (#3174)', () => {
    const parse = (body: object) => postStanding.body!.safeParse(body).success;
    const saw = { gone: false, founded: { year: 1930, month: null, day: null, span: null, circa: false } };
    const day = { year: 1830, month: null, day: null };
    expect(parse({ answer: 'founded', founded: day, reasonCode: 'place-history', expected: saw })).toBe(true);
    // Null takes the founding off; the founding seen may be none.
    expect(parse({ answer: 'founded', founded: null, reasonCode: 'place-history', expected: saw })).toBe(true);
    expect(parse({ answer: 'founded', founded: day, reasonCode: 'place-history', expected: { gone: false, founded: null } })).toBe(true);
    expect(parse({ answer: 'founded', reasonCode: 'place-history', expected: saw })).toBe(false);
    expect(parse({ answer: 'founded', founded: day, reasonCode: 'place-history', expected: { gone: false } })).toBe(false);
    expect(parse({ answer: 'gone', founded: day, reasonCode: 'missing-from-rule', expected: saw })).toBe(false);
    expect(parse({ answer: 'founded', founded: day, reasonCode: 'place-history', kindId: 2, expected: saw })).toBe(false);
    expect(parse({ answer: 'founded', founded: { year: 3000, month: null, day: null }, reasonCode: 'place-history', expected: saw })).toBe(false);
  });

  it('takes a start only with a began answer, on a kind, with the start the curator saw (#3133)', () => {
    const parse = (body: object) => postStanding.body!.safeParse(body).success;
    const saw = { gone: false, began: null };
    const day = { year: 1966, month: null, day: null };
    // The Genbaku Dome a memorial since 1966, and since it was built again.
    expect(parse({ answer: 'began', began: day, kindId: 6, reasonCode: 'place-history', expected: saw })).toBe(true);
    expect(parse({ answer: 'began', began: null, kindId: 6, reasonCode: 'source-page', expected: { gone: false, began: { ...day, span: null, circa: false } } })).toBe(true);
    expect(parse({ answer: 'began', began: day, reasonCode: 'place-history', expected: saw })).toBe(false);
    expect(parse({ answer: 'began', began: day, kindId: 6, reasonCode: 'place-history', expected: { gone: false } })).toBe(false);
    expect(parse({ answer: 'began', kindId: 6, reasonCode: 'place-history', expected: saw })).toBe(false);
    expect(parse({ answer: 'stands', began: day, kindId: 6, reasonCode: 'place-history', expected: saw })).toBe(false);
    expect(parse({ answer: 'began', began: { year: 3000, month: null, day: null }, kindId: 6, reasonCode: 'place-history', expected: saw })).toBe(false);
  });

  it('writes a founding as the curator\'s, claims it, settles the held view and logs it as an edit (#3174)', async () => {
    // The Gemäldegalerie, its founding read as 1930: the curator gives 1830, from the place's history.
    const FOUNDED_ROW = { ...STOOD_ROW, says: 'founded', from_year: 1930 };
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 2 }] });
    const { client, queries } = makeClient(false, false, [FOUNDED_ROW]);
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postStanding, { user: ADMIN, params: { id: '5' }, body: {
      answer: 'founded', founded: { year: 1830, month: null, day: null }, reasonCode: 'place-history', note: 'Opened in the Altes Museum',
      expected: { gone: false, founded: { year: 1930, month: null, day: null, span: null, circa: false } },
    } } as never, { json: vi.fn(), status: vi.fn().mockReturnThis() } as never);

    const write = queries.findIndex(q => q.sql.includes('INSERT INTO place_periods'));
    const [placeId, rows, sourceId, decidedBy] = queries[write].params;
    expect([placeId, sourceId, decidedBy]).toEqual([5, 11, ADMIN.id]);
    expect(JSON.parse(rows as string)).toEqual([expect.objectContaining({ says: 'founded', ordinal: 1, from_year: 1830, ended: false })]);
    expect(queries.some(q => /UPDATE experiences[\s\S]*curated_fields = \(CASE WHEN 'founded' = ANY/.test(q.sql))).toBe(true);
    const settled = queries.find(q => q.sql.includes('UPDATE record_period_questions q SET refused_at'));
    expect(settled?.params).toEqual([5, ADMIN.id, 'founded', null]);
    expect(logOf(queries)?.params[2]).toBe('edited');
    expect(logOf(queries)?.params[8]).toBe('place-history');
    expect(JSON.parse(logOf(queries)?.params[4] as string)).toEqual({
      founded: {
        old: { year: 1930, month: null, day: null, span: null, circa: false },
        new: { year: 1830, month: null, day: null, span: null, circa: false },
      },
      note: 'Opened in the Altes Museum',
    });
  });

  it('refuses a founding that changes nothing, or one another curator changed first (#3174)', async () => {
    const FOUNDED_ROW = { ...STOOD_ROW, says: 'founded', from_year: 1830 };
    const saw = (year: number) => ({ founded: { year, month: null, day: null, span: null, circa: false } });
    for (const [given, seen, error] of [
      [{ year: 1830, month: null, day: null }, saw(1830), 'Already answered'],
      [null, saw(1930), 'Someone else changed the founding first'],
    ] as const) {
      const { client, queries } = makeClient(false, false, [FOUNDED_ROW]);
      mockedConnect.mockResolvedValue(client);
      const outcome = await answerFoundingUnderLock(5, ADMIN.id, null, { founded: given, reasonCode: 'place-history', expected: seen });
      expect(outcome.refusal).toMatchObject({ status: 409, error: expect.stringContaining(error) });
      expect(queries.some(q => q.sql.includes('INSERT INTO place_periods') || q.sql.includes('experience_curation_log'))).toBe(false);
      expect(queries.at(-1)?.sql).toBe('ROLLBACK');
    }
    // A founding asks a correction's reasons, never a gone answer's.
    expect((await answerFoundingUnderLock(5, ADMIN.id, null, { founded: null, reasonCode: 'missing-from-rule', expected: saw(1830) })).refusal)
      .toEqual({ status: 400, error: 'Choose a reason this answer offers' });
  });
});
