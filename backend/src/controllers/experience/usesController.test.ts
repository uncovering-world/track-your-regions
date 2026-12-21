/**
 * The list a curator's act on a place's uses leaves (#3133): the Mosque-Cathedral
 * of Córdoba's mosque added beside its cathedral falls in time order, one
 * changed replaces itself and nothing else, keeping the class it was read as
 * while its type stays, one taken off leaves the rest, and one no longer
 * there is said so.
 */

import { describe, expect, it } from 'vitest';
import { keyOfUse } from '@tyr/shared/lifetime';
import type { SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { useChangeBodySchema } from '../../types/index.js';
import { usesAfter } from './usesController.js';

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const day = (year: number) => ({ year, month: null, day: null });
const CATHEDRAL: SourcedPeriod = { from: on(1236), ended: false, until: null, ending: null, what: 'cathedral' };
const MOSQUE: SourcedPeriod = { from: on(786), ended: true, until: on(1236), ending: null, what: 'mosque' };

describe('usesAfter', () => {
  it('adds a use in time order, open where no end is given', () => {
    expect(usesAfter([CATHEDRAL], { act: 'add', what: 'mosque', from: day(786), until: day(1236), reasonCode: 'place-history' }))
      .toEqual([MOSQUE, CATHEDRAL]);
  });

  it('changes the use named and nothing else, and takes one off', () => {
    expect(usesAfter([MOSQUE, CATHEDRAL], {
      act: 'change', use: keyOfUse(MOSQUE), what: 'mosque', from: day(785), until: day(1236), reasonCode: 'place-history',
    })).toEqual([{ ...MOSQUE, from: on(785) }, CATHEDRAL]);
    expect(usesAfter([MOSQUE, CATHEDRAL], { act: 'remove', use: keyOfUse(MOSQUE), reasonCode: 'place-history' })).toEqual([CATHEDRAL]);
  });

  it("keeps a source's circa or century where the curator leaves that day as it was", () => {
    const circa: SourcedPeriod = { ...MOSQUE, from: { ...on(786), circa: true, property: 'P580', statement: 'Q1$a' } };
    const [kept] = usesAfter([circa], {
      act: 'change', use: keyOfUse(circa), what: 'mosque', from: day(786), until: day(1238), reasonCode: 'place-history',
    })!;
    expect(kept.from).toEqual(circa.from);
    expect(kept.until).toMatchObject({ year: 1238, circa: false });
    const [moved] = usesAfter([circa], {
      act: 'change', use: keyOfUse(circa), what: 'mosque', from: day(785), until: day(1236), reasonCode: 'place-history',
    })!;
    expect(moved.from).toMatchObject({ year: 785, circa: false, property: null });
  });

  it('keeps the class a use was read as while its type stays, and an end on a day not known', () => {
    const read = { ...MOSQUE, useClass: 'Q32815' };
    expect(usesAfter([read], {
      act: 'change', use: keyOfUse(read), what: 'mosque', from: day(785), until: day(1236), reasonCode: 'place-history',
    })).toEqual([{ ...read, from: on(785) }]);
    expect(usesAfter([read], {
      act: 'change', use: keyOfUse(read), what: 'church', from: day(786), until: day(1236), reasonCode: 'place-history',
    })).toEqual([{ ...MOSQUE, what: 'church' }]);
    expect(usesAfter([], { act: 'add', what: 'church', from: day(1920), until: null, ended: true, reasonCode: 'place-history' }))
      .toEqual([{ from: on(1920), ended: true, until: null, ending: null, what: 'church' }]);
  });

  it('says a use no longer there is gone, rather than changing another', () => {
    expect(usesAfter([CATHEDRAL], { act: 'remove', use: keyOfUse(MOSQUE), reasonCode: 'place-history' })).toBeNull();
    expect(usesAfter([CATHEDRAL], {
      act: 'change', use: keyOfUse(MOSQUE), what: 'church', from: day(786), until: null, reasonCode: 'place-history',
    })).toBeNull();
  });
});

describe('the body of an act on a use', () => {
  const parse = (body: object) => useChangeBodySchema.safeParse(body).success;
  it('names the use it changes or takes off, and a reason the act offers', () => {
    expect(parse({ act: 'add', what: 'mosque', from: day(786), until: day(1236), reasonCode: 'place-history' })).toBe(true);
    expect(parse({ act: 'remove', use: keyOfUse(MOSQUE), reasonCode: 'other' })).toBe(true);
    expect(parse({ act: 'remove', reasonCode: 'other' })).toBe(false);
    expect(parse({ act: 'change', use: keyOfUse(MOSQUE), from: day(786), until: null, reasonCode: 'place-history' })).toBe(false);
    expect(parse({ act: 'add', what: 'mosque', from: day(786), until: null, reasonCode: 'source-page' })).toBe(false);
    expect(parse({ act: 'add', what: 'mosque', from: { year: 3000, month: null, day: null }, until: null, reasonCode: 'other' })).toBe(false);
  });
});
