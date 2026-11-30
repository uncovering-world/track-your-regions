/**
 * Which question a held list of a place's periods asks (#2649, mocks C1–C3),
 * read from what the place holds and what the source says:
 *
 * - `closed`: a kind's own standing ends, the place stands (Frick Madison
 *   closed as a museum on 3 March 2024);
 * - `gone`: the place's standing ends where readers see it standing (the
 *   Kakhovka Dam, 6 June 2023), dated or not (the Colossus of Rhodes);
 * - `gap`: more than a century between an end and the next start, which the
 *   item cannot say was empty (the Odeon of Herodes Atticus, 267 to 1953);
 * - `opening`: a start still ahead the kind's rule doubts, beside a sign the
 *   place is open;
 * - `dates`: any other difference a gated source reports.
 */

import { latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import type { HeldPeriod } from '../../api/curation';
import type { Period, PeriodDate } from '../shared/periodWords';

export type HeldShape =
  | { shape: 'closed'; until: PeriodDate | null }
  | { shape: 'gone'; until: PeriodDate | null; ending: Period['ending'] }
  | { shape: 'gap'; from: PeriodDate; to: PeriodDate; since: PeriodDate | null }
  | { shape: 'opening' }
  | { shape: 'dates' };

/** How many years apart an end and the next start must be for the years between to be asked. */
const LONG_GAP_YEARS = 100;

const asDate = (date: PeriodDate) => ({ year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa });

/** Whether a period begins on a day still ahead. */
function beginsAhead(period: Period): boolean {
  if (!period.from) return false;
  const today = latestDayOnEarth(new Date());
  return periodOf(asDate(period.from)).first > periodOf({ ...today, span: null, circa: false }).first;
}

export function heldShape(held: Pick<HeldPeriod, 'ofMembership' | 'says' | 'current' | 'proposed'>): HeldShape {
  const last = held.proposed.at(-1);
  const standsNow = held.current.length === 0 || held.current.some((period) => !period.ended);
  if (held.says !== 'stood' || !last) return { shape: 'dates' };
  if (last.ended && standsNow) {
    return held.ofMembership
      ? { shape: 'closed', until: last.until }
      : { shape: 'gone', until: last.until, ending: last.ending };
  }
  if (!last.ended && beginsAhead(last)) return { shape: 'opening' };
  for (let i = 0; i + 1 < held.proposed.length; i += 1) {
    const end = held.proposed[i].until;
    const start = held.proposed[i + 1].from;
    if (end && start && start.year - end.year > LONG_GAP_YEARS) {
      return { shape: 'gap', from: end, to: start, since: held.current[0]?.from ?? null };
    }
  }
  return { shape: 'dates' };
}
