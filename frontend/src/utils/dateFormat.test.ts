import { describe, expect, it } from 'vitest';
import { calendarDay, formatApproximateDate, formatDateTime, formatDayMonth, formatLongDay, formatRelativeTime, formatTimeLeft } from './dateFormat';

/** A time left said the way a person says it (#1467). */
describe('formatTimeLeft', () => {
  it('rounds to what an estimate can claim', () => {
    expect(formatTimeLeft(20)).toBe('under a minute');
    expect(formatTimeLeft(25 * 60 + 10)).toBe('about 25 min');
    expect(formatTimeLeft(70 * 60)).toBe('about 1 h 10 min');
    expect(formatTimeLeft(2 * 3600 + 2 * 60)).toBe('about 2 h');
    expect(formatTimeLeft(3 * 3600 - 60)).toBe('about 3 h');
  });
});

/** A date is a day and a month in words, never numbers or seconds (interface-writing.md, rule 5). */
describe('a date on screen', () => {
  const lastYear = new Date().getFullYear() - 1;
  // The month as the host's locale words it, which is the locale the screen writes in.
  const month = (iso: string) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
    .formatToParts(new Date(iso)).find(part => part.type === 'month')?.value ?? '';

  it('writes the month in words and the time to the minute', () => {
    const text = formatDateTime(`${lastYear}-11-02T21:54:54Z`);
    expect(text).toContain(month(`${lastYear}-11-02T21:54:54Z`));
    expect(text).not.toMatch(/\d{1,4}\/\d{1,2}\/\d{1,4}/);
    expect(text).not.toMatch(/:54:54/);
  });

  it('names the year only where it is not this one', () => {
    expect(formatLongDay(`${lastYear}-11-12T12:00:00Z`)).toContain(String(lastYear));
    expect(formatLongDay(`${lastYear + 1}-11-12T12:00:00Z`)).not.toContain(String(lastYear + 1));
    expect(formatDateTime(`${lastYear}-11-02T12:00:00Z`)).toContain(String(lastYear));
    const thisYear = new Date(Date.UTC(new Date().getFullYear(), 0, 2, 12)).toISOString();
    expect(formatDateTime(thisYear)).not.toContain(String(new Date().getFullYear()));
  });

  it('writes a day as its day and month, with the year only where it is not this one', () => {
    expect(formatDayMonth(`${lastYear}-03-12T12:00:00Z`)).toContain(month(`${lastYear}-03-12T12:00:00Z`));
    expect(formatDayMonth(`${lastYear}-03-12T12:00:00Z`)).toContain(String(lastYear));
    const thisYear = new Date(Date.UTC(new Date().getFullYear(), 0, 2, 12)).toISOString();
    expect(formatDayMonth(thisYear)).not.toContain(String(new Date().getFullYear()));
  });

  it('falls back from a relative time to the day in words', () => {
    expect(formatRelativeTime(`${lastYear}-03-01T12:00:00Z`)).toContain(month(`${lastYear}-03-01T12:00:00Z`));
  });
});

describe("a trip's date as precisely as it is known (#2120)", () => {
  const month = (y: number, m: number) => new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  it('says a year alone as the year', () => {
    expect(formatApproximateDate({ year: 2015, month: null, day: null })).toBe('2015');
  });

  it('says a month as the month and its year, in words', () => {
    expect(formatApproximateDate({ year: 2022, month: 3, day: null })).toBe(month(2022, 3));
  });

  it('says a day as a day and a month, with the year only in another year', () => {
    const thisYear = new Date().getFullYear();
    expect(formatApproximateDate({ year: thisYear, month: 11, day: 12 })).not.toContain(String(thisYear));
    expect(formatApproximateDate({ year: 2015, month: 5, day: 12 })).toContain('2015');
  });

  it('keeps a year of the first century as it is, never read as 1998 (#2893)', () => {
    expect(formatApproximateDate({ year: 98, month: 6, day: 1 })).toContain('98');
    expect(formatApproximateDate({ year: 98, month: 6, day: 1 })).not.toContain('1998');
    expect(formatApproximateDate({ year: 98, month: 6, day: null })).not.toContain('1998');
  });

  it('says a trip with no date in words', () => {
    expect(formatApproximateDate({ year: null, month: null, day: null })).toBe('Date not remembered');
  });
});

describe('calendarDay', () => {
  it('shows the recorded day in every time zone, west of Greenwich included', () => {
    const local = new Date(2026, 10, 2).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
    expect(calendarDay('2026-11-02')).toBe(local);
  });
});
