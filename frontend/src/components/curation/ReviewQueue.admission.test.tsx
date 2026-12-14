/**
 * The review page's cards about whether a kind admits an object: a row the kind's rule
 * refused, the refusals a curator has confirmed, and a rule overridden — with what the
 * override put in front of readers.
 *
 * `ReviewQueue.test.tsx` holds the open questions answered on the spot, and says how the
 * queue read and the toolbar are stubbed; that holds here unchanged.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../../utils/queryInvalidation', () => ({
  invalidateExperiences: vi.fn(),
}));

// The queue read and the toolbar are stubbed as `ReviewQueue.test.tsx` says, and why.
const { mockedFetch } = vi.hoisted(() => ({ mockedFetch: vi.fn() }));
vi.mock('./feed/ReviewToolbar', () => ({ ReviewToolbar: () => null }));

// The crowded-city read (#2282): no arrival a crowded city shadows.
vi.mock('../../api/crowding', () => ({
  fetchShadowedArrivals: vi.fn(async () => ({ groups: [] })),
}));
vi.mock('../../api/reviewQueue', () => ({
  fetchReviewQueue: async (params: unknown) => shaped(await mockedFetch(params)),
  setRunAside: vi.fn(),
  bringRunBack: vi.fn(),
}));
vi.mock('../../api/curation', () => ({
  fetchPlaceIdentifiers: vi.fn(async () => ({ experienceId: 0, identifiers: [] })),
  fetchPartItems: vi.fn(async () => ({ experienceId: 0, keeps: [], records: [] })),
  settlePlaceIdentifier: vi.fn(),
  setExperienceState: vi.fn(),
  setExperienceStanding: vi.fn(),
  setExperienceAdmission: vi.fn(),
  setPartRecordState: vi.fn(),
  acceptSourceValue: vi.fn(),
  declineSourceValue: vi.fn(),
  declineHeld: vi.fn(),
  publishExperience: vi.fn(),
  unrefuseContents: vi.fn(),
}));
vi.mock('../../api/experiences', () => ({
  fetchExperience: vi.fn(),
}));

import { shaped, renderQueue, MISSING, REFUSED, KEPT_OUT } from './reviewQueueFixtures';
import { mockedAdmission, mockedInvalidate, resetCardMocks } from './reviewQueueCardMocks';
import type { AdmissionResult } from '../../api/curation';

/** The refusal card's two answers: "Keep out" agrees with the rule, "Put back" asks why (#863). */
const KEEP_OUT = /^keep out$/i;
const PUT_BACK = /^put back$/i;

/**
 * Put the row back because the rule missed it, the first reason the list
 * offers: the pick only chooses, and the button it becomes records (#2673).
 * `before` runs between the two, where the curator sets what the answer shows.
 */
async function putBack(before: () => void = () => {}) {
  fireEvent.click(await screen.findByRole('button', { name: PUT_BACK }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'The rule missed it' }));
  expect(mockedAdmission).not.toHaveBeenCalled();
  before();
  fireEvent.click(screen.getByRole('button', { name: 'Put back: the rule missed it' }));
}

describe('ReviewQueue', () => {
  beforeEach(() => {
    resetCardMocks(mockedFetch);
  });

  describe('a row this kind refused', () => {
    beforeEach(() => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [REFUSED], conflicts: [], limit: 25,
      });
    });

    it('shows the rule\'s own words, which is the whole point of the card', async () => {
      renderQueue();

      // "Refused" alone leaves a curator guessing; the reason is what lets them
      // confirm a rule or spot a bad one.
      expect(await screen.findByText(/not an art museum/i)).toBeInTheDocument();
    });

    it('offers the two answers a refusal has, and none of the three a disappearance has', async () => {
      renderQueue();

      expect(await screen.findByRole('button', { name: KEEP_OUT })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: PUT_BACK })).toBeInTheDocument();
      // An open museum that was never a legitimate member is none of these.
      expect(screen.queryByRole('button', { name: /former/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /lost/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /still listed/i })).not.toBeInTheDocument();
    });

    it('sends confirm when the curator agrees with the rule, with no reason asked', async () => {
      renderQueue();
      fireEvent.click(await screen.findByRole('button', { name: KEEP_OUT }));

      await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(
        99, expect.objectContaining({ decision: 'confirm' })));
      expect(mockedAdmission.mock.calls[0][1]).not.toHaveProperty('reasonCode');
    });

    it('sends override with the reason picked when the curator does not, remembered on later runs by default', async () => {
      renderQueue();
      await putBack();

      await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(
        99, expect.objectContaining({ decision: 'override', reasonCode: 'missing-from-rule', remember: true })));
    });

    it('puts it back for now when the curator unticks remembering (#1368)', async () => {
      renderQueue();
      await putBack(() => {
        fireEvent.click(screen.getByRole('checkbox', { name: /remember a put-back on later runs/i }));
        expect(screen.getByText(/the next run applies the rule again/)).toBeInTheDocument();
      });

      await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(
        99, expect.objectContaining({ decision: 'override', remember: false })));
    });

    it('sends no remembering with a confirmation, which always pins', async () => {
      renderQueue();
      fireEvent.click(await screen.findByRole('button', { name: KEEP_OUT }));

      await waitFor(() => expect(mockedAdmission).toHaveBeenCalled());
      expect(mockedAdmission.mock.calls[0][1]).not.toHaveProperty('remember');
    });

    it('withdraws the page\'s promise for this section only', async () => {
      renderQueue();

      // The standing line — nothing here has changed what visitors see — is
      // false of a refusal, which is hidden already.
      expect(await screen.findByText(/hidden already/i)).toBeInTheDocument();
    });

    it('keeps the promise intact when nothing was refused', async () => {
      mockedFetch.mockResolvedValue({
        missing: [MISSING], refused: [], conflicts: [], limit: 25,
      });
      renderQueue();

      await screen.findByRole('button', { name: /former/i });
      expect(screen.queryByText(/hidden already/i)).not.toBeInTheDocument();
    });

    it('can reach refusals behind a full page', async () => {
      const page = Array.from({ length: 25 }, (_, i) => ({ ...REFUSED, id: 200 + i }));
      mockedFetch.mockResolvedValue({
        missing: [], refused: page, conflicts: [], limit: 25, total: 118,
        paging: { nextCursor: '2026-09-05T10:00:00Z|3|224' },
      });
      renderQueue();

      await screen.findByRole('button', { name: /show more/i });
      expect(screen.getByRole('button', { name: /show more/i })).toBeEnabled();
    });
  });

  describe('a refusal the curator confirmed', () => {
    beforeEach(() => {
      mockedFetch.mockResolvedValue({
        missing: [MISSING], refused: [], keptOut: [KEPT_OUT], conflicts: [], limit: 25,
      });
    });

    it('stays out of the way until asked for', async () => {
      renderQueue();

      // These are answered. A curator opening the page is here for what is not.
      await screen.findByRole('button', { name: /former/i });
      expect(screen.queryByRole('button', { name: PUT_BACK })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /show what you have kept out/i })).toBeInTheDocument();
    });

    it('offers the way back, because no other surface shows the row at all', async () => {
      renderQueue();
      fireEvent.click(await screen.findByRole('button', { name: /show what you have kept out/i }));

      expect(await screen.findByRole('button', { name: PUT_BACK })).toBeInTheDocument();
      // The rule's objection is still what a curator needs to judge by.
      expect(screen.getByText(/not an art museum/i)).toBeInTheDocument();
    });

    it('does not re-ask the settled question', async () => {
      renderQueue();
      fireEvent.click(await screen.findByRole('button', { name: /show what you have kept out/i }));

      await screen.findByRole('button', { name: PUT_BACK });
      // Answered means answered: offering "Keep out" again invites a second
      // answer to a question that has one.
      expect(screen.queryByRole('button', { name: KEEP_OUT })).not.toBeInTheDocument();
    });

    it('sends override with the reason picked when the curator takes it back', async () => {
      renderQueue();
      fireEvent.click(await screen.findByRole('button', { name: /show what you have kept out/i }));
      await putBack();

      await waitFor(() => expect(mockedAdmission).toHaveBeenCalledWith(
        99, expect.objectContaining({ decision: 'override', reasonCode: 'missing-from-rule' })));
    });

    it('shows nothing at all when nothing has been kept out', async () => {
      mockedFetch.mockResolvedValue({
        missing: [MISSING], refused: [], keptOut: [], conflicts: [], limit: 25,
      });
      renderQueue();

      await screen.findByRole('button', { name: /former/i });
      expect(screen.queryByRole('button', { name: /kept out/i })).not.toBeInTheDocument();
    });
  });

  it('says whether putting a row back also put it in front of readers, and what came with it', async () => {
    mockedAdmission.mockResolvedValue({
      experienceId: 99, admission: 'admitted', published: true,
      curationState: 'verified', appliedFields: [], claimedFieldsSkipped: [], appliedParts: [],
      fromSyncLogId: null, heldLeftOpen: 0,
      locationsPublished: 1, treasureLinksPublished: 12, treasuresPublished: 12,
    } satisfies AdmissionResult);
    mockedFetch
      .mockResolvedValueOnce({ missing: [], refused: [REFUSED], conflicts: [], limit: 25 })
      .mockResolvedValue({ missing: [], refused: [], conflicts: [], limit: 25 });
    renderQueue();

    await putBack();

    // Un-refusing a row nobody had passed publishes it in the same transaction,
    // and everything that arrived under it — the same sentence shape the
    // publish card uses, not a vaguer one because the button had a different
    // label.
    expect(await screen.findByText(/1 point and 12 works now visible/)).toBeInTheDocument();

    // And the object's own caches, not only the queue's. An override makes the
    // row visible and publishes what arrived under it, so every other surface
    // reading `['experience', id]` — Discover, `CurationDialog`, the page the
    // curator may have just opened from this card — is now stale for as long as
    // the global 60s `staleTime` lasts. `docs/tech/experiences.md` described
    // this as what every card here does when it was true of one of them.
    expect(mockedInvalidate).toHaveBeenCalledWith(expect.anything(), { experienceId: 99 });
  });
});
