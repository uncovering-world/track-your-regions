/**
 * A curator's word on whether a place still stands (#2649), a card's *gone* and
 * a correction of the standing in the Dates section (#3353): written as the
 * curator's standing periods under the place's lock, compared with what the
 * curator saw, asked why from the reasons its answer offers, and logged. The
 * listing is another answer (`lifecycleController.test.ts`).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => {
  const pool = { query: vi.fn(), connect: vi.fn() };
  return {
    pool,
    rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
      try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
    },
    inTransaction: async (work: (client: { query: (s: string) => unknown }) => Promise<unknown>) => {
      const client = await pool.connect();
      try { return await work(client); } catch (error) { await client.query('ROLLBACK'); throw error; }
    },
  };
});

import { pool } from '../../db/index.js';
import { OBJECT_LOCK } from '../../db/locks.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceTimeRoutes } from '../../routes/experienceTimeRoutes.js';
import { datedFactChangeBodySchema } from '../../types/index.js';
import { changeDatedFact } from './datedFactsController.js';
import { answerStandingUnderLock } from './standingController.js';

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

/** The days of a period as the Dates section read them. */
const on = (year: number) => ({ year, month: null, day: null, span: null, circa: false });

/** A correction of place 5's standing in the Dates section, by its body as the web sends it. */
const correct = (body: object) => changeDatedFact({
  params: { id: 5 }, caller: ADMIN as Express.User, body: datedFactChangeBodySchema.parse({ act: 'change', fact: 'stood', ...body }),
});

const logOf = (queries: Array<{ sql: string; params: unknown[] }>) => queries.find(q => q.sql.includes('experience_curation_log'));

describe('setExperienceStanding', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedConnect.mockReset();
  });

  it('writes a missing place\'s Lost as the curator\'s end of its standing, under the lock, on a day not known', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: 1 }] });
    const { client, queries } = makeClient(false);
    mockedConnect.mockResolvedValue(client);

    await answerRoute(postStanding, { user: ADMIN, params: { id: '5' }, body: {
      answer: 'gone', reasonCode: 'missing-from-rule', note: 'Breached on 6 June 2023', expected: { gone: false },
    } } as never, { json: vi.fn(), status: vi.fn().mockReturnThis() } as never);

    // The Kakhovka Dam with no period held: one that ended, written whole as
    // the curator's (source 11), with who decided.
    const lock = queries.findIndex(q => q.sql.includes(OBJECT_LOCK));
    const write = queries.findIndex(q => q.sql.includes('INSERT INTO place_periods'));
    expect(write).toBeGreaterThan(lock);
    const [placeId, rows, sourceId, decidedBy] = queries[write].params;
    expect([placeId, sourceId, decidedBy]).toEqual([5, 11, ADMIN.id]);
    expect(JSON.parse(rows as string)).toEqual([expect.objectContaining({ says: 'stood', ended: true, until_year: null, ending: null })]);
    // The source's held views of its standing are answered by this one, so none stays asked.
    expect(queries.findIndex(q => q.sql.includes('UPDATE record_period_questions q SET refused_at'))).toBeGreaterThan(write);
    expect(logOf(queries)?.params[2]).toBe('marked_lost');
    expect(logOf(queries)?.params[8]).toBe('missing-from-rule');
    expect(JSON.parse(logOf(queries)?.params[4] as string)).toMatchObject({
      gone: { old: false, new: true }, until: null, ending: null, note: 'Breached on 6 June 2023',
    });
  });

  it('writes the day and the word a correction gives, once and with one entry in the log', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 5, source_id: 1 }] });
    const { client, queries } = makeClient(false);
    mockedConnect.mockResolvedValue(client);

    // The dam holds no list: the section showed one period open since a date not known.
    await correct({
      seen: { from: null, ended: false, until: null }, period: { ended: true, until: { year: 2023, month: 6, day: 6 }, ending: 'destroyed' },
      reasonCode: 'missing-from-rule', note: 'Breached on 6 June 2023',
    });

    const writes = queries.filter(q => q.sql.includes('INSERT INTO place_periods'));
    expect(writes).toHaveLength(1);
    const [placeId, rows, sourceId, decidedBy] = writes[0].params;
    expect([placeId, sourceId, decidedBy]).toEqual([5, 11, ADMIN.id]);
    expect(JSON.parse(rows as string)).toEqual([expect.objectContaining({
      says: 'stood', ended: true, until_year: 2023, until_month: 6, until_day: 6, ending: 'destroyed',
    })]);
    expect(queries.some(q => q.sql.includes('UPDATE record_period_questions q SET refused_at'))).toBe(true);
    expect(queries.filter(q => q.sql.includes('experience_curation_log'))).toHaveLength(1);
    expect(logOf(queries)?.params[2]).toBe('marked_lost');
    expect(JSON.parse(logOf(queries)?.params[4] as string)).toEqual({
      gone: { old: false, new: true }, until: { year: 2023, month: 6, day: 6 }, ending: 'destroyed', note: 'Breached on 6 June 2023',
    });
  });

  it('refuses with a sentence an end that falls before the place began, and writes nothing', async () => {
    // The Cathedral of Christ the Saviour as rebuilt, standing since 2000: an end of 1931 is the
    // earlier church's, and the list it would make ends before it starts.
    const { client, queries } = makeClient(false, true, [STOOD_ROW]);
    mockedConnect.mockResolvedValue(client);
    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, {
      until: { year: 1931, month: 12, day: 5 }, reasonCode: 'missing-from-rule', expected: { gone: false },
    } as never);
    expect(outcome.refusal).toEqual({ status: 400, error: "That day does not fit the place's dates. Choose a day after it began, or none" });
    expect(queries.some(q => q.sql.includes('INSERT INTO place_periods') || q.sql.includes('experience_curation_log'))).toBe(false);
    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
  });

  it('takes a gone place back with a reason of its own', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 5, source_id: 1 }] });
    const { client, queries } = makeClient(true, false, [{ ...STOOD_ROW, ended: true }]);
    mockedConnect.mockResolvedValue(client);

    await correct({ seen: { from: on(2000), ended: true, until: null }, period: { ended: false, until: null }, reasonCode: 'rebuilt' });

    expect(logOf(queries)?.params[2]).toBe('state_restored');
    expect(JSON.parse(logOf(queries)?.params[4] as string)).toEqual({ gone: { old: true, new: false }, until: null, ending: null });
  });

  it('refuses an answer about a place that no longer looks as the curator saw it', async () => {
    const { client, queries } = makeClient(true);
    mockedConnect.mockResolvedValue(client);

    const outcome = await answerStandingUnderLock(5, ADMIN.id, null, { reasonCode: 'missing-from-rule', expected: { gone: false } });

    expect(outcome.refusal).toMatchObject({ status: 409, gone: true });
    expect(queries.some(q => q.sql.includes('place_periods'))).toBe(false);
    expect(queries.some(q => q.sql === 'ROLLBACK')).toBe(true);
  });

  it('refuses an answer that changes nothing: a standing place that stands, a gone one gone again with nothing new', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 5, source_id: 1 }] });
    const nothing = expect.stringContaining('Already answered');
    // A run's reading that it stands is no less an answer than a curator's.
    const standing = makeClient(false, false, [STOOD_ROW]);
    mockedConnect.mockResolvedValue(standing.client);
    const stands = { ended: false, until: null };
    await expect(correct({ seen: { from: on(2000), ...stands }, period: stands, reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 409, message: nothing });
    expect(logOf(standing.queries)).toBeUndefined();

    const gone = makeClient(true, true, [{ ...STOOD_ROW, ended: true, source_id: 11, decided_by: 1 }]);
    mockedConnect.mockResolvedValue(gone.client);
    const ended = { ended: true, until: null, ending: null };
    await expect(correct({ seen: { from: on(2000), ...ended }, period: ended, reasonCode: 'other' }))
      .rejects.toMatchObject({ statusCode: 409, message: nothing });
    expect((await answerStandingUnderLock(5, ADMIN.id, null, { reasonCode: 'other', expected: { gone: true } })).refusal)
      .toMatchObject({ status: 409, error: nothing });
    expect(logOf(gone.queries)).toBeUndefined();
  });

  it('makes a run\'s end the curator\'s where it is saved as it was, with its precision and its source', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 5, source_id: 1 }] });
    const { client, queries } = makeClient(true, true, [{ ...STOOD_ROW, ended: true, until_year: 2016, until_circa: true, until_property: 'P576' }]);
    mockedConnect.mockResolvedValue(client);
    const about2016 = { ...on(2016), circa: true };
    await correct({
      seen: { from: on(2000), ended: true, until: about2016 }, period: { ended: true, until: { year: 2016, month: null, day: null } }, reasonCode: 'source-page',
    });
    const write = queries.find(q => q.sql.includes('INSERT INTO place_periods'))!;
    expect(write.params[2]).toBe(11);
    expect(JSON.parse(write.params[1] as string)).toEqual([expect.objectContaining({
      from_year: 2000, from_property: 'P571', until_year: 2016, until_circa: true, until_property: 'P576',
    })]);
  });

  it('takes a gone place\'s end back to a day not known', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ id: 5, source_id: 1 }] });
    // Old St. Peter's Basilica read as ended in 1506, the year its successor was
    // begun over it: the curator knows it went, but not that it went then.
    const begun = { ...STOOD_ROW, from_year: 326, ended: true, until_year: 1506, until_property: 'P576', ending: 'demolished' };
    const { client, queries } = makeClient(true, true, [begun]);
    mockedConnect.mockResolvedValue(client);
    await correct({
      seen: { from: on(326), ended: true, until: on(1506), ending: 'demolished' }, period: { ended: true, until: null, ending: null }, reasonCode: 'place-history',
    });
    const write = queries.find(q => q.sql.includes('INSERT INTO place_periods'));
    expect(JSON.parse(write?.params[1] as string)).toEqual([expect.objectContaining({ from_year: 326, ended: true, until_year: null, ending: null })]);
  });

  it('takes of a missing place\'s Lost a reason a gone answer offers, and no day, word or kind', () => {
    const parse = (body: object) => postStanding.body!.safeParse({ answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false }, ...body });
    expect(parse({}).success).toBe(true);
    for (const refused of [{ reasonCode: undefined }, { reasonCode: 'never-gone' }, { answer: 'stands' }]) expect(parse(refused).success).toBe(false);
    for (const more of [{ until: { year: 1966, month: null, day: null } }, { ending: 'destroyed' }, { kindId: 2 }]) expect(parse(more).success).toBe(false);
  });
});
