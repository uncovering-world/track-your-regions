/**
 * The words a reader reads for a place's time (#2649, mocks V1, V2, V4, V5):
 * the mark of a place in its kind's section ("Destroyed in 1966", "Delisted
 * in 2021", "Closed in 2024", "Stood until 1505"), the section's heading, and
 * the card's dates line ("Built in 1883. Destroyed on 5 December 1931. Rebuilt
 * on 19 August 2000.", "Opened on 5 July 2012.", "In ruins since 22 November 1943."). A date is written to its precision, a day in the
 * reader's locale; "around" stands for circa, and a span reads as one ("the
 * 10th millennium BC"). How a standing ended is `endingWord`, over
 * `ENDING_WORDS` (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { readsAbout } from '@tyr/shared/dateWords';
import { besideFounding, MEMBERSHIP_ENDING, periodOf, startOrder, startWord, type PlaceCondition, type PlaceEnding } from '@tyr/shared/lifetime';
import { FAMOUS_PEOPLES_PLACES_KIND_ID, typeLabelOf } from '@tyr/shared/placeTypes';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { ConditionMark, NoLongerMark, PlaceTime, WorkLeft } from '../../api/experiences';
import type { NotYetMark, SectionKind, SectionMark } from './sectionMarks';
import { kindNoun, withArticle } from '../../utils/experienceTypes';
import { dateCoreWords, endingWord } from './periodWords';

/** One end of a period: a year, with a month and a day where known, a span where coarser, and circa. */
type EndDate = NonNullable<NoLongerMark['until']>;
type Period = PlaceTime['stood'][number];
type Use = PlaceTime['used'][number];

const WORLD_HERITAGE_KIND_ID = 1;

/** What a place gone before `FIRST_VISIT_YEAR` shows in place of its tick. */
export const NO_TICK_BEFORE_1900 = `No visit can be recorded before ${FIRST_VISIT_YEAR}.`;

/**
 * The date's words, "the" before a span: "1966", "8 March 1966", "the 1880s".
 * A span that reads "about" its year takes no "the": "about AD 267" (`readsAbout`).
 */
function dateWords(date: EndDate): string {
  const core = dateCoreWords(date);
  return date.span && !readsAbout(date) ? `the ${core}` : core;
}

/** Whether "around" goes before the date: circa, unless its words already say "about". */
const around = (date: EndDate): boolean => date.circa && !readsAbout(date);

/** When something happened, with its preposition: "in 1966", "on 8 March 1966", "around 1505". */
export function whenWords(date: EndDate): string {
  if (around(date)) return `around ${dateWords(date)}`;
  return date.day !== null && date.span === null ? `on ${dateWords(date)}` : `in ${dateWords(date)}`;
}

/** From when something holds: "since 1998", "since around 1890". */
const sinceWords = (date: EndDate): string => afterWord('since', date);

/** From when something held, where it has ended since: "from 1998", "from around 1890". */
const fromWords = (date: EndDate): string => afterWord('from', date);

/** Up to when something held: "until 1505", "until around 7000 BC", "until about AD 267". */
export function untilWords(date: EndDate): string {
  return around(date) ? `until around ${dateWords(date)}` : `until ${dateWords(date)}`;
}

/** A date after its preposition, "around" before it where circa: "since around 1540", "from 1945". */
function afterWord(word: string, date: EndDate): string {
  return around(date) ? `${word} around ${dateWords(date)}` : `${word} ${dateWords(date)}`;
}

/**
 * A ruin as the dates line says it (#3135, ADR-0267): "In ruins since
 * 22 November 1943.", "In ruins from 1945 until 2005.", or "In ruins." where
 * its start is not known. A ruin is a condition of the place, never an end:
 * the place stands all that time.
 */
export function ruinSentence(ruin: Dated): string {
  const { from, until } = ruin;
  if (!ruin.ended) return from ? `In ruins ${afterWord('since', from)}.` : 'In ruins.';
  const start = from ? ` ${afterWord('from', from)}` : '';
  const end = until ? ` ${untilWords(until)}` : '';
  return start || end ? `In ruins${start}${end}.` : 'Once in ruins.';
}

/**
 * A named use as a sentence or a row opens with it (#3133): its type in the
 * kind's word, "A mosque", "A clock tower"; null for a value no kind
 * declares, which is never shown.
 */
export function wordsOfUse(what: string): string | null {
  const label = typeLabelOf(what);
  if (label === null) return null;
  const words = withArticle(label.toLowerCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The first and last day of an end, its span's or circa's whole stretch. */
const daysOf = (date: EndDate) => periodOf({ year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa });

/**
 * The days the card is read as of: a past year whole, or today alone, so a
 * use that ended in March is no longer in force in December.
 */
function readDays(year: number | null): { first: number; last: number } {
  if (year !== null) return periodOf({ year, month: null, day: null, span: null, circa: false });
  const today = new Date();
  return periodOf({ year: today.getFullYear(), month: today.getMonth() + 1, day: today.getDate(), span: null, circa: false });
}

/** A named use or a span not in worship: its days, which the dates line weighs alike. */
type Dated = Pick<Use, 'ended' | 'until'> & { from: EndDate | null };

/**
 * Whether a named use held within those days: begun by their end, or begun
 * on a day not known, and not ended before their start. A use that ended on a
 * day not known is in force on none.
 */
function usedIn(use: Dated, { first, last }: { first: number; last: number }): boolean {
  if (use.from && daysOf(use.from).first > last) return false;
  return !use.ended || (use.until !== null && daysOf(use.until).last >= first);
}

/** The first day a use must reach to be on the dates line: visits are recorded from `FIRST_VISIT_YEAR`. */
const FLOOR_DAY = periodOf({ year: FIRST_VISIT_YEAR, month: null, day: null, span: null, circa: false }).first;

/**
 * Whether a named use held at some time since `FIRST_VISIT_YEAR`, up to
 * today: begun on or after it, or not ended before it. The floor picks the
 * uses, never their dates.
 */
function heldSinceFloor(use: Dated, today: { first: number; last: number }): boolean {
  if (use.from && daysOf(use.from).first > today.last) return false;
  if (use.from && daysOf(use.from).first >= FLOOR_DAY) return true;
  return usedIn(use, { first: FLOOR_DAY, last: today.last });
}

/** Whether the card's dates line shows a use: one held at some time since `FIRST_VISIT_YEAR`, as the line reads it today. */
export const onTheDatesLine = (use: Dated): boolean => heldSinceFloor(use, readDays(null));

/** Whether a date says its year alone, so a span of two reads "1642–1941". */
const yearAlone = (date: EndDate): boolean => date.month === null && date.day === null && date.span === null && !date.circa;

/**
 * A named use with its true dates, in the words it opens with: "A synagogue
 * 1642–1941.", "Not in worship since 1941.", "A mosque from 10 July 2020.",
 * "A church until 1923.", or "A mosque." where neither is known.
 */
function sentenceOfUse(use: Dated, words: string): string {
  const { from, until } = use;
  if (!use.ended) return from ? `${words} ${sinceWords(from)}.` : `${words}.`;
  if (from && until && yearAlone(from) && yearAlone(until)) return `${words} ${dateWords(from)}–${dateWords(until)}.`;
  const dates = [from ? fromWords(from) : null, until ? untilWords(until) : null].filter(Boolean).join(' ');
  return dates ? `${words} ${dates}.` : `${words}.`;
}

/** One sentence of the dates line, and whether it names the use in force on the date shown, which the card marks. */
export interface DatesPart { text: string; inForce?: boolean }

/** What each condition of a place is called, on its chip and in the dates line (ADR-0267, ADR-0274). */
const CONDITION_WORDS: Record<PlaceCondition, string> = { ruined: 'In ruins', secular: 'Not in worship' };

/**
 * What a place was used as (#3133), and when a place of worship was not in
 * worship, a condition (#3254, ADR-0274): every named use and span that held
 * at some time since `FIRST_VISIT_YEAR`, in order of their starts, each with
 * its true dates, in its kind's type word or as "Not in worship", and the one
 * in force on the date the card is read as of, a past year or today (null),
 * marked, the latest begun where several are. Hagia Sophia: "A mosque
 * 1453–1931. Not in worship 1935–2020. A mosque since 2020.", the span marked
 * as of 1950 and the mosque since 2020 today.
 */
function partsOfUses(used: readonly Use[], secular: readonly Period[], year: number | null): DatesPart[] {
  const today = readDays(null);
  const uses = used.filter((use) => use.what !== null)
    .flatMap((use) => {
      const words = wordsOfUse(use.what as string);
      return words === null ? [] : [{ use: use as Dated, words }];
    });
  const spans = secular.map((span) => ({ use: span as Dated, words: CONDITION_WORDS.secular }));
  // The writer's order (`startOrder`), a stable sort: two begun on the same day stay as their lists hold them, the uses first.
  const named = [...uses, ...spans].sort((a, b) => startOrder(a.use, b.use));
  const inForce = named.filter(({ use }) => usedIn(use, readDays(year))).at(-1);
  return named.filter(({ use }) => heldSinceFloor(use, today))
    .map((one) => ({ text: sentenceOfUse(one.use, one.words), ...(one === inForce ? { inForce: true } : {}) }));
}

/** The date to its year, for a chip: 8 March 1966 reads "1966". */
const yearOf = (date: EndDate): EndDate => (date.span ? date : { ...date, month: null, day: null });

/**
 * A condition on the list's date as its chip on a list's row reads it
 * (ADR-0267 and ADR-0274, decision 5 of each): "In ruins since 1943" and "Not
 * in worship since 1958" by their year, which a chip has room for, "In ruins
 * since around 1700" as the dates line says it, and "In ruins" or "Not in
 * worship" where the start is not known. A place's card says it once, in its
 * dates line, to the day.
 */
export function conditionLabel(condition: PlaceCondition, mark: ConditionMark): string {
  const words = CONDITION_WORDS[condition];
  return mark.since ? `${words} ${afterWord('since', yearOf(mark.since))}` : words;
}

/** What one place of the kind is called: "an art museum", or the kind's name where it has no noun. */
const asWhat = (kindId: number, kindName: string): string => kindNoun(kindId) ?? kindName;

/** How a standing ended, where the mark is one: a listing's ending is no standing's (#2838). */
function standingEnding(ending: NoLongerMark['ending']): PlaceEnding | null {
  return ending === null || ending === 'delisted' || ending === 'dropped' ? null : ending;
}

/**
 * The mark of a listing that ended: struck off its list (Liverpool, "Delisted
 * in 2021"), or taken into another entry (#2838): Château de Chambord has been
 * listed as part of the Loire Valley since 2000, "Merged in 2000". Only a list
 * kept outside the catalogue ends a listing *dropped* for that reason; on any
 * other kind a curator's removal ends it *dropped* too (`closeListing`), which
 * says nothing of another entry, so it keeps the struck-off words.
 */
function listingWords(mark: NoLongerMark, kindId: number): { label: string; title: string } {
  const { until } = mark;
  const heritage = kindId === WORLD_HERITAGE_KIND_ID;
  if (mark.ending === 'dropped' && mark.kept_outside) {
    const who = heritage ? 'UNESCO has listed it as part of another site' : 'Its list has named it under another entry';
    return until
      ? { label: `Merged ${whenWords(yearOf(until))}`, title: `${who} ${afterWord('since', until)}.` }
      : { label: 'Merged', title: `${who}. The date is not known.` };
  }
  const who = heritage ? 'UNESCO delisted it' : 'Its list struck it off';
  return until
    ? { label: `Delisted ${whenWords(yearOf(until))}`, title: `${who} ${whenWords(until)}.` }
    : { label: 'Delisted', title: `${who}. The date is not known.` };
}

/**
 * The mark of a place not yet listed in the year read (#2653): Machu Picchu
 * as of 1980, "Inscribed in 1983", "UNESCO inscribed it in 1983.". A site
 * listed by then whose parts in the region came later says so: Moravian Church
 * Settlements in the United Kingdom as of 2015, "Extended in 2024".
 */
function notYetWords(mark: NotYetMark, kindId: number): { label: string; title: string } {
  const heritage = kindId === WORLD_HERITAGE_KIND_ID;
  if (mark.extension) {
    const who = heritage ? 'UNESCO' : 'Its list';
    return {
      label: `Extended ${whenWords(yearOf(mark.from))}`,
      title: `${who} added the site's first parts in this region ${whenWords(mark.from)}. It was already listed elsewhere.`,
    };
  }
  const word = heritage ? 'Inscribed' : 'Listed';
  const who = heritage ? 'UNESCO inscribed it' : 'Its list named it';
  return { label: `${word} ${whenWords(yearOf(mark.from))}`, title: `${who} ${whenWords(mark.from)}.` };
}

/**
 * The mark of a place in its kind's section, as its chip reads it (to the
 * year) and as its tooltip says it (to its precision).
 */
export function noLongerWords(
  mark: SectionMark, kindId: number, kindName: string,
): { label: string; title: string } {
  if (mark.cause === 'not-yet') return notYetWords(mark, kindId);
  const { until } = mark;
  if (mark.cause === 'delisted') return listingWords(mark, kindId);
  const ending = standingEnding(mark.ending);
  if (mark.cause === 'kind') {
    const word = endingWord(ending ?? 'closed');
    const as = asWhat(kindId, kindName);
    return until
      ? { label: `${word} ${whenWords(yearOf(until))}`, title: `${word} as ${as} ${whenWords(until)}.` }
      : { label: word, title: `${word} as ${as}. The date is not known.` };
  }
  if (ending) {
    const word = endingWord(ending);
    return until
      ? { label: `${word} ${whenWords(yearOf(until))}`, title: `${word} ${whenWords(until)}.` }
      : { label: word, title: `${word}. The date is not known.` };
  }
  return until
    ? { label: `Stood ${untilWords(yearOf(until))}`, title: `Stood ${untilWords(until)}.` }
    : { label: 'No longer there', title: 'No longer stands. The date is not known.' };
}

/**
 * A kind's section: its heading, and the line that says what it holds. The
 * section of what was not yet listed is a list read as of a past `year`'s.
 */
export function noLongerSectionWords(
  keptOutside: boolean, kindId: number, section: SectionKind = 'no-longer', year: number | null = null,
): { heading: string; info: string } {
  if (section === 'not-yet') {
    const what = kindId === WORLD_HERITAGE_KIND_ID ? 'Sites UNESCO listed here' : 'Places their list named';
    return { heading: 'Not yet listed', info: `${what} after ${year ?? 'that year'}. Opening this shows them on the map.` };
  }
  if (!keptOutside) {
    return { heading: 'No longer there', info: 'Places that stood here once. Opening this shows them on the map.' };
  }
  const what = kindId === WORLD_HERITAGE_KIND_ID
    ? 'Sites UNESCO delisted, or listed under another site.'
    : 'Places their list struck off, or named under another entry.';
  return { heading: 'No longer listed', info: `${what} Opening this shows them on the map.` };
}

/** The sentences one list of standing periods says, each start in its word (`startWord`), "Opened as an art museum" in a kind (`as`). */
function standingSentences(periods: readonly Period[], as: string | null, ended: (p: Period) => string | null): string[] {
  const asWhatItIs = as ? ` as ${as}` : '';
  return periods.flatMap((period, index) => {
    const out: string[] = [];
    if (period.from) out.push(`${startWord(as ? 'kind' : 'place', period.from, index > 0)}${asWhatItIs} ${whenWords(period.from)}.`);
    if (period.ended) {
      const sentence = ended(period);
      if (sentence) out.push(sentence);
    }
    return out;
  });
}

/** Whether a kind's standing ended with its building, rather than closed as what the kind holds. */
const endsTheBuilding = (periods: readonly Period[]): boolean => {
  const last = periods.at(-1);
  return last !== undefined && last.ended && last.ending !== MEMBERSHIP_ENDING;
};

/**
 * The card's dates line (mock V2): an institution's founding, the place's own
 * standing, its uses, its ruins, and its standing in each kind it is offered
 * in, each event its own sentence. Null where the place holds no period, so
 * the card shows nothing.
 *
 * A start stated as an opening says so (#3355): "Opened on 5 July 2012." for
 * The Shard, "Opened in 1902." for Galleria Borghese.
 *
 * A museum founded elsewhere says so (#3105): "Founded in 1830." Its standing
 * that starts on the founding says nothing more, since that start is the
 * founding's, and one that starts later is when it came here: "Founded in
 * 1830. In this building since 1998.", or "from 1998" where that standing
 * ended. One that starts earlier is its building's own date: "Built in 1700."
 *
 * The named uses follow, each that held since `FIRST_VISIT_YEAR` with its
 * true dates, and the one in force on the date shown, `year` (null for today),
 * is marked (`partsOfUses`, #3133), with the spans not in worship among them
 * (#3254): "Built in AD 532. A mosque 1453–1931. Not in worship 1935–2020. A
 * mosque since 2020." A use no source names says only its end, "In use until
 * 1943.".
 *
 * A famous person's place outlasts its building (ADR-0293 decision 8), so the
 * line does not say that another kind holds the building as gone. A museum's
 * closing it says as ever.
 */
export function datesLine(time: PlaceTime | undefined, kindNames: ReadonlyMap<number, string>, year: number | null = null): string | null {
  const parts = datesLineParts(time, kindNames, year);
  return parts ? parts.map((part) => part.text).join(' ') : null;
}

/** The dates line as its sentences, the use in force marked (`datesLine`), for the card to draw. */
export function datesLineParts(
  time: PlaceTime | undefined, kindNames: ReadonlyMap<number, string>, year: number | null = null,
): DatesPart[] | null {
  if (!time) return null;
  const founded = time.founded ? [`${startWord('founding', time.founded)} ${whenWords(time.founded)}.`] : [];
  // The standing's first start is the founding's, or when the museum came here, or its building's own date.
  const { arrived, stood } = besideFounding(time.founded, time.stood);
  const fromWhen = arrived && (time.stood[0].ended ? fromWords(arrived) : sinceWords(arrived));
  const here = fromWhen ? [`In this building ${fromWhen}.`] : [];
  const own = [...here, ...standingSentences(stood, null, (period) => {
    if (period.until) return period.ending ? `${endingWord(period.ending)} ${whenWords(period.until)}.` : `Stood ${untilWords(period.until)}.`;
    return period.ending ? `${endingWord(period.ending)}.` : null;
  })];
  const unnamed = time.used.flatMap(period => (period.what === null && period.ended && period.until ? [`In use ${untilWords(period.until)}.`] : []));
  const ruined = time.ruined.map(ruinSentence);
  const spot = kindNames.has(FAMOUS_PEOPLES_PLACES_KIND_ID);
  const kinds = time.kinds.filter(({ periods }) => !spot || !endsTheBuilding(periods)).flatMap(({ kind_id: kindId, periods }) => {
    const as = asWhat(kindId, kindNames.get(kindId) ?? '');
    return standingSentences(periods, as, (period) => {
      const word = endingWord(period.ending ?? 'closed');
      return period.until ? `${word} ${whenWords(period.until)}.` : `${word}.`;
    });
  });
  const plain = (sentences: string[]): DatesPart[] => sentences.map((text) => ({ text }));
  const parts = [...plain([...founded, ...own]), ...partsOfUses(time.used, time.secular, year), ...plain([...unnamed, ...ruined, ...kinds])];
  return parts.length > 0 ? parts : null;
}

/** How a work left, as its row's mark says it after the word: "Stolen", "Moved away", "Destroyed". */
const LEFT_WORDS: Record<NonNullable<WorkLeft['ending']>, string> = {
  stolen: 'Stolen', moved: 'Moved away', destroyed: 'Destroyed', lost: 'Missing',
};

/**
 * The mark of a work in a place's "No longer here" (#2622, mock V1), as its
 * row reads it (to the year) and as its tooltip says it (to its precision):
 * *The Concert*, gone from the Gardner since the theft of 18 March 1990 and
 * never found, reads "Missing since 1990"; Guernica at MoMA "Moved away in
 * 1981"; a work whose source does not say how it left "Here until 1897".
 */
export function workLeftWords(left: WorkLeft): { label: string; title: string } {
  const { until, ending } = left;
  if (!until) return { label: ending ? LEFT_WORDS[ending] : 'No longer here', title: 'It left. The date is not known.' };
  if (ending === 'lost') {
    const since = (date: EndDate) => (date.circa ? `around ${dateWords(date)}` : dateWords(date));
    return { label: `Missing since ${since(yearOf(until))}`, title: `Missing since ${since(until)}. Where it went is not known.` };
  }
  if (ending) return { label: `${LEFT_WORDS[ending]} ${whenWords(yearOf(until))}`, title: `${LEFT_WORDS[ending]} ${whenWords(until)}.` };
  return { label: `Here ${untilWords(yearOf(until))}`, title: `Here ${untilWords(until)}.` };
}

/** The heading of the works section at the end of a place's works. */
export const NO_LONGER_HERE = 'No longer here';

/** The year of a date, "around" before it where circa: "1966", "around 1505", "the 4th century". */
function yearWords(date: EndDate): string {
  const year = { ...date, month: null, day: null };
  return around(year) ? `around ${dateWords(year)}` : dateWords(year);
}

/** When a place another replaced stood, by its years: "1809–1966", "until 1966"; null where neither is known. */
export function stoodYears({ from, until }: { from: EndDate | null; until: EndDate | null }): string | null {
  if (from && until) return `${yearWords(from)}–${yearWords(until)}`;
  if (until) return `until ${yearWords(until)}`;
  return from && `from ${yearWords(from)}`;
}

/** The year a place that replaced another first stood: "2003"; null where it is not known. */
export const sinceYear = ({ from }: { from: EndDate | null }): string | null => from && yearWords(from);
