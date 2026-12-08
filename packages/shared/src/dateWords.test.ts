import { describe, expect, it } from 'vitest';
import { readsAbout, spanWords, yearWords } from './dateWords.js';

const at = (year: number, span: 'decade' | 'century' | 'millennium' | null = null, month: number | null = null) =>
  ({ year, month, day: null, span });

describe("a period's date in words (#2649, #2653)", () => {
  it('reads a span as one, and a span the year does not fit as about the year', () => {
    expect(spanWords(at(1880, 'decade'))).toBe('1880s');
    expect(spanWords(at(1150, 'century'))).toBe('12th century');
    expect(spanWords(at(-9600, 'millennium'))).toBe('10th millennium BC');
    expect(spanWords(at(1503, 'decade'))).toBe('about 1503');
    expect(spanWords(at(-450, 'decade'))).toBe('about 450 BC');
    expect(spanWords(at(-400_000, 'millennium'))).toBe('about 400,000 BC');
    expect(readsAbout(at(1880, 'decade'))).toBe(false);
  });

  it('reads a year alone, with AD under 1000, and leaves a month or a day to each side', () => {
    expect(spanWords(at(1966))).toBe('1966');
    expect(yearWords(320)).toBe('AD 320');
    expect(yearWords(-250)).toBe('250 BC');
    expect(spanWords(at(1966, null, 3))).toBeNull();
  });
});
