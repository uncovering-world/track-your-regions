/**
 * When a part of a serial site was on the World Heritage List (#2662), read off
 * its record in the site and the site's own: what the *Parts* section shows and
 * the curator's correction (`partListingController.ts`) is judged against.
 */

import type { PoolClient } from 'pg';
import { samePlaceDate } from '@tyr/shared/lifetime';
import type { ListLineDates } from '../../api/responses/parts.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { listingsOf, type StoredListing } from '../../db/listingWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';

/**
 * A line's dates on the List as its row shows them, off its record's listings
 * and the first day of its site's: a line with no listing joined with its
 * site, and so did one whose first listing starts on the site's day. A start a
 * run could not tell is null on the run's own listing. On a curator's it is the
 * line with no listing they judged former (`closeListing`), which joined with
 * its site as before.
 */
export function lineDates(listings: readonly StoredListing[], siteJoined: SourcedDate | null): ListLineDates {
  const first = listings[0];
  const last = listings.at(-1);
  const closedWithSite = first?.from === null && first.sourceId === CURATOR_SOURCE_ID;
  const withSite = !first || closedWithSite || samePlaceDate(first.from, siteJoined);
  return {
    joined: withSite ? siteJoined : first.from,
    with_site: withSite,
    site_joined: siteJoined,
    ended: last?.ended ?? false,
    left: last?.until ?? null,
    by_curator: listings.some((listing) => listing.decidedBy !== null || listing.sourceId === CURATOR_SOURCE_ID),
  };
}

/** The first day the site `siteId` was on the World Heritage List, or null where it is not known. */
export async function siteJoinedOf(db: Pick<PoolClient, 'query'>, siteId: number): Promise<SourcedDate | null> {
  const { rows: [record] } = await db.query<{ id: number }>(
    `SELECT id FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND source_id = $2 AND whole_id IS NULL ORDER BY id LIMIT 1`,
    [siteId, UNESCO_SOURCE_ID],
  );
  return record ? (await listingsOf(db, record.id))[0]?.from ?? null : null;
}
