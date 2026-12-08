/**
 * A period's date in words, to the precision its source states it (#2649,
 * #2653), as both sides print it: the curator's Dates section and a work's
 * made date in the web app, and the backend's sentence for a trip that does
 * not fit what stood ("Nelson's Pillar stood until the 1960s"). A date stated
 * by its span reads as one ("1880s", "12th century", "10th millennium BC"), a
 * span the year does not fit reads "about" the year (`readsAbout`), a year
 * before the common era with "BC" and one under 1000 with "AD". A month or a
 * day is each side's to word: the web app in the reader's locale, the
 * backend in the English its sentences are written in.
 */

/** A date as precise as its year, month, day and span say. */
export interface SpannedDate {
  /** Signed, 250 BC is -250, never 0. */
  year: number;
  month: number | null;
  day: number | null;
  /** Null where the date is as precise as the year, month and day set. */
  span: 'decade' | 'century' | 'millennium' | null;
}

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};

/**
 * A year as a reader reads it alone: "1503", "AD 200" (a bare "200" reads like
 * "200 BC" beside it), "450 BC", "400,000 BC" (thousands grouped from ten
 * thousand on, where a year stops being a calendar year).
 */
export function yearWords(signed: number): string {
  const year = Math.abs(signed);
  const digits = year >= 10_000 ? year.toLocaleString('en') : String(year);
  if (signed < 0) return `${digits} BC`;
  return year < 1000 ? `AD ${digits}` : digits;
}

/**
 * Whether the source's span reads as "about" its year rather than as the span:
 * a decade the year does not open (a work stated as 1503 to the decade reads
 * "about 1503", never "1500s", which a reader takes for the whole century), a
 * decade before the common era (the Discobolus, "about 450 BC": "450s BC" runs
 * backwards), and anything coarser than a millennium (the Clacton Spear,
 * "about 400,000 BC", never "400th millennium BC").
 */
export function readsAbout(date: Pick<SpannedDate, 'year' | 'span'>): boolean {
  if (date.span === 'decade') return date.year < 0 || date.year % 10 !== 0;
  return date.span === 'millennium' && Math.abs(date.year) >= 10_000;
}

/**
 * A date's words where its span or its year alone says it: "1880s", "12th
 * century", "about 1503", "1966"; null for a date to the month or the day,
 * which each side words its own way.
 */
export function spanWords(date: SpannedDate): string | null {
  const era = date.year < 0 ? ' BC' : '';
  const year = Math.abs(date.year);
  if (readsAbout(date)) return `about ${yearWords(date.year)}`;
  if (date.span === 'decade') return `${year}s`;
  if (date.span === 'century') return `${ordinal(Math.ceil(year / 100))} century${era}`;
  if (date.span === 'millennium') return `${ordinal(Math.ceil(year / 1000))} millennium${era}`;
  if (date.month === null) return yearWords(date.year);
  return null;
}
