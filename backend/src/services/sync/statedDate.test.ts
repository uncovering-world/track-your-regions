import { describe, it, expect } from 'vitest';
import { dateOfStatement, madeDateOf, madeDatesOf, type StatedDate } from './statedDate.js';
import { statedDateOf, type InceptionBounds, type StatedTime } from './subset/standing.js';

/** A stated time as the subset or the query service hands it. */
const stated = (
  year: number, precision: number,
  { month = 0, day = 0, julian = false, circa = false, ...bounds }: Partial<Omit<StatedTime, 'year' | 'precision'> & Omit<StatedDate, 'time'>> = {},
): StatedDate => ({ time: { year, month, day, precision }, julian, circa, ...bounds });

/** A year to the year, as a bound (`P1319`) states one. */
const toYear = (year: number): StatedTime => ({ year, month: 0, day: 0, precision: 9 });

const NOW = new Date('2026-12-01T12:00:00Z');

describe('madeDateOf', () => {
  it('reads a work stated to the decade and bounded by nothing as the decade', () => {
    expect(madeDateOf([stated(1503, 8)], NOW))
      .toEqual({ year: 1503, month: null, day: null, span: 'decade', circa: false });
  });

  it('reads the Rosetta Stone as 196 BC, to the year and nothing coarser', () => {
    expect(madeDateOf([stated(-196, 9)], NOW))
      .toEqual({ year: -196, month: null, day: null, span: null, circa: false });
  });

  it('reads a work stated to its century as the century, never as a year it was not given', () => {
    expect(madeDateOf([stated(1550, 7)], NOW))
      .toEqual({ year: 1550, month: null, day: null, span: 'century', circa: false });
    expect(madeDateOf([stated(1880, 8)], NOW)).toMatchObject({ span: 'decade' });
  });

  it('keeps circa as about', () => {
    expect(madeDateOf([stated(-100, 9, { circa: true })], NOW)).toMatchObject({ year: -100, circa: true });
  });

  it('reads a work older than any place, the Clacton Spear of 400,000 BC, which a place date refuses', () => {
    const spear = stated(-400000, 4);
    expect(madeDateOf([spear], NOW)).toEqual({ year: -400000, month: null, day: null, span: 'millennium', circa: false });
    expect(dateOfStatement(spear, 2026)).toBeNull();
    // And still nothing before the oldest tools.
    expect(madeDateOf([stated(-4000000, 3)], NOW)).toBeNull();
  });

  it('reads a day stated in the Julian calendar as the Gregorian day it is', () => {
    expect(madeDateOf([stated(1564, 11, { month: 2, day: 15, julian: true })], NOW))
      .toEqual({ year: 1564, month: 2, day: 25, span: null, circa: false });
  });

  it('takes the first inception a date can hold, and none where nothing can', () => {
    expect(madeDateOf([null, stated(2300, 9), stated(1830, 9)], NOW)).toMatchObject({ year: 1830 });
    expect(madeDateOf([], NOW)).toBeNull();
    expect(madeDatesOf([null, stated(1877, 9), stated(2300, 9), stated(1879, 9)], NOW).map(({ year }) => year)).toEqual([1877, 1879]);
  });

  it('reads a date after AD 1000 stated coarser than a century as its year, an entry error', () => {
    expect(madeDateOf([stated(1920, 4)], NOW)).toEqual({ year: 1920, month: null, day: null, span: null, circa: false });
  });

  describe('a time coarser than a year, bounded by an earliest date alone (#2724)', () => {
    it('reads the 1500s from 1503 as about 1503', () => {
      expect(madeDateOf([stated(1503, 8, { earliest: toYear(1503) })], NOW))
        .toEqual({ year: 1503, month: null, day: null, span: null, circa: true });
    });

    it('reads the 16th century from 1507 as about 1507', () => {
      expect(madeDateOf([stated(1511, 7, { month: 1, day: 1, earliest: toYear(1507) })], NOW))
        .toEqual({ year: 1507, month: null, day: null, span: null, circa: true });
    });

    it('reads 1487 to the millennium, from 1487, as about 1487, not as the year it was entered', () => {
      expect(madeDateOf([stated(1487, 6, { earliest: toYear(1487) })], NOW))
        .toEqual({ year: 1487, month: null, day: null, span: null, circa: true });
    });

    it('reads a bound stated to the day as its year', () => {
      expect(madeDateOf([stated(1050, 7, { earliest: { year: 1099, month: 6, day: 9, precision: 11 } })], NOW))
        .toEqual({ year: 1099, month: null, day: null, span: null, circa: true });
    });

    it('reads the time as stated where the bound is no year, or falls outside the period it states', () => {
      // Kecharis Monastery: the 11th century, from the 11th century.
      expect(madeDateOf([stated(1001, 7, { earliest: { year: 1001, month: 0, day: 0, precision: 7 } })], NOW))
        .toMatchObject({ year: 1001, span: 'century', circa: false });
      expect(madeDateOf([stated(1830, 8, { earliest: toYear(1790) })], NOW))
        .toEqual({ year: 1830, month: null, day: null, span: 'decade', circa: false });
    });

    it('reads a time stated to the year as stated, whatever its bounds', () => {
      expect(madeDateOf([stated(1831, 9, { earliest: toYear(1829) })], NOW))
        .toEqual({ year: 1831, month: null, day: null, span: null, circa: false });
    });

    it("reads the subset's statement: the Mona Lisa's inception with its bounds, as Wikidata holds it", () => {
      const julian = 'http://www.wikidata.org/entity/Q1985786';
      const date = statedDateOf({
        id: 'Q12418$1', value: { time: '+1503-00-00T00:00:00Z', precision: 8, calendarmodel: julian },
        qualifiers: {
          P1319: [{ time: '+1503-00-00T00:00:00Z', precision: 9, calendarmodel: julian }],
          P1326: [{ time: '+1506-00-00T00:00:00Z', precision: 9, calendarmodel: julian }],
        },
      });
      expect(date).toMatchObject({ earliest: toYear(1503), latest: toYear(1506), start: null, end: null });
      expect(madeDateOf([date], NOW)).toEqual({ year: 1503, month: null, day: null, span: null, circa: false, until: { year: 1506, month: null, day: null, span: null, circa: false } });
      // A place reads the same statement by its first year (#2724).
      expect(date && dateOfStatement(date, 2026)).toEqual({ year: 1503, month: null, day: null, span: null, circa: true });
    });

    it('reads a statement from its bound to the year, not from a coarser one listed first, and from the earlier of two years', () => {
      const julian = 'http://www.wikidata.org/entity/Q1985786';
      const bounded = (...bounds: Array<[string, number]>) => statedDateOf({
        id: 'Q12418$1', value: { time: '+1503-00-00T00:00:00Z', precision: 8, calendarmodel: julian },
        qualifiers: { P1319: bounds.map(([time, precision]) => ({ time, precision, calendarmodel: julian })) },
      });
      const coarseFirst = bounded(['+1500-00-00T00:00:00Z', 8], ['+1503-00-00T00:00:00Z', 9]);
      expect(coarseFirst?.earliest).toEqual(toYear(1503));
      expect(coarseFirst && dateOfStatement(coarseFirst, 2026)).toMatchObject({ year: 1503, span: null, circa: true });
      expect(bounded(['+1507-00-00T00:00:00Z', 9], ['+1503-00-00T00:00:00Z', 9])?.earliest).toEqual(toYear(1503));
      expect(bounded(['+1500-00-00T00:00:00Z', 8])?.earliest).toMatchObject({ year: 1500, precision: 8 });
    });
  });

  describe('the range a statement dates a work to (#3354, ADR-0306)', () => {
    /** An end or a bound: its year, and its precision where it is no year. */
    type At = number | [year: number, precision: number, month?: number, day?: number];
    const time = (at: At): StatedTime => {
      const [year, precision, month = 0, day = 0] = typeof at === 'number' ? [at, 9] : at;
      return { year, month, day, precision };
    };
    const between = (first: At, last: At): Partial<InceptionBounds> => ({ earliest: time(first), latest: time(last) });
    const during = (first: At, last: At): Partial<InceptionBounds> => ({ start: time(first), end: time(last) });
    /** What the catalogue holds, as "1494..1498", an end's span and circa after it. */
    const read = (...inceptions: StatedDate[]): string | null => {
      const made = madeDateOf(inceptions, NOW);
      const end = (date: NonNullable<typeof made>['until']) =>
        date && [[date.year, date.month, date.day].filter((part) => part !== null).join('/'), date.span, date.circa && 'circa'].filter(Boolean).join(' ');
      return made && [end(made), end(made.until)].filter(Boolean).join('..');
    };

    // Each as its item states it in the local copy of Wikidata.
    it.each<[string, StatedDate, string]>([
      ['the Last Judgment, the 16th century', stated(1600, 7, between(1536, 1541)), '1536..1541'],
      ['the Last Supper, the 1490s, by its start and end', stated(1490, 8, during(1494, 1498)), '1494..1498'],
      ['the Venus de Milo, the 2nd century BC', stated(-140, 7, between(-150, -125)), '-150..-125'],
      ['the Mona Lisa, the 1500s', stated(1503, 8, between(1503, 1506)), '1503..1506'],
      ["the Prado's copy of it, the 16th century", stated(1511, 7, { month: 1, day: 1, ...between(1507, 1516) }), '1507..1516'],
      ['the Coatlicue, 1487 to the millennium', stated(1487, 6, between(1487, 1520)), '1487..1520'],
      ['the Sistine Chapel ceiling, a year', stated(1508, 9, between(1508, 1512)), '1508..1512'],
      ['the Discobolus, whose range only touches the decade it states', stated(-450, 8, between(-460, -450)), '-460..-450'],
      ['the Dance of Life, whose value is an entry error', stated(2000, 6, during(1899, 1900)), '1899..1900'],
      ['the Iron Crown, between two centuries', stated(1000, 6, between([400, 7], [1000, 7])), '400 century..1000 century'],
      ['Augustus of Prima Porta, across the eras, circa on both ends', stated(-20, 9, { circa: true, ...between(-20, 37) }), '-20 circa..37 circa'],
      ['the Wedding at Cana, whose bounds are days, by their years', stated(1562, 8, between([1562, 11, 6, 6], [1563, 11, 10, 6])), '1562..1563'],
    ])('reads %s', (_name, statement, held) => {
      expect(read(statement)).toBe(held);
    });

    it.each<[string, StatedDate, string]>([
      ['Liberty Leading the People, October to December 1830', stated(1830, 9, between([1830, 10, 10], [1830, 10, 12])), '1830'],
      ['the Congregation Leaving the Church, the 1880s, January to February 1884', stated(1880, 8, between([1884, 10, 1], [1884, 10, 2])), '1884'],
      ['a day whose bounds are its year', stated(1888, 11, { month: 7, day: 4, ...between(1888, 1888) }), '1888/7/4'],
    ])('reads ends of one year as one date: %s', (_name, statement, held) => {
      expect(read(statement)).toBe(held);
    });

    it.each<[string, StatedDate, string]>([
      ['the Rosetta Stone, a year', stated(-196, 9), '-196'],
      ['the Capitoline Wolf, a bare century', stated(-500, 7), '-500 century'],
      ['Sunset at Montmajour, a day', stated(1888, 11, { month: 7, day: 4 }), '1888/7/4'],
      ['the Burghers of Calais, a start alone', stated(1888, 9, { start: time(1884) }), '1888'],
      ['the Temptation of St Anthony, a latest date alone', stated(1510, 8, { latest: time(1515) }), '1510 decade'],
      ['an earliest date and an end, which are no pair', stated(1503, 8, { earliest: time(1503), end: time(1506) }), '1503 circa'],
      ['Le Désespéré, whose bounds lie after its year', stated(1840, 9, between(1843, 1845)), '1840'],
      ['one whose bounds lie before its year', stated(1888, 9, during(1884, 1886)), '1888'],
      ['the Papyrus Jarf, whose bounds lost their BC', stated(-2500, 7, { circa: true, ...between(2589, 2532) }), '-2500 century circa'],
      ['one whose last date is before its first', stated(1500, 7, between(1520, 1510)), '1520 circa'],
    ])('reads the date alone: %s', (_name, statement, held) => {
      expect(read(statement)).toBe(held);
    });

    it('takes the earliest and the latest before a start and an end, and the outer of two bounds', () => {
      expect(read(stated(1500, 7, { ...between(1501, 1510), ...during(1503, 1505) }))).toBe('1501..1510');
      const julian = 'http://www.wikidata.org/entity/Q1985786';
      const years = (...all: number[]) => all.map((year) => ({ time: `${year < 0 ? '-' : '+'}${String(Math.abs(year)).padStart(4, '0')}-00-00T00:00:00Z`, precision: 9, calendarmodel: julian }));
      // The Turin King List states two earliest dates and two latest.
      const kings = statedDateOf({ id: 'Q622770$1', value: { ...years(-1279)[0], precision: 7 }, qualifiers: { P1319: years(-1279, -1292), P1326: years(-1213, -1191) } });
      expect(kings && read(kings)).toBe('-1292..-1191');
    });

    it('reads two inceptions of one work as a disagreement, by the first, never as a range', () => {
      expect(read(stated(1485, 9), stated(1480, 8, during(1484, 1485)))).toBe('1485');
    });
  });
});
