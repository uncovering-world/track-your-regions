import { describe, expect, it } from 'vitest';
import { decisionYears } from './decisionYears.js';

/** The years of a site's decisions off the dataset (#2662, #3562). */

describe('the decisions of a site', () => {
  it('are its inscription and every year after it, each once', () => {
    expect(decisionYears({ date_inscribed: '1993', secondary_dates: '1993, 2015' })).toEqual({ inscribed: 1993, later: [2015] });
    expect(decisionYears({ date_inscribed: 2007, secondary_dates: '2021,2011, 2017,2011,2007' })).toEqual({ inscribed: 2007, later: [2011, 2017, 2021] });
  });

  it('are not known where the record leaves a field out', () => {
    expect(decisionYears({ date_inscribed: '1983' })).toBeUndefined();
    expect(decisionYears({ secondary_dates: '1983' })).toBeUndefined();
  });
});
