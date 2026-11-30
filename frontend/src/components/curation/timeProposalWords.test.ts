/**
 * The proposal card's words (#2673), read off the values the offered places'
 * objects carry: the Pergamon Museum's `off`, Turku Cathedral's dated closure,
 * Verla's and the Sanssouci Picture Gallery's seasons.
 */

import { describe, expect, it } from 'vitest';
import { claimLine, closedMonths, closedWords, monthDaysWords, openWords, siteName, timetableWords } from './timeProposalWords';

describe('timetableWords', () => {
  it('reads the one rule that opens, after its months', () => {
    expect(timetableWords('May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off')).toBe('Tuesday to Sunday and holidays, 10:00 to 17:30');
    expect(timetableWords('May-Sep Tu-Su 10:00-18:00; Oct-Apr: off')).toBe('Tuesday to Sunday, 10:00 to 18:00');
    expect(timetableWords('Mo,We 10:00-12:00,13:00-17:00; Jan off')).toBe('Monday and Wednesday, 10:00 to 12:00, 13:00 to 17:00');
    expect(timetableWords('May-Sep 10:00-18:00; Oct-Apr off')).toBe('10:00 to 18:00');
  });

  it('reads nothing it cannot say whole: two opening rules, two rules joined by a comma, a word', () => {
    expect(timetableWords('Mo-Fr 10:00-18:00; Sa 10:00-14:00')).toBeNull();
    expect(timetableWords('Mo-Fr 10:00-18:00, Sa 10:00-14:00')).toBeNull();
    expect(timetableWords('sunrise-sunset; Nov-Mar off')).toBeNull();
    expect(timetableWords('off')).toBeNull();
  });
});

describe('the season in words', () => {
  it('names the months it is closed, around the year', () => {
    expect(closedMonths(5, 10)).toEqual({ from: 11, until: 4 });
    expect(closedMonths(1, 11)).toEqual({ from: 12, until: 12 });
    // In the reader's locale: "1 November" in Britain, "November 1" in the United States.
    expect(closedWords({ fromMonth: 5, untilMonth: 10 })).toMatch(/^(1 November|November 1) to (30 April|April 30)$/);
  });

  it('names whole months by their first and last days', () => {
    expect(monthDaysWords(5, 9)).toMatch(/^(1 May|May 1) to (30 September|September 30)$/);
    expect(openWords({ fromMonth: 5, untilMonth: 10, openingHours: 'May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off' }))
      .toMatch(/^(1 May|May 1) to (31 October|October 31), Tuesday to Sunday and holidays, 10:00 to 17:30$/);
    expect(openWords({ fromMonth: 5, untilMonth: 9, openingHours: 'Oct-Apr: off' })).toMatch(/^(1 May|May 1) to (30 September|September 30)$/);
  });
});

describe('claimLine', () => {
  it('says what OpenStreetMap says in one line', () => {
    expect(claimLine({ what: 'closure', from: null, until: null, fromMonth: null, untilMonth: null }))
      .toBe('OpenStreetMap says it is closed, with no end date.');
    expect(claimLine({ what: 'closure', from: null, until: { year: 2027, month: null, day: null }, fromMonth: null, untilMonth: null }))
      .toBe('OpenStreetMap says it is closed until 2027.');
    expect(claimLine({ what: 'season', from: null, until: null, fromMonth: 5, untilMonth: 10 }))
      .toBe('OpenStreetMap says it is open only from May to October.');
  });
});

describe('siteName', () => {
  it('names a site by its host, without www', () => {
    expect(siteName('https://www.smb.museum/museen-einrichtungen/pergamonmuseum/')).toBe('smb.museum');
    expect(siteName('not a url')).toBeNull();
  });
});
