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

/** A work's made date: one date, or the first and the last its source dates it to (`MadeDate`, `@tyr/shared/lifetime`). */
export interface MadeDateSaid extends SpannedDate {
  circa: boolean;
  until?: SpannedDate & { circa: boolean };
}

type End = Omit<MadeDateSaid, 'until'>;
type DayWords = (date: SpannedDate) => string;

/** What a date's words are made of: two ends of one unit and one era share its words, "1494–1498", "12th–13th century". */
const unitOf = (date: SpannedDate): string => {
  if (readsAbout(date)) return 'year';
  return date.span ?? (date.month === null ? 'year' : 'day');
};

const isAbout = (end: End): boolean => end.circa || readsAbout(end);

/** An end's own words, its "about" left out. */
const endWords = (end: End, dayWords: DayWords): string =>
  (readsAbout(end) ? yearWords(end.year) : spanWords(end) ?? dayWords(end));

/** Two ends of one unit and one era under one unit word and one era: "1494–1498", "AD 742–756", "150–125 BC". */
function sharedWords(first: End, last: End, dayWords: DayWords): string {
  const [from, until] = [endWords(first, dayWords), endWords(last, dayWords)];
  // The shared word stands once: "BC" and "century" at the end, "AD" at the start.
  if (last.year > 0 && unitOf(last) === 'year') return `${from}–${until.replace('AD ', '')}`;
  return unitOf(last) === 'decade' ? `${from}–${until}` : `${from.split(' ')[0]}–${until}`;
}

/** Two ends that share no word: "20 BC – AD 37", "1494 – 16th century". A span after a BC date names its era. */
function apartWords(first: End, last: End, dayWords: DayWords): [string, string] {
  const era = first.year < 0 && last.year > 0 && last.span !== null && !readsAbout(last) ? ' AD' : '';
  return [endWords(first, dayWords), `${endWords(last, dayWords)}${era}`];
}

/**
 * When a work was made, as every surface says it (#2651, #3354, ADR-0306):
 * "1503", "16th century", "about 100 BC", or the range its source dates it to,
 * "1494–1498", "150–125 BC". A range says neither how long the making took nor
 * how sure the date is. "About" is said once where both ends are approximate,
 * "about 1599–1600", and of its own end where one is, "1494 – about 1498",
 * "from about 1494 to 1498". Ends that read alike are said once. A month or a
 * day is worded by the caller (`dayWords`).
 */
export function madeDateWords(made: MadeDateSaid, dayWords: DayWords): string {
  const last = made.until;
  const about = isAbout(made);
  if (!last || endWords(made, dayWords) === endWords(last, dayWords)) return `${about ? 'about ' : ''}${endWords(made, dayWords)}`;
  if (about === isAbout(last) && unitOf(made) !== 'day' && unitOf(made) === unitOf(last) && made.year < 0 === last.year < 0) {
    return `${about ? 'about ' : ''}${sharedWords(made, last, dayWords)}`;
  }
  const [from, until] = apartWords(made, last, dayWords);
  if (about && !isAbout(last)) return `from about ${from} to ${until}`;
  if (about) return `about ${from} – ${until}`;
  return `${from} – ${isAbout(last) ? 'about ' : ''}${until}`;
}
