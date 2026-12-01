import { describe, expect, it } from 'vitest';
import { formatApproximateDate } from '../../utils/dateFormat';
import { linkAnswerWords, linkPeriodsOf, linkReadFrom, linkSideWords } from './leftWorkWords';

// The run's filed views of the Gardner's two stolen works (#2622, mock C2).
const date = (year: number, month: number | null, day: number | null, property: string, statement: string | null) =>
  ({ year, month, day, span: null, circa: false, property, statement });
const CONCERT = [{
  from: date(1892, null, null, 'P276', 'Q1169395$A'), ended: true, until: date(1990, 3, 18, 'P276', 'Q1169395$A'), ending: 'lost',
}];
const STORM = [{ from: null, ended: true, until: date(1990, 3, 18, 'P195', 'Q2246489$B'), ending: 'lost' }];
const THEFT = formatApproximateDate({ year: 1990, month: 3, day: 18 });

describe('the departure row', () => {
  it('reads the Concert: here now, left on the day of the theft, its location unknown since', () => {
    expect(linkSideWords(linkPeriodsOf(null))).toEqual({ value: 'Here', note: null });
    expect(linkSideWords(linkPeriodsOf(CONCERT))).toEqual({ value: `Left ${THEFT}`, note: 'location since then: unknown' });
  });

  it('reads where it was read: the location statement that ended, or the collection that followed', () => {
    expect(linkReadFrom({ ref: 'Q1169395', name: 'The Concert' }, linkPeriodsOf(CONCERT))).toEqual([{
      label: 'Wikidata, The Concert', href: 'https://www.wikidata.org/wiki/Q1169395', detail: 'location (P276), ended',
    }]);
    expect(linkReadFrom({ ref: 'Q2246489', name: 'The Storm on the Sea of Galilee' }, linkPeriodsOf(STORM))[0].detail)
      .toBe('collection (P195)');
    expect(linkSideWords(linkPeriodsOf(STORM)).note).toBe('collection since then: unknown');
  });

  it('answers a departure "Keep it here" or "It left", and any other change of dates "Keep" or "Use new dates"', () => {
    expect(linkAnswerWords([], linkPeriodsOf(CONCERT))).toEqual({ keep: 'Keep it here', take: 'It left' });
    const since = linkPeriodsOf([{ from: date(1892, null, null, 'P195', null), ended: false, until: null, ending: null }]);
    expect(linkAnswerWords([], since)).toEqual({ keep: 'Keep', take: 'Use new dates' });
    expect(linkSideWords(since).value).toBe('Here since 1892');
  });

  it('reads nothing of a value that is not a list of periods', () => {
    expect(linkPeriodsOf({ year: 1990 })).toEqual([]);
    expect(linkPeriodsOf([{ from: null }])).toEqual([]);
  });
});
