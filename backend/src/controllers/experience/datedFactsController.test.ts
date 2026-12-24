/**
 * The one path of a curator's correction of a dated fact (#3353, ADR-0302),
 * over its facts: a ruin (#3135), a span not in worship (#3254), a use
 * (#3133), a founding (#3174), a start in a kind (#3133), a stay on the
 * Danger List (#2648) and a standing (#2649). A period added by hand joins the
 * others, one dated or ended replaces itself and nothing else, one taken off leaves the rest, and one no
 * longer there is said so. The period an act is on is found by what the form
 * opened on. A span not in worship is added only on a place in Places of
 * worship.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', async (original) => {
  const pool = { query: vi.fn(async () => ({ rows: [] })) };
  const statements: string[] = [];
  return {
    ...await original<typeof import('../../db/index.js')>(), pool, statements,
    inTransaction: async (work: (client: unknown) => Promise<unknown>) => {
      try {
        const result = await work(pool);
        statements.push('COMMIT');
        return result;
      } catch (error) {
        statements.push('ROLLBACK');
        throw error;
      }
    },
  };
});
vi.mock('./pastPositionsController.js', () => ({ placeScope: vi.fn(async () => ({ logRegionId: null })) }));
vi.mock('../../middleware/auth.js', () => ({ loggedRegion: vi.fn(async () => null) }));
vi.mock('../../db/experienceWriter.js', async (original) => ({
  ...await original<typeof import('../../db/experienceWriter.js')>(), lockExperience: vi.fn(async () => ({ lock: { id: 0 } })),
}));
vi.mock('../../db/placePeriodsWriter.js', async (original) => ({
  ...await original<typeof import('../../db/placePeriodsWriter.js')>(),
  heldPeriodsOf: vi.fn(async () => ({})), writeConditions: vi.fn(async () => ({ bridged: false })), refuseAskedStanding: vi.fn(),
}));
vi.mock('../../db/curationLogWriter.js', () => ({ logCurationAct: vi.fn() }));

import type { PlaceDate } from '@tyr/shared/lifetime';
import type { DatedFact } from '@tyr/shared/datedFacts';
import * as db from '../../db/index.js';
import { heldPeriodsOf, refuseAskedStanding, writeConditions, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { datedFactChangeBodySchema, type DatedFactChange } from '../../types/index.js';
import { DATED_FACT_RULES } from './datedFacts.js';
import { changeDatedFact, listAfter, moveOf } from './datedFactsController.js';

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const day = (year: number) => ({ year, month: null, day: null });
/** A period as the curator sends it, ended where it has a last day. */
const said = (from: number | null, until: number | null, what?: string) =>
  ({ from: from === null ? null : day(from), ended: until !== null, until: until === null ? null : day(until), ...(what ? { what } : {}) });
/** The period as the form had read it: what the act is found by. */
const seenAs = ({ from, ended, until, what }: SourcedPeriod) => {
  const shown = (d: PlaceDate | null) => d && { year: d.year, month: d.month, day: d.day, span: d.span, circa: d.circa };
  return { from: shown(from), ended, until: shown(until), ...(what ? { what } : {}) };
};
const parsed = (body: object): DatedFactChange => datedFactChangeBodySchema.parse(body);
/** The list as an act on a fact leaves it, or null where the period it is on is not there. */
const after = (held: readonly SourcedPeriod[], body: object) => {
  const move = moveOf(held, parsed(body));
  return move && listAfter(held, move);
};

/** Urakami Cathedral in Nagasaki: in ruins from 1945 until 1958. */
const URAKAMI: SourcedPeriod = { from: on(1945), ended: true, until: on(1958), ending: null, what: null };

describe('an act on a ruin (#3135), and on a span not in worship alike (#3254)', () => {
  it('adds a ruin beside the held one, open where no end is given', () => {
    expect(after([URAKAMI], { act: 'add', fact: 'ruined', period: said(1600, null), reasonCode: 'place-history' })).toEqual([
      URAKAMI, { from: on(1600), ended: false, until: null, ending: null, what: null },
    ]);
  });

  it('dates or ends the ruin it names and nothing else', () => {
    const older: SourcedPeriod = { from: on(1600), ended: true, until: on(1700), ending: null, what: null };
    expect(after([older, URAKAMI], { act: 'change', fact: 'ruined', seen: seenAs(URAKAMI), period: said(1945, 1959), reasonCode: 'rebuilt' })).toEqual([
      older, { ...URAKAMI, until: on(1959) },
    ]);
  });

  it('keeps an end the curator left as it was, with its precision and its source', () => {
    // The Odeon of Herodes Atticus, held in ruins from about 267, a source's reading, until 1953.
    const sacked: SourcedDate = { ...on(267), span: 'decade', circa: true, property: 'P576', statement: 'Q211184$x' };
    const odeon: SourcedPeriod = { from: sacked, ended: true, until: on(1953), ending: null, what: null };
    const until1950 = { act: 'change', fact: 'ruined', seen: seenAs(odeon), period: said(267, 1950), reasonCode: 'rebuilt' };
    expect(after([odeon], until1950)).toEqual([{ from: sacked, ended: true, until: on(1950), ending: null, what: null }]);
    // The history names what was written: the start kept as about the 260s, not a typed 267.
    expect(DATED_FACT_RULES.ruined.logged(moveOf([odeon], parsed(until1950))!)).toEqual({
      act: 'change',
      from: { year: 267, month: null, day: null, span: 'decade', circa: true },
      until: { year: 1950, month: null, day: null, span: null, circa: false },
      was: {
        from: { year: 267, month: null, day: null, span: 'decade', circa: true },
        until: { year: 1953, month: null, day: null, span: null, circa: false },
      },
    });
    // A year the curator typed anew is theirs, exact and with no citation.
    expect(after([odeon], { act: 'change', fact: 'ruined', seen: seenAs(odeon), period: said(268, 1953), reasonCode: 'place-history' })).toEqual([
      { from: on(268), ended: true, until: on(1953), ending: null, what: null },
    ]);
  });

  it('takes one off, and says so where the ruin named is already gone', () => {
    const seen = seenAs({ ...URAKAMI, until: on(1959) });
    expect(after([URAKAMI], { act: 'remove', fact: 'ruined', seen: seenAs(URAKAMI), reasonCode: 'never-ruined' })).toEqual([]);
    expect(after([URAKAMI], { act: 'remove', fact: 'ruined', seen, reasonCode: 'never-ruined' })).toBeNull();
    expect(after([URAKAMI], { act: 'change', fact: 'ruined', seen, period: said(null, null), reasonCode: 'other' })).toBeNull();
  });
});

describe('the period an act is on is found as the form had read it (#3353)', () => {
  const period = (from: SourcedDate | null, ended: boolean, until: SourcedDate | null): SourcedPeriod => ({ from, ended, until, ending: null, what: null });
  const APPROXIMATE = { ...on(1700), circa: true };
  const CENTURY: SourcedDate = { ...on(1700), span: 'century' };
  /** Periods that differ from one another in how a day is known, and in nothing else. */
  const HELD = [
    period(null, false, null), period(null, true, null), period(null, true, on(1700)), period(null, true, APPROXIMATE),
    period(on(1700), false, null), period(on(1700), true, null), period(APPROXIMATE, false, null), period(CENTURY, false, null),
    period({ ...on(1700), month: 6 }, false, null), period({ ...on(1700), month: 6, day: 1 }, false, null),
  ];

  it.each(HELD.map((one, index) => [index, one] as const))('finds period %i and no other', (index, one) => {
    const seen = seenAs(one);
    expect(moveOf(HELD, parsed({ act: 'remove', fact: 'ruined', seen, reasonCode: 'other' }))?.was).toBe(HELD[index]);
    expect(moveOf(HELD.filter((held) => held !== one), parsed({ act: 'remove', fact: 'ruined', seen, reasonCode: 'other' }))).toBeNull();
  });

  it('finds a period a run read from another statement meanwhile: what it says is the same', () => {
    const read = period({ ...on(1943), property: 'P576', statement: 'Q1$new' }, false, null);
    expect(moveOf([read], parsed({ act: 'remove', fact: 'ruined', seen: seenAs(period(on(1943), false, null)), reasonCode: 'other' }))?.was).toBe(read);
  });
});

describe('an act on a use (#3133)', () => {
  const CATHEDRAL: SourcedPeriod = { from: on(1236), ended: false, until: null, ending: null, what: 'cathedral' };
  const MOSQUE: SourcedPeriod = { from: on(786), ended: true, until: on(1236), ending: null, what: 'mosque' };
  const change = (held: SourcedPeriod, period: object) =>
    ({ act: 'change', fact: 'used', seen: seenAs(held), period, reasonCode: 'place-history' });
  const remove = (held: SourcedPeriod) => ({ act: 'remove', fact: 'used', seen: seenAs(held), reasonCode: 'place-history' });

  it('changes the use named and nothing else, and takes one off', () => {
    expect(after([CATHEDRAL], { act: 'add', fact: 'used', period: said(786, 1236, 'mosque'), reasonCode: 'place-history' })).toEqual([CATHEDRAL, MOSQUE]);
    expect(after([MOSQUE, CATHEDRAL], change(MOSQUE, said(785, 1236, 'mosque')))).toEqual([{ ...MOSQUE, from: on(785) }, CATHEDRAL]);
    expect(after([MOSQUE, CATHEDRAL], remove(MOSQUE))).toEqual([CATHEDRAL]);
  });

  it("keeps a source's circa or century where the curator leaves that day as it was", () => {
    const circa: SourcedPeriod = { ...MOSQUE, from: { ...on(786), circa: true, property: 'P580', statement: 'Q1$a' } };
    const [kept] = after([circa], change(circa, said(786, 1238, 'mosque')))!;
    expect(kept.from).toEqual(circa.from);
    expect(kept.until).toMatchObject({ year: 1238, circa: false });
    const [moved] = after([circa], change(circa, said(785, 1236, 'mosque')))!;
    expect(moved.from).toMatchObject({ year: 785, circa: false, property: null });
  });

  it('keeps the class a use was read as while its type stays, and an end on a day not known', () => {
    const read = { ...MOSQUE, useClass: 'Q32815' };
    expect(after([read], change(read, said(785, 1236, 'mosque')))).toEqual([{ ...read, from: on(785) }]);
    expect(after([read], change(read, said(786, 1236, 'church')))).toEqual([{ ...MOSQUE, what: 'church' }]);
    expect(after([], { act: 'add', fact: 'used', period: { from: day(1920), ended: true, until: null, what: 'church' }, reasonCode: 'place-history' }))
      .toEqual([{ from: on(1920), ended: true, until: null, ending: null, what: 'church' }]);
  });

  it('says a use no longer there is gone, rather than changing another', () => {
    expect(after([CATHEDRAL], remove(MOSQUE))).toBeNull();
    expect(after([CATHEDRAL], change(MOSQUE, said(786, null, 'church')))).toBeNull();
    // The same years under another name are another use.
    expect(after([{ ...MOSQUE, what: 'church' }], remove(MOSQUE))).toBeNull();
  });
});

describe('an act on a founding (#3174), and on a start in a kind alike (#3133)', () => {
  /** The Gemäldegalerie, its founding read from a source as about 1830. */
  const FOUNDED: SourcedPeriod = { from: { ...on(1830), circa: true, property: 'P571', statement: 'Q165631$a' }, ended: false, until: null, ending: null, what: null };

  it('keeps a founding as its source states it where the curator confirms it, and takes another year as theirs', () => {
    const change = (year: number) => ({ act: 'change', fact: 'founded', seen: seenAs(FOUNDED), period: said(year, null), reasonCode: 'place-history' });
    expect(after([FOUNDED], change(1830))).toEqual([FOUNDED]);
    expect(after([FOUNDED], change(1831))).toEqual([{ ...FOUNDED, from: on(1831) }]);
  });

  /** Galleria Borghese, its founding read from the day it opened. */
  const OPENED: SourcedPeriod = { from: { ...on(1902), property: 'P1619', statement: 'Q841506$a' }, ended: false, until: null, ending: null, what: null };
  const OPENED_BY_WORD = { ...on(1902), property: 'P1619' };
  /** A change of a founding seen as `opening` or not saying, to a year and a word or none. */
  const word = (seen: boolean | null, year: number, opening?: boolean) => ({
    act: 'change', fact: 'founded', seen: { ...since(1902), from: { ...since(1902).from, ...(seen === null ? {} : { opening: seen }) } },
    period: { ...said(year, null), ...(opening === undefined ? {} : { opening }) }, reasonCode: 'place-history',
  });
  const since = (year: number) => seenAs({ ...OPENED, from: on(year) });

  it('says a date is a founding or an opening, keeping the source of a word it leaves (#3355)', () => {
    expect(after([OPENED], word(true, 1902, false))).toEqual([{ ...OPENED, from: on(1902) }]);
    expect(after([OPENED], word(true, 1902, true))).toEqual([OPENED]);
    expect(after([OPENED], word(true, 1903, true))).toEqual([{ ...OPENED, from: { ...on(1903), property: 'P1619' } }]);
    expect(after([{ ...OPENED, from: on(1902) }], word(false, 1902, true))).toEqual([{ ...OPENED, from: OPENED_BY_WORD }]);
  });

  it('finds the founding by its word too, so one another curator reworded is no longer there (#3355)', () => {
    expect(after([OPENED], word(false, 1902, false))).toBeNull();
    expect(after([{ ...OPENED, from: on(1902) }], word(true, 1903, true))).toBeNull();
  });

  it('leaves an opening one where an older tab, which says neither, keeps its day; another day is the founding it typed (#3355)', () => {
    expect(after([OPENED], word(null, 1902))).toEqual([OPENED]);
    expect(after([OPENED], word(null, 1900))).toEqual([{ ...OPENED, from: on(1900) }]);
  });

  it('is offered on an art museum, and on a bridge only where a curator took a founding off', () => {
    const { addable } = DATED_FACT_RULES.founded;
    expect([addable([2], []), addable([8], []), addable([8], ['founded'])]).toEqual([true, false, true]);
  });
});

describe('an act on a standing (#2649)', () => {
  /** The Cathedral of Christ the Saviour: demolished on 5 December 1931, and standing again since 2000. */
  const FIRST: SourcedPeriod = { from: on(1883), ended: true, until: { ...on(1931), property: 'P576' }, ending: 'demolished', what: null };
  const REBUILT: SourcedPeriod = { from: { ...on(2000), property: 'P571' }, ended: false, until: null, ending: null, what: null };
  const change = (held: SourcedPeriod, period: object, reasonCode: string) =>
    ({ act: 'change', fact: 'stood', seen: { ...seenAs(held), ending: held.ending }, period, reasonCode });

  it('ends the last period and keeps its start, and finds no earlier one', () => {
    const ended = { ended: true, until: day(2020), ending: 'destroyed' };
    expect(after([FIRST, REBUILT], change(REBUILT, ended, 'missing-from-rule')))
      .toEqual([FIRST, { ...REBUILT, ended: true, until: on(2020), ending: 'destroyed' }]);
    expect(after([FIRST, REBUILT], change(FIRST, ended, 'place-history'))).toBeNull();
  });

  it('tells how it ended apart, keeping the day with its source', () => {
    const destroyed = change(FIRST, { ended: true, until: day(1931), ending: 'destroyed' }, 'place-history');
    expect(after([FIRST], destroyed)).toEqual([{ ...FIRST, ending: 'destroyed' }]);
    // Another curator told how it ended meanwhile: the form's reading is of an end no longer there.
    expect(after([{ ...FIRST, ending: null }], destroyed)).toBeNull();
  });

  it('words the start of any period, and leaves its end with its source (#3355)', () => {
    const word = (held: SourcedPeriod, opening: boolean) => {
      const { ended, until, ending } = held;
      return { ...change(held, { ended, until: until && day(until.year), ending, opening }, 'place-history') };
    };
    expect(after([FIRST, REBUILT], word(FIRST, true))).toEqual([{ ...FIRST, from: { ...on(1883), property: 'P1619' } }, REBUILT]);
    expect(after([FIRST, REBUILT], word(REBUILT, true))).toEqual([FIRST, { ...REBUILT, from: { ...on(2000), property: 'P1619' } }]);
  });
});

describe('the body of an act', () => {
  const seen = seenAs(URAKAMI);
  const memorial = { act: 'add', fact: 'began', of: { kindId: 6 }, period: said(1966, null), reasonCode: 'place-history' };
  const stay = { act: 'add', fact: 'endangered', of: { kindId: 1 }, period: said(2004, 2006), reasonCode: 'source-page' };
  const mosque = { ...seen, what: 'mosque' };
  const stands = { ended: false, until: null };
  const standing = { from: seen.from, ...stands };
  const gone = { act: 'change', fact: 'stood', seen: standing, period: { ended: true, until: day(1966) }, reasonCode: 'missing-from-rule' };
  const closed = { ...gone, period: { ...gone.period, ending: 'closed' } };
  it.each<[boolean, string, object]>([
    [true, 'a use with its name', { act: 'add', fact: 'used', period: said(786, 1236, 'mosque'), reasonCode: 'place-history' }],
    [true, 'a use taken off', { act: 'remove', fact: 'used', seen: mosque, reasonCode: 'other' }],
    [false, 'a use taken off, not saying which', { act: 'remove', fact: 'used', reasonCode: 'other' }],
    [false, 'a use with no name', { act: 'change', fact: 'used', seen: mosque, period: said(786, null), reasonCode: 'place-history' }],
    [false, 'a reason the act does not offer', { act: 'add', fact: 'used', period: said(786, null, 'mosque'), reasonCode: 'source-page' }],
    [false, 'a day still ahead', { act: 'add', fact: 'used', period: said(3000, null, 'mosque'), reasonCode: 'other' }],
    [true, 'a ruin rebuilt', { act: 'change', fact: 'ruined', seen, period: said(1945, 1959), reasonCode: 'rebuilt' }],
    [false, "another act's reason", { act: 'add', fact: 'ruined', period: said(1945, 1959), reasonCode: 'rebuilt' }],
    [false, "another fact's reason", { act: 'remove', fact: 'ruined', seen, reasonCode: 'services-held' }],
    [false, 'a ruin with a name', { act: 'add', fact: 'ruined', period: said(1945, 1959, 'mosque'), reasonCode: 'other' }],
    [false, 'a ruin ended on a day not known', { act: 'add', fact: 'ruined', period: { ...said(1945, null), ended: true }, reasonCode: 'other' }],
    [false, 'a ruin in a kind', { act: 'remove', fact: 'ruined', of: { kindId: 6 }, seen, reasonCode: 'other' }],
    [true, 'a founding', { act: 'add', fact: 'founded', period: said(1830, null), reasonCode: 'source-page' }],
    [false, "a founding in a kind: it is the place's", { act: 'add', fact: 'founded', of: { kindId: 2 }, period: said(1830, null), reasonCode: 'source-page' }],
    [false, 'a founding on no day', { act: 'add', fact: 'founded', period: said(null, null), reasonCode: 'other' }],
    [false, 'a founding that ended', { act: 'add', fact: 'founded', period: said(1830, 1945), reasonCode: 'other' }],
    [false, 'a founding still ahead', { act: 'add', fact: 'founded', period: said(3000, null), reasonCode: 'other' }],
    [false, 'a founding against no founding seen', { act: 'remove', fact: 'founded', reasonCode: 'other' }],
    [false, "a gone answer's reason on a founding", { act: 'remove', fact: 'founded', seen, reasonCode: 'missing-from-rule' }],
    [true, 'a start in a kind', memorial],
    [true, 'a start taken off, as since it was built', { act: 'remove', fact: 'began', of: { kindId: 6 }, seen, reasonCode: 'source-page' }],
    [false, "a start set by a taken-off start's reason", { ...memorial, reasonCode: 'source-page' }],
    [false, 'a start that names no kind', { ...memorial, of: undefined }],
    [false, 'a start still ahead', { ...memorial, period: said(3000, null) }],
    [true, 'a stay on the Danger List', stay],
    [true, 'a stay that ended on a day nobody states', { ...stay, period: { ...said(2013, null), ended: true } }],
    [false, 'a stay that names no kind', { ...stay, of: undefined }],
    [false, 'a stay still open with a day it ended', { ...stay, period: { ...said(2004, 2006), ended: false } }],
    [false, 'a stay still ahead', { ...stay, period: said(3000, null) }],
    [false, 'a stay for a reason of a ruin', { ...stay, reasonCode: 'place-history' }],
    [false, 'a ruin that does not say when it began', { act: 'add', fact: 'ruined', period: { ended: true, until: day(1959) }, reasonCode: 'other' }],
    [false, 'a ruin told how it ended', { act: 'add', fact: 'ruined', period: { ...said(1945, 1959), ending: 'destroyed' }, reasonCode: 'other' }],
    [true, 'a place no longer there', gone],
    [true, 'one gone on a day not known', { ...gone, period: { ended: true, until: null } }],
    // The Colossus of Rhodes fell in 226 BC; no place ends on a day still ahead, or on 31 February.
    [true, 'one gone before our era', { ...gone, period: { ended: true, until: day(-226) } }],
    [false, 'one gone on a day still ahead', { ...gone, period: { ended: true, until: day(3000) } }],
    [false, 'one gone on no day of the calendar', { ...gone, period: { ended: true, until: { year: 1966, month: 2, day: 31 } } }],
    [false, 'one gone for no reason', { ...gone, reasonCode: undefined }],
    [false, 'one gone for a reason of a place taken back', { ...gone, reasonCode: 'never-gone' }],
    [true, 'a place taken back', { ...gone, seen, period: stands, reasonCode: 'never-gone' }],
    [false, 'one taken back for a reason of a gone one', { ...gone, seen, period: stands, reasonCode: 'missing-from-rule' }],
    [false, 'one that stands with a day it ended', { ...gone, seen, period: { ended: false, until: day(1966) }, reasonCode: 'never-gone' }],
    [false, 'one that stands with how it ended', { ...gone, seen, period: { ...stands, ending: 'destroyed' }, reasonCode: 'never-gone' }],
    [true, "an end corrected, apart from the source's", { ...gone, seen, reasonCode: 'official-notice' }],
    [false, "an end corrected for a first end's reason", { ...gone, seen }],
    [false, 'a standing given another start', { ...gone, period: { ...gone.period, from: day(1900) } }],
    [false, 'a standing added', { act: 'add', fact: 'stood', period: gone.period, reasonCode: 'other' }],
    [false, 'a standing taken off', { act: 'remove', fact: 'stood', seen, reasonCode: 'other' }],
    // A place does not close: a kind's standing does, as the Rodin Gallery closed as a museum in 2016.
    [false, 'a place that closed', closed],
    [true, 'a kind that closed', { ...closed, of: { kindId: 2 } }],
    // A founding or a building's start says whether it is an opening (#3355): a kind always opens, a ruin never.
    [true, 'a founding said to be an opening', { act: 'add', fact: 'founded', period: { ...said(1902, null), opening: true }, reasonCode: 'source-page' }],
    [true, 'a standing said to start on an opening', { ...gone, period: { ...stands, opening: true }, reasonCode: 'place-history' }],
    [false, 'one said so with an end of its own', { ...gone, period: { ...gone.period, opening: true } }],
    [false, "a kind's standing said to start on one", { ...gone, of: { kindId: 2 }, period: { ...stands, opening: true }, reasonCode: 'place-history' }],
    [false, 'a ruin said to start on one', { act: 'add', fact: 'ruined', period: { ...said(1945, null), opening: true }, reasonCode: 'other' }],
    // A kind is a row: one past the integer column's last is refused before any lookup.
    [true, "the integer column's last kind", { ...closed, of: { kindId: 2147483647 } }],
    [false, 'a kind past it', { ...closed, of: { kindId: 2147483648 } }],
  ])('%s: %s', (taken, _name, body) => {
    expect(datedFactChangeBodySchema.safeParse(body).success).toBe(taken);
  });
});

describe('the steps of a correction', () => {
  /** The Old Synagogue in Kraków, in Places of worship; the Czartoryski Museum, in no kind of worship. */
  const OLD_SYNAGOGUE = 10145;
  const CZARTORYSKI_MUSEUM = 9897;
  const { statements } = db as unknown as { statements: string[] };
  const query = vi.mocked(db.pool.query) as unknown as ReturnType<typeof vi.fn>;
  const hold = (fact: DatedFact, periods: SourcedPeriod[], sourceId = 11) =>
    vi.mocked(heldPeriodsOf).mockResolvedValueOnce({ [fact]: { periods, sourceId, decidedBy: sourceId === 11 ? 1 : null } });
  const change = (id: number, body: object) =>
    changeDatedFact({ params: { id }, caller: { id: 1, role: 'curator' } as Express.User, body: parsed(body) });
  const refusedWith = (status: number, words: string) => (error: unknown) =>
    error instanceof Refusal && error.statusCode === status && error.body.error === words;
  const since1958 = { act: 'add', fact: 'secular', period: said(1958, null), reasonCode: 'place-history' };

  beforeEach(() => {
    vi.clearAllMocks();
    statements.length = 0;
    query.mockImplementation(async (_sql: string, params: unknown[] = []) => ({ rows: params[0] === OLD_SYNAGOGUE ? [{ kind_id: 4 }] : [{ kind_id: 2 }] }));
  });

  it('takes a span not in worship on the Old Synagogue, asking which kinds offer it', async () => {
    await change(OLD_SYNAGOGUE, since1958);
    const [[sql, params]] = query.mock.calls;
    expect(params).toEqual([OLD_SYNAGOGUE]);
    // Asked as the dialog lists a place's kinds: a membership offered in it, not one refused or still pending.
    expect(sql).toContain("admission <> 'refused'");
    expect(sql).toContain("curation_state <> 'pending'");
    expect(writeConditions).toHaveBeenCalledOnce();
    expect(statements).toEqual(['COMMIT']);
  });

  it('refuses one on a museum with what a curator can do, and writes nothing', async () => {
    await expect(change(CZARTORYSKI_MUSEUM, since1958)).rejects.toSatisfy(refusedWith(409,
      'Only a place in Places of worship can be not in worship. Nothing was saved. Add the place to Places of worship first'));
    expect(writeConditions).not.toHaveBeenCalled();
    expect(logCurationAct).not.toHaveBeenCalled();
    expect(statements).toEqual(['ROLLBACK']);
  });

  it('still lets a span held on a place since taken out of the kind be dated and taken off', async () => {
    hold('secular', [URAKAMI]);
    await change(CZARTORYSKI_MUSEUM, { act: 'change', fact: 'secular', seen: seenAs(URAKAMI), period: said(1945, 1959), reasonCode: 'place-history' });
    hold('secular', [URAKAMI]);
    await change(CZARTORYSKI_MUSEUM, { act: 'remove', fact: 'secular', seen: seenAs(URAKAMI), reasonCode: 'services-held' });
    expect(writeConditions).toHaveBeenCalledTimes(2);
  });

  it("settles a source's held view of the standing where a ruin closed a gap in it, and says so in the log", async () => {
    vi.mocked(writeConditions).mockResolvedValueOnce({ bridged: true });
    await change(CZARTORYSKI_MUSEUM, { act: 'add', fact: 'ruined', period: said(1945, 2005), reasonCode: 'place-history', note: 'Rubble until 1994' });
    expect(refuseAskedStanding).toHaveBeenCalledOnce();
    expect(logCurationAct).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'ruin_changed', reasonCode: 'place-history',
      details: expect.objectContaining({ act: 'add', bridged: true, note: 'Rubble until 1994' }),
    }));
  });

  it("refuses a change that changes nothing of a curator's list, and takes one that confirms a run's", async () => {
    const same = { act: 'change', fact: 'ruined', seen: seenAs(URAKAMI), period: said(1945, 1958), reasonCode: 'place-history' };
    hold('ruined', [URAKAMI]);
    await expect(change(CZARTORYSKI_MUSEUM, same)).rejects.toSatisfy(refusedWith(409, 'Already answered: nothing here differs from what is recorded'));
    expect(writeConditions).not.toHaveBeenCalled();
    hold('ruined', [URAKAMI], 4);
    await change(CZARTORYSKI_MUSEUM, same);
    expect(writeConditions).toHaveBeenCalledOnce();
  });
});
