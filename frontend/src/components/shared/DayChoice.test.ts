import { describe, expect, it } from 'vitest';
import { chosenDay, dayWords, NOTHING_TYPED } from './DayChoice';

const LIVERPOOL_ENDED = { year: 2021, month: 7, day: 21 };
const typed = (year: string, month = '', day = '', era: 'AD' | 'BC' = 'AD') => ({ year, month, day, era });

describe('chosenDay', () => {
  it('sends the source\'s day, none where it is not known, and a typed day only once it is one', () => {
    expect(chosenDay('source', LIVERPOOL_ENDED, NOTHING_TYPED)).toEqual(LIVERPOOL_ENDED);
    expect(chosenDay('unknown', LIVERPOOL_ENDED, NOTHING_TYPED)).toBeNull();
    expect(chosenDay('other', null, NOTHING_TYPED)).toBeUndefined();
    // The Dresden Elbe Valley: Wikidata gives the year alone.
    expect(chosenDay('other', null, typed('2009'))).toEqual({ year: 2009, month: null, day: null });
    expect(chosenDay('other', null, typed('2021', '7', '21'))).toEqual(LIVERPOOL_ENDED);
    // A day with no month is not kept, and a day past the 31st is not one.
    expect(chosenDay('other', null, typed('2021', '', '21'))).toEqual({ year: 2021, month: null, day: null });
    expect(chosenDay('other', null, typed('2021', '7', '32'))).toBeUndefined();
    // A day the month does not have, the leap day of a common year, and a day still ahead.
    expect(chosenDay('other', null, typed('2021', '2', '31'))).toBeUndefined();
    expect(chosenDay('other', null, typed('2021', '2', '29'))).toBeUndefined();
    expect(chosenDay('other', null, typed('2020', '2', '29'))).toEqual({ year: 2020, month: 2, day: 29 });
    expect(chosenDay('other', null, typed('2999'))).toBeUndefined();
  });

  it('reads a year before the common era as negative: the Colossus of Rhodes fell in 226 BC', () => {
    expect(chosenDay('other', null, typed('226', '', '', 'BC'))).toEqual({ year: -226, month: null, day: null });
    expect(dayWords({ year: -226, month: null, day: null })).toBe('226 BC');
    expect(dayWords({ year: 1966, month: null, day: null })).toBe('1966');
  });
});
