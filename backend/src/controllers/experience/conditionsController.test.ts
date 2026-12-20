/**
 * The curate dialog's word on a place's conditions, here its ruins (#3135, ADR-0267): a ruin added
 * by hand joins the others, one dated or ended replaces itself and nothing
 * else, one taken off leaves the rest, and one already gone is said so. A span
 * not in worship is added only on a place in Places of worship (#3254).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));
vi.mock('./pastPositionsController.js', () => ({ placeScope: vi.fn(async () => ({ logRegionId: null })) }));
vi.mock('../../middleware/auth.js', () => ({ loggedRegion: vi.fn(async () => null) }));
vi.mock('../../db/experienceWriter.js', () => ({ lockExperience: vi.fn(async () => ({ lock: { experienceId: 0 } })) }));
vi.mock('../../db/placePeriodsWriter.js', () => ({
  conditionsOf: vi.fn(async () => []), writeConditions: vi.fn(async () => ({ bridged: false })), refuseAskedStanding: vi.fn(),
}));
vi.mock('../../db/curationLogWriter.js', () => ({ logCurationAct: vi.fn() }));

import { pool } from '../../db/index.js';
import { conditionsOf, writeConditions, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { changePlaceNotInWorship, changedPeriod, conditionAfter } from './conditionsController.js';

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const day = (year: number) => ({ year, month: null, day: null });
/** Urakami Cathedral in Nagasaki: in ruins from 1945 until 1958. */
const URAKAMI: SourcedPeriod = { from: on(1945), ended: true, until: on(1958), ending: null, what: null };
const HELD = [{ id: 51, period: URAKAMI, sourceId: 11 }];

describe('conditionAfter: a ruin (#3135), and a span not in worship alike (#3254)', () => {
  it('adds a ruin beside the held one, open where no end is given', () => {
    expect(conditionAfter(HELD, { act: 'add', from: day(1600), until: null, reasonCode: 'place-history' })).toEqual([
      URAKAMI, { from: on(1600), ended: false, until: null, ending: null, what: null },
    ]);
  });

  it('dates or ends the ruin it names and nothing else', () => {
    expect(conditionAfter(HELD, { act: 'change', periodId: 51, from: day(1945), until: day(1959), reasonCode: 'rebuilt' })).toEqual([
      { ...URAKAMI, until: on(1959) },
    ]);
  });

  it('keeps an end the curator left as it was, with its precision and its source', () => {
    // The Odeon of Herodes Atticus, held in ruins from about 267, a source's reading, until 1953.
    const sacked: SourcedDate = { ...on(267), span: 'decade', circa: true, property: 'P576', statement: 'Q211184$x' };
    const odeon = [{ id: 52, period: { from: sacked, ended: true, until: on(1953), ending: null, what: null }, sourceId: 11 }];
    expect(conditionAfter(odeon, { act: 'change', periodId: 52, from: day(267), until: day(1950), reasonCode: 'rebuilt' })).toEqual([
      { from: sacked, ended: true, until: on(1950), ending: null, what: null },
    ]);
    // The history names what was written: the start kept as about the 260s, not a typed 267.
    expect(changedPeriod(odeon, { act: 'change', periodId: 52, from: day(267), until: day(1950), reasonCode: 'rebuilt' })).toEqual({
      act: 'change',
      from: { year: 267, month: null, day: null, span: 'decade', circa: true },
      until: { year: 1950, month: null, day: null, span: null, circa: false },
      was: {
        from: { year: 267, month: null, day: null, span: 'decade', circa: true },
        until: { year: 1953, month: null, day: null, span: null, circa: false },
      },
    });
    // A year the curator typed anew is theirs, exact and with no citation.
    expect(conditionAfter(odeon, { act: 'change', periodId: 52, from: day(268), until: day(1953), reasonCode: 'place-history' })).toEqual([
      { from: on(268), ended: true, until: on(1953), ending: null, what: null },
    ]);
  });

  it('takes one off, and says so where the ruin named is already gone', () => {
    expect(conditionAfter(HELD, { act: 'remove', periodId: 51, reasonCode: 'never-ruined' })).toEqual([]);
    expect(conditionAfter(HELD, { act: 'remove', periodId: 99, reasonCode: 'never-ruined' })).toBeNull();
    expect(conditionAfter(HELD, { act: 'change', periodId: 99, from: null, until: null, reasonCode: 'other' })).toBeNull();
  });
});

describe('a span not in worship is added only on a place in Places of worship (#3254)', () => {
  /** The Old Synagogue in Kraków, in Places of worship; the Czartoryski Museum, in no kind of worship. */
  const OLD_SYNAGOGUE = 10145;
  const CZARTORYSKI_MUSEUM = 9897;
  const IN_WORSHIP = new Set([OLD_SYNAGOGUE]);
  let statements: Array<{ sql: string; params: unknown[] }> = [];

  beforeEach(() => {
    vi.clearAllMocks();
    statements = [];
    (pool.connect as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      release: vi.fn(),
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        statements.push({ sql, params });
        return sql.includes('AS offered') ? { rows: [{ offered: IN_WORSHIP.has(params[0] as number) }] } : { rows: [] };
      }),
    });
  });

  const change = (id: number, body: Parameters<typeof changePlaceNotInWorship>[0]['body']) =>
    changePlaceNotInWorship({ params: { id }, caller: { id: 1, role: 'curator' } as Express.User, body });
  const since1958 = { act: 'add', from: day(1958), until: null, reasonCode: 'place-history' } as const;

  it('takes one on the Old Synagogue, asking its membership of Places of worship', async () => {
    await change(OLD_SYNAGOGUE, since1958);
    const asked = statements.find(({ sql }) => sql.includes('AS offered'));
    expect(asked?.params).toEqual([OLD_SYNAGOGUE, 4]);
    // Asked as the dialog lists a place's kinds: a membership offered in it, not one refused or still pending.
    expect(asked?.sql).toContain("admission <> 'refused'");
    expect(asked?.sql).toContain("curation_state <> 'pending'");
    expect(writeConditions).toHaveBeenCalledOnce();
    expect(statements.map(({ sql }) => sql)).toContain('COMMIT');
  });

  it('refuses one on a museum with what a curator can do, and writes nothing', async () => {
    await expect(change(CZARTORYSKI_MUSEUM, since1958)).rejects.toSatisfy((error) => error instanceof Refusal
      && error.statusCode === 409
      && error.body.error === 'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first');
    expect(writeConditions).not.toHaveBeenCalled();
    expect(logCurationAct).not.toHaveBeenCalled();
    expect(statements.map(({ sql }) => sql)).toContain('ROLLBACK');
  });

  it('still lets a span held on a place since taken out of the kind be taken off', async () => {
    vi.mocked(conditionsOf).mockResolvedValueOnce(HELD);
    await change(CZARTORYSKI_MUSEUM, { act: 'remove', periodId: 51, reasonCode: 'services-held' });
    expect(statements.some(({ sql }) => sql.includes('AS offered'))).toBe(false);
    expect(writeConditions).toHaveBeenCalledOnce();
  });
});
