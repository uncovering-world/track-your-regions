/**
 * What a gated run is holding, as the review page asks it: one card per object however much
 * is open about it, the change and the contents published together or apart, one fact at a
 * time, and the line that says what a publication released or left behind.
 *
 * `ReviewQueue.test.tsx` holds the open questions answered on the spot, and says how the
 * queue read and the toolbar are stubbed; that holds here unchanged.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, within } from '@testing-library/react';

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
  setExperienceState: vi.fn(),
  setExperienceStanding: vi.fn(),
  setExperienceAdmission: vi.fn(),
  setLocationState: vi.fn(),
  acceptSourceValue: vi.fn(),
  declineSourceValue: vi.fn(),
  declineHeld: vi.fn(),
  publishExperience: vi.fn(),
  refuseContents: vi.fn(),
  unrefuseContents: vi.fn(),
}));
vi.mock('../../api/experiences', () => ({
  fetchExperience: vi.fn(),
}));

import { refuseContents } from '../../api/curation';
import { shaped, renderQueue, CONFLICT, ARRIVAL, HELD, HELD_PAIR, CONTENTS } from './reviewQueueFixtures';
import {
  mockedAccept, mockedPublish, mockedDeclineHeld, mockedExperience, mockedInvalidate,
  PUBLISHED, resetCardMocks,
} from './reviewQueueCardMocks';

describe('ReviewQueue', () => {
  beforeEach(() => {
    resetCardMocks(mockedFetch);
  });

  describe('what a gated run is holding', () => {
    it('asks about one museum once, however many things are open about it', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [],
        held: [HELD], contents: [CONTENTS],
        limit: 25,
      });
      renderQueue();

      // The API answers this as two rows so each query stays simple. To a
      // curator a museum whose label is held and which gained twelve paintings
      // is one object and one decision — so one question in the queue, and one
      // card. (The name appears twice on the screen: once in the list, once on
      // the card it opens.)
      expect(await screen.findAllByRole('button', { name: /Museo del Prado/ })).toHaveLength(1);
      // Awaited, not read on the spot: the page selects the first row by writing it into
      // the address, and the router re-renders through a transition, so the bench answers
      // one tick after the list does.
      expect(await screen.findByText('12 works, 1 new point')).toBeInTheDocument();
    });

    it('lists what is waiting, and says so when it is showing only some of it', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [],
        contents: [{
          ...CONTENTS,
          pending_locations: 93,
          pending_treasures: 2,
          // What the server sends for a serial nomination: the first of them, and
          // the count above saying how many there really are.
          pending_points: Array.from({ length: 25 }, (_, i) => ({
            id: 500 + i, name: `Component ${i + 1}`, externalRef: `874-0${i}`,
            latitude: 38.5, longitude: -6.1,
          })),
          pending_works: [
            { id: 9, name: 'Venus de Milo', artists: ['Alexandros of Antioch'], artistsCurated: false, made: { year: -100, month: null, day: null, span: null, circa: false }, imageUrl: null, iconic: true },
            { id: 10, name: 'Study of a head', artists: [], artistsCurated: false, made: null, imageUrl: null, iconic: false },
          ],
        }],
        limit: 25,
      });
      renderQueue();

      // The rows themselves, which is what #524 is about: twelve works "counted
      // rather than listed" asks a curator to decide about things they cannot see.
      expect(await screen.findByText(/Venus de Milo/)).toBeInTheDocument();
      // The last of the twenty-five, whose number no other row's contains.
      expect(screen.getByText(/Component 25/)).toBeInTheDocument();

      // And the cap said out loud. A list shorter than its count that keeps quiet
      // reads as "these are all of them", which is the silent truncation that
      // makes a queue untrustworthy — 25 of 93 here.
      expect(screen.getByText('2 works, 93 new points')).toBeInTheDocument();
      expect(screen.getByText('the first 27 are listed')).toBeInTheDocument();
    });

    it('answers one arrived work on its own row, and turns one down the same way', async () => {
      // #524's case: one doubtful painting must not hold back the others, and
      // one painting a curator does not want must not take the others with it.
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [],
        held: [HELD],
        contents: [{
          ...CONTENTS,
          pending_locations: 0,
          pending_treasures: 2,
          pending_points: [],
          pending_works: [
            { id: 9, name: 'Venus de Milo', artists: [], artistsCurated: false, made: { year: -100, month: null, day: null, span: null, circa: false }, imageUrl: null, iconic: true },
            { id: 10, name: 'Study of a head', artists: [], artistsCurated: false, made: null, imageUrl: null, iconic: false },
          ],
        }],
        limit: 25,
      });
      renderQueue();

      const venus = (await screen.findByRole('button', { name: 'Venus de Milo' })).closest('tr')!;
      fireEvent.click(within(venus).getByRole('button', { name: 'publish this' }));
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, { treasureIds: [9] }));

      const study = screen.getByRole('button', { name: 'Study of a head' }).closest('tr')!;
      fireEvent.click(within(study).getByRole('button', { name: 'not this' }));
      await waitFor(() => expect(refuseContents).toHaveBeenCalledWith(7, { treasureIds: [10] }));
    });

    it('offers no card-level no and no change-only button: every row answers for itself', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], contents: [CONTENTS], limit: 25,
      });
      renderQueue();

      await screen.findByText('12 works, 1 new point');
      expect(screen.queryByRole('button', { name: /Publish the change only/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Turn them down/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Publish everything on this card' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Keep all current' })).not.toBeInTheDocument();
    });

    it('publishes through the one endpoint that can apply a held field', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD_PAIR], contents: [], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // Not `accept-source`: its lookup requires `curatedConflict: true`, and a
      // field held by the kind's gate carries false — that button would 409
      // on every click. The run id is the held pointer, so a newer proposal
      // cannot substitute itself for the one on the card.
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, { heldFields: ['name'], expectedSyncLogId: 47 }));
      expect(mockedAccept).not.toHaveBeenCalled();
    });

    it('says up front when everything on a held card arrives rather than changes', async () => {
      // Bamiyan's card from a gated run: the criteria appear where there was
      // nothing. A value replacing one readers can see is a different question,
      // and the card says which it is before the rows (#570).
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], contents: [], limit: 25,
        held: [{
          ...HELD,
          proposed: [
            { field: 'heritage.criteria', old: null, new: ['(i)', '(ii)'], held: true },
          ],
        }],
      });
      renderQueue();

      // The criteria are the one row, answered "Add", and its note says outright
      // that readers see nothing of it.
      expect(await screen.findByRole('button', { name: 'Add' })).toBeInTheDocument();
      expect(screen.getByText('Readers don’t see this.')).toBeInTheDocument();
    });

    it('says what a card holding only a fact with no value on either side is (#1774)', async () => {
      // A card holding no makers stored and none proposed.
      // The fact makes no row, and the card must not read "proposes nothing".
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], contents: [], limit: 25,
        held: [{ ...HELD, proposed: [{ field: 'makers', old: [], new: undefined, held: true }] }],
      });
      renderQueue();

      expect(await screen.findByText(/Run 47 proposed only facts with no value on either side, which nothing readers see/))
        .toBeInTheDocument();
      expect(screen.queryByText(/proposes nothing/)).not.toBeInTheDocument();
      expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
    });

    it('says nothing of the kind when a value readers see is being replaced', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], contents: [], limit: 25,
      });
      renderQueue();

      // One row: the field, the two names, and its own two answers, current first.
      const row = await screen.findByRole('row', { name: /^Name/ });
      expect(within(row).getAllByRole('button').map(b => b.textContent)).toEqual(['Keep', 'Use new name']);
      expect(screen.queryByRole('button', { name: 'Use all proposed' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Keep all current' })).not.toBeInTheDocument();
      expect(screen.queryByText(/don’t see/)).not.toBeInTheDocument();
    });

    it('names no run for an arrival, whose own run id points at nothing held', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], arrivals: [ARRIVAL], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));

      // A `pending` row holds no proposal — the pointer is set only on a row
      // that is not pending — so sending the run that first saw it would be
      // compared against null and refused every time.
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(55, {}));
    });

    it('publishes contents only for a card with no held half, never an object publish', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], contents: [CONTENTS], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Publish everything on this card' }));

      // `{}` means an object publish, which sets curation_state = 'verified' —
      // a false claim that a person read the museum when only twelve paintings
      // were ever looked at (ADR-0025 § 4.4), and a 409 waiting to happen on any
      // row that also carries a claim's own pointer.
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, { contentsOnly: true }));
    });

    it('still publishes the object when a held change accompanies the contents', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], contents: [CONTENTS], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Publish everything on this card' }));

      // A held half is a real object publish — sending `contentsOnly` here
      // would mark the row read without ever answering the held proposal.
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, { expectedSyncLogId: 47 }));
    });

    it('keeps a claimed field a separate question from a held one', async () => {
      // The same museum, both ways: the gate held the description, the curator
      // claims the name. Two answers, two endpoints — merging them under one
      // button is the collapse #519 was filed about.
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [{ ...CONFLICT, id: 7, name: 'Museo del Prado' }],
        held: [HELD_PAIR], contents: [], limit: 25,
      });
      renderQueue();

      // Two rows for one museum, which is the point: the queue asks them separately
      // because they are answered separately, and the bench shows whichever is open.
      const rows = await screen.findAllByRole('button', { name: /Museo del Prado/ });
      expect(rows).toHaveLength(2);

      fireEvent.click(rows[1]);
      fireEvent.click(await screen.findByRole('button', { name: 'Use new text' }));
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, { heldFields: ['subtitle'], expectedSyncLogId: 47 }));

      // The claimed name is one row, answered on it.
      fireEvent.click(rows[0]);
      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));
      await waitFor(() => expect(mockedAccept).toHaveBeenCalledWith(7, ['name'], 41));
    });

    it('does not claim nothing is waiting while a gated object sits below', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], arrivals: [ARRIVAL], limit: 25,
      });
      renderQueue();

      await screen.findByRole('button', { name: 'Keep' });
      expect(screen.queryByText(/nothing waiting/i)).not.toBeInTheDocument();
    });

    it('can reach gated objects behind a full page', async () => {
      mockedFetch
        .mockResolvedValueOnce({
          contents: Array.from({ length: 2 }, (_, i) => ({ ...CONTENTS, id: 300 + i })),
          limit: 2,
          total: 3,
          paging: { nextCursor: '2026-09-05T10:00:00Z|2|301' },
        })
        .mockResolvedValue({ contents: [{ ...CONTENTS, id: 302, name: 'Museo Nacional' }], limit: 2 });
      renderQueue();

      // The three gated kinds are one row per object in one union now, so there is one
      // control and one cursor — but a page of them still ends short of the backlog.
      fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));

      expect(await screen.findByRole('button', { name: /Museo Nacional/ })).toBeInTheDocument();
    });

    it('says what the publication released, including the pin that went with it', async () => {
      mockedPublish.mockResolvedValue({
        ...PUBLISHED, locationsPublished: 2, treasureLinksPublished: 12, treasuresPublished: 12,
        withdrawalsReleased: 1,
      });
      mockedFetch
        .mockResolvedValueOnce({
          missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
        })
        .mockResolvedValue({ missing: [], refused: [], conflicts: [], limit: 25 });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // The refetch takes the card away, so this is the only place the moment a
      // replaced pin stopped being shown is recorded for the person who caused it.
      expect(await screen.findByText(/2 points and 12 works now visible/)).toBeInTheDocument();
      expect(screen.getByText(/1 replaced point no longer shown/)).toBeInTheDocument();
    });

    it('does not report a publication with stale regions as an unqualified success', async () => {
      mockedPublish.mockResolvedValue({
        ...PUBLISHED, locationsPublished: 1, withdrawalsReleased: 1, placementFailed: true,
        placementFailedWorldViews: [{ id: 4, name: 'Wikivoyage' }],
      });
      mockedFetch
        .mockResolvedValueOnce({
          missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
        })
        .mockResolvedValue({ missing: [], refused: [], conflicts: [], limit: 25 });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      expect(await screen.findByText(/were not recomputed/)).toBeInTheDocument();
    });

    it('names the world views a curator has to report, since they cannot re-place them', async () => {
      mockedPublish.mockResolvedValue({
        ...PUBLISHED, withdrawalsReleased: 1, placementFailed: true,
        placementFailedWorldViews: [{ id: 4, name: 'Wikivoyage' }, { id: 7, name: null }],
      });
      mockedFetch
        .mockResolvedValueOnce({
          missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
        })
        .mockResolvedValue({ missing: [], refused: [], conflicts: [], limit: 25 });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // Region assignment is admin-only end to end, and this page's ordinary
      // reader is a scoped curator. "Something about regions failed" is not a
      // thing they can hand to an admin; a named world view is. The id rides
      // along because that is what the admin works from.
      const notice = await screen.findByText(/were not recomputed/);
      expect(notice).toHaveTextContent('Wikivoyage (world view 4)');
      expect(notice).toHaveTextContent('world view 7');
      expect(notice).toHaveTextContent(/only an admin can run a re-assignment/);
    });

    it('says nothing was even attempted when the world views could not be listed', async () => {
      mockedPublish.mockResolvedValue({
        ...PUBLISHED, withdrawalsReleased: 1, placementFailed: true,
        placementFailedWorldViews: [{ id: null, name: null }],
      });
      mockedFetch
        .mockResolvedValueOnce({
          missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
        })
        .mockResolvedValue({ missing: [], refused: [], conflicts: [], limit: 25 });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // A different fact from a named world view refusing: nothing was placed at
      // all, and there is no world view to name.
      expect(await screen.findByText(/could not even be listed/)).toBeInTheDocument();
    });

    it('drops the object\'s own caches, not only this queue', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // A publication changes the fields, points, works and counts every other
      // surface reads — including the object the curator just looked at from
      // this card, whose cache key Discover and the curation dialog share. Left
      // alone, a publish that succeeded is followed by the pre-publish snapshot
      // for as long as the global staleTime lasts.
      await waitFor(() => expect(mockedInvalidate).toHaveBeenCalledWith(
        expect.anything(), { experienceId: 7 }));
    });

    it('answers one fact at a time, publishing that row and leaving the rest', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // #722: a run improves and damages in the same breath, and until now the
      // card's one button took both or neither. The row names the field; what is
      // not named stays open and keeps the card.
      await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(7, {
        heldFields: ['name'], expectedSyncLogId: 47,
      }));
    });

    it('refuses one fact without claiming it', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));

      // Not `publishExperience` and not an edit: the one lever a curator had
      // before was to claim the field by editing it, which says whose value it
      // is rather than what is wrong with this one, and outlives the question.
      await waitFor(() => expect(mockedDeclineHeld).toHaveBeenCalledWith(
        7, { fields: ['name'] }, 47));
      expect(mockedPublish).not.toHaveBeenCalled();
    });

    it('answers a card of held values alone on its rows, with no whole answer (#2700)', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [],
        held: [{ ...HELD, proposed_parts: [{
          kind: 'location', item: { name: 'Villanueva Building', ref: 'P1' },
          fields: [{ field: 'name', old: 'Villanueva', new: 'Villanueva Building', held: true }],
        }] }],
        limit: 25,
      });
      renderQueue();

      // Every field makes a row with its own two answers, the part's too, so a
      // whole pair would say them twice.
      expect(await screen.findByRole('button', { name: 'Use new name' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Use all proposed' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Keep all current' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Keep current' })).toBeInTheDocument();
    });

    it('says what a refusal settled, since the row goes away', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Keep' }));

      // The answer is about *that value*, so a curator meeting the field again
      // next month is being told the source changed its mind, not that the click
      // failed. Matched on the line's own words rather than on the sentence about
      // proposing again, which the card's standing caption also carries — a
      // pattern both would satisfy would pass with the notice never rendered.
      expect(await screen.findByText(/refused — readers keep what they see/i))
        .toBeInTheDocument();
    });

    it('shows what the server said when the card was drawn against an older run', async () => {
      mockedPublish.mockRejectedValue(
        new Error('This row is holding a proposal from a different run — reload to see it'));
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD_PAIR], limit: 25,
      });
      renderQueue();

      fireEvent.click(await screen.findByRole('button', { name: 'Use new name' }));

      // The refusal is the answer, and the card has to come back live rather
      // than disabled: the refetch redraws it against what the server now holds.
      await waitFor(() => expect(screen.getByText(/from a different run/)).toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Use new name' })).toBeEnabled();
    });

    it('says what the object the gate is hiding is, on the card itself (#1780)', async () => {
      // An arrival is in no list, no count and on no map, so the card is where it is
      // judged: its header carries the description off the queue's own row, and no
      // second read of the object is needed to see it.
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], limit: 25,
        arrivals: [{ ...ARRIVAL, object_description: 'art museum of the Slim family collection in Mexico City' }],
      });
      renderQueue();

      expect(await screen.findByText('art museum of the Slim family collection in Mexico City')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /look at the object/i })).toBeNull();
      expect(mockedExperience).not.toHaveBeenCalled();
    });

    it('does not print "undefined" for a held card with no run id on record', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [],
        held: [{ ...HELD, sync_log_id: undefined }], contents: [], limit: 25,
      });
      renderQueue();

      // `sync_log_id` is optional on the type; printing the literal word
      // "undefined" for a row that somehow lacks it is worse than naming no
      // run at all, and the card names no run anyway (#2700).
      expect(await screen.findByText('Readers see none of this until you publish.')).toBeInTheDocument();
      expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Proposed by/)).not.toBeInTheDocument();
    });

    it('says what a held card is in one short line above it, with no aside (#2696)', async () => {
      mockedFetch.mockResolvedValue({
        missing: [], refused: [], conflicts: [], held: [HELD], contents: [], limit: 25,
      });
      renderQueue();

      // It was a paragraph of 330 characters with two dashed asides, read before
      // every held card; the card's rows say what it asks.
      const note = await screen.findByText(/^A source’s proposal, held back from readers/);
      expect(note.textContent?.length).toBeLessThanOrEqual(75);
      expect(note.textContent).not.toMatch(/—/);
    });
  });
});
