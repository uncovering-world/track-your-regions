import { describe, it, expect, vi, afterEach } from 'vitest';
import { spanText } from './heritageWords';

describe('a period as a curator reads it', () => {
  afterEach(() => vi.useRealTimers());

  it('names the year of both ends of a range, in the year it starts too', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30));
    const day = (year: number, month: number, d: number) => ({ year, month, day: d });
    const span = { from: day(2026, 2, 9), ended: true, until: day(2028, 12, 2) };
    expect(spanText(span)).toMatch(/^(9 Feb 2026|Feb 9, 2026) – (2 Dec 2028|Dec 2, 2028)$/);
    // An open stay has one end, which reads as it does elsewhere.
    expect(spanText({ ...span, ended: false, until: null })).toMatch(/^Since (9 Feb|Feb 9)$/);
  });
});
