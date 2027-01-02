import { describe, expect, it } from 'vitest';
import type { GoldSubject } from '../../goldStandard/validate.js';
import { goldPlaces, halves, measure, verdictOn, type GoldPlace } from './measure.js';

/** How the answers are judged by the gold (#3477, ADR-0362). */

const subject = (city: string, item: string, statements: object): GoldSubject =>
  ({ key: `${city}/${item}`, city, data: { subject: 'place', ids: { wikidata: { value: item } }, statements } }) as unknown as GoldSubject;
const MOSQUE: GoldPlace = { item: 'Q80541', city: 'istanbul', from: '1617', stages: ['1500'], began: ['1609'] };

describe('the gold\'s places', () => {
  it('are read with the start of the standing open today and the other dates of building, each item once', () => {
    const places = goldPlaces([
      subject('istanbul', 'Q80541', {
        stood: [{ from: '1400', until: '1600' }, { from: '1617' }], construction: { from: '1609', until: '1616' }, use: { from: '1617-06' },
      }),
      subject('rome', 'Q80541', { stood: { from: '1' } }),
      subject('rome', 'Q2', { name: { value: 'Undated' } }),
    ]);
    expect(places).toEqual([{ item: 'Q80541', city: 'istanbul', from: '1617', began: ['1609'], stages: ['1616', '1400', '1617', '1617-06'] }]);
  });

  it('are split by every other city of those with an answer', () => {
    const places = ['oslo', 'rome', 'bern', 'cairo'].map((city, at) => ({ ...MOSQUE, city, item: `Q${at}` }));
    const { chosen, judged } = halves(places, (item) => item !== 'Q3');
    expect([chosen, judged].map((half) => half.map(({ city }) => city))).toEqual([['rome', 'bern'], ['oslo']]);
  });
});

describe('the verdict on an answer', () => {
  it.each([
    [1617, false, 'right'], [1610, true, 'right'], [1619, false, 'near'], [1500, false, 'stage'], [1609, false, 'began'], [1883, false, 'wrong'],
  ] as const)('of %i (a decade: %s) is %s', (year, decade, verdict) => {
    expect(verdictOn(MOSQUE, { year, decade })).toBe(verdict);
  });
});

describe('the measurement', () => {
  const answers = new Map([['Q80541', { answer: 'y1617', sure: 0.95 }]]);

  it('counts what the article would change, against the source', () => {
    const at = (start: number | null) => measure([MOSQUE], answers, new Map([['Q80541', start]]));
    expect(at(null)).toMatchObject({ asked: 1, all: { right: 1 }, noStart: { right: 1 } });
    expect(at(1609).earlier).toMatchObject({ source: { began: 1 }, article: { right: 1 } });
    expect(at(1500).earlier.article.right).toBe(0);
  });

  it('counts no answer below the line', () => {
    expect(measure([MOSQUE], answers, new Map(), 0.96)).toMatchObject({ asked: 1, all: { right: 0 } });
  });
});
