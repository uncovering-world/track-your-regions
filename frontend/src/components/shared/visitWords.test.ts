/**
 * Where a card offers "Visited, not sure which part" (#2120), and how a
 * whole's count reads (ADR-0206).
 */

import { describe, expect, it } from 'vitest';
import {
  cardVisitCount, closedRegionWords, offersWholeTick, regionVisitCount, regionVisitWords, seenWorkWords, standsInWords, wholeCountLabel,
} from './visitWords';
import { formatApproximateDate } from '../../utils/dateFormat';

const NOT_BEEN = { ticked: false, progress: undefined };
const STRUVE = { has_parts: true };
const SHOWS_ONLY_PARTS = { has_own_pin: false };

describe('the whole tick on a card', () => {
  it('is offered on a whole that shows only its parts: the Struve Arc', () => {
    expect(offersWholeTick({ has_parts: true }, { has_own_pin: false }, NOT_BEEN)).toBe(true);
  });

  it("is not offered on a whole with a point of its own, whose tick is that point's: the City of Graz", () => {
    expect(offersWholeTick({ has_parts: true }, { has_own_pin: true }, NOT_BEEN)).toBe(false);
  });

  it('is not offered on a place of no parts, nor while the card is still reading', () => {
    expect(offersWholeTick({ has_parts: false }, { has_own_pin: false }, NOT_BEEN)).toBe(false);
    expect(offersWholeTick({ has_parts: true }, undefined, NOT_BEEN)).toBe(false);
  });

  it('is not offered on a work cast more than once, ticked at the cast stood under, unless its own tick stands', () => {
    const maman = { has_parts: true, cast_group: true };
    expect(offersWholeTick(maman, SHOWS_ONLY_PARTS, NOT_BEEN)).toBe(false);
    expect(offersWholeTick(maman, SHOWS_ONLY_PARTS, { ticked: true, progress: undefined })).toBe(true);
  });

  it('stays offered while the whole reads "Some of 34 places", ticked as a whole', () => {
    const ticked = { ticked: true, progress: { visited: null, total: 34 } };
    expect(offersWholeTick(STRUVE, SHOWS_ONLY_PARTS, ticked)).toBe(true);
  });

  it('is not offered once a station is named, "1 of 34", unless the whole\'s own tick stands to be taken back', () => {
    const named = { visited: 1, total: 34 };
    expect(offersWholeTick(STRUVE, SHOWS_ONLY_PARTS, { ticked: false, progress: named })).toBe(false);
    expect(offersWholeTick(STRUVE, SHOWS_ONLY_PARTS, { ticked: true, progress: named })).toBe(true);
  });
});

describe("a whole's count", () => {
  it('reads k of N after a visit: the Struve Arc after one station', () => {
    expect(wholeCountLabel(34, { visited: 1, total: 34 }, true))
      .toEqual({ text: '1 of 34', name: '1 of 34 places visited', share: 1 / 34 });
  });

  it('says that some were seen when the whole is visited and no place of it is named: Hadrian\'s Wall', () => {
    expect(wholeCountLabel(182, { visited: null, total: 182 }, true))
      .toMatchObject({ text: 'Some of 182 places', name: 'Visited, not said which of 182 places', share: 0 });
    // Of two, "some" would leave out the traveller who saw one.
    expect(wholeCountLabel(2, { visited: null, total: 2 }, true)?.text).toBe('At least 1 of 2 places');
  });

  it('reads 0 of N to a traveller who has not been there, and N places to a visitor signed out', () => {
    expect(wholeCountLabel(34, undefined, true)?.text).toBe('0 of 34');
    expect(wholeCountLabel(34, undefined, false)?.text).toBe('34 places');
    expect(wholeCountLabel(34, { visited: 1, total: 34 }, false)?.text).toBe('34 places');
  });

  it('writes its numbers in the reader\'s locale: Rock Art of the Mediterranean Basin', () => {
    expect(wholeCountLabel(1050, undefined, false)?.text).toBe(`${(1050).toLocaleString()} places`);
  });

  it('is not shown for a whole of one offered place, as Prague, nor of none, as Wudang', () => {
    expect(wholeCountLabel(1, { visited: 1, total: 1 }, true)).toBeNull();
    expect(wholeCountLabel(null, undefined, true)).toBeNull();
  });
});

describe("the count on a place's open card", () => {
  const arc = { has_parts: true, leaf_count: 34, cast_group: false };
  const maman = { has_parts: true, leaf_count: 4, cast_group: true };
  const altamira = { has_parts: false, leaf_count: null, cast_group: false };

  it("reads a whole's leaves, never its points", () => {
    expect(cardVisitCount(arc, { visited: 1, total: 34 }, { visited: 3, total: 40 })?.text).toBe('1 of 34');
  });

  it('shows none on a work cast more than once, seen at any one cast (ADR-0232 decision 4)', () => {
    expect(cardVisitCount(maman, undefined, { visited: 1, total: 4 })).toBeNull();
    expect(cardVisitCount(maman, { visited: 1, total: 4 }, { visited: 1, total: 4 })).toBeNull();
  });

  it('counts any other place shown at more than one point over its points', () => {
    expect(cardVisitCount(altamira, undefined, { visited: 1, total: 2 })?.text).toBe('1 of 2');
    expect(cardVisitCount(altamira, undefined, { visited: 0, total: 2 })?.text).toBe('0 of 2');
  });
});

describe('the words of a work cast more than once (ADR-0232 decision 4)', () => {
  it('says where it stands as places, never casts: Maman stands in 4 places', () => {
    expect(standsInWords(4)).toBe('stands in 4 places');
    expect(standsInWords(1)).toBe('stands in 1 place');
  });

  it('says the work is seen, with no count of casts', () => {
    expect(seenWorkWords('Maman')).toBe('You have seen Maman');
  });
});

describe('a region visited (#2653)', () => {
  it('says Visited where it counts, and names the region where the traveller was only somewhere in it', () => {
    expect(regionVisitWords('counted', 'Italy')).toBe('Visited');
    expect(regionVisitWords('somewhere', 'France')).toBe('Somewhere in France');
    expect(regionVisitWords(null, 'Denmark')).toBeNull();
  });

  it('counts the regions on screen, and those not yet placed only where there are any', () => {
    // Europe's 48: Italy counted from Toscana, France ticked as a whole.
    const europe = [...Array(46).fill(null), 'counted', 'somewhere'] as const;
    expect(regionVisitCount([...europe])).toBe('Visited 2 of 48 · 1 not yet placed');
    expect(regionVisitCount(['counted', ...Array(19).fill(null)])).toBe('Visited 1 of 20');
    expect(regionVisitCount(Array(5).fill(null))).toBe('Visited 0 of 5');
  });
});

describe('a closed region (#2891)', () => {
  it('says when it ended, with its year, and the visit kept there', () => {
    const artsakh = { year: 2024, month: 1, day: 1 };
    expect(closedRegionWords(artsakh, true)).toBe(`Visited · existed until ${formatApproximateDate(artsakh, true)}`);
    expect(closedRegionWords(artsakh, true)).toContain('2024');
    const estonianSsr = { year: 1991, month: 8, day: null };
    expect(closedRegionWords(estonianSsr, false)).toBe(`Existed until ${formatApproximateDate(estonianSsr)}`);
  });
});
