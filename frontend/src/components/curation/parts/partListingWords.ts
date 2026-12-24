/**
 * When a part of a serial site was on the World Heritage List (#2662), in the
 * words its row, its form and the history share: "with the site, in 2015",
 * "in 2024, after the site".
 */

import type { PartRow } from '../../../api/parts';
import { periodDateWords, type PeriodDate } from '../../shared/periodWords';

/** What a run knew the day by; null where a curator set it, and where no run said (ADR-0322). */
type JoinedBy = NonNullable<PartRow['list']>['dates']['joined_by'];

/** A part's dates as the history keeps them (`partListingController.ts`). */
export interface LoggedListing { joined: PeriodDate | null; withSite: boolean; ended?: boolean; left?: PeriodDate | null; byCurator?: boolean; joinedBy?: JoinedBy }

/** "in 2024", "on 21 July 2021": a date after its preposition. */
const onDate = (date: PeriodDate): string => `${date.day ? 'on' : 'in'} ${periodDateWords(date)}`;

/** When the part joined, after "Joined": "with the site, in 2015", "in 2024, after the site", "on a date not known". */
export function joinedWords(joined: PeriodDate | null, withSite: boolean): string {
  if (withSite) return joined ? `with the site, ${onDate(joined)}` : 'with the site';
  return joined ? `${onDate(joined)}, after the site` : 'on a date not known';
}

/** Whose word the day is, since UNESCO's list does not say it of a part: never told as UNESCO's own where Jev read it. */
function joinedByWords(joinedBy: NonNullable<JoinedBy>, withSite: boolean): string {
  if (joinedBy === 'article') return 'Jev read this in the Wikipedia articles about the site and its parts';
  if (joinedBy === 'number') return 'UNESCO’s number for the part tells the decision';
  return withSite ? 'On UNESCO’s list before the site was extended' : 'New on UNESCO’s list after that decision';
}

/** The whole line: "Joined in 1993, after the site. Left in 2010. Set by a curator". */
export function listingWords({ joined, withSite, ended, left, byCurator, joinedBy }: LoggedListing): string {
  return [
    `Joined ${joinedWords(joined, withSite)}`,
    ...(joinedBy ? [joinedByWords(joinedBy, withSite)] : []),
    ...(ended ? [`Left ${left ? onDate(left) : 'on a date not known'}`] : []),
    ...(byCurator ? ['Set by a curator'] : []),
  ].join('. ');
}
