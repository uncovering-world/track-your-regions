import { describe, expect, it } from 'vitest';
import { commentOf, readOpeningHours } from './openingHours.js';

/** The day the layer of build 78 was measured on (2026-11-29). */
const TODAY = { year: 2026, month: 11, day: 30 };

describe('readOpeningHours', () => {
  it('reads the Pergamon Museum\'s "off" as a closure with no end', () => {
    expect(readOpeningHours('off', TODAY)).toEqual([{ what: 'closure', from: null, until: null }]);
    expect(readOpeningHours('closed', TODAY)).toEqual([{ what: 'closure', from: null, until: null }]);
  });

  it('reads an "off" with a comment as a closure, and keeps the comment for the card', () => {
    const value = 'off "Not open to the public"';
    expect(readOpeningHours(value, TODAY)).toEqual([{ what: 'closure', from: null, until: null }]);
    expect(commentOf(value)).toBe('Not open to the public');
    expect(commentOf('off')).toBeNull();
  });

  it('reads Turku Cathedral\'s dated closure with both its ends', () => {
    expect(readOpeningHours('2026 Feb 09 - 2028 Dec 02 off', TODAY)).toEqual([{
      what: 'closure', from: { year: 2026, month: 2, day: 9 }, until: { year: 2028, month: 12, day: 2 },
    }]);
  });

  it('proposes nothing from a dated closure already over', () => {
    expect(readOpeningHours('Th-Tu,PH 09:00-12:00,14:00-17:00; Jan 01 off; easter off; Dec 25 off, 2025 Jan 15-2025 Feb 12 off', TODAY)).toEqual([]);
    expect(readOpeningHours('Mar Su[-1]-Oct Su[-1] -1 day: Tu-Su 10:00-13:00; Dec 25,Jan 01 off; easter off; 2025 Jan 06-20 off', TODAY)).toEqual([]);
  });

  it('reads Verla\'s whole months off as an open season from May to September', () => {
    const verla = 'May 01-Jun 18: Tu-Su 10:00-17:00; Jun 21-Jul 31: Mo-Su 10:00-17:00; Aug 01-Sep 30: Tu-Su 10:00-17:00; Oct-Apr: off';
    expect(readOpeningHours(verla, TODAY)).toEqual([{ what: 'season', fromMonth: 5, untilMonth: 9 }]);
  });

  it('reads the Sanssouci Picture Gallery\'s months, stated to their first and last days, as May to October', () => {
    expect(readOpeningHours('May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off', TODAY))
      .toEqual([{ what: 'season', fromMonth: 5, untilMonth: 10 }]);
  });

  it('proposes nothing from part months: the Verona Arena', () => {
    expect(readOpeningHours('Jan 07-Mar 20 off; Oct 24-Jan 06 Tu-Su 09:00-19:00; Mar 21-Dec 31 Tu-Su 09:00-19:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Mar-Nov Mo-Su 08:40-17:00; Dec-Feb Mo-Su 08:40-16:30; Dec 28-Dec 31 off', TODAY)).toEqual([]);
  });

  it('proposes nothing from a timetable, a holiday, a stale schedule or free words', () => {
    expect(readOpeningHours('Mo-Su 09:00-18:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Mo-Fr 10:00-18:00; PH off', TODAY)).toEqual([]);
    expect(readOpeningHours('Sa 10:00-14:00; 2022 Mar: Su[-1] 16:00-20:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Closed till renovated', TODAY)).toEqual([]);
    expect(readOpeningHours('Jan 01 off', TODAY)).toEqual([]);
  });

  it('proposes nothing where a later rule of opening hours may open the closed days again', () => {
    expect(readOpeningHours('2026 Dec 01-2026 Dec 31 off; 2026 Dec 15-2026 Dec 20 10:00-12:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Jan-Mar off; Feb 15-Feb 28 Mo-Su 10:00-12:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Oct-Apr off; Tu-Su 10:00-18:00', TODAY)).toEqual([]);
    expect(readOpeningHours('Oct-Apr off; Mo-Fr 10:00-18:00, Sa off', TODAY)).toEqual([]);
    expect(readOpeningHours('Oct-Apr off; Mo-Fr sunrise-sunset, Sa off', TODAY)).toEqual([]);
    expect(readOpeningHours('Oct-Apr off; Mo-Su dawn-dusk, Dec 25 off', TODAY)).toEqual([]);
  });

  it('reads the closing rules where only closing rules follow them', () => {
    expect(readOpeningHours('PH off; May-Sep Tu-Su 10:00-18:00; Oct-Apr off; Dec 25 off', TODAY))
      .toEqual([{ what: 'season', fromMonth: 5, untilMonth: 9 }]);
    expect(readOpeningHours('Oct-Apr off; Dec 25,Jan 01 off', TODAY))
      .toEqual([{ what: 'season', fromMonth: 5, untilMonth: 9 }]);
  });

  it('proposes no season where the months closed leave two runs open, or none', () => {
    expect(readOpeningHours('Jan off; Jul off', TODAY)).toEqual([]);
    expect(readOpeningHours('Jan-Dec off', TODAY)).toEqual([]);
  });

  it('refuses a day the month does not have', () => {
    expect(readOpeningHours('2026 Feb 30 - 2027 Jan 01 off', TODAY)).toEqual([]);
    expect(readOpeningHours('Nov 01-Feb 29 off', TODAY)).toEqual([{ what: 'season', fromMonth: 3, untilMonth: 10 }]);
  });
});
