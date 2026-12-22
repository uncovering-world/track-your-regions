import { describe, expect, it } from 'vitest';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { HeldPeriods, SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import {
  fromTheBuilding, offerTheSpot, ofTheBuilding, settleMemberships, theSpotOf, unionOfStandings, type MembershipStanding,
} from './standingByRole.js';

/**
 * #3093: whether a place stands is read by the role each kind offers it in
 * (ADR-0217 decisions 2 and 5), on places of the Roman Forum offered in
 * Places of worship (4) and Archaeology (5), on Coventry's cathedral, which
 * stood until 1940 and stands again since 1962, and on Nelson's Pillar.
 */

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest,
});
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: SourcedDate | null, end: SourcedDate | null, ending: SourcedPeriod['ending'] = null): SourcedPeriod =>
  ({ from, ended: true, until: end, ending, what: null });
const held = (periods: SourcedPeriod[], sourceId = 4, decidedBy: number | null = null): HeldPeriods => ({ periods, sourceId, decidedBy });
const TODAY = { year: 2026, month: 12, day: 17 };

const TEMPLE_GONE = [until(on(142), null, 'destroyed')];
const TEMPLE_STANDS = [open(on(142))];
const SERAPEUM_ENDED = [until(on(-287), on(391, { property: 'P576' }), 'destroyed')];
const SERAPEUM_STANDS = [open(on(-287))];
const PILLAR = [until(on(1809), on(1966, { property: 'P576' }), 'destroyed')];
const COVENTRY = [until(on(1300), on(1940, { property: 'P576' }), 'destroyed'), open(on(1962))];

describe('the place stands while any kind offers it (#3093)', () => {
  it('stands where one kind reads it standing and another gone: the Temple of Antoninus and Faustina', () => {
    expect(unionOfStandings([TEMPLE_GONE, TEMPLE_STANDS], TODAY)).toEqual(TEMPLE_STANDS);
    expect(unionOfStandings([TEMPLE_STANDS, TEMPLE_GONE], TODAY)).toEqual(TEMPLE_STANDS);
  });

  it('is gone where every kind reads it gone: Nelson\'s Pillar', () => {
    expect(unionOfStandings([PILLAR], TODAY)).toEqual(PILLAR);
    expect(unionOfStandings([PILLAR, PILLAR], TODAY)).toEqual(PILLAR);
  });

  it('keeps a gap no kind fills, and closes one another kind stood through', () => {
    expect(unionOfStandings([COVENTRY, COVENTRY], TODAY)).toEqual(COVENTRY);
    expect(unionOfStandings([COVENTRY, [open(on(1300))]], TODAY)).toEqual([open(on(1300))]);
  });

  it('keeps the earlier start and the end that holds longer, and follows the others beside a kind that dates nothing', () => {
    expect(unionOfStandings([[until(on(1200), on(1500))], [until(on(1300), on(1600))]], TODAY))
      .toEqual([until(on(1200), on(1600))]);
    expect(unionOfStandings([PILLAR, []], TODAY)).toEqual(PILLAR);
    expect(unionOfStandings([[], PILLAR], TODAY)).toEqual(PILLAR);
    expect(unionOfStandings([[], []], TODAY)).toEqual([]);
  });

  it('keeps the same start and end whichever kind\'s list comes first, where they are dated to a year and a day in it', () => {
    // The wider of two ends that fall as late, and the wider of two starts on the same first day.
    const byDay = [until(on(1800), on(1900, { month: 6, day: 1, property: 'P576' }))];
    const byYear = [until(on(1800), on(1900, { property: 'P576' }), 'destroyed')];
    expect(unionOfStandings([byDay, byYear], TODAY)).toEqual(byYear);
    expect(unionOfStandings([byYear, byDay], TODAY)).toEqual(byYear);
    const fromDay = [open(on(1900, { month: 1, day: 1 }))];
    const fromYear = [open(on(1900))];
    expect(unionOfStandings([fromDay, fromYear], TODAY)).toEqual(fromYear);
    expect(unionOfStandings([fromYear, fromDay], TODAY)).toEqual(fromYear);
    // The same end, said how it ended by one kind alone.
    const plain = [until(on(1800), on(1900, { property: 'P576' }))];
    expect(unionOfStandings([plain, byYear], TODAY)).toEqual(byYear);
    expect(unionOfStandings([byYear, plain], TODAY)).toEqual(byYear);
    // Two ends not known: the one that says how it ended, destroyed with no date.
    const destroyed = [until(on(1800), null, 'destroyed')];
    const undated = [until(on(1800), null)];
    expect(unionOfStandings([undated, destroyed], TODAY)).toEqual(destroyed);
    expect(unionOfStandings([destroyed, undated], TODAY)).toEqual(destroyed);
  });
});

describe('a famous person\'s place outlasts its building (ADR-0293 decision 8)', () => {
  const life = (list?: HeldPeriods) => ({ kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, dated: false, ...(list ? { held: list } : {}) });

  it('opens the last period again, however it ended, and leaves a gap and a place with no period as they are', () => {
    expect(theSpotOf(PILLAR)).toEqual([open(PILLAR[0].from)]);
    expect(theSpotOf(COVENTRY)).toEqual(COVENTRY);
    expect(theSpotOf([])).toEqual([]);
  });

  it('is the kind\'s alone, and a curator\'s word that the place is gone there ends it', () => {
    expect(offerTheSpot([{ kindId: 6, dated: true }], TODAY)).toBe(false);
    expect(offerTheSpot([{ kindId: 6, dated: true }, life()], TODAY)).toBe(true);
    expect(offerTheSpot([life(held(PILLAR, 11, 7))], TODAY)).toBe(false);
    expect(offerTheSpot([life(held([open(null)], 11, 7))], TODAY)).toBe(true);
  });

  it('takes no word from a kind the place is off the list of', () => {
    expect(offerTheSpot([{ ...life(), refusedBy: 'run' }], TODAY)).toBe(false);
    expect(offerTheSpot([{ ...life(), refusedBy: 'curator' }], TODAY)).toBe(false);
  });
});

describe('the union keeps one date whichever kind came first (#3093)', () => {
  it('keeps the date said circa of two that are otherwise the same days, at either end', () => {
    const exact = [until(on(1800), on(1900, { property: 'P576' }), 'destroyed')];
    const approximate = [until(on(1800, { circa: true }), on(1900, { circa: true, property: 'P576' }), 'destroyed')];
    expect(unionOfStandings([exact, approximate], TODAY)).toEqual(approximate);
    expect(unionOfStandings([approximate, exact], TODAY)).toEqual(approximate);
    // The same start, so the order the lists came in reaches the end.
    const endApproximate = [until(on(1800), on(1900, { circa: true, property: 'P576' }), 'destroyed')];
    expect(unionOfStandings([exact, endApproximate], TODAY)).toEqual(endApproximate);
    expect(unionOfStandings([endApproximate, exact], TODAY)).toEqual(endApproximate);
  });
});

describe('a kind closed ended a use, not the building (#3093)', () => {
  it('leaves a list that ends closed out of the union, and counts every other list as it is', () => {
    const closing = [until(on(1998), on(2016, { property: 'P576' }), 'closed')];
    expect(ofTheBuilding(closing)).toEqual([]);
    expect(ofTheBuilding(PILLAR)).toEqual(PILLAR);
    expect(ofTheBuilding([])).toEqual([]);
  });
});

describe('a kind\'s start is the role\'s, not the building\'s (#3133)', () => {
  const MEMORIAL = [open(on(2015, { property: 'P1619' }))];

  it('counts a list that begins later than the building from the building\'s beginning: the Valentin pens, 1943 and 2015', () => {
    expect(fromTheBuilding(MEMORIAL, [open(on(1943))], TODAY)).toEqual([open(on(1943))]);
    // A building that ended before the kind began keeps its end, and the gap stays.
    const rebuilt = fromTheBuilding(MEMORIAL, [until(on(1943), on(1960, { property: 'P576' }), 'destroyed')], TODAY);
    expect(rebuilt).toEqual([until(on(1943), on(1960, { property: 'P576' }), 'destroyed'), ...MEMORIAL]);
  });

  it('ends a building the kind\'s list ends, and counts a list that begins with the building, or dates none, as it is', () => {
    const closed = [until(on(2015), on(2020, { property: 'P576' }), 'destroyed')];
    expect(fromTheBuilding(closed, [open(on(1943))], TODAY)).toEqual([until(on(1943), on(2020, { property: 'P576' }), 'destroyed')]);
    expect(fromTheBuilding([open(on(1943))], [open(on(1943))], TODAY)).toEqual([open(on(1943))]);
    expect(fromTheBuilding([open(null)], [open(on(1943))], TODAY)).toEqual([open(null)]);
    expect(fromTheBuilding(MEMORIAL, [], TODAY)).toEqual(MEMORIAL);
  });
});

describe('every membership keeps the standing it had where the place\'s moves (#3093)', () => {
  const run = { sourceId: 5, decidedBy: null };
  const memberships = (...kinds: Omit<MembershipStanding, 'dated'>[]): MembershipStanding[] => kinds.map((one) => ({ dated: true, ...one }));

  it('gives Places of worship the Temple\'s gone periods when Archaeology reopens the place, and lets Archaeology follow it', () => {
    const writes = settleMemberships({
      placeBefore: TEMPLE_GONE, placeBy: { sourceId: 4, decidedBy: null }, placeAfter: TEMPLE_STANDS,
      memberships: memberships({ kindId: 4 }, { kindId: 5 }),
      own: { kindId: 5, standing: TEMPLE_STANDS, by: run },
    });
    expect(writes).toEqual([{ kindId: 4, periods: TEMPLE_GONE, by: { sourceId: 4, decidedBy: null } }]);
  });

  it('holds a kind\'s own list only where it differs from the place\'s, and takes one off that says the same', () => {
    expect(settleMemberships({
      placeBefore: SERAPEUM_STANDS, placeBy: run, placeAfter: SERAPEUM_STANDS,
      memberships: memberships({ kindId: 4, held: held(SERAPEUM_STANDS) }, { kindId: 5 }),
      own: { kindId: 5, standing: SERAPEUM_STANDS, by: run },
    })).toEqual([{ kindId: 4, periods: [], by: { sourceId: 4, decidedBy: null } }]);
    expect(settleMemberships({
      placeBefore: SERAPEUM_STANDS, placeBy: run, placeAfter: SERAPEUM_STANDS,
      memberships: memberships({ kindId: 4 }, { kindId: 5 }),
      own: { kindId: 4, standing: SERAPEUM_ENDED, by: { sourceId: 4, decidedBy: null } },
    })).toEqual([{ kindId: 4, periods: SERAPEUM_ENDED, by: { sourceId: 4, decidedBy: null } }]);
  });

  it('leaves a curator\'s list of a kind as it is', () => {
    expect(settleMemberships({
      placeBefore: SERAPEUM_STANDS, placeBy: run, placeAfter: SERAPEUM_ENDED,
      memberships: memberships({ kindId: 4, held: held(SERAPEUM_ENDED, 4, 7) }, { kindId: 5 }),
      own: { kindId: 5, standing: SERAPEUM_ENDED, by: run },
    })).toEqual([]);
    // A curator's own list, the account that decided it deleted, says what the place says: it stays.
    expect(settleMemberships({
      placeBefore: SERAPEUM_ENDED, placeBy: run, placeAfter: SERAPEUM_STANDS,
      memberships: memberships({ kindId: 4, held: held(SERAPEUM_STANDS, 11) }, { kindId: 5 }),
      own: { kindId: 5, standing: SERAPEUM_STANDS, by: run },
    })).toEqual([]);
  });

  it('lets a kind that reads no dates of the place follow it where the place moves', () => {
    expect(settleMemberships({
      placeBefore: TEMPLE_STANDS, placeBy: run, placeAfter: TEMPLE_GONE,
      memberships: [{ kindId: 1, dated: false }, { kindId: 5, dated: true }],
      own: { kindId: 5, standing: TEMPLE_GONE, by: run },
    })).toEqual([]);
  });

  it('comes to the same standings whichever kind\'s run comes first', () => {
    // Each run unions its reading with the other kind's standing, then settles: the Temple, read by both.
    const readings: Record<number, readonly SourcedPeriod[]> = { 4: TEMPLE_GONE, 5: TEMPLE_STANDS };
    const apply = (order: number[]) => {
      let place: readonly SourcedPeriod[] = [];
      const own: Record<number, readonly SourcedPeriod[] | undefined> = {};
      for (const kind of order) {
        const other = order.find((one) => one !== kind)!;
        const next = unionOfStandings([readings[kind], own[other] ?? place], TODAY) ?? readings[kind];
        const writes = settleMemberships({
          placeBefore: place, placeBy: run, placeAfter: next,
          memberships: [4, 5].map((kindId) => ({ kindId, dated: true, ...(own[kindId] ? { held: held([...own[kindId]!]) } : {}) })),
          own: { kindId: kind, standing: readings[kind], by: run },
        });
        place = next;
        for (const write of writes) own[write.kindId] = write.periods.length > 0 ? write.periods : undefined;
      }
      return { place, own };
    };
    const first = apply([4, 5]);
    expect(first).toEqual(apply([5, 4]));
    expect(first).toEqual({ place: TEMPLE_STANDS, own: { 4: TEMPLE_GONE, 5: undefined } });
  });
});
