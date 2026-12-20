/**
 * #3133, ADR-0217 decision 2: a place's named uses, read from its dated class
 * (`P31`) and use (`P366`) statements through the kind's own type rule, on the
 * places the rules name. The statements are cut to what the rules read, with
 * shortened statement ids. A class the test names by an id under Q9733000 is
 * not an item: it stands for the class its constant names, whose own id the
 * rule never reads.
 */

import { describe, expect, it, vi } from 'vitest';
import type { SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import type { DatedStatement, DatedUse, QualifierTime, StandingFacts } from '../subset/standing.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import {
  LEFT_ALONE_CLASSES, LEFT_ALONE_ROOTS, NOT_IN_WORSHIP, usesOf, usesReader, type UseTypes, type UsesRead,
} from './uses.js';

const TODAY = { year: 2026, month: 12, day: 20 };

const MOSQUE = 'Q32815';
const MUSEUM = 'Q33506';
const SYNAGOGUE = 'Q34627';
const HOSPITAL = 'Q16917';
const MEMORIAL = 'Q5003624';
const MINOR_BASILICA = 'Q120560';
const BUILDING = 'Q41176';
const MONUMENT = 'Q4989906';
const RUINS = 'Q109607';
const DESTROYED = 'Q19860854';
const FORMER_ENTITY = 'Q15893266';
const SECULARIZED_MOSQUE = 'Q9733001';
const WAREHOUSE = 'Q9733002';
const VICTORY_COLUMN = 'Q9733003';
const ABBEY = 'Q9733004';
const MONASTERY_RUINS = 'Q9733005';
const DEMOLISHED_COLUMN = 'Q9733006';
const CHURCH = 'Q16970';
const RELIGIOUS_BUILDING = 'Q24398318';
const RAILWAY_BRIDGE = 'Q1210334';
const ROAD_BRIDGE = 'Q537127';
const AQUEDUCT = 'Q474';
const LIGHTHOUSE = 'Q39715';

/** Places of worship's reading of these classes (`worshipUses`): a type, worship of no type, or a span not in worship. */
const WORSHIP: UseTypes = {
  types: new Map([[MOSQUE, 'mosque'], [SYNAGOGUE, 'synagogue'], [CHURCH, 'church'], [ABBEY, 'monastery']]),
  worship: new Set([MOSQUE, SYNAGOGUE, CHURCH, ABBEY, RELIGIOUS_BUILDING]),
};

/** Bridges & engineering marvels' reading (`declaredUses`): a railway or a road bridge is a bridge, and any other class bears on nothing. */
const BRIDGES: UseTypes = { types: new Map([[RAILWAY_BRIDGE, 'bridge'], [ROAD_BRIDGE, 'bridge'], [AQUEDUCT, 'aqueduct']]), worship: null };

/** What a run reads uses by, as `usesReader` reads it for these classes. */
const READ: UsesRead = { leftAlone: new Set([MINOR_BASILICA, SECULARIZED_MOSQUE, BUILDING]), remains: new Set([RUINS]), kind: WORSHIP };
const NOT = NOT_IN_WORSHIP;

/** A qualifier's time, to the year, the month or the day; `precision` overrides, for a century. */
const precisionOf = (month: number, day: number): number => {
  if (day) return 11;
  return month ? 10 : 9;
};
const at = (year: number, month = 0, day = 0, precision = precisionOf(month, day)): QualifierTime =>
  ({ time: { year, month, day, precision }, julian: false });

/** A class statement from `from` until `until`; one that ended on a day not known says `ended` without `until`. */
const use = (cls: string, from: QualifierTime | null, until: QualifierTime | null, over: Partial<DatedUse> = {}): DatedUse => {
  const start = from ? '0' + Math.abs(from.time.year) : '';
  const end = until ? '0' + until.time.year : '';
  return { property: 'P31', cls, statement: `Q1$${cls.slice(1)}${start}${end}`, from, ended: until !== null, until, ...over };
};

const facts = (datedUses: DatedUse[], over: Partial<StandingFacts> = {}): StandingFacts => ({
  ended: false, endedYear: null, endedAt: null, use: [], conservation: [], heritage: false, classes: [], standingClasses: [], classTimes: [],
  designatedSince: [], inceptions: [], placedSince: [], events: [], made: false, dated: [], datedEvents: [], coordinates: [],
  datedUses, ...over,
});

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate =>
  ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const ended = (from: SourcedDate | null, until: SourcedDate | null): SourcedPeriod => ({ from, ended: true, until, ending: null, what: null });

/** A dated statement of the item's own, as its lifetime reads it. */
const stated = (property: 'P571' | 'P1619', year: number, month = 0, day = 0): DatedStatement => ({
  property, statement: `Q1$${property.slice(1)}`, julian: false, circa: false, time: { year, month, day, precision: day ? 11 : 9 },
});

/** Each use as what it says, the year it began and the year it ended, `open` where it holds, `unknown` where its end has no day. */
const brief = (periods: readonly SourcedPeriod[]) => periods.map((period) =>
  [period.what, period.from?.year ?? null, period.ended ? (period.until?.year ?? 'unknown') : 'open']);

const usesOfPlace = (uses: DatedUse[], stood: SourcedPeriod[] = [], over: Partial<StandingFacts> = {}, inRuins = false, type: string | null = null) =>
  usesOf(facts(uses, over), stood, READ, TODAY, inRuins, type);

describe('usesOf: what a place was used as, and when (#3133)', () => {
  it('reads Hagia Sophia a mosque from 1453 until 1931, not in worship from 1935 until 2020 and a mosque since 2020', () => {
    const uses = [
      use(MOSQUE, at(2020, 7, 10), null, { statement: 'Q12506$c' }),
      use(MUSEUM, at(1935), at(2020), { statement: 'Q12506$b' }),
      use(MOSQUE, at(1453), at(1931), { statement: 'Q12506$a' }),
      // The upper gallery's museum since 2024, which the mosque since 2020 overlaps: no span not in worship.
      use(MUSEUM, at(2024), null, { statement: 'Q12506$e' }),
      // Its title and the museum's other side say no use.
      use(MINOR_BASILICA, at(1966), null), use(SECULARIZED_MOSQUE, at(1931), at(2020)),
    ];
    const read = usesOfPlace(uses, [open(on(537))], {}, false, 'mosque');
    expect(brief(read)).toEqual([['mosque', 1453, 1931], [NOT, 1935, 2020], ['mosque', 2020, 'open']]);
    expect(read[1]).toEqual({
      from: on(1935, { property: 'P31', statement: 'Q12506$b' }), ended: true, until: on(2020, { property: 'P31', statement: 'Q12506$b' }),
      ending: null, what: NOT, useClass: MUSEUM,
    });
    expect(read[2].from).toEqual(on(2020, { month: 7, day: 10, property: 'P31', statement: 'Q12506$c' }));
  });

  it('reads Chora a mosque from the 16th century until 1948, not in worship until 2020 and a mosque since 2020', () => {
    const uses = [use(MOSQUE, at(1600, 0, 0, 7), at(1948)), use(MUSEUM, at(1948), at(2020)), use(MOSQUE, at(2020), null)];
    const read = usesOfPlace(uses);
    expect(brief(read)).toEqual([['mosque', 1600, 1948], [NOT, 1948, 2020], ['mosque', 2020, 'open']]);
    expect(read[0].from?.span).toBe('century');
  });

  it('reads the Tykocin Synagogue a synagogue from 1642 until 1941, and its warehouse and museum one span not in worship since 1941', () => {
    // The synagogue began with the building, and ended: an ended use is a use whatever its start.
    const uses = [use(SYNAGOGUE, at(1642), at(1941)), use(WAREHOUSE, at(1941), at(1957)), use(MUSEUM, at(1976), null)];
    const read = usesOfPlace(uses, [open(on(1642))], {}, false, 'synagogue');
    expect(brief(read)).toEqual([['synagogue', 1642, 1941], [NOT, 1941, 'open']]);
    // The joined span is cited by the warehouse's start and the museum's end.
    expect(read[1]).toMatchObject({ useClass: WAREHOUSE, from: { statement: expect.stringContaining('01941') } });
    expect(read[1]).not.toHaveProperty('fromUseOnly');
  });

  it('says a span is read from use statements alone only where none of its statements is a class (#3254)', () => {
    // I Gesuiti in Venice, a working church its item states a hospital since 1154.
    const byUse = { property: 'P366' } as const;
    expect(usesOfPlace([use(HOSPITAL, at(1154), null, byUse)])).toMatchObject([{ what: NOT, fromUseOnly: true }]);
    // The Tykocin Synagogue's warehouse by a use statement, joined to a museum its class states: the span is the class's.
    const joined = usesOfPlace([use(WAREHOUSE, at(1941), at(1957), byUse), use(MUSEUM, at(1976), null)]);
    expect(brief(joined)).toEqual([[NOT, 1941, 'open']]);
    expect(joined[0]).not.toHaveProperty('fromUseOnly');
    // A use of worship stated by a use statement is a use, and says nothing of how it was read.
    expect(usesOfPlace([use(MOSQUE, at(1985), null, byUse)], [open(on(1869))])[0]).not.toHaveProperty('fromUseOnly');
  });

  it('reads the Fethiye Mosque in Kars a church until 1923, not in worship until 1985 and a mosque since 1985', () => {
    const uses = [use(CHURCH, null, at(1923)), use(WAREHOUSE, at(1923), at(1985)), use(MOSQUE, at(1985), null)];
    expect(brief(usesOfPlace(uses, [open(on(1869))], {}, false, 'mosque'))).toEqual([
      ['church', null, 1923], [NOT, 1923, 1985], ['mosque', 1985, 'open'],
    ]);
  });

  it('weighs each statement not in worship against the uses of worship before joining them: the Fethiye Mosque in Kars with a museum since 1985', () => {
    // A warehouse from 1923 until 1985 and a museum since 1985 beside the mosque since 1985: the museum goes, the warehouse stays.
    const uses = [use(CHURCH, null, at(1923)), use(WAREHOUSE, at(1923), at(1985)), use(MUSEUM, at(1985), null), use(MOSQUE, at(1985), null)];
    expect(brief(usesOfPlace(uses, [open(on(1869))], {}, false, 'mosque'))).toEqual([
      ['church', null, 1923], [NOT, 1923, 1985], ['mosque', 1985, 'open'],
    ]);
  });

  it('keeps Hagia Sophia\'s museum from 1935 until 2020 beside a museum since 2020 the mosque since July 2020 overlaps', () => {
    const uses = [
      use(MOSQUE, at(1453), at(1931)), use(MUSEUM, at(1935), at(2020)), use(MUSEUM, at(2020), null), use(MOSQUE, at(2020, 7, 10), null),
    ];
    expect(brief(usesOfPlace(uses, [open(on(537))], {}, false, 'mosque'))).toEqual([
      ['mosque', 1453, 1931], [NOT, 1935, 2020], ['mosque', 2020, 'open'],
    ]);
  });

  it('keeps apart two spans with a use of worship between them, typed or not, though it is never reported itself', () => {
    // A museum from 1920 until 1930 and from 1960 until 1970 around a religious building from 1940 until 1950.
    const untyped = [use(MUSEUM, at(1920), at(1930)), use(RELIGIOUS_BUILDING, at(1940), at(1950)), use(WAREHOUSE, at(1960), at(1970))];
    expect(brief(usesOfPlace(untyped))).toEqual([[NOT, 1920, 1930], [NOT, 1960, 1970]]);
    // A church between them is reported, and keeps them apart as well.
    const typed = [use(MUSEUM, at(1920), at(1930)), use(CHURCH, at(1940), at(1950)), use(WAREHOUSE, at(1960), at(1970))];
    expect(brief(usesOfPlace(typed))).toEqual([[NOT, 1920, 1930], ['church', 1940, 1950], [NOT, 1960, 1970]]);
    // With none between them, they are one span, open where the later is.
    expect(brief(usesOfPlace([use(MUSEUM, at(1920), at(1930)), use(WAREHOUSE, at(1960), null)]))).toEqual([[NOT, 1920, 'open']]);
  });

  it('keeps no span not in worship that a use of worship overlaps, typed or not, kept or not', () => {
    // A museum beside a church: a working church that shows its treasury.
    expect(brief(usesOfPlace([use(CHURCH, at(1950), at(2000)), use(MUSEUM, at(1960), at(1990))]))).toEqual([['church', 1950, 2000]]);
    // A religious building of no type stands against it too, and is never reported itself.
    expect(usesOfPlace([use(RELIGIOUS_BUILDING, at(1950), at(2000)), use(MUSEUM, at(1960), at(1990))])).toEqual([]);
    // A church that began with the place is left out as a use, and still stands against the museum.
    expect(usesOfPlace([use(CHURCH, at(1913), null), use(MUSEUM, at(1990), null)], [open(on(1913))])).toEqual([]);
    // A use of worship whose end is not known reaches as far as it may.
    expect(brief(usesOfPlace([use(CHURCH, at(1920), null, { ended: true }), use(MUSEUM, at(1990), null)]))).toEqual([['church', 1920, 'unknown']]);
  });

  it('says nothing where every use is the type the place is filed under: a railway bridge always a bridge', () => {
    const read = { ...READ, kind: BRIDGES };
    const bridge = facts([use(RAILWAY_BRIDGE, at(1910), at(1950)), use(ROAD_BRIDGE, at(1950), null)]);
    expect(usesOf(bridge, [open(on(1890))], read, TODAY, false, 'bridge')).toEqual([]);
    // Filed under another type, or none, the same uses say something.
    expect(brief(usesOf(bridge, [open(on(1890))], read, TODAY, false, 'aqueduct'))).toEqual([['bridge', 1910, 'open']]);
    expect(brief(usesOf(bridge, [open(on(1890))], read, TODAY, false, null))).toEqual([['bridge', 1910, 'open']]);
  });

  it('leaves alone a use that bears on no kind: a lighthouse or a museum on a bridge', () => {
    const read = { ...READ, kind: BRIDGES };
    expect(usesOf(facts([use(LIGHTHOUSE, at(1920), at(1960)), use(MUSEUM, at(1980), null)]), [], read, TODAY)).toEqual([]);
  });

  it('reports a list with a span not in worship though every use of worship is the place\'s type', () => {
    expect(brief(usesOfPlace([use(MUSEUM, at(2015), null)], [open(on(1900))], {}, false, 'temple'))).toEqual([[NOT, 2015, 'open']]);
    expect(usesOfPlace([use(MOSQUE, at(1571), at(1950)), use(MOSQUE, at(1960), null)], [open(on(1298))], {}, false, 'mosque')).toEqual([]);
  });

  it('leaves out a use that ended before 1900, before a visit is recorded: Gloucester Cathedral\'s abbey until 1540', () => {
    expect(usesOfPlace([use(ABBEY, at(1089), at(1540))])).toEqual([]);
    expect(usesOfPlace([use(ABBEY, at(1089), at(1899, 12, 31))])).toEqual([]);
    // One that ended within 1900, to the year or on 1 July, held on a day a visit may be recorded on.
    expect(brief(usesOfPlace([use(ABBEY, at(1089), at(1900))]))).toEqual([['monastery', 1089, 1900]]);
    expect(brief(usesOfPlace([use(ABBEY, at(1089), at(1900, 7, 1))]))).toEqual([['monastery', 1089, 1900]]);
  });

  it('keeps a use that ended on a day not known only where it began in 1900 or later', () => {
    const endedUnknown = (from: QualifierTime | null) => use(MUSEUM, from, null, { ended: true });
    expect(usesOfPlace([endedUnknown(at(1850))])).toEqual([]);
    expect(usesOfPlace([endedUnknown(at(1899))])).toEqual([]);
    expect(brief(usesOfPlace([endedUnknown(at(1900))]))).toEqual([[NOT, 1900, 'unknown']]);
    // With no start either, it names no date at all.
    expect(usesOfPlace([endedUnknown(null)])).toEqual([]);
  });

  it('leaves out a use that ended before the place began, an earlier building\'s', () => {
    // Not an item: a church built from 1950 whose item dates a museum from 1920 until 1939 in the building before it.
    expect(usesOfPlace([use(MUSEUM, at(1920), at(1939))], [open(on(1950))])).toEqual([]);
    // Ending in the year the place began is not before it.
    expect(brief(usesOfPlace([use(MUSEUM, at(1920), at(1950))], [open(on(1950))]))).toEqual([[NOT, 1920, 1950]]);
  });

  it('leaves out a class dated until the day the place ended: Nelson\'s Pillar, a column until 8 March 1966', () => {
    const pillar = [ended(on(1809, { month: 10, day: 21, property: 'P1619' }), on(1966, { month: 3, day: 8, property: 'P576' }))];
    expect(usesOfPlace([use(VICTORY_COLUMN, at(1809, 10, 21), at(1966, 3, 8))], pillar)).toEqual([]);
    // An end the place outlived is a use's end.
    expect(brief(usesOfPlace([use(VICTORY_COLUMN, at(1809, 10, 21), at(1922))], pillar))).toEqual([[NOT, 1809, 1922]]);
  });

  it('leaves out a use that holds today and began with the place, by its standing or by its inception', () => {
    // The Trenčín Synagogue, built in 1913 and a synagogue since 1913, read by its standing.
    expect(usesOfPlace([use(SYNAGOGUE, at(1913), null)], [open(on(1913))])).toEqual([]);
    // A use stated from before the standing's start began with it too.
    expect(usesOfPlace([use(SYNAGOGUE, at(1910), null)], [open(on(1913))])).toEqual([]);
    // The same read by its inception, where the run reports no standing.
    expect(usesOfPlace([use(SYNAGOGUE, at(1913), null)], [], { dated: [stated('P571', 1913)] })).toEqual([]);
    // Lala Mustafa Pasha Mosque, built in 1298, a mosque since 1571, filed as a cathedral.
    expect(brief(usesOfPlace([use(MOSQUE, at(1571), null)], [open(on(1298))], { dated: [stated('P571', 1298)] }, false, 'cathedral')))
      .toEqual([['mosque', 1571, 'open']]);
  });

  it('keeps a use that opened with the official opening, which as often opens the use: Castel Sant\'Angelo\'s museum of 1906', () => {
    const opening = { dated: [stated('P1619', 1906, 2, 13)] };
    expect(brief(usesOfPlace([use(MUSEUM, at(1906, 2, 13), null)], [open(on(135))], opening))).toEqual([[NOT, 1906, 'open']]);
    // An inception on that day would say the museum is what the place is.
    expect(usesOfPlace([use(MUSEUM, at(1906, 2, 13), null)], [open(on(135))], { dated: [stated('P571', 1906, 2, 13)] })).toEqual([]);
  });

  it('leaves out a use begun before 1901 that holds today on a place in ruins: St Augustine\'s Abbey is no hospital since 1165', () => {
    const hospital = [use(HOSPITAL, at(1165), null)];
    // By the item's class, under ruins, or by the run's reading of the place in ruins.
    expect(usesOfPlace(hospital, [open(on(597))], { classes: [RUINS] })).toEqual([]);
    expect(usesOfPlace(hospital, [open(on(597))], {}, true)).toEqual([]);
    // On a place that stands whole it is a use.
    expect(brief(usesOfPlace(hospital, [open(on(597))]))).toEqual([[NOT, 1165, 'open']]);
  });

  it('keeps a use begun after 1900 on a place in ruins: the Aegidienkirche in Hanover, a memorial since 1952', () => {
    expect(brief(usesOfPlace([use(MEMORIAL, at(1952), null)], [open(on(1347))], { classes: [RUINS] }))).toEqual([[NOT, 1952, 'open']]);
    expect(brief(usesOfPlace([use(MEMORIAL, at(1952), null)], [open(on(1347))], {}, true))).toEqual([[NOT, 1952, 'open']]);
  });

  it('leaves out a use dated ahead, at its start or its end, and keeps one that begins today', () => {
    expect(usesOfPlace([use(MUSEUM, at(2027), null)])).toEqual([]);
    expect(usesOfPlace([use(MUSEUM, at(2024), at(2026, 12, 25))])).toEqual([]);
    // An end in a later year is no end of a use that still holds: never "ended on a day not known".
    expect(usesOfPlace([use(MUSEUM, at(2024), at(2027))])).toEqual([]);
    expect(usesOfPlace([use(MUSEUM, at(2026, 12, 21), null)])).toEqual([]);
    expect(brief(usesOfPlace([use(MUSEUM, at(2026, 12, 20), null)]))).toEqual([[NOT, 2026, 'open']]);
  });

  it('leaves out a class left alone: Hagia Sophia\'s minor basilica since 1966', () => {
    expect(usesOfPlace([use(MINOR_BASILICA, at(1966), null)])).toEqual([]);
    // The same class read through the kind, were it not left alone: no class of worship, so a span not in worship.
    expect(brief(usesOf(facts([use(MINOR_BASILICA, at(1966), null)]), [], { ...READ, leftAlone: new Set() }, TODAY)))
      .toEqual([[NOT, 1966, 'open']]);
  });

  it('proposes one use where two statements of one type meet or overlap, from the first start to the last end', () => {
    // The museum stated by P31 and by P366 alike.
    const both = [use(MUSEUM, at(1935), at(2020)), use(MUSEUM, at(1935), at(2020), { property: 'P366', statement: 'Q12506$d' })];
    expect(brief(usesOfPlace(both))).toEqual([[NOT, 1935, 2020]]);
    // A museum from 1935 until 1960 and again from 1960.
    expect(brief(usesOfPlace([use(MUSEUM, at(1960), null), use(MUSEUM, at(1935), at(1960))]))).toEqual([[NOT, 1935, 'open']]);
    // Merged before the rules weigh it: a mosque from 1453 until 1700 and again from 1700 is one since 1453,
    // though its first statement alone ended before a visit is recorded.
    expect(brief(usesOfPlace([use(MOSQUE, at(1700), null), use(MOSQUE, at(1453), at(1700))]))).toEqual([['mosque', 1453, 'open']]);
    // A later statement inside an earlier one keeps the earlier end.
    expect(brief(usesOfPlace([use(MOSQUE, at(1453), at(1931)), use(MOSQUE, at(1900), at(1920))]))).toEqual([['mosque', 1453, 1931]]);
    // A later end than the earlier one's is the use's end.
    expect(brief(usesOfPlace([use(MOSQUE, at(1453), at(1910)), use(MOSQUE, at(1905), at(1931))]))).toEqual([['mosque', 1453, 1931]]);
    // Two classes of one type are one use: a railway and a road bridge over the same years.
    expect(brief(usesOf(facts([use(RAILWAY_BRIDGE, at(1910), at(1950)), use(ROAD_BRIDGE, at(1930), null)]), [], { ...READ, kind: BRIDGES }, TODAY)))
      .toEqual([['bridge', 1910, 'open']]);
  });

  it('merges two statements of one type begun on the same day, one ended on a day not known and one open, in either order', () => {
    const endedUnknown = use(MOSQUE, at(1950, 1, 1), null, { ended: true, statement: 'Q1$a' });
    const open = use(MOSQUE, at(1950, 1, 1), null, { statement: 'Q1$b' });
    expect(brief(usesOfPlace([endedUnknown, open]))).toEqual([['mosque', 1950, 'open']]);
    expect(brief(usesOfPlace([open, endedUnknown]))).toEqual([['mosque', 1950, 'open']]);
  });

  it('keeps the outer end where two ends of one type overlap: 1950 stated to the year outlasts 1 January 1950', () => {
    // The end is cited as the statement that stated it: here the one from 1940.
    const [merged] = usesOfPlace([use(MOSQUE, at(1935), at(1950, 1, 1)), use(MOSQUE, at(1940), at(1950))]);
    expect(merged.until).toMatchObject({ year: 1950, month: null, day: null });
    expect(merged.until?.statement).toContain('01940');
    // Either way round: here the one from 1935.
    const [other] = usesOfPlace([use(MOSQUE, at(1935), at(1950)), use(MOSQUE, at(1940), at(1950, 1, 1))]);
    expect(other.until).toMatchObject({ year: 1950, month: null, day: null });
    expect(other.until?.statement).toContain('01935');
  });

  it('keeps apart two statements of one type with a gap between them', () => {
    expect(brief(usesOfPlace([use(MOSQUE, at(1453), at(1931)), use(MOSQUE, at(2020), null)]))).toEqual([
      ['mosque', 1453, 1931], ['mosque', 2020, 'open'],
    ]);
  });

  it('leaves out one statement that ends before it begins, and keeps the place\'s other uses', () => {
    expect(brief(usesOfPlace([use(MUSEUM, at(1980), at(1950)), use(MOSQUE, at(1935), at(2020))]))).toEqual([['mosque', 1935, 2020]]);
  });

  it('leaves out a merged use that holds today from a day not known: the Granada Charterhouse, a monastery', () => {
    expect(usesOfPlace([use(MOSQUE, null, at(1960)), use(MOSQUE, at(1960), null)])).toEqual([]);
  });

  it('puts first the use whose start is not known', () => {
    expect(brief(usesOfPlace([use(MOSQUE, at(1935), at(2020)), use(WAREHOUSE, null, at(1930))]))).toEqual([
      [NOT, null, 1930], ['mosque', 1935, 2020],
    ]);
  });
});

describe('usesReader: what a run reads its items\' uses by (#3133)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  /** Each class with the classes it is a kind of, itself among them; a class not named is a kind of itself alone. */
  const TREE: Record<string, string[]> = {
    [MINOR_BASILICA]: [MINOR_BASILICA, 'Q2977'],
    [SECULARIZED_MOSQUE]: [SECULARIZED_MOSQUE, FORMER_ENTITY],
    [MEMORIAL]: [MEMORIAL, MONUMENT],
    [MONASTERY_RUINS]: [MONASTERY_RUINS, RUINS],
    [DEMOLISHED_COLUMN]: [DEMOLISHED_COLUMN, DESTROYED],
  };
  const VALUES: Record<string, RegExp> = { c: /VALUES \?c \{([^}]*)\}/, root: /VALUES \?root \{([^}]*)\}/ };
  const valuesOf = (query: string, name: 'c' | 'root') =>
    [...(VALUES[name].exec(query)?.[1] ?? '').matchAll(/wd:(Q\d+)/g)].map(([, qid]) => qid);
  /** The live service, as these classes stand on it. */
  const service = () => vi.fn(async (query: string): Promise<SparqlBinding[]> => {
    const roots = new Set(valuesOf(query, 'root'));
    return valuesOf(query, 'c').flatMap((cls) => (TREE[cls] ?? [cls]).filter((root) => roots.has(root)).map((root) => ({ c: e(cls), root: e(root) })));
  });
  const ROOTS = { designations: ['Q9259'], remains: [RUINS, DESTROYED] };
  const HAGIA_SOPHIA = facts([
    use(MOSQUE, at(1453), at(1931)), use(MUSEUM, at(1935), at(2020)), use(MOSQUE, at(2020), null),
    use(MINOR_BASILICA, at(1966), null), use(SECULARIZED_MOSQUE, at(1931), at(2020)),
  ], { classes: [MOSQUE] });
  // The Monument to the Constitution of 1812 in Cádiz: a building from 1912 until 1929, the years it was built in.
  const CADIZ = facts([use(BUILDING, at(1912), at(1929))], { classes: [MONUMENT] });
  const AEGIDIENKIRCHE = facts([use(MEMORIAL, at(1952), null)], { classes: [MONASTERY_RUINS] });
  /** Places of worship's reading, as `worshipUses` gives it, and the classes it was asked of. */
  const kindOf = () => vi.fn(async (_sparql: unknown, classes: readonly string[]) => ({
    types: new Map([...WORSHIP.types].filter(([cls]) => classes.includes(cls))), worship: WORSHIP.worship,
  }));

  it('asks nothing where no item states a dated class or use, and reads what the kind is of no class (#3254)', async () => {
    const sparql = service();
    const kind = kindOf();
    expect(await usesReader(sparql, new Map([['Q1', facts([])]]), ROOTS, kind))
      .toEqual({ leftAlone: new Set(), remains: new Set(), kind: { types: new Map(), worship: WORSHIP.worship } });
    expect(sparql).not.toHaveBeenCalled();
    // Places of worship still reads that no span is stated: the kind is asked of no class, which asks no service.
    expect(kind).toHaveBeenCalledWith(sparql, []);
  });

  it('leaves alone a title, a former class and a building, and asks the kind of the rest alone', async () => {
    const sparql = service();
    const kind = kindOf();
    const read = await usesReader(sparql, new Map([['Q12506', HAGIA_SOPHIA], ['Q5970404', CADIZ], ['Q314012', AEGIDIENKIRCHE]]), ROOTS, kind);
    expect([...read.leftAlone].sort()).toEqual([BUILDING, MINOR_BASILICA, SECULARIZED_MOSQUE].sort());
    // A memorial is a monument, which is left alone by itself and never by its tree.
    expect(read.leftAlone.has(MEMORIAL)).toBe(false);
    expect([...kind.mock.calls[0][1]].sort()).toEqual([MEMORIAL, MOSQUE, MUSEUM].sort());
    expect([...read.kind.types]).toEqual([[MOSQUE, 'mosque']]);
    const roots = valuesOf(sparql.mock.calls[0][0], 'root');
    expect(roots).toEqual(expect.arrayContaining([...Object.keys(LEFT_ALONE_ROOTS), 'Q9259', RUINS, DESTROYED]));
    expect(roots).not.toContain(MONUMENT);
    expect(Object.keys(LEFT_ALONE_CLASSES)).toContain(MONUMENT);
  });

  it('reads remains of the own classes of the items with a use that holds today, and of no other', async () => {
    // Nelson's Pillar, a demolished column whose only use ended; the Aegidienkirche, a ruin and a memorial today.
    const pillar = facts([use(VICTORY_COLUMN, at(1809), at(1922))], { classes: [DEMOLISHED_COLUMN] });
    const sparql = service();
    const read = await usesReader(sparql, new Map([['Q2350741', pillar], ['Q314012', AEGIDIENKIRCHE]]), ROOTS, kindOf());
    expect([...read.remains]).toEqual([MONASTERY_RUINS]);
    const remainsAsked = sparql.mock.calls.map(([query]) => query)
      .filter((query) => valuesOf(query, 'root').sort().join() === [RUINS, DESTROYED].sort().join());
    expect(remainsAsked.flatMap((query) => valuesOf(query, 'c'))).toEqual([MONASTERY_RUINS]);
  });

  it('reads what usesOf takes: Hagia Sophia\'s mosques and its span not in worship, and the Aegidienkirche\'s on its ruin', async () => {
    const read = await usesReader(service(), new Map([['Q12506', HAGIA_SOPHIA], ['Q314012', AEGIDIENKIRCHE]]), ROOTS, kindOf());
    expect(brief(usesOf(HAGIA_SOPHIA, [open(on(537))], read, TODAY, false, 'mosque'))).toEqual([
      ['mosque', 1453, 1931], [NOT, 1935, 2020], ['mosque', 2020, 'open'],
    ]);
    expect(brief(usesOf(AEGIDIENKIRCHE, [open(on(1347))], read, TODAY))).toEqual([[NOT, 1952, 'open']]);
  });
});
