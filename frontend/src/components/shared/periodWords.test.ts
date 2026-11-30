import { describe, expect, it } from 'vitest';
import { formatApproximateDate } from '../../utils/dateFormat';
import { periodDateWords, standingRows, type Period, type PeriodDate } from './periodWords';

const on = (year: number, rest: Partial<PeriodDate> = {}): PeriodDate =>
  ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null, ...rest });

describe('standingRows', () => {
  it('reads the Cathedral of Christ the Saviour: built 1883, destroyed on 5 December 1931 (in the reader\'s locale), rebuilt 2000', () => {
    const periods: Period[] = [
      { from: on(1883), ended: true, until: on(1931, { month: 12, day: 5 }), ending: 'destroyed' },
      { from: on(2000), ended: false, until: null, ending: null },
    ];
    expect(standingRows(periods)).toEqual([
      { label: 'Built', when: '1883' },
      { label: 'Destroyed', when: formatApproximateDate({ year: 1931, month: 12, day: 5 }) },
      { label: 'Rebuilt', when: '2000' },
    ]);
  });

  it('reads a kind\'s standing as opened and closed, and an end with no date as "No date"', () => {
    expect(standingRows([{ from: on(2021), ended: true, until: null, ending: 'closed' }], 'kind'))
      .toEqual([{ label: 'Opened', when: '2021' }, { label: 'Closed', when: 'No date' }]);
  });
});

describe('periodDateWords', () => {
  it('says a span as one, an approximate date with "c." and a year before the common era with "BC"', () => {
    expect(periodDateWords(on(1880, { span: 'decade' }))).toBe('1880s');
    expect(periodDateWords(on(1150, { span: 'century' }))).toBe('12th century');
    expect(periodDateWords(on(-226))).toBe('226 BC');
    expect(periodDateWords(on(-9999, { span: 'millennium', circa: true }))).toBe('c. 10th millennium BC');
  });
});
