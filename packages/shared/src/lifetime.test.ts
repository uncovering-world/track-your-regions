import { describe, expect, it } from 'vitest';
import { compareApproximate } from './approximateDates.js';
import {
  besideFounding, bridgedStanding, comparePlaceDates, correctedMade, madeDateFrom, sameMadeDate, FURTHEST_YEARS_AHEAD, isValidPlaceDate, julianToGregorian, latestDayOnEarth,
  longGapsOf, periodsFault, positionOrder, positionsFault, conditionOrder, conditionsFault, isCondition, PLACE_RUINED, PLACE_SECULAR, samePlaceDate,
  isOpening, OPENING_PROPERTY, samePeriod, standsBy, startOrder, startWord, keyOfUse, withOpening, type PlaceDate, type PlacePeriod,
} from './lifetime.js';

const date = (year: number, rest: Partial<Omit<PlaceDate, 'year'>> = {}): PlaceDate =>
  ({ year, month: null, day: null, span: null, circa: false, ...rest });

describe('a date of a place\'s lifetime (#1719)', () => {
  it('holds a BC year to the millennium, about, as Göbekli Tepe begins', () => {
    expect(isValidPlaceDate(date(-9999, { span: 'millennium', circa: true }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(-35000, { span: 'millennium' }), 2026)).toBe(true);
  });

  it('refuses year zero, a year past the latest and one before the earliest', () => {
    expect(isValidPlaceDate(date(0), 2026)).toBe(false);
    expect(isValidPlaceDate(date(2027), 2026)).toBe(false);
    expect(isValidPlaceDate(date(-100_001), 2026)).toBe(false);
    expect(isValidPlaceDate(date(1.5), 2026)).toBe(false);
  });

  it('holds a month only within a year and a day only within a month the month has', () => {
    expect(isValidPlaceDate(date(1931, { month: 12, day: 5 }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(2024, { month: 1 }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(1931, { day: 5 }), 2026)).toBe(false);
    expect(isValidPlaceDate(date(1931, { month: 13 }), 2026)).toBe(false);
    expect(isValidPlaceDate(date(1931, { month: 4, day: 31 }), 2026)).toBe(false);
  });

  it('counts a BC leap year one later than an AD one, as 1 BC and 5 BC are', () => {
    expect(isValidPlaceDate(date(-1, { month: 2, day: 29 }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(-5, { month: 2, day: 29 }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(-4, { month: 2, day: 29 }), 2026)).toBe(false);
    expect(isValidPlaceDate(date(1900, { month: 2, day: 29 }), 2026)).toBe(false);
    expect(isValidPlaceDate(date(2000, { month: 2, day: 29 }), 2026)).toBe(true);
  });

  it('holds a span only on a year with no month', () => {
    expect(isValidPlaceDate(date(-3000, { span: 'century', circa: true }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(1880, { span: 'decade', month: 3 }), 2026)).toBe(false);
  });

  it('compares two dates field by field', () => {
    expect(samePlaceDate(date(1883), date(1883))).toBe(true);
    expect(samePlaceDate(date(1883), date(1883, { circa: true }))).toBe(false);
    expect(samePlaceDate(date(-3000, { span: 'century' }), date(-3000))).toBe(false);
    expect(samePlaceDate(null, null)).toBe(true);
    expect(samePlaceDate(date(1883), null)).toBe(false);
  });
});

describe('a day of the Julian calendar, as the Gregorian day it is (#1719)', () => {
  it('turns 29 February 1500, which the Gregorian calendar lacks, into 10 March 1500, a day the rule holds', () => {
    const gregorian = julianToGregorian(1500, 2, 29);
    expect(gregorian).toEqual({ year: 1500, month: 3, day: 10 });
    if (gregorian === null) return;
    expect(isValidPlaceDate(date(gregorian.year, { month: gregorian.month, day: gregorian.day }), 2026)).toBe(true);
    expect(isValidPlaceDate(date(1500, { month: 2, day: 29 }), 2026)).toBe(false);
  });

  it('meets the days the two calendars are known to meet on', () => {
    // The Gregorian reform: 4 October 1582 Julian was followed by 15 October.
    expect(julianToGregorian(1582, 10, 5)).toEqual({ year: 1582, month: 10, day: 15 });
    // Russia's change: 31 January 1918 Julian was followed by 14 February.
    expect(julianToGregorian(1918, 2, 1)).toEqual({ year: 1918, month: 2, day: 14 });
    // Julian day 0, 1 January 4713 BC, is 24 November 4714 BC.
    expect(julianToGregorian(-4713, 1, 1)).toEqual({ year: -4714, month: 11, day: 24 });
  });

  it('crosses the turn of the era with no year zero, either way', () => {
    expect(julianToGregorian(1, 1, 1)).toEqual({ year: -1, month: 12, day: 30 });
    expect(julianToGregorian(-44, 3, 15)).toEqual({ year: -44, month: 3, day: 13 });
  });

  it('answers null for a day the Julian calendar does not have, as the rule refuses a Gregorian one', () => {
    expect(julianToGregorian(1500, 2, 30)).toBeNull();
    expect(julianToGregorian(1501, 2, 29)).toBeNull();
    expect(julianToGregorian(1500, 4, 31)).toBeNull();
    expect(julianToGregorian(1500, 13, 1)).toBeNull();
    expect(julianToGregorian(1500, 0, 1)).toBeNull();
    expect(julianToGregorian(0, 1, 1)).toBeNull();
    // 1300 leaps in the Julian calendar, not in the Gregorian; 1 BC leaps in both.
    expect(julianToGregorian(1300, 2, 29)).toEqual({ year: 1300, month: 3, day: 8 });
    expect(julianToGregorian(-1, 2, 29)).toEqual({ year: -1, month: 2, day: 27 });
  });
});

describe('the one order of dates (#1719, #2008)', () => {
  it('orders two dates only where the periods they may be do not overlap', () => {
    // 1859 and 6 September 1859; the 1950s and 1955; the 1600s century and 1550.
    expect(comparePlaceDates(date(1859), date(1859, { month: 9, day: 6 }))).toBe(0);
    expect(comparePlaceDates(date(1950, { span: 'decade' }), date(1955))).toBe(0);
    expect(comparePlaceDates(date(1600, { span: 'century' }), date(1550))).toBe(0);
    expect(comparePlaceDates(date(1808), date(1809, { month: 10, day: 21 }))).toBe(-1);
    expect(comparePlaceDates(date(-7000, { span: 'millennium' }), date(-9999, { span: 'millennium' }))).toBe(1);
  });

  it('agrees in sign with a trip\'s order on every dated trip, the only ones a place\'s date is compared with', () => {
    const trips = [
      { year: 2015, month: null, day: null }, { year: 2015, month: 5, day: null }, { year: 2015, month: 5, day: 12 },
      { year: 2022, month: 3, day: null }, { year: 2022, month: 3, day: 1 }, { year: 2022, month: 3, day: 2 },
      { year: 1999, month: 12, day: 31 },
    ];
    for (const a of trips) {
      for (const b of trips) {
        const asPlace = (t: typeof a): PlaceDate => ({ ...t, span: null, circa: false });
        expect(Math.sign(compareApproximate(a, b))).toBe(comparePlaceDates(asPlace(a), asPlace(b)));
      }
    }
  });
});

describe('a period of a place (#2578, ADR-0217)', () => {
  const TODAY = { year: 2026, month: 11, day: 16 };
  const open = (from: PlaceDate | null): PlacePeriod => ({ from, ended: false, until: null });
  const ended = (from: PlaceDate | null, until: PlaceDate | null): PlacePeriod => ({ from, ended: true, until });
  // The Cathedral of Christ the Saviour in Moscow: 1883 to 5 December 1931, and since 2000.
  const CATHEDRAL = [ended(date(1883), date(1931, { month: 12, day: 5 })), open(date(2000))];
  // Nelson's Pillar in Dublin: 1809 to 8 March 1966.
  const PILLAR = [ended(date(1809), date(1966, { month: 3, day: 8 }))];

  it('stands with no standing period or an open one that has begun, and not with only ended ones', () => {
    expect(standsBy([], TODAY)).toBe(true);
    expect(standsBy(CATHEDRAL, TODAY)).toBe(true);
    expect(standsBy(PILLAR, TODAY)).toBe(false);
    expect(standsBy([ended(null, null)], TODAY)).toBe(false);
    expect(standsBy([open(null)], TODAY)).toBe(true);
    // A museum opening on 1 May 2027 does not stand yet, and stands from that day.
    const opening = [open(date(2027, { month: 5, day: 1 }))];
    expect(standsBy(opening, TODAY)).toBe(false);
    expect(standsBy(opening, { year: 2027, month: 4, day: 30 })).toBe(false);
    expect(standsBy(opening, { year: 2027, month: 5, day: 1 })).toBe(true);
  });

  it('holds a gap, an end with no date and a start that is not known', () => {
    expect(periodsFault('stood', CATHEDRAL, TODAY)).toBeNull();
    expect(periodsFault('stood', PILLAR, TODAY)).toBeNull();
    expect(periodsFault('stood', [ended(null, null)], TODAY)).toBeNull();
    // Ponte Santa Trinita in Florence: two gaps.
    expect(periodsFault('stood', [ended(date(1252), date(1557)), ended(date(1569), date(1944)), open(date(1958))], TODAY)).toBeNull();
    // Destroyed and rebuilt within one year, both stated to the year: either may come first.
    expect(periodsFault('stood', [ended(date(1900), date(2010)), open(date(2010))], TODAY)).toBeNull();
  });

  it('refuses standing periods that overlap, are out of order or go on after an open one', () => {
    expect(periodsFault('stood', [ended(date(1883), date(1931)), open(date(1920))], TODAY)).toBe('two periods overlap');
    expect(periodsFault('stood', [open(date(1883)), open(date(2000))], TODAY)).toBe('a period that has not ended is followed by another');
    // Neither the first's end nor the second's start is known, and the second still ended before the first began.
    expect(periodsFault('stood', [ended(date(2000), null), ended(null, date(1950))], TODAY)).toBe('two periods overlap');
    // A period with no known date between two that overlap hides nothing.
    expect(periodsFault('stood', [ended(date(1900), date(1990)), ended(null, null), open(date(1950))], TODAY)).toBe('two periods overlap');
    expect(periodsFault('stood', [open(date(2000)), ended(date(1883), date(1931))], TODAY)).toBe('the periods are not in time order');
  });

  it('reads today as the latest day it is anywhere on Earth', () => {
    expect(latestDayOnEarth(new Date('2026-11-16T09:00:00Z'))).toEqual({ year: 2026, month: 11, day: 16 });
    expect(latestDayOnEarth(new Date('2026-12-31T10:00:00Z'))).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it('lets uses overlap, where standing periods may not', () => {
    expect(periodsFault('used', [open(date(537)), ended(date(1453), date(1931))], TODAY)).toBeNull();
  });

  it('refuses dates stated the wrong way round even where the span of one may hold the other (#2578)', () => {
    // The Church of St. Jaume in Alcúdia: an inception to the century of 1900, a destruction on 18 February 1870.
    const century = date(1900, { span: 'century' });
    const destroyed = date(1870, { month: 2, day: 18 });
    expect(periodsFault('stood', [ended(century, destroyed), open(date(1893))], TODAY)).toBe('it ends before it starts');
    expect(periodsFault('stood', [ended(null, date(1955)), open(date(1950, { span: 'decade' }))], TODAY)).toBe('two periods overlap');
    expect(periodsFault('used', [ended(date(1900, { span: 'century' }), null), open(date(1870))], TODAY)).toBe('the periods are not in time order');
    // The same year, however precisely either is stated, is neither way round.
    expect(periodsFault('stood', [ended(date(2019), date(2019, { month: 6, day: 14 }))], TODAY)).toBeNull();
    expect(periodsFault('stood', [ended(date(1800, { span: 'century' }), destroyed), open(date(1893))], TODAY)).toBeNull();
  });

  it('refuses a period that ends before it starts, an end date on an open period and a date no calendar has', () => {
    expect(periodsFault('stood', [ended(date(2000), date(1931))], TODAY)).toBe('it ends before it starts');
    expect(periodsFault('stood', [{ from: date(1883), ended: false, until: date(1931) }], TODAY)).toBe('it has an end date and has not ended');
    expect(periodsFault('stood', [open(date(1931, { month: 4, day: 31 }))], TODAY)).toBe('its start is not a date');
    expect(periodsFault('used', [ended(null, date(0))], TODAY)).toBe('its end is not a date');
  });

  it('refuses a standing period that ends ahead or a use in the future, and lets a closure and an occurrence lie ahead', () => {
    expect(periodsFault('stood', [ended(date(1809), date(2026, { month: 12, day: 25 }))], TODAY)).toBe('it lies in the future');
    expect(periodsFault('stood', [ended(date(1809), date(2026))], TODAY)).toBeNull();
    expect(periodsFault('used', [open(date(2027))], TODAY)).toBe('its start is not a date');
    // The Pergamon Museum: closed from October 2023 until 2027.
    expect(periodsFault('closed', [ended(date(2023, { month: 10 }), date(2027))], TODAY)).toBeNull();
    // Holy Week in Seville, 2027.
    expect(periodsFault('held', [ended(date(2027, { month: 3, day: 21 }), date(2027, { month: 3, day: 28 }))], TODAY)).toBeNull();
    expect(periodsFault('closed', [ended(date(2023), date(20227))], TODAY)).toBe('its end is not a date');
  });

  it('lets a standing period begin on a day still ahead, open, and refuses one that has ended or begins too far ahead (ADR-0217 decision 2)', () => {
    // A place whose opening day is known stands from that day: tomorrow, or a tower opening in 2030.
    expect(periodsFault('stood', [open(date(2026, { month: 11, day: 17 }))], TODAY)).toBeNull();
    expect(periodsFault('stood', [open(date(2030))], TODAY)).toBeNull();
    // The Cathedral of Christ the Saviour, had its rebuilding been dated ahead: the gap ends on that day.
    expect(periodsFault('stood', [ended(date(1883), date(1931, { month: 12, day: 5 })), open(date(2030))], TODAY)).toBeNull();
    expect(periodsFault('stood', [ended(date(2030), null)], TODAY)).toBe('it begins on a day still ahead and has ended');
    expect(periodsFault('stood', [open(date(2026 + FURTHEST_YEARS_AHEAD + 1))], TODAY)).toBe('its start is not a date');
    expect(periodsFault('used', [open(date(2026, { month: 11, day: 17 }))], TODAY)).toBe('it lies in the future');
  });

  describe('a past position (#2893)', () => {
    // The Arch of Neutrality stood in the centre of Ashgabat from 12 December 1998 until 2010, and stands since 1998.
    const ARCH_STOOD = [open(date(1998))];
    const OLD_SITE = ended(date(1998, { month: 12, day: 12 }), date(2010));

    it('holds a past position within the standing', () => {
      expect(positionsFault([OLD_SITE], ARCH_STOOD, TODAY)).toBeNull();
      // Kiruna Church stood at its old site until 19 August 2025, its start not stated.
      expect(positionsFault([ended(null, date(2025, { month: 8, day: 19 }))], [open(date(1912))], TODAY)).toBeNull();
      // A place with no standing period stood at every date.
      expect(positionsFault([OLD_SITE], [], TODAY)).toBeNull();
      // London Bridge: London from 1831 until 1968, within a standing since 1831.
      expect(positionsFault([ended(date(1831), date(1968))], [open(date(1831))], TODAY)).toBeNull();
    });

    it('refuses a position that starts before the place stood or ends after it stopped', () => {
      expect(positionsFault([ended(date(1990), date(2010))], ARCH_STOOD, TODAY)).toBe('it lies outside the time the place stood');
      expect(positionsFault([ended(null, date(1995))], ARCH_STOOD, TODAY)).toBe('it lies outside the time the place stood');
      // Nelson's Pillar stood until 1966: no site of it until 1970.
      expect(positionsFault([ended(date(1809), date(1970))], PILLAR, TODAY)).toBe('it lies outside the time the place stood');
      // Within neither of the cathedral's two standings: across its gap.
      expect(positionsFault([ended(date(1920), date(2005))], CATHEDRAL, TODAY)).toBe('it lies outside the time the place stood');
      expect(positionsFault([ended(date(2001), date(2005))], CATHEDRAL, TODAY)).toBeNull();
    });

    it('refuses two positions that overlap, and one whose start is not known after another', () => {
      expect(positionsFault([ended(date(1998), date(2005)), ended(date(2003), date(2010))], ARCH_STOOD, TODAY)).toBe('two periods overlap');
      expect(positionsFault([ended(date(1998), date(2003)), ended(null, date(2010))], ARCH_STOOD, TODAY)).toBe('two periods overlap');
      expect(positionsFault([ended(date(1998), date(2003)), ended(date(2004), date(2010))], ARCH_STOOD, TODAY)).toBeNull();
    });

    it('holds two positions whose ends may be either in one order, whichever order they came in', () => {
      // The Arch at a site of unknown start until 2010, then somewhere from 1 June to 31 December 2010.
      const before = ended(null, date(2010));
      const during = ended(date(2010, { month: 6, day: 1 }), date(2010, { month: 12, day: 31 }));
      for (const given of [[before, during], [during, before]]) {
        const held = [...given].sort(positionOrder);
        expect(held).toEqual([before, during]);
        expect(positionsFault(held, [], TODAY)).toBeNull();
      }
    });

    it('holds two positions whose starts and ends may both be either in one order, whichever order they came in', () => {
      const short = ended(date(2010), date(2010, { month: 3, day: 1 }));
      const year = ended(date(2010, { month: 1, day: 1 }), date(2010));
      for (const given of [[short, year], [year, short]]) {
        const held = [...given].sort(positionOrder);
        expect(held).toEqual([year, short]);
        expect(positionsFault(held, [], TODAY)).toBeNull();
      }
    });

    it('refuses two sites from the same day in either order, whatever their ends', () => {
      // Both from 1 January 2010: the first would be a site of that one day, the day it was left.
      const year = ended(date(2010, { month: 1, day: 1 }), date(2010));
      const sameStart = ended(date(2010, { month: 1, day: 1 }), date(2010, { month: 12, day: 31 }));
      expect(positionsFault([year, sameStart], [], TODAY)).toBe('two periods overlap');
      expect(positionsFault([sameStart, year], [], TODAY)).toBe('two periods overlap');
      // From 2010 and from 1 January 2010 may be different days, and stand.
      expect(positionsFault([ended(date(2010), date(2011)), year], [], TODAY)).toBeNull();
    });

    it('gives every order of the same positions the same verdict and the same held order', () => {
      const permutations = <T,>(items: readonly T[]): T[][] => (items.length <= 1 ? [[...items]]
        : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])));
      const sets: [PlacePeriod[], string | null][] = [
        // A site of unknown start until 1999, then three more, the middle ones known to the year alone.
        [[ended(null, date(1999)), ended(date(1999), date(2000)), ended(date(2000), date(2000, { month: 3, day: 1 })),
          ended(date(2000, { month: 6, day: 1 }), date(2010))], null],
        [[ended(null, date(2009)), ended(date(2010, { month: 1, day: 1 }), date(2010)),
          ended(date(2010, { month: 1, day: 1 }), date(2010, { month: 12, day: 31 }))], 'two periods overlap'],
        [[ended(date(1999), date(2000, { month: 12, day: 31 })), ended(date(2000), date(2000)),
          ended(date(2000, { month: 1, day: 1 }), date(2010))], 'two periods overlap'],
        [[ended(null, date(2003)), ended(null, date(2010)), ended(date(2011), date(2012))], 'two periods overlap'],
      ];
      for (const [positions, verdict] of sets) {
        const held = [...positions].sort(positionOrder);
        for (const given of permutations(positions)) {
          expect(positionsFault(given, [], TODAY)).toBe(verdict);
          expect([...given].sort(positionOrder)).toEqual(held);
        }
      }
    });

    it('refuses an overlap that a position dated to a year alone sits between', () => {
      // The middle one sits beside both ends of 2000, so only the first and the last show the overlap.
      const first = ended(date(1999), date(2000, { month: 12, day: 31 }));
      const middle = ended(date(2000), date(2000));
      const last = ended(date(2000, { month: 1, day: 1 }), date(2010));
      expect(positionsFault([first, middle, last], ARCH_STOOD, TODAY)).toBe('two periods overlap');
    });

    it('refuses a position that has not ended, ends on no known date or ends ahead', () => {
      expect(positionsFault([open(date(1998))], ARCH_STOOD, TODAY)).toBe('a past position ends on a known date');
      expect(positionsFault([ended(date(1998), null)], ARCH_STOOD, TODAY)).toBe('a past position ends on a known date');
      expect(positionsFault([ended(date(1998), date(2027))], ARCH_STOOD, TODAY)).toBe('its end is not a date');
      expect(positionsFault([ended(date(1998), date(2026, { month: 12, day: 1 }))], ARCH_STOOD, TODAY)).toBe('it lies in the future');
    });
  });

  describe('a ruin (#3135, ADR-0267)', () => {
    // The Church of Our Lady in Dresden: built 1726, held gone 1945 to 2005, in ruins all that time.
    const DRESDEN = [ended(date(1726), date(1945, { month: 2, day: 15 })), open(date(2005))];
    const DRESDEN_RUIN = ended(date(1945, { month: 2, day: 15 }), date(2005));
    // The Kaiser-Wilhelm-Gedächtniskirche: built 1891, in ruins since 22 November 1943.
    const KWG = [open(date(1891))];
    const KWG_RUIN = open(date(1943, { month: 11, day: 22 }));

    it('lies within an open standing, dated or not, and with no standing at all', () => {
      expect(conditionsFault(PLACE_RUINED, [KWG_RUIN], KWG, TODAY)).toBeNull();
      expect(conditionsFault(PLACE_RUINED, [open(null)], KWG, TODAY)).toBeNull();
      expect(conditionsFault(PLACE_RUINED, [KWG_RUIN], [], TODAY)).toBeNull();
    });

    it('refuses a ruin before the place was built, and one still open on a place that has gone', () => {
      expect(conditionsFault(PLACE_RUINED, [open(date(1800))], KWG, TODAY)).toBe('it lies outside the time the place stood');
      // Urakami Cathedral: its ruins were cleared in 1958, so a ruin still open on a place gone in 1958 is refused.
      const URAKAMI = [ended(date(1877), date(1958))];
      expect(conditionsFault(PLACE_RUINED, [open(date(1945))], URAKAMI, TODAY)).toBe('it lies outside the time the place stood');
      expect(conditionsFault(PLACE_RUINED, [ended(date(1945), date(1958))], URAKAMI, TODAY)).toBeNull();
    });

    it('refuses ruins that overlap, are out of order or lie ahead, as standing periods are', () => {
      expect(conditionsFault(PLACE_RUINED, [ended(date(1940), date(1960)), ended(date(1950), date(1970))], KWG, TODAY)).toBe('two periods overlap');
      expect(conditionsFault(PLACE_RUINED, [open(date(1940)), open(date(1950))], KWG, TODAY)).toBe('a period that has not ended is followed by another');
      expect(conditionsFault(PLACE_RUINED, [ended(date(1950), date(1960)), ended(date(1940), date(1945))], KWG, TODAY)).toBe('the periods are not in time order');
      expect(conditionsFault(PLACE_RUINED, [open(date(2026, { month: 12, day: 1 }))], KWG, TODAY)).toBe('it lies in the future');
      expect(periodsFault('ruined', [ended(date(1940), date(1960)), ended(date(1950), date(1970))], TODAY)).toBe('two periods overlap');
    });

    it('closes the gap a dated ruin spans, keeping the first start and the last end', () => {
      expect(conditionsFault(PLACE_RUINED, [DRESDEN_RUIN], DRESDEN, TODAY)).toBe('it lies outside the time the place stood');
      const bridged = bridgedStanding(DRESDEN, [DRESDEN_RUIN]);
      expect(bridged).toEqual([open(date(1726))]);
      expect(conditionsFault(PLACE_RUINED, [DRESDEN_RUIN], bridged, TODAY)).toBeNull();
    });

    it('reads a gap as long only where it is certainly over a century, as the run, the card and the ruin do', () => {
      // The Odeon of Herodes Atticus: 267 to 1953.
      expect(longGapsOf([ended(date(161), date(267)), open(date(1953))])).toEqual([{ until: date(267), from: date(1953) }]);
      // The century of 1800 may end in 1899, some 60 years before 1960.
      expect(longGapsOf([ended(date(1700), date(1800, { span: 'century' })), open(date(1960))])).toEqual([]);
      expect(longGapsOf([ended(date(1700), null), open(date(1960))])).toEqual([]);
    });

    it('counts no year zero in a gap from BC to AD', () => {
      // 31 December 50 BC to 1 January AD 51 is 99 years and a day; to AD 52, a century and a day.
      const end = date(-50, { month: 12, day: 31 });
      expect(longGapsOf([ended(date(-200), end), open(date(51, { month: 1, day: 1 }))])).toEqual([]);
      expect(longGapsOf([ended(date(-200), end), open(date(52, { month: 1, day: 1 }))]))
        .toEqual([{ until: end, from: date(52, { month: 1, day: 1 }) }]);
    });

    it('keeps the later end at a seam where the first end is the less precise date', () => {
      // Held as standing until 1945, and again from March until June 1945: it stood all of 1945.
      const SEAM = [ended(date(1700), date(1945)), ended(date(1945, { month: 3, day: 1 }), date(1945, { month: 6, day: 1 }))];
      const ruin = ended(date(1945), date(1945, { month: 3, day: 1 }));
      expect(bridgedStanding(SEAM, [ruin])).toEqual([ended(date(1700), date(1945))]);
      expect(bridgedStanding(DRESDEN, [DRESDEN_RUIN])).toEqual([open(date(1726))]);
    });

    it('leaves a gap a ruin spans only in part, or that a ruin with no start would span', () => {
      expect(bridgedStanding(DRESDEN, [ended(date(1945), date(1990))])).toEqual(DRESDEN);
      expect(bridgedStanding(CATHEDRAL, [open(null)])).toEqual(CATHEDRAL);
      expect(bridgedStanding(CATHEDRAL, [])).toEqual(CATHEDRAL);
    });

    it('holds the ruin with no start first, then by the day each may have begun', () => {
      const held = [ended(date(1945), date(1950)), open(date(1960)), ended(null, date(1900))].sort(conditionOrder);
      expect(held.map((ruin) => ruin.from?.year ?? null)).toEqual([null, 1945, 1960]);
    });
  });

  describe('a span not in worship (#3254, ADR-0274)', () => {
    // Hagia Sophia: built 537, a museum from 1935 until 2020.
    const HAGIA = [open(date(537))];
    // The Tykocin synagogue: built 1642, not in worship since 1941.
    const TYKOCIN = [open(date(1642))];

    it('is a condition, as a ruin is, and no other period is', () => {
      expect(isCondition(PLACE_SECULAR)).toBe(true);
      expect(isCondition(PLACE_RUINED)).toBe(true);
      expect(isCondition('used')).toBe(false);
      expect(isCondition('stood')).toBe(false);
    });

    it('lies within the time the place stood, ended or still open', () => {
      expect(conditionsFault(PLACE_SECULAR, [ended(date(1935), date(2020))], HAGIA, TODAY)).toBeNull();
      expect(conditionsFault(PLACE_SECULAR, [open(date(1941))], TYKOCIN, TODAY)).toBeNull();
      expect(conditionsFault(PLACE_SECULAR, [open(null)], TYKOCIN, TODAY)).toBeNull();
      expect(conditionsFault(PLACE_SECULAR, [open(date(1600))], TYKOCIN, TODAY)).toBe('it lies outside the time the place stood');
    });

    it('refuses spans that overlap, are out of order or lie ahead, as ruins are', () => {
      expect(conditionsFault(PLACE_SECULAR, [ended(date(1935), date(2020)), open(date(2000))], HAGIA, TODAY)).toBe('two periods overlap');
      expect(conditionsFault(PLACE_SECULAR, [open(date(1935)), open(date(2024))], HAGIA, TODAY))
        .toBe('a period that has not ended is followed by another');
      expect(conditionsFault(PLACE_SECULAR, [open(date(2026, { month: 12, day: 1 }))], HAGIA, TODAY)).toBe('it lies in the future');
    });

    it('stays outside a gap in the place\'s standing, which only a ruin closes', () => {
      // The Church of Our Lady in Dresden, held gone from 1945 until 2005: a span not in worship over the gap is refused.
      const DRESDEN = [ended(date(1726), date(1945, { month: 2, day: 15 })), open(date(2005))];
      expect(conditionsFault(PLACE_SECULAR, [ended(date(1945, { month: 2, day: 15 }), date(2005))], DRESDEN, TODAY))
        .toBe('it lies outside the time the place stood');
    });
  });
});

describe('a list of uses (#3133)', () => {
  const use = (what: string | null, from: PlaceDate | null, until: PlaceDate | null, useClass: string | null = null) =>
    ({ from, ended: until !== null, until, what, useClass });

  it('holds the use whose start is not known first, then each by the first day it may have begun', () => {
    const uses = [use('museum', date(1935), date(2020)), use(null, null, date(1420)), use('mosque', date(1453), date(1931))];
    expect([...uses].sort(startOrder).map((one) => one.what)).toEqual([null, 'mosque', 'museum']);
  });

  it('holds a start stated under a later year after an earlier one, as periodsFault does, a century\'s span aside', () => {
    // A museum since the century of 2000 may have begun in 1901, and still follows a use since 1950.
    const century = use('museum', date(2000, { span: 'century' }), null, 'Q33506');
    const exact = use('warehouse', date(1950), date(1980));
    const sorted = [century, exact].sort(startOrder);
    expect(sorted.map((one) => one.what)).toEqual(['warehouse', 'museum']);
    expect(periodsFault('used', sorted, { year: 2026, month: 12, day: 20 })).toBeNull();
    // Within one year, by the first day: March before June.
    expect([use('b', date(1950, { month: 6 }), null), use('a', date(1950, { month: 3 }), null)].sort(startOrder).map((one) => one.what))
      .toEqual(['a', 'b']);
  });

  it('names a use by what it says, whether it ended, and its days as stated, whichever class it was read from', () => {
    const span = use('mosque', date(1453), date(1931), 'Q32815');
    // A mosque of the same years read from another class is one mosque; a curator's mosque is the run's.
    expect(keyOfUse(span)).toBe(keyOfUse({ ...span, useClass: 'Q2977' }));
    expect(keyOfUse(use('mosque', date(2020), null, 'Q32815'))).toBe(keyOfUse(use('mosque', date(2020), null)));
    expect(keyOfUse(span)).not.toBe(keyOfUse(use('church', date(1453), date(1931), 'Q16970')));
    expect(keyOfUse(use(null, null, date(1420)))).not.toBe(keyOfUse({ ...use(null, null, date(1420)), ended: false, until: null }));
  });

  it('tells one use from another by what it says and its days as stated', () => {
    const span = use('mosque', date(1453), date(1931), 'Q32815');
    expect(samePeriod(span, { ...span, useClass: null })).toBe(true);
    expect(samePeriod(span, use('mosque', date(1453), null, 'Q32815'))).toBe(false);
    expect(samePeriod(span, use('mosque', date(1453, { circa: true }), date(1931), 'Q32815'))).toBe(false);
    expect(samePeriod(use('church', date(537), date(1453)), use('church', date(537), date(1453)))).toBe(true);
    expect(samePeriod(use(null, null, date(1420)), use(null, null, date(1420)))).toBe(true);
  });

  it('tells two standings apart by how they ended', () => {
    const gone = { from: null, ended: true, until: date(1931), ending: 'demolished' };
    expect(samePeriod(gone, { ...gone })).toBe(true);
    expect(samePeriod(gone, { ...gone, ending: 'destroyed' })).toBe(false);
    expect(samePeriod({ ...gone, ending: null }, { from: null, ended: true, until: date(1931) })).toBe(true);
  });

  it('tells a founding from an opening of the same day, and finds by its days one that does not say (#3355)', () => {
    const since = (opening?: boolean) => ({ from: { ...date(1902), ...(opening === undefined ? {} : { opening }) }, ended: false, until: null });
    expect(samePeriod(since(true), since(true))).toBe(true);
    expect(samePeriod(since(true), since(false))).toBe(false);
    expect(samePeriod(since(true), since())).toBe(true);
    expect(samePeriod(since(), since(false))).toBe(true);
  });
});

describe('the word for a start (#3355)', () => {
  const stated = (property: string | null, span: PlaceDate['span'] = null) => ({ ...date(1902, { span }), property });

  it('is an opening where it is stated as one, to a year at least and since 1700', () => {
    // Galleria Borghese's 1902; Takht-e Soleyman's century is when it was made, whatever states it.
    expect(isOpening(stated(OPENING_PROPERTY))).toBe(true);
    expect((['decade', 'century', 'millennium'] as const).map((span) => isOpening(stated(OPENING_PROPERTY, span)))).toEqual([false, false, false]);
    // Westminster Bridge opened in 1750. The tomb of Tughrul and the Arch of Constantine were built, though their items state an opening.
    expect([1750, 1700, 1699, 1140, 315, -400].map((year) => isOpening({ ...date(year), property: OPENING_PROPERTY }))).toEqual([true, true, false, false, false, false]);
    expect([isOpening(stated('P571')), isOpening(stated(null)), isOpening(null)]).toEqual([false, false, false]);
    expect(withOpening({ from: stated(OPENING_PROPERTY), ended: false })).toEqual({ from: { ...stated(OPENING_PROPERTY), opening: true }, ended: false });
    expect(withOpening({ from: null })).toEqual({ from: null });
  });

  it('is opened or reopened for an opening, else built, founded or, in a kind, always opened', () => {
    const words = (of: Parameters<typeof startWord>[0]) =>
      [startWord(of, { opening: false }), startWord(of, { opening: false }, true), startWord(of, { opening: true }), startWord(of, { opening: true }, true)];
    expect(words('place')).toEqual(['Built', 'Rebuilt', 'Opened', 'Reopened']);
    expect(words('founding')).toEqual(['Founded', 'Founded', 'Opened', 'Reopened']);
    expect(words('kind')).toEqual(['Opened', 'Reopened', 'Opened', 'Reopened']);
  });
});

describe('when a work was made: one date, or a range (#3354, ADR-0306)', () => {
  it('is a range from the first date to the last, the Last Supper from 1494 to 1498', () => {
    expect(madeDateFrom(date(1494), date(1498))).toEqual({ ...date(1494), until: date(1498) });
    expect(madeDateFrom(date(-150), date(-125))).toEqual({ ...date(-150), until: date(-125) });
  });

  it('is one date where no last one is given or both are the same', () => {
    expect(madeDateFrom(date(1503), null)).toEqual(date(1503));
    expect(madeDateFrom(date(1503), date(1503))).toEqual(date(1503));
    expect(madeDateFrom(date(1503), date(1503, { circa: true }))).toEqual({ ...date(1503), until: date(1503, { circa: true }) });
  });

  it('is none where the last date is before the first', () => {
    expect(madeDateFrom(date(1498), date(1494))).toBeNull();
    expect(madeDateFrom(date(-125), date(-150))).toBeNull();
  });

  it("is a curator's word exactly, and keeps the span and circa of an end left as it was (ADR-0302)", () => {
    const day = (year: number) => ({ year, month: null, day: null });
    const kept = (year: number) => ({ ...day(year), kept: true as const });
    const augustus = { ...date(-20, { circa: true }), until: date(37, { circa: true }) };
    expect(correctedMade(augustus, { ...kept(-20), until: day(14) })).toEqual({ ...date(-20, { circa: true }), until: date(14) });
    expect(correctedMade(augustus, { ...day(-27), until: kept(37) })).toEqual({ ...date(-27), until: date(37, { circa: true }) });
    const century = date(1550, { span: 'century' });
    expect(correctedMade(century, { ...kept(1550), until: day(1610) })).toEqual({ ...century, until: date(1610) });
    // One date of a range, and one date taken as it stands: about 100 BC, now 100 BC.
    expect(correctedMade(augustus, kept(-20))).toEqual(date(-20, { circa: true }));
    expect(correctedMade(date(-100, { circa: true }), day(-100))).toEqual(date(-100));
    expect(correctedMade(augustus, { ...day(-20), until: day(37) })).toEqual({ ...date(-20), until: date(37) });
    // One end typed again as it was, to take its "about" away: the other keeps its own.
    expect(correctedMade(augustus, { ...day(-20), until: kept(37) })).toEqual({ ...date(-20), until: date(37, { circa: true }) });
    // Kept of a date the work no longer holds is the day alone.
    expect(correctedMade(date(-27, { circa: true }), kept(-20))).toEqual(date(-20));
    expect(correctedMade(null, { ...day(1498), until: day(1494) })).toBeNull();
  });

  it('is the same as another only with the same last date', () => {
    const range = { ...date(1494), until: date(1498) };
    expect(sameMadeDate(range, { ...date(1494), until: date(1498) })).toBe(true);
    expect(sameMadeDate(range, date(1494))).toBe(false);
    expect(sameMadeDate(range, { ...date(1494), until: date(1498, { circa: true }) })).toBe(false);
    expect(sameMadeDate(null, null)).toBe(true);
    expect(sameMadeDate(date(1494), null)).toBe(false);
  });
});

describe('a standing beside the founding of the institution (#3105)', () => {
  const start = (year: number, opening = false) => ({ ...date(year), opening });
  const since = (from: ReturnType<typeof start> | null) => ({ from, ended: false, until: null });

  it('leaves the standing as it is where nothing was founded, or its start is not known', () => {
    expect(besideFounding(null, [since(start(1809))])).toEqual({ arrived: null, stood: [since(start(1809))] });
    expect(besideFounding(start(1830), [since(null)])).toEqual({ arrived: null, stood: [since(null)] });
  });

  it('says nothing more of a start that is the founding, and says when a museum came to its building', () => {
    expect(besideFounding(start(1830), [since(start(1830))])).toEqual({ arrived: null, stood: [since(null)] });
    expect(besideFounding(start(1830), [since(start(1998))])).toEqual({ arrived: start(1998), stood: [since(null)] });
  });

  it('takes two openings that may be one day as one', () => {
    const day = { ...date(1902, { month: 5, day: 5 }), opening: true };
    expect(besideFounding(start(1902, true), [since(day)])).toEqual({ arrived: null, stood: [since(null)] });
  });

  it('keeps a start before the founding as the building\'s, built and not opened', () => {
    expect(besideFounding(start(1887), [since(start(1563, true))])).toEqual({ arrived: null, stood: [since(start(1563))] });
  });
});
