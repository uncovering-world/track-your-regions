/**
 * What a traveller reads when a date does not fit what stood then (#2653,
 * #2891, ADR-0224 decision 6, ADR-0225 decisions 41, 43 and 44): a trip
 * refused, a tick refused, and a trip whose place's or region's dates changed
 * after it was written.
 * Whether it fits is `trip_misfit()`'s (`tripMisfitSql`, `db/visits.ts`);
 * this module only words the facts that read gives (`misfitFactsSql`), so
 * the web app shows the sentence as it stands and decides nothing.
 *
 * Nelson's Pillar, a trip of 1970: "Nelson's Pillar was destroyed on 8 March
 * 1966. When were you there?". South Sudan, a trip of 2005: "South Sudan has
 * existed since 9 July 2011. When were you there?". Written in English, a
 * date to its precision.
 */

import { readsAbout, spanWords, yearWords } from '@tyr/shared/dateWords';
import type { PlaceEnding } from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { EndDate, MisfitFacts } from '../../db/visits.js';
import type { Refused } from '../../db/visitWriter.js';
import { Refusal } from '../../middleware/errorHandler.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];

/**
 * A date's words, to its precision: "8 March 1966", "October 2023", "1966",
 * "AD 320", "the 1960s", "the 19th century", "about 1503". The span and the
 * year are `@tyr/shared/dateWords`', as the web app prints them; a month and
 * a day are worded here, in the English of the sentence.
 */
function dateWords(date: EndDate): string {
  const spanned = spanWords(date);
  if (spanned !== null || date.month === null) {
    return date.span && !readsAbout(date) ? `the ${spanned}` : spanned ?? yearWords(date.year);
  }
  const month = `${MONTHS[date.month - 1]} ${yearWords(date.year)}`;
  return date.day === null ? month : `${date.day} ${month}`;
}

/**
 * A date's words where the sentence gives it no preposition ("stood until",
 * "since", "from"), with "about" on a date its source gives as approximate:
 * "stood until about 1966", never "until 1966" of a circa end. A span that
 * already reads "about" its year is not said twice.
 */
function bareWords(date: EndDate): string {
  return date.circa && !readsAbout(date) ? `about ${dateWords(date)}` : dateWords(date);
}

/** When something happened, with its preposition: "on 8 March 1966", "in 1973", "around 1966". */
function whenWords(date: EndDate): string {
  if (date.circa && !readsAbout(date)) return `around ${dateWords(date)}`;
  return date.day !== null && date.span === null ? `on ${dateWords(date)}` : `in ${dateWords(date)}`;
}

/** How a standing ended, as the verb after the place's name: "was destroyed", "collapsed". */
const PLACE_ENDED: Record<PlaceEnding, string> = {
  destroyed: 'was destroyed', demolished: 'was demolished', removed: 'was removed', collapsed: 'collapsed', closed: 'closed',
};

/** Why the place did not stand on the trip's days: "Nelson's Pillar was destroyed on 8 March 1966." */
function placeWords(facts: MisfitFacts): string {
  const { place, ended, begins } = facts;
  const end = ended && (ended.ending
    ? `${PLACE_ENDED[ended.ending]} ${whenWords(ended.until)}`
    : `stood until ${bareWords(ended.until)}`);
  // A trip may be dated up to next year, so the place may stand again only after today.
  if (end && begins?.ahead) return `${place} ${end}. It opens again ${whenWords(begins.from)}.`;
  if (end && begins) return `${place} ${end} and ${end.startsWith('was ') ? '' : 'was '}rebuilt ${whenWords(begins.from)}.`;
  if (end) return `${place} ${end}.`;
  if (begins?.ahead) return `${place} has not opened yet. It opens ${whenWords(begins.from)}.`;
  if (begins) return `${place} was built ${whenWords(begins.from)}.`;
  return `${place} did not stand then.`;
}

/** How a work left its venue, as the sentence says it after the work's name. */
function leftWords(work: string, venue: string, left: NonNullable<MisfitFacts['left']>): string {
  const until = left.until;
  if (left.ending === 'stolen') return `${work} was stolen from ${venue} ${whenWords(until)}.`;
  if (left.ending === 'lost') return `${work} has been missing from ${venue} since ${bareWords(until)}.`;
  if (left.ending === 'moved') return `${work} left ${venue} ${whenWords(until)}.`;
  if (left.ending === 'destroyed') return `${work} was destroyed ${whenWords(until)}.`;
  return `${work} was at ${venue} until ${bareWords(until)}.`;
}

/** Why the work was not at its venue then: "The Concert has been missing from … since 18 March 1990." */
function linkWords(facts: MisfitFacts): string {
  const work = facts.work ?? 'This work';
  const { place: venue, left, came } = facts;
  const parts = [
    ...(left ? [leftWords(work, venue, left)] : []),
    ...(came ? [`${left ? 'It' : work} came to ${venue} ${whenWords(came.from)}.`] : []),
  ];
  return parts.length > 0 ? parts.join(' ') : `${work} was not at ${venue} then.`;
}

/** Why the venue could not be visited then: "Pergamon Museum has been closed since 23 October 2023 and reopens in 2027." */
function closedWords(facts: MisfitFacts): string {
  const { place: venue, closure } = facts;
  if (!closure) return `${venue} was closed then.`;
  const from = bareWords(closure.from);
  const until = closure.until.year === null ? null : closure.until as EndDate;
  if (!closure.ongoing) return until ? `${venue} was closed from ${from} until ${bareWords(until)}.` : `${venue} was closed then.`;
  // A trip may be dated up to next year, so the closure that refuses it may not have begun.
  if (closure.ahead) {
    return until ? `${venue} closes ${whenWords(closure.from)} and reopens ${whenWords(until)}.` : `${venue} closes ${whenWords(closure.from)}.`;
  }
  return until
    ? `${venue} has been closed since ${from} and reopens ${whenWords(until)}.`
    : `${venue} has been closed since ${from}.`;
}

/**
 * Why the region did not exist on the trip's days, from its period alone,
 * since a region's period says when and not how (#2891): "South Sudan has
 * existed since 9 July 2011.", "Artsakh existed until 1 January 2024."
 */
function regionWords(facts: MisfitFacts): string {
  const { place: region, ended, begins } = facts;
  if (ended) return `${region} existed until ${bareWords(ended.until)}.`;
  if (begins?.ahead) return `${region} does not exist yet. It begins ${whenWords(begins.from)}.`;
  if (begins) return `${region} has existed since ${bareWords(begins.from)}.`;
  return `${region} did not exist then.`;
}

/** Why a trip, or a tick, does not fit what stood then: one or two sentences, with no question. */
export function misfitWords(facts: MisfitFacts): string {
  if (facts.cause === 'region') return regionWords(facts);
  if (facts.cause === 'link') return linkWords(facts);
  if (facts.cause === 'closed') return closedWords(facts);
  return placeWords(facts);
}

/** What a refused date asks again: of a work seen "When did you see it?", of a place "When were you there?". */
function askAgain(facts: MisfitFacts): string {
  return facts.work === null ? 'When were you there?' : 'When did you see it?';
}

/**
 * A dated trip refused (409): why, and the question again, for the line that
 * asked to show as it stands. The traveller's own date is not in it.
 */
export function refusedTrip(facts: MisfitFacts): Refusal {
  return new Refusal(409, { error: `${misfitWords(facts)} ${askAgain(facts)}` });
}

/** A write the writer refused, as its 409: a tick, or a trip's date (`Refused`, `db/visitWriter.ts`). */
export function refusalOf({ refused, tick }: Refused): Refusal {
  return tick ? refusedTick(refused) : refusedTrip(refused);
}

/**
 * A tick refused (409, ADR-0225 decision 44): a place gone before 1900, or
 * one that has not opened. "Old St. Peter's Basilica was demolished in 1505.
 * No visit can be recorded before 1900."
 */
export function refusedTick(facts: MisfitFacts): Refusal {
  const why = misfitWords(facts);
  return new Refusal(409, {
    error: facts.begins?.ahead && !facts.ended ? why : `${why} No visit can be recorded before ${FIRST_VISIT_YEAR}.`,
  });
}

/** A trip whose place's or region's dates changed after it was written (ADR-0225 decision 41): flagged on its line, never deleted. */
export function noLongerFitsWords(facts: MisfitFacts): string {
  return `${misfitWords(facts)} Change the date or remove this trip.`;
}
