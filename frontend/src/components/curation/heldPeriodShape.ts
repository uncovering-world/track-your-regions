/**
 * Which question a held list of a place's periods asks (#2649, mocks C1–C3),
 * read from what the place holds and what the source says:
 *
 * - `closed`: a kind's own standing ends, the place stands (Frick Madison
 *   closed as a museum on 3 March 2024);
 * - `gone`: the place's standing ends where readers see it standing (the
 *   Kakhovka Dam, 6 June 2023), dated or not (the Colossus of Rhodes);
 * - `gap`: certainly more than a century between an end and the next start,
 *   which the item cannot say was empty (the Odeon of Herodes Atticus, 267 to
 *   1953), by the rule the run asks it by and a ruin is written over it by
 *   (`longGapsOf`);
 * - `opening`: a start still ahead the kind's rule doubts, beside a sign the
 *   place is open;
 * - `begins`: a kind's own standing that begins later than what the
 *   membership stands as, its own list or the place's (#3133): the Valentin
 *   submarine pens, built from 1943, a memorial since 2015;
 * - `uses`: what the place was used as (#3133), where the source or the place
 *   names a use (`namesUse`), each use asked on its own (`UsesQuestion`):
 *   Hagia Sophia a mosque from 1453 until 1931. Another source's unnamed end
 *   of use beside the uses the place holds is asked there too, so a yes never
 *   replaces them unseen. A use list where neither names one, Göbekli Tepe's
 *   end of use, is asked as dates;
 * - `worship`: whether a place of worship is in worship (#3254), where a
 *   source reads it is not: a span its item dates by a use alone (I Gesuiti,
 *   a hospital since 1154), or a class that holds today and dates nothing
 *   (Sainte-Chapelle, a secularized church). Asked only where the source's
 *   last span is open and readers see none, so "Yes, services are held"
 *   refuses it and "No, not in worship…" writes it with a start, dropping
 *   nothing the curator did not see; any other list not in worship (Hagia
 *   Sophia's ended 1935–2020, or one beside a span readers see) is asked as
 *   dates;
 * - `dates`: any other difference a gated source reports of a standing.
 */

import { comparePlaceDates, latestDayOnEarth, longGapsOf, namesUse, periodOf } from '@tyr/shared/lifetime';
import type { HeldPeriod } from '../../api/curation';
import type { Period, PeriodDate } from '../shared/periodWords';

export type HeldShape =
  | { shape: 'closed'; until: PeriodDate | null }
  | { shape: 'gone'; until: PeriodDate | null; ending: Period['ending'] }
  | { shape: 'gap'; from: PeriodDate; to: PeriodDate; since: PeriodDate | null }
  | { shape: 'opening' }
  | { shape: 'begins'; from: PeriodDate; built: PeriodDate | null; since: PeriodDate }
  | { shape: 'uses' }
  | { shape: 'worship'; since: PeriodDate | null }
  | { shape: 'dates' };

/** The shapes the dates question asks (`HeldPeriodQuestion`); a place's uses ask their own. */
export type DatesShape = Exclude<HeldShape, { shape: 'uses' }>;

const asDate = (date: PeriodDate) => ({ year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa });

/** Whether a period begins on a day still ahead. */
function beginsAhead(period: Period): boolean {
  if (!period.from) return false;
  const today = latestDayOnEarth(new Date());
  return periodOf(asDate(period.from)).first > periodOf({ ...today, span: null, circa: false }).first;
}

/** A membership's one open period that begins later than what the membership stands as now: its own list, else the place's. */
function laterStart(held: Pick<HeldPeriod, 'ofMembership' | 'current' | 'proposed' | 'placeStood'>): HeldShape | null {
  const [only] = held.proposed;
  if (!held.ofMembership || held.proposed.length !== 1 || only.ended || !only.from) return null;
  const since = (held.current.length > 0 ? held.current : held.placeStood)[0]?.from;
  if (!since || comparePlaceDates(asDate(only.from), asDate(since)) <= 0) return null;
  return { shape: 'begins', from: only.from, built: held.placeStood[0]?.from ?? null, since };
}

export function heldShape(held: Pick<HeldPeriod, 'ofMembership' | 'says' | 'current' | 'proposed' | 'placeStood'>): HeldShape {
  const last = held.proposed.at(-1);
  const standsNow = held.current.length === 0 || held.current.some((period) => !period.ended);
  if (held.says === 'used' && [...held.proposed, ...held.current].some(namesUse)) return { shape: 'uses' };
  if (held.says === 'secular' && last && !last.ended && held.current.length === 0) {
    return { shape: 'worship', since: last.from };
  }
  if (held.says !== 'stood' || !last) return { shape: 'dates' };
  if (last.ended && standsNow) {
    return held.ofMembership
      ? { shape: 'closed', until: last.until }
      : { shape: 'gone', until: last.until, ending: last.ending };
  }
  if (!last.ended && beginsAhead(last)) return { shape: 'opening' };
  const begins = laterStart(held);
  if (begins) return begins;
  const [gap] = longGapsOf(held.proposed);
  return gap ? { shape: 'gap', from: gap.until, to: gap.from, since: held.current[0]?.from ?? null } : { shape: 'dates' };
}
