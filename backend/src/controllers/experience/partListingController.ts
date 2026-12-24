/**
 * A curator's correction of when a part of a serial site joined the World
 * Heritage List (#2662), from the *Parts* or *Part of* section of either
 * place's dialog.
 *
 * PUT /api/experiences/:id/parts/listing
 *
 * UNESCO's dataset never says which part came with which decision, so a run
 * writes the years a compiled file gives and none where the file is silent
 * (`services/sync/componentListingStarts.ts`). A curator who knows better, by
 * UNESCO's own page or the state party's notice, says so here: Gracehill
 * joined Moravian Church Settlements in 2024, Christiansfeld with the site.
 *
 * The word is written on the line's own record under the site's lock, as the
 * curator's, which no later run rewrites (`HeldStart.start_settled`). A part
 * that joined with its site takes the site's own first day: a record with no
 * listing says the same and names no curator, so a run would date it again.
 * The day the part left is asked only where a curator judged it former
 * (ADR-0216): whether it left is that card's question.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import { comparePlaceDates, samePlaceDate, type PlaceDate } from '@tyr/shared/lifetime';
import type { ListLineDates, PartListingCorrected } from '../../api/responses/parts.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockPlaces, type LockedExperience } from '../../db/experienceWriter.js';
import { listingsOf, writeListings, type StoredListing } from '../../db/listingWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, componentRecordSql } from '../../db/membership.js';
import { logCurationActs } from '../../db/curationLogWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { loggedRegion } from '../../middleware/auth.js';
import { notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema } from '../../types/index.js';
import type { partListingBodySchema } from '../../types/partSchemas.js';
import { sourcedDay } from './kindListingController.js';
import { lineDates, siteJoinedOf } from './partListingDates.js';
import { authorityOver } from './partRecordController.js';

type Body = z.output<typeof partListingBodySchema>;

/** The dates as the log keeps them, whole or part alike. */
const logged = ({ joined, with_site, ended, left, by_curator }: ListLineDates) => {
  const day = (date: PlaceDate | null) => date && { year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa };
  return { joined: day(joined), withSite: with_site, ...(ended ? { ended, left: day(left) } : {}), ...(by_curator ? { byCurator: true } : {}) };
};

/** Why the dates sent cannot be written, or null where they can. */
function refusalOf(before: ListLineDates, body: Body, joined: SourcedDate | null, left: SourcedDate | null): Refusal | null {
  const seen = body.expected;
  if (!samePlaceDate(before.joined, seen.joined) || before.with_site !== seen.withSite || !samePlaceDate(before.left, seen.left)) {
    return new Refusal(409, { error: 'Someone else changed this first. Reload to see it' });
  }
  if (body.left !== undefined && !before.ended) {
    return new Refusal(400, { error: 'This part is still on the List, so it has no day it left. Nothing was saved' });
  }
  const site = before.site_joined;
  if (joined && site && comparePlaceDates(joined, site) < 0) {
    return new Refusal(400, { error: `The site joined the List in ${site.year}. A part joins in ${site.year} or later` });
  }
  if (joined && left && comparePlaceDates(left, joined) < 0) {
    return new Refusal(400, { error: `The part joined in ${joined.year}. It left in ${joined.year} or later` });
  }
  // Dates no curator set are confirmed by saving them as they are: no later run dates them again.
  if (before.by_curator && samePlaceDate(before.joined, joined) && samePlaceDate(before.left, left)) {
    return new Refusal(409, { error: 'These are the dates the part holds already. Nothing was changed' });
  }
  return null;
}

/** The record's listings with the first starting on `joined` and an ended last one ending on `left`, as the curator's. */
function corrected(
  listings: readonly StoredListing[], joined: SourcedDate | null, left: SourcedDate | null, curatorId: number,
): StoredListing[] {
  const by = { basis: null, sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId, decidedAt: null };
  if (listings.length === 0) return [{ from: joined, ended: false, until: null, ending: null, ...by }];
  return listings.map((listing, index) => {
    const from = index === 0 ? joined : listing.from;
    const until = index === listings.length - 1 && listing.ended ? left : listing.until;
    return samePlaceDate(from, listing.from) && samePlaceDate(until, listing.until) && index > 0
      ? listing : { ...listing, from, until, ...by };
  });
}

/** The write under both places' locks: the dates before and after, by the line's record. */
async function correctWithin(
  client: PoolClient, whole: LockedExperience, partId: number, body: Body, curatorId: number,
): Promise<{ before: ListLineDates; after: ListLineDates }> {
  const { rows: [line] } = await client.query<{ id: number }>(
    `SELECT rec.id FROM ${MEMBERSHIPS} rec
      WHERE rec.whole_id = $1 AND rec.experience_id = $2 AND ${componentRecordSql('rec')} AND lower(rec.external_id) = lower($3)`,
    [whole.id, partId, body.reference],
  );
  if (!line) throw new Refusal(409, { error: 'This part no longer holds that line of the List. Reload to see where it stands' });
  const siteJoined = await siteJoinedOf(client, whole.id);
  const listings = await listingsOf(client, line.id);
  const before = lineDates(listings, siteJoined);
  const joined = body.joined === null ? siteJoined : sourcedDay(body.joined);
  const left = body.left === undefined ? before.left : sourcedDay(body.left);
  const refusal = refusalOf(before, body, joined, left);
  if (refusal) throw refusal;
  const written = corrected(listings, joined, left, curatorId);
  await writeListings(client, whole, line.id, written);
  return { before, after: lineDates(written, siteJoined) };
}

/** Correct when a part joined the List, and when a former one left it. */
export async function correctPartListing(
  { params: { id: wholeId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: Body; caller: Express.User;
  },
): Promise<PartListingCorrected> {
  const authority = await authorityOver(caller, wholeId, body.partId);
  const [wholeRegion, partRegion] = [
    await loggedRegion(caller, wholeId, body.regionId, authority.wholeRegionId),
    await loggedRegion(caller, body.partId, body.regionId, authority.partRegionId),
  ];
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockPlaces(client, [wholeId, body.partId]);
    const whole = locked?.get(wholeId);
    if (!whole) throw notFound('Experience not found');
    const { before, after } = await correctWithin(client, whole.lock, body.partId, body, caller.id);
    const names = await client.query<{ whole: string; part: string }>(
      `SELECT (SELECT name FROM experiences WHERE id = $1) AS whole, (SELECT name FROM experiences WHERE id = $2) AS part`,
      [wholeId, body.partId],
    );
    const act = {
      curatorId: caller.id, action: 'edited' as const, reasonCode: body.reasonCode,
      details: {
        partListing: { ...names.rows[0], old: logged(before), new: logged(after) },
        ...(body.note ? { note: body.note } : {}),
      },
    };
    await logCurationActs(client, [
      { ...act, experienceId: wholeId, regionId: wholeRegion }, { ...act, experienceId: body.partId, regionId: partRegion },
    ]);
    await client.query('COMMIT');
    return { wholeId, partId: body.partId, listing: after };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
