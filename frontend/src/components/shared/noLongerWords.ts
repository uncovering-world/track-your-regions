/**
 * The words a reader reads for a place's time (#2649, mocks V1, V2, V4, V5):
 * the mark of a place in its kind's section ("Destroyed in 1966", "Delisted
 * in 2021", "Closed in 2024", "Stood until 1505"), the section's heading, and
 * the card's dates line ("Built in 1883. Destroyed on 5 December 1931. Rebuilt
 * on 19 August 2000."). A date is written to its precision, a day in the
 * reader's locale; "around" stands for circa, and a span reads as one ("the
 * 10th millennium BC"). How a standing ended is `endingWord`, over
 * `ENDING_WORDS` (`@tyr/shared/lifetime`), the one list both sides read.
 */

import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { NoLongerMark, PlaceTime, WorkLeft } from '../../api/experiences';
import { kindNoun } from '../../utils/experienceTypes';
import { dateCoreWords, endingWord } from './periodWords';

/** One end of a period: a year, with a month and a day where known, a span where coarser, and circa. */
type EndDate = NonNullable<NoLongerMark['until']>;
type Period = PlaceTime['stood'][number];

const WORLD_HERITAGE_KIND_ID = 1;

/** What a place gone before `FIRST_VISIT_YEAR` shows in place of its tick. */
export const NO_TICK_BEFORE_1900 = `No visit can be recorded before ${FIRST_VISIT_YEAR}.`;

/** The date's words, "the" before a span: "1966", "8 March 1966", "the 1880s". */
function dateWords(date: EndDate): string {
  const core = dateCoreWords(date);
  return date.span ? `the ${core}` : core;
}

/** When something happened, with its preposition: "in 1966", "on 8 March 1966", "around 1505". */
function whenWords(date: EndDate): string {
  if (date.circa) return `around ${dateWords(date)}`;
  return date.day !== null && date.span === null ? `on ${dateWords(date)}` : `in ${dateWords(date)}`;
}

/** Up to when something held: "until 1505", "until around 7000 BC". */
function untilWords(date: EndDate): string {
  return date.circa ? `until around ${dateWords(date)}` : `until ${dateWords(date)}`;
}

/** The date to its year, for a chip: 8 March 1966 reads "1966". */
const yearOf = (date: EndDate): EndDate => (date.span ? date : { ...date, month: null, day: null });

/** What one place of the kind is called: "an art museum", or the kind's name where it has no noun. */
const asWhat = (kindId: number, kindName: string): string => kindNoun(kindId) ?? kindName;

/**
 * The mark of a place in its kind's section, as its chip reads it (to the
 * year) and as its tooltip says it (to its precision).
 */
export function noLongerWords(
  mark: NoLongerMark, kindId: number, kindName: string,
): { label: string; title: string } {
  const { until } = mark;
  if (mark.cause === 'delisted') {
    const who = kindId === WORLD_HERITAGE_KIND_ID ? 'UNESCO delisted it' : 'Its list struck it off';
    return until
      ? { label: `Delisted ${whenWords(yearOf(until))}`, title: `${who} ${whenWords(until)}.` }
      : { label: 'Delisted', title: `${who}. The date is not known.` };
  }
  if (mark.cause === 'kind') {
    const word = endingWord(mark.ending ?? 'closed');
    const as = asWhat(kindId, kindName);
    return until
      ? { label: `${word} ${whenWords(yearOf(until))}`, title: `${word} as ${as} ${whenWords(until)}.` }
      : { label: word, title: `${word} as ${as}. The date is not known.` };
  }
  if (mark.ending) {
    const word = endingWord(mark.ending);
    return until
      ? { label: `${word} ${whenWords(yearOf(until))}`, title: `${word} ${whenWords(until)}.` }
      : { label: word, title: `${word}. The date is not known.` };
  }
  return until
    ? { label: `Stood ${untilWords(yearOf(until))}`, title: `Stood ${untilWords(until)}.` }
    : { label: 'No longer there', title: 'No longer stands. The date is not known.' };
}

/** A kind's section: its heading, and the line that says what it holds. */
export function noLongerSectionWords(keptOutside: boolean, kindId: number): { heading: string; info: string } {
  if (!keptOutside) {
    return { heading: 'No longer there', info: 'Places that stood here once. Opening this shows them on the map.' };
  }
  const what = kindId === WORLD_HERITAGE_KIND_ID ? 'Sites UNESCO delisted.' : 'Places their list struck off.';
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

/**
 * The card's dates line (mock V2): the place's own standing, its uses, and
 * its standing in each kind it is offered in, each event its own sentence.
 * Null where the place holds no period, so the card shows nothing.
 */
export function datesLine(time: PlaceTime | undefined, kindNames: ReadonlyMap<number, string>): string | null {
  if (!time) return null;
  const own = standingSentences(time.stood, 'Built', 'Rebuilt', (period) => {
    if (period.until) return period.ending ? `${endingWord(period.ending)} ${whenWords(period.until)}.` : `Stood ${untilWords(period.until)}.`;
    return period.ending ? `${endingWord(period.ending)}.` : null;
  });
  const used = time.used.flatMap(period => (period.ended && period.until ? [`In use ${untilWords(period.until)}.`] : []));
  const kinds = time.kinds.flatMap(({ kind_id: kindId, periods }) => {
    const as = asWhat(kindId, kindNames.get(kindId) ?? '');
    return standingSentences(periods, `Opened as ${as}`, `Reopened as ${as}`, (period) => {
      const word = endingWord(period.ending ?? 'closed');
      return period.until ? `${word} ${whenWords(period.until)}.` : `${word}.`;
    });
  });
  const sentences = [...own, ...used, ...kinds];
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
