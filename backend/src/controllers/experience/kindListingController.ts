/**
 * A curator's answer to one kind whose source stopped listing a place another
 * source still lists (#1264).
 *
 * The Capitoline Museums after a merge: an art museum and an archaeological
 * collection, and a Wikidata reclassification makes the Archaeology run stop
 * finding them while the art-museum source goes on listing them. The place is
 * not missing — its own flag reads missing only once every source stopped
 * listing it, and that is the place's card (`answerStateUnderLock`) — so this
 * asks one thing: is the place still of this kind?
 *
 * Two answers. A false alarm keeps it there. "No longer this kind" takes it out
 * of that kind's list — a curator's refusal of the membership, which the
 * kept-out list can take back, and which puts it in no section of the kind's
 * list (ADR-0224 decision 1: nothing happened on the ground) — except for a
 * kind whose list is kept outside the catalogue
 * (`experience_kinds.list_kept_outside`): there the membership's listing ends
 * (`answerListings`), and a site UNESCO delisted is in the section of what is
 * no longer listed (ADR-0217 decision 7). Whether the place still stands is not
 * asked here: other sources still list it.
 */

import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { KINDS, MEMBERSHIPS } from '../../db/membership.js';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import { isOpening, OPENING_PROPERTY } from '@tyr/shared/lifetime';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { answerListings, refuseOnMembership } from './membershipWriter.js';

/** A day a curator gives as the end of a listing: a year, or its month, or its day. */
export interface ListingDay {
  year: number;
  month: number | null;
  day: number | null;
}

/** A day a curator gave as the end of a listing, as a listing stores it: read from no statement. */
export const sourcedDay = (day: ListingDay | null | undefined): SourcedDate | null =>
  (day ? { ...day, span: null, circa: false, property: null, statement: null } : null);

/**
 * A start as the curator words it (#3355), an opening or not, kept with its
 * source where that is what it was and where they do not say: a form that asks
 * no word leaves an opening one, and dates a founding by another day.
 */
export function worded(from: SourcedDate | null, opening: boolean | undefined): SourcedDate | null {
  if (!from || opening === undefined || opening === isOpening(from)) return from;
  return { ...from, property: opening ? OPENING_PROPERTY : null, statement: null };
}


export interface KindListingAnswer {
  membershipId: number;
  membership: SourceMembership;
  note?: string;
  /** The membership as the curator was looking at it. */
  expected: { membership: SourceMembership; flagged: boolean };
  /** With a former on a kind whose list is kept outside the catalogue: the day its listing ended, null where not known. */
  listingEnded?: ListingDay | null;
}

interface Refusal {
  status: number;
  error: string;
  [detail: string]: unknown;
}

interface Answered {
  experienceId: number;
  sourceMembership: SourceMembership;
}

/** The verdict on one kind, in one transaction under the place's lock. */
export async function answerKindListingUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  { membershipId, membership, note, expected, listingEnded }: KindListingAnswer,
): Promise<{ result?: Answered; refusal?: Refusal }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: Refusal): Promise<{ refusal: Refusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    const locked = await lockExperience<{ missing_since: Date | null }>(client, experienceId, 'missing_since');
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    // Every source dropped the place since the card was drawn: whether it still
    // stands is the place's own question now, and its card asks it.
    if (locked.row.missing_since != null) {
      return await refuse({
        status: 409, error: 'Every source has stopped listing this place — reload and answer the place itself',
      });
    }
    const read = await client.query(
      `SELECT m.kind_id, m.source_membership, m.missing_since, m.curated_fields, k.list_kept_outside AS kept
         FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id WHERE m.id = $1 AND m.experience_id = $2`,
      [membershipId, experienceId],
    );
    const before = read.rows[0];
    if (!before) {
      return await refuse({
        status: 409, error: 'Already answered: this place no longer holds the membership the card named — reload',
      });
    }
    // The card as the curator saw it, compared under the lock, for the reason
    // the place's verdict compares it: a run that found the place again clears
    // the flag, and "no longer this kind" then would take out a place its
    // source lists again.
    if (before.source_membership !== expected.membership || (before.missing_since != null) !== expected.flagged) {
      return await refuse({
        status: 409,
        error: 'Someone else answered this first — reload to see where it stands',
        sourceMembership: before.source_membership,
      });
    }
    if (before.missing_since == null || before.source_membership !== 'present') {
      return await refuse({ status: 409, error: 'Already answered: this kind is not waiting on a decision' });
    }

    const takesOut = membership === 'former' && before.kept !== true;
    if (!takesOut) {
      // `former` keeps the flag: the source still does not list the place, and
      // the place reads missing once every membership's flag is set
      // (`derive_place_listing()`), so when the last source drops it too the
      // place's own card is asked.
      await answerListings(client, locked.lock, [membershipId], membership, {
        curatorId: userId, listingEnd: sourcedDay(listingEnded), clearFlag: membership === 'present',
      });
    } else {
      // Out of the kind the way a curator's refusal of an arrival is: pinned,
      // so no run puts it back, and in the kept-out list where one click does.
      const curated = [...new Set([...((before.curated_fields as string[]) ?? []), 'admission'])];
      await refuseOnMembership(client, locked.lock, membershipId, 'no-longer-listed', curated);
    }
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: membership === 'former' ? 'marked_former' : 'missing_dismissed',
      regionId: logRegionId, membership: { id: membershipId, kindId: before.kind_id as number },
      details: { takenOutOfKind: takesOut, note: note ?? null },
    });

    await client.query('COMMIT');
    return { result: { experienceId, sourceMembership: membership } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
