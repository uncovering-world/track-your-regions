/**
 * The facts a card composes itself (#3336), each on a card that agrees with the gold, one that differs and one that
 * leaves the fact out. The gold is written by hand, after real places where the reference cities have a case.
 */
import { describe, expect, it } from 'vitest';
import { goldRegistry } from '../registry.js';
import type { GoldSubject } from '../validate.js';
import { factChecks, type CardFacts, type RowFacts } from './cardFacts.js';
import type { ViewCheck } from './check.js';

const FIELDS = ['commemorates', 'depicts', 'stood', 'use', 'founded', 'construction', 'danger', 'listed', 'type'];
const DECLARED = Object.fromEntries(FIELDS.map((field) => [field, 1]));
const KINDS = new Map([[1, 'world-heritage'], [2, 'art-museums'], [4, 'places-of-worship'], [6, 'monuments-and-memorials'], [11, 'famous-peoples-places']]);

const gold = (statements: object, kinds: object = {}): GoldSubject =>
  ({ key: 'city/place', city: 'city', data: { subject: 'place', statements, kinds } }) as unknown as GoldSubject;

type Start = NonNullable<CardFacts['time']['founded']>;
const on = (year: number, extra: Partial<Start> = {}): Start => ({ year, month: null, day: null, span: null, circa: false, opening: false, ...extra });
const stood = (...starts: (Start | null)[]): CardFacts['time']['stood'] => starts.map((from) => ({ from }));

function card(extra: Partial<CardFacts> = {}): CardFacts {
  return { commemorates: [], depicts: [], time: { stood: [], founded: null }, date_inscribed: null, joined_list: null, kinds: [], ...extra };
}
const row = (extra: Partial<RowFacts> = {}): RowFacts => ({ inDanger: false, dangerSince: null, delisted: null, ...extra });

/** One check on one place. */
function judged(name: string, subject: GoldSubject, shown: CardFacts, onList: RowFacts | null = row(), declared: Record<string, number> = DECLARED): ViewCheck {
  return factChecks([{ label: 'place', subject, card: shown, row: onList }], { declared, registry: goldRegistry(), kindSlugs: KINDS })
    .find((check) => check.name === name)!;
}
/** What a check said of the place: its outcome, then the gold's side and the traveller's. */
const said = (check: ViewCheck): string[] => check.cases.map((entry) => `${entry.outcome}: ${entry.goldSays} | ${entry.viewShows}`);
const apart = (check: ViewCheck): string[] => check.apart.map((entry) => `${entry.why}: ${entry.goldSays} | ${entry.viewShows}`);

describe('whom a monument commemorates, and what it depicts', () => {
  const lincoln = { qid: 'Q91', label: 'Abraham Lincoln', role: null };
  const grant = { qid: 'Q34836', label: 'Ulysses S. Grant', role: null };

  it('agrees on the same person, differs on another and misses a line the card leaves out', () => {
    const memorial = gold({ commemorates: ['Q91'] });
    expect(said(judged('whom it commemorates', memorial, card({ commemorates: [lincoln] })))).toEqual(['agree: Q91 | Abraham Lincoln (Q91)']);
    expect(said(judged('whom it commemorates', memorial, card({ commemorates: [lincoln, grant] }))))
      .toEqual(['differ: Q91 | Abraham Lincoln (Q91), Ulysses S. Grant (Q34836)']);
    expect(said(judged('whom it commemorates', memorial, card({ depicts: [lincoln] })))).toEqual(['missing: Q91 | names nobody']);
  });

  it('reads what a work depicts on its own line, with the form it is shown in', () => {
    const fountain = gold({ depicts: [{ value: 'Q232870', role: 'fountain' }] });
    const tlaloc = { qid: 'Q232870', label: 'Tlaloc', role: 'fountain' };
    expect(said(judged('what it depicts', fountain, card({ depicts: [tlaloc] })))).toEqual(['agree: Q232870 as fountain | Tlaloc (Q232870) as fountain']);
    expect(said(judged('what it depicts', fountain, card({ depicts: [{ ...tlaloc, role: null }] })))).toEqual(['differ: Q232870 as fountain | Tlaloc (Q232870)']);
    expect(said(judged('what it depicts', fountain, card({ commemorates: [tlaloc] })))).toEqual(['missing: Q232870 as fountain | names nobody']);
  });

  it('reads a person whose life the place was part of by what they did there', () => {
    const lovelace = { qid: 'Q7259', label: 'Ada Lovelace', role: null, acts: ['lived' as const] };
    expect(said(judged('whom it commemorates', gold({ commemorates: ['Q7259'] }), card({ commemorates: [lovelace] }))))
      .toEqual(['agree: Q7259 | Ada Lovelace (Q7259): lived here']);
  });

  it('leaves a line the gold says nothing of to gold:compare', () => {
    expect(said(judged('whom it commemorates', gold({}), card({ commemorates: [lincoln] })))).toEqual([]);
  });
});

describe('the starts of the dates line', () => {
  const START = 'the start on its dates line';
  const at = (...starts: (Start | null)[]): CardFacts => card({ time: { stood: stood(...starts), founded: null } });

  it('agrees on the start of the first standing, differs on another and misses one the line leaves out', () => {
    const cathedral = gold({ stood: [{ from: '2000-08-19' }, { from: '1883', until: '1931-12-05', reason: 'demolished' }] });
    expect(said(judged(START, cathedral, at(on(1883), on(2000))))).toEqual(['agree: 1883 | Built 1883']);
    expect(said(judged(START, cathedral, at(on(2000, { month: 8, day: 19 }))))).toEqual(['differ: 1883 | Built 2000 (2000-08-19)']);
    expect(said(judged(START, cathedral, at()))).toEqual(['missing: 1883 | no start']);
  });

  it('says a start in the card\'s own word, at the coarser of the two precisions', () => {
    expect(said(judged(START, gold({ stood: { from: '2012-07-05' } }), at(on(2012, { opening: true }))))).toEqual(['agree: 2012-07-05 | Opened 2012']);
    expect(said(judged(START, gold({ stood: { from: '1155' } }), at(on(1150, { span: 'century' }))))).toEqual(['agree: 1155 | Built 12th century']);
  });

  it('sets apart a start the gold gives no date for', () => {
    const check = judged(START, gold({ stood: true }), at(on(1809)));
    expect(said(check)).toEqual([]);
    expect(apart(check)).toEqual(['the gold states no date for it: no statement | Built 1809']);
  });

  it('sets apart a building that begins later than its site, and only that', () => {
    const nicholas = gold({ stood: { from: '1195' }, construction: { from: '1846', until: '1874' } });
    for (const shown of [at(on(1195)), at(on(1874))]) {
      const check = judged(START, nicholas, shown);
      expect(said(check)).toEqual([]);
      expect(apart(check)).toEqual([expect.stringMatching(/^#3209: .*: stood from 1195, built from 1846 \| Built 1(195|874)$/)]);
    }
    // a first building the gold states makes the later one an addition, and an end alone says nothing of a beginning
    for (const construction of [[{ until: '1195' }, { from: '1846' }], [{ from: '119X' }, { from: '1846' }], { until: '1874' }]) {
      expect(said(judged(START, gold({ stood: { from: '1195' }, construction }), at(on(1195))))).toEqual(['agree: 1195 | Built 1195']);
    }
  });
});

describe('a museum\'s founding, and its arrival in its building', () => {
  const FOUNDING = 'its founding on the dates line';
  const ARRIVAL = 'its arrival in the building';
  const museum = (founded: Start | null, ...starts: Start[]): CardFacts => card({ time: { stood: stood(...starts), founded } });

  it('agrees on the founding, differs on another and misses one the line leaves out', () => {
    const gallery = gold({ founded: { from: '1830-08-03' } });
    expect(said(judged(FOUNDING, gallery, museum(on(1830))))).toEqual(['agree: 1830-08-03 | Founded 1830']);
    expect(said(judged(FOUNDING, gallery, museum(on(1930))))).toEqual(['differ: 1830-08-03 | Founded 1930']);
    expect(said(judged(FOUNDING, gallery, museum(null, on(1830))))).toEqual(['missing: 1830-08-03 | no founding']);
    expect(apart(judged(FOUNDING, gold({}), museum(on(1830))))).toEqual(['the gold states no date for it: no statement | Founded 1830']);
  });

  it('holds the arrival to a use of today, never to the building\'s start or its first construction', () => {
    const giulia = gold({ stood: { from: '1553' }, construction: { from: '1551', until: '1553' }, use: [{ value: 'museum', from: '1889' }, { value: 'villa', from: '1553', until: '1870' }] });
    expect(said(judged(ARRIVAL, giulia, museum(on(1870), on(1889))))).toEqual(['agree: 1889 | in this building since 1889']);
    expect(said(judged(ARRIVAL, giulia, museum(on(1870), on(1998))))).toEqual(['differ: 1889 | in this building since 1998']);
    const undated = judged(ARRIVAL, gold({ stood: { from: '1553' } }), museum(on(1870), on(1889)));
    expect(said(undated)).toEqual([]);
    expect(apart(undated)).toEqual(['the gold states no date for it: no statement | in this building since 1889']);
    // the building's own start is not on such a line, so the line is not held to it
    const start = judged('the start on its dates line', giulia, museum(on(1870), on(1889)));
    expect([...said(start), ...apart(start)]).toEqual([]);
  });

  it('takes a building put up for the museum by its own start', () => {
    expect(said(judged(ARRIVAL, gold({ stood: { from: '1998' } }), museum(on(1830), on(1998))))).toEqual(['agree: 1998 | in this building since 1998']);
  });

  it('asks nothing of the building\'s start on a line that rightly leaves it out, a building later than its site too', () => {
    const rebuilt = gold({ stood: { from: '1830' }, founded: { from: '1830' }, construction: { from: '1846' } });
    for (const shown of [museum(on(1830), on(1830)), museum(on(1830), on(1998))]) {
      const check = judged('the start on its dates line', rebuilt, shown);
      expect([said(check), apart(check)]).toEqual([[], []]);
    }
  });

  it('reads one sentence for both where the standing starts on the founding, and "Built" for a house older than its museum', () => {
    const both = museum(on(1830), on(1830));
    expect(said(judged(FOUNDING, gold({ stood: { from: '1830' } }), both))).toEqual(['agree: 1830 | Founded 1830']);
    expect(said(judged('the start on its dates line', gold({ stood: { from: '1830' } }), both))).toEqual([]);
    expect(said(judged('the start on its dates line', gold({ stood: { from: '1700' } }), museum(on(1887), on(1700, { opening: true })))))
      .toEqual(['agree: 1700 | Built 1700']);
  });
});

describe('the danger badge', () => {
  const DANGER = 'the danger badge';
  const shakhrisyabz = gold({}, { 'world-heritage': { danger: { from: '2016-07-13' } } });
  const wieliczka = gold({}, { 'world-heritage': { danger: { from: '1989', until: '1998' } } });

  it('agrees on a badge of the stated year, differs on another year and misses a badge that is not there', () => {
    expect(said(judged(DANGER, shakhrisyabz, card(), row({ inDanger: true, dangerSince: 2016 })))).toEqual(['agree: in danger since 2016-07-13 | badged in danger since 2016']);
    expect(said(judged(DANGER, shakhrisyabz, card(), row({ inDanger: true, dangerSince: 2010 })))).toEqual(['differ: in danger since 2016-07-13 | badged in danger since 2010']);
    expect(said(judged(DANGER, shakhrisyabz, card(), row()))).toEqual(['missing: in danger since 2016-07-13 | no badge']);
    expect(said(judged(DANGER, shakhrisyabz, card(), null))).toEqual(['missing: in danger since 2016-07-13 | on no list']);
  });

  it('expects none once the danger ended, nor on a site that never was in danger', () => {
    expect(said(judged(DANGER, wieliczka, card(), row()))).toEqual(['agree: not in danger today (1989/1998) | no badge']);
    expect(said(judged(DANGER, wieliczka, card(), row({ inDanger: true, dangerSince: 1989 })))).toEqual(['differ: not in danger today (1989/1998) | badged in danger since 1989']);
    expect(said(judged(DANGER, gold({}), card(), row({ inDanger: true })))).toEqual(['differ: never in danger | badged in danger']);
    expect(said(judged(DANGER, gold({}), card(), row()))).toEqual([]);
  });
});

describe('the World Heritage listing', () => {
  const LISTING = 'its World Heritage listing';
  const delisted = { cause: 'delisted' as const, ending: 'delisted', until: on(2021, { month: 7, day: 21 }) };
  const listed = gold({}, { 'world-heritage': { listed: { from: '1979' } } });
  const liverpool = gold({}, { 'world-heritage': { listed: { from: '2004', until: '2021-07-21' } } });

  it('agrees on the year, differs on another and misses a card that says nothing', () => {
    expect(said(judged(LISTING, listed, card({ date_inscribed: '1979' })))).toEqual(['agree: listed since 1979 | inscribed 1979']);
    expect(said(judged(LISTING, listed, card({ date_inscribed: '1997' })))).toEqual(['differ: listed since 1979 | inscribed 1997']);
    expect(said(judged(LISTING, listed, card()))).toEqual(['missing: listed since 1979 | no listing']);
    expect(said(judged(LISTING, listed, card({ joined_list: { year: 1979 } })))).toEqual(['agree: listed since 1979 | joined the list 1979']);
  });

  it('expects a site no longer listed to say so', () => {
    expect(said(judged(LISTING, liverpool, card(), row({ delisted })))).toEqual(['agree: no longer listed, until 2021-07-21 | no longer listed: delisted 2021 (2021-07-21)']);
    expect(said(judged(LISTING, liverpool, card({ date_inscribed: '2004' })))).toEqual(['differ: no longer listed, until 2021-07-21 | inscribed 2004']);
    expect(said(judged(LISTING, liverpool, card()))).toEqual(['missing: no longer listed, until 2021-07-21 | no listing']);
    expect(said(judged(LISTING, listed, card(), row({ delisted })))).toEqual(['differ: listed since 1979 | no longer listed: delisted 2021 (2021-07-21)']);
  });

  it('finds an inscription the gold does not state, and leaves a part\'s year of joining to its site', () => {
    expect(said(judged(LISTING, gold({}), card({ date_inscribed: '1979' })))).toEqual(['differ: never listed | inscribed 1979']);
    expect(said(judged(LISTING, gold({}), card({ joined_list: { year: 2013 } })))).toEqual([]);
  });
});

describe('the type within a kind', () => {
  const TYPE = 'its type in a kind';
  const worship = (type: string | null): CardFacts => card({ kinds: [{ kind_id: 4, kind_name: 'Places of worship', type }] });
  const church = gold({}, { 'places-of-worship': { type: 'church' } });

  it('agrees on the type, differs on another and misses one the card leaves out', () => {
    expect(said(judged(TYPE, church, worship('church')))).toEqual(['agree: places-of-worship: Church | Places of worship: Church']);
    expect(said(judged(TYPE, church, worship('cathedral')))).toEqual(['differ: places-of-worship: Church | Places of worship: Cathedral']);
    expect(said(judged(TYPE, church, worship(null)))).toEqual(['missing: places-of-worship: Church | Places of worship: no type']);
    expect(said(judged(TYPE, gold({}, { 'places-of-worship': {} }), worship('church')))).toEqual(['differ: places-of-worship: no type | Places of worship: Church']);
  });

  it('asks nothing of a kind the card does not show the place in, nor of one with no types', () => {
    expect(said(judged(TYPE, church, card()))).toEqual([]);
    expect(said(judged(TYPE, gold({}, { 'art-museums': {} }), card({ kinds: [{ kind_id: 2, kind_name: 'Art Museums', type: null }] })))).toEqual([]);
  });

  it('finds a famous person\'s place under each thing done there', () => {
    const lives = { qid: 'Q1', label: 'Elin Pelin', role: null, acts: ['lived' as const, 'died' as const] };
    const house = card({ commemorates: [lives], kinds: [{ kind_id: 11, kind_name: 'Famous people\'s places', type: null }] });
    const outcome = (type: string): string[] => judged(TYPE, gold({}, { 'famous-peoples-places': { type } }), house).cases.map((entry) => entry.outcome);
    expect(outcome('place-of-death')).toEqual(['agree']);
    expect(outcome('birthplace')).toEqual(['differ']);
  });
});

it('scores no field the city has not declared', () => {
  const check = judged('the danger badge', gold({}), card(), row({ inDanger: true }), {});
  expect(check.declared).toBe(false);
  expect(check.cases).toEqual([]);
});
