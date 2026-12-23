import { describe, expect, it } from 'vitest';
import { madeDateWords, readsAbout, spanWords, yearWords } from './dateWords.js';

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

describe("a work's made date in words (#3354, ADR-0306)", () => {
  type Span = 'decade' | 'century' | 'millennium' | null;
  const end = (year: number, { span = null as Span, circa = false, month = null as number | null } = {}) =>
    ({ year, month, day: null, span, circa });
  const days = (date: { year: number; month: number | null }) => `month ${date.month} of ${date.year}`;
  const words = (first: ReturnType<typeof end>, last?: ReturnType<typeof end>) => madeDateWords(last ? { ...first, until: last } : first, days);
  const about = { circa: true };

  it('says one date as it is held', () => {
    expect(words(end(1830))).toBe('1830');
    expect(words(end(-100, about))).toBe('about 100 BC');
    expect(words(end(1503, { span: 'decade', circa: true }))).toBe('about 1503');
    expect(words(end(1507, { month: 5 }))).toBe('month 5 of 1507');
  });

  it('says a range of years with one era and an en dash', () => {
    expect(words(end(1494), end(1498))).toBe('1494–1498');
    expect(words(end(-150), end(-125))).toBe('150–125 BC');
    expect(words(end(742), end(756))).toBe('AD 742–756');
    expect(words(end(980), end(1010))).toBe('AD 980–1010');
  });

  it('says "about" once of a pair, and of its own end where one is approximate', () => {
    expect(words(end(1599, about), end(1600, about))).toBe('about 1599–1600');
    expect(words(end(1494), end(1498, about))).toBe('1494 – about 1498');
    expect(words(end(1494, about), end(1498))).toBe('from about 1494 to 1498');
    // The Venus of Hohle Fels: ends to the ten thousand years and to the millennium, both about.
    expect(words(end(-40_000, { span: 'millennium' }), end(-35_000, { span: 'millennium' }))).toBe('about 40,000–35,000 BC');
  });

  it('says a range across the eras with both of them', () => {
    expect(words(end(-20, about), end(37, about))).toBe('about 20 BC – AD 37');
    expect(words(end(-100, { span: 'century' }), end(100, { span: 'century' }))).toBe('1st century BC – 1st century AD');
  });

  it('says a range of two decades, two centuries and two millennia, and two units apart', () => {
    expect(words(end(1830, { span: 'decade' }), end(1840, { span: 'decade' }))).toBe('1830s–1840s');
    expect(words(end(400, { span: 'century' }), end(1000, { span: 'century' }))).toBe('4th–10th century');
    expect(words(end(-3100, { span: 'century' }), end(-3000, { span: 'century' }))).toBe('31st–30th century BC');
    expect(words(end(-4000, { span: 'millennium' }), end(-3000, { span: 'millennium' }))).toBe('4th–3rd millennium BC');
    expect(words(end(1494), end(1550, { span: 'century' }))).toBe('1494 – 16th century');
    expect(words(end(1507, { month: 5 }), end(1510, { month: 2 }))).toBe('month 5 of 1507 – month 2 of 1510');
  });

  it('says ends that read alike once', () => {
    expect(words(end(1501, { span: 'century' }), end(1600, { span: 'century' }))).toBe('16th century');
  });
});
