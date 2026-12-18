/**
 * The words a reader reads for a place's time (#2649, mocks V1, V2, V4, V5):
 * the mark of a place in its kind's section ("Destroyed in 1966", "Delisted
 * in 2021", "Closed in 2024", "Stood until 1505"), the section's heading, and
 * the card's dates line ("Built in 1883. Destroyed on 5 December 1931. Rebuilt
 * on 19 August 2000.", "In ruins since 22 November 1943."). A date is written to its precision, a day in the
 * reader's locale; "around" stands for circa, and a span reads as one ("the
 * 10th millennium BC"). How a standing ended is `endingWord`, over
 * `ENDING_WORDS` (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { readsAbout } from '@tyr/shared/dateWords';
import { comparePlaceDates, type PlaceEnding } from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { NoLongerMark, PlaceTime, WorkLeft } from '../../api/experiences';
import type { NotYetMark, SectionKind, SectionMark } from './sectionMarks';
import { kindNoun } from '../../utils/experienceTypes';
import { dateCoreWords, endingWord } from './periodWords';

/** One end of a period: a year, with a month and a day where known, a span where coarser, and circa. */
type EndDate = NonNullable<NoLongerMark['until']>;
type Period = PlaceTime['stood'][number];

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
export function ruinSentence(ruin: Period): string {
  const { from, until } = ruin;
  if (!ruin.ended) return from ? `In ruins ${afterWord('since', from)}.` : 'In ruins.';
  const start = from ? ` ${afterWord('from', from)}` : '';
  const end = until ? ` ${untilWords(until)}` : '';
  return start || end ? `In ruins${start}${end}.` : 'Once in ruins.';
}

/** The date to its year, for a chip: 8 March 1966 reads "1966". */
const yearOf = (date: EndDate): EndDate => (date.span ? date : { ...date, month: null, day: null });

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
 * as of 1980, "Inscribed in 1983", "UNESCO inscribed it in 1983.".
 */
function notYetWords(mark: NotYetMark, kindId: number): { label: string; title: string } {
  const heritage = kindId === WORLD_HERITAGE_KIND_ID;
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
    const what = kindId === WORLD_HERITAGE_KIND_ID ? 'Sites UNESCO listed' : 'Places their list named';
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

/** The sentences one list of standing periods says, under the words for its first start and a later one. */
function standingSentences(periods: readonly Period[], first: string, again: string, ended: (p: Period) => string | null): string[] {
  return periods.flatMap((period, index) => {
    const out: string[] = [];
    if (period.from) out.push(`${index === 0 ? first : again} ${whenWords(period.from)}.`);
    if (period.ended) {
      const sentence = ended(period);
      if (sentence) out.push(sentence);
    }
    return out;
  });
}

/** Whether two dates are stated alike: the same year, month, day, span and circa. */
const sameDate = (a: EndDate | null, b: EndDate | null): boolean => a !== null && b !== null
  && a.year === b.year && a.month === b.month && a.day === b.day && a.span === b.span && a.circa === b.circa;

/**
 * The card's dates line (mock V2): an institution's founding, the place's own
 * standing, its uses, its ruins, and its standing in each kind it is offered
 * in, each event its own sentence. Null where the place holds no period, so
 * the card shows nothing.
 *
 * A museum founded elsewhere says so (#3105): "Founded in 1830." Its standing
 * that starts on the founding says nothing more, since that start is the
 * founding's, and one that starts later is when it came here: "Founded in
 * 1830. In this building since 1998.", or "from 1998" where that standing
 * ended. One that starts earlier is its building's own date: "Built in 1700."
 */
export function datesLine(time: PlaceTime | undefined, kindNames: ReadonlyMap<number, string>): string | null {
  if (!time) return null;
  const founded = time.founded ? [`Founded ${whenWords(time.founded)}.`] : [];
  const [first] = time.stood;
  // The standing's first start is the founding's, or when the museum came here, or its building's own date.
  const arrived = time.founded && first?.from && comparePlaceDates(first.from, time.founded) > 0 ? first.from : null;
  const sameStart = time.founded && first?.from && (arrived !== null || sameDate(first.from, time.founded));
  const fromWhen = arrived && (first.ended ? fromWords(arrived) : sinceWords(arrived));
  const here = fromWhen ? [`In this building ${fromWhen}.`] : [];
  const stood = sameStart ? [{ ...first, from: null }, ...time.stood.slice(1)] : time.stood;
  const own = [...here, ...standingSentences(stood, 'Built', 'Rebuilt', (period) => {
    if (period.until) return period.ending ? `${endingWord(period.ending)} ${whenWords(period.until)}.` : `Stood ${untilWords(period.until)}.`;
    return period.ending ? `${endingWord(period.ending)}.` : null;
  })];
  const used = time.used.flatMap(period => (period.ended && period.until ? [`In use ${untilWords(period.until)}.`] : []));
  const ruined = time.ruined.map(ruinSentence);
  const kinds = time.kinds.flatMap(({ kind_id: kindId, periods }) => {
    const as = asWhat(kindId, kindNames.get(kindId) ?? '');
    return standingSentences(periods, `Opened as ${as}`, `Reopened as ${as}`, (period) => {
      const word = endingWord(period.ending ?? 'closed');
      return period.until ? `${word} ${whenWords(period.until)}.` : `${word}.`;
    });
  });
  const sentences = [...founded, ...own, ...used, ...ruined, ...kinds];
  return sentences.length > 0 ? sentences.join(' ') : null;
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
