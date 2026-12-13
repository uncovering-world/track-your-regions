/**
 * A removed trip's Undo (#2890): it sends the date the removal answered and,
 * for a work's trip, the venue the removal named, which may be another venue
 * than the one whose list the section stands in.
 */
import { describe, expect, it, vi } from 'vitest';
import { restoreTrip } from './trips';

const post = vi.hoisted(() => vi.fn());
vi.mock('./client.generated', () => ({ postUsersMeTripsRestore: post }));

describe("a removed trip's Undo", () => {
  it('puts back the date and the venue the removal answered', async () => {
    const MONA_LISA = { of: 'work' as const, id: 31 };
    const trip = { id: 5, year: 2015, month: 6, day: null, createdAt: null, doesNotFit: null };
    await restoreTrip(MONA_LISA, { success: true, visitOf: MONA_LISA, trip, venueId: 12 });
    expect(post).toHaveBeenCalledWith({ visitOf: MONA_LISA, year: 2015, month: 6, day: null, venueId: 12 });
  });
});
