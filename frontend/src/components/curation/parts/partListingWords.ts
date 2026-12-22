/**
 * When a part of a serial site was on the World Heritage List (#2662), in the
 * words its row, its form and the history share: "with the site, in 2015",
 * "in 2024, after the site".
 */

import { periodDateWords, type PeriodDate } from '../../shared/periodWords';

/** A part's dates as the history keeps them (`partListingController.ts`). */
export interface LoggedListing { joined: PeriodDate | null; withSite: boolean; ended?: boolean; left?: PeriodDate | null; byCurator?: boolean }

/** "in 2024", "on 21 July 2021": a date after its preposition. */
const onDate = (date: PeriodDate): string => `${date.day ? 'on' : 'in'} ${periodDateWords(date)}`;

/** When the part joined, after "Joined": "with the site, in 2015", "in 2024, after the site", "on a date not known". */
export function joinedWords(joined: PeriodDate | null, withSite: boolean): string {
  if (withSite) return joined ? `with the site, ${onDate(joined)}` : 'with the site';
  return joined ? `${onDate(joined)}, after the site` : 'on a date not known';
}

/** The whole line: "Joined in 1993, after the site. Left in 2010. Set by a curator". */
export function listingWords({ joined, withSite, ended, left, byCurator }: LoggedListing): string {
  return [
    `Joined ${joinedWords(joined, withSite)}`,
    ...(ended ? [`Left ${left ? onDate(left) : 'on a date not known'}`] : []),
    ...(byCurator ? ['Set by a curator'] : []),
  ].join('. ');
}
