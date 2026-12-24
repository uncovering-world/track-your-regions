/**
 * When a part of a serial site was on the World Heritage List (#2662), read off
 * its record in the site and the site's own: what the *Parts* section shows, the
 * curator's correction (`partListingController.ts`) is judged against, and the
 * part's own card says (#3560).
 */

import type { PoolClient } from 'pg';
import { samePlaceDate } from '@tyr/shared/lifetime';
import type { JoinedList } from '../../api/responses/experiences.js';
import type { ListLineDates } from '../../api/responses/parts.js';
import { UNESCO_SOURCE_ID, WORLD_HERITAGE_KIND_ID } from '../../db/inscription.js';
import { listingsOf, listingsOfRecords, type StoredListing } from '../../db/listingWriter.js';
import {
  CURATOR_SOURCE_ID, MEMBERSHIPS, membershipOfferedSql, partRecordListedSql, partRecordSql,
} from '../../db/membership.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { TODAY, listedSql } from '../../db/readDays.js';
import { statedByCurator } from '../../db/statedBy.js';

/**
 * A line's dates on the List as its row shows them, off its record's listings
 * and the first day of its site's: a line with no listing joined with its
 * site, and so did one whose first listing starts on the site's day, or in its
 * year where a run knew the year alone. A start a
 * run could not tell is null on the run's own listing. On a curator's it is the
 * line with no listing they judged former (`closeListing`), which joined with
 * its site as before.
 */
export function lineDates(listings: readonly StoredListing[], siteJoined: SourcedDate | null): ListLineDates {
  const first = listings[0];
  const last = listings.at(-1);
  const closedWithSite = first?.from === null && first.sourceId === CURATOR_SOURCE_ID;
  const basis = first?.basis ?? null;
  const withSite = !first || closedWithSite || samePlaceDate(first.from, siteJoined)
    || (basis !== null && first.from?.year === siteJoined?.year);
  return {
    joined: withSite ? siteJoined : first.from,
    with_site: withSite,
    joined_by: basis,
    site_joined: siteJoined,
    ended: last?.ended ?? false,
    left: last?.until ?? null,
    by_curator: listings.some(statedByCurator),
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

/**
 * When the parts of the site `siteId` joined the World Heritage List, by part,
 * as their cards say it: Gracehill in 2024, after its site; Christiansfeld in
 * 2015, with it. `partId` asks about one of them. Absent is a part that holds
 * no line of the site's list (one a Wikidata statement or a curator makes), one
 * whose line a reader is not shown or a curator judged former, one whose year
 * is not known, and every part of a site no longer listed, whose parts are on
 * the List no more.
 */
export async function joinedListsOf(
  db: Pick<PoolClient, 'query'>, siteId: number, partId: number | null = null,
): Promise<Map<number, JoinedList>> {
  const { rows: lines } = await db.query<{ id: number; part_id: number }>(
    `SELECT rec.id, rec.experience_id AS part_id
       FROM ${MEMBERSHIPS} rec
       JOIN ${MEMBERSHIPS} site ON site.experience_id = rec.whole_id AND site.kind_id = ${WORLD_HERITAGE_KIND_ID}
      WHERE rec.whole_id = $1 AND ($2::int IS NULL OR rec.experience_id = $2)
        AND ${partRecordSql('rec')} AND ${partRecordListedSql('rec')}
        AND ${membershipOfferedSql('site')} AND ${listedSql('site', TODAY)}
      ORDER BY rec.id DESC`,
    [siteId, partId],
  );
  const joinedBy = new Map<number, JoinedList>();
  if (lines.length === 0) return joinedBy;
  const [listings, siteJoined] = [await listingsOfRecords(db, lines.map(({ id }) => id)), await siteJoinedOf(db, siteId)];
  for (const { id, part_id } of lines) {
    const { joined, with_site } = lineDates(listings.get(id) ?? [], siteJoined);
    if (joined) joinedBy.set(part_id, { year: joined.year, with_site });
    else joinedBy.delete(part_id);
  }
  return joinedBy;
}
