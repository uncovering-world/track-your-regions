/**
 * When a place's English Wikipedia article says the place was finished, and
 * what of a run's reading of its time that moves (#3477, ADR-0362).
 *
 * The year starts the place's own standing that is open today, where the
 * source gives that start no date, or one up to `EARLIER_THAN_FINISHED` years
 * before: the Blue Mosque in Istanbul, 1609 by its Wikidata item, the year its
 * works began, and 1617 by its article. A start further off, or a later one,
 * stays the source's, which may date another building or a rebuilding. Nothing
 * else of the reading moves: no end, no use, no founding, no earlier site.
 *
 * Pure: `reading.ts` asks for the years, and `lifetimeWrites.ts` writes them.
 */

import { conditionsFault, OPENING_PROPERTY, PLACE_CONDITIONS, PLACE_STOOD, periodsFault, statedAfter, type CalendarDay } from '@tyr/shared/lifetime';
import { OPEN_UNDATED, type SourceArticle, type SourcedDate, type SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import type { NamedYear } from '../../jev/articleYearQuestion.js';
import type { LifetimeView } from '../lifetimeWrites.js';
import { sameList } from '../standingByRole.js';

/** How many years before the article's year a source's start may be for the article's to take its place. */
export const EARLIER_THAN_FINISHED = 25;

/** The year an article says, and the article. */
export interface ArticleYear extends NamedYear {
  article: SourceArticle;
}

/** How far into a decade its year is counted, where a distance is asked. */
const MID_DECADE = 5;

/** The year a distance is counted from: a decade's middle, and the stated year of any other date. */
const countedYear = ({ year, decade }: NamedYear): number => (decade ? year + MID_DECADE : year);

/** Whether the article's year takes the place of a source's start at `year`. */
export function supersedes(said: NamedYear, year: number): boolean {
  if (said.decade && year >= said.year && year < said.year + 10) return false;
  const later = countedYear(said) - year;
  return later >= 1 && later <= EARLIER_THAN_FINISHED;
}

/** How far the article's categories may lie from its year and still agree with it. */
const SAME_YEAR_WITHIN = 1;

/**
 * Whether the article's own categories name other years than the one read in
 * its text (`yearsFiled`): it then contradicts itself and dates nothing.
 * Marble Arch in London was completed in 1833 by its category, and by its text
 * moved and rebuilt by 1851.
 */
export function contradicted({ year, decade }: NamedYear, filed: readonly number[]): boolean {
  const last = decade ? year + 9 : year;
  return filed.length > 0 && filed.every((other) => other < year - SAME_YEAR_WITHIN || other > last + SAME_YEAR_WITHIN);
}

/** A start's year as an article's answer names one. */
const namedYearOf = ({ year, span }: SourcedDate): NamedYear => ({ year, decade: span === 'decade' });

/**
 * The start an article's year makes of the source's. The property stays, for
 * it alone words the start: a tower the source dates by its opening is still
 * said to have opened.
 */
const startOf = ({ year, decade, article }: ArticleYear, was: SourcedDate | null): SourcedDate => ({
  year, month: null, day: null, span: decade ? 'decade' : null, circa: false, property: was?.property === OPENING_PROPERTY ? OPENING_PROPERTY : null,
  statement: null, article,
});

/** Whether the rest of the reading holds beside the place's moved standing. */
function restHolds(view: LifetimeView, stood: readonly SourcedPeriod[], start: SourcedDate, today: CalendarDay): boolean {
  if (periodsFault(PLACE_STOOD, stood, today)) return false;
  // A kind may begin later than the place it is in, never before it: a museum of 1610 is in no mosque finished in 1617.
  const ofKind = view.membership?.[0]?.from;
  if (ofKind && statedAfter(start, ofKind)) return false;
  const conditions = [...PLACE_CONDITIONS.map((says) => [says, view.place[says]] as const), ['secular', view.secularAsked] as const];
  return conditions.every(([says, periods]) => !periods?.length || conditionsFault(says, periods, stood, today) === null);
}

/** The run's reading with the place's open standing begun in the year its article says, or the reading as it is. */
export function withArticleStart(view: LifetimeView, said: ArticleYear, today: CalendarDay): LifetimeView {
  // An end the kind's rule cannot settle is asked, and its dates are the question's.
  if (view.asked || said.year > today.year) return view;
  const stood = view.place[PLACE_STOOD] ?? [];
  const open = stood.length > 0 ? stood[stood.length - 1] : OPEN_UNDATED;
  if (open.ended || (open.from && !supersedes(said, open.from.year))) return view;
  const from = startOf(said, open.from);
  const moved = [...stood.slice(0, -1), { ...open, from }];
  return restHolds(view, moved, from, today) ? { ...view, place: { ...view.place, [PLACE_STOOD]: moved } } : view;
}

/** The start of the standing open today that `stood` holds from an article, or null. */
function articleStartOf(stood: readonly SourcedPeriod[]): ArticleYear | null {
  const open = stood.at(-1);
  return open && !open.ended && open.from?.article ? { ...namedYearOf(open.from), article: open.from.article } : null;
}

/**
 * The reading of a place whose article this run could not read: the year an
 * earlier run read from it, which the record's view or the place still holds,
 * taken by the same rule, so a run without Jev changes no year.
 */
export function withHeldArticleStart(
  view: LifetimeView, held: readonly (readonly SourcedPeriod[])[], today: CalendarDay,
): LifetimeView {
  if (!view.articleUnread) return view;
  const said = held.map(articleStartOf).find((start) => start !== null);
  return said ? withArticleStart(view, said, today) : view;
}

/** Whether an article's start and another one are the two a place may move between by its article alone. */
function movesByArticle(article: SourcedDate, other: SourcedDate | null): boolean {
  return other === null || other.article !== undefined || supersedes(namedYearOf(article), other.year);
}

/** The same but for its start: whether it ended, when and how. */
const sameButStart = (a: SourcedPeriod, b: SourcedPeriod): boolean => sameList([{ ...a, from: null }], [{ ...b, from: null }]);

/**
 * Whether the article alone moves a place's standing from `stored` to `next`:
 * the start of the period open today, to the year its article says, from that
 * year, or back to the source's where the article no longer says it, and
 * nothing else of the list. A start the source itself moved further is another
 * question.
 */
export function articleMoves(stored: readonly SourcedPeriod[], next: readonly SourcedPeriod[]): boolean {
  const [was, is] = [stored, next].map((list) => (list.length > 0 ? list : [OPEN_UNDATED]));
  const [wasOpen, isOpen] = [was[was.length - 1], is[is.length - 1]];
  if (wasOpen.ended || isOpen.ended || sameList(was, is)) return false;
  if (!sameList(was.slice(0, -1), is.slice(0, -1)) || !sameButStart(wasOpen, isOpen)) return false;
  if (isOpen.from?.article) return movesByArticle(isOpen.from, wasOpen.from);
  return wasOpen.from?.article !== undefined && movesByArticle(wasOpen.from, isOpen.from);
}
