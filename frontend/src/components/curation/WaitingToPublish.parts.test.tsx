/**
 * Tests for a held card about one of the object's parts (ADR-0037).
 *
 * A run holds a work's attribution under a gated museum, and the queue hands
 * the card the held field under the work's name. What is worth pinning is what
 * the curator reads: the part heads its own group, the change is one row of
 * that group, the summary counts it, and "open" shows the work — its picture
 * and its maker — without leaving the queue.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { declineHeld, publishExperience } from '../../api/curation';
import { GatedCard } from './WaitingToPublish';

vi.mock('../../api/curation', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/curation')>(),
  declineHeld: vi.fn(),
  publishExperience: vi.fn(),
}));

// The form has its own test; what this file pins is that a held place opens on it —
// and as which place of which object.
vi.mock('../shared/PointCorrection', () => ({
  PointCorrection: ({ place }: { place: { placeId: number; objectName: string } }) => (
    <div data-testid="correction">{`correcting ${place.placeId} of ${place.objectName}`}</div>
  ),
}));

const mockedDeclineHeld = declineHeld as unknown as ReturnType<typeof vi.fn>;
const mockedPublish = publishExperience as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockedDeclineHeld.mockReset().mockResolvedValue({
    experienceId: 6194, declinedFields: [],
    declinedParts: [{ kind: 'treasures', name: 'The Wine Glass', fields: ['artists'] }],
    fromSyncLogId: 64, heldLeftOpen: 0,
  });
  mockedPublish.mockReset().mockResolvedValue({
    experienceId: 6194, curationState: 'verified', appliedFields: [], claimedFieldsSkipped: [],
    appliedParts: [], fromSyncLogId: 64, heldLeftOpen: 0, locationsPublished: 0,
    treasureLinksPublished: 0, treasuresPublished: 0, withdrawalsReleased: 0,
  });
});

/** Gemäldegalerie's held card, carrying The Wine Glass's re-attribution. */
function held(): ReviewQueueItem {
  return {
    id: 6194, external_id: 'Q165631', name: 'Gemäldegalerie Berlin',
    kind_id: 2, kind_name: 'Art Museums', kind_type: null,
    missing_since: null, source_membership: 'present', gone: false,
    kind: 'held', sync_log_id: 64, proposed: null,
    counted_works_total: 27,
    proposed_parts: [{
      kind: 'treasures',
      item: { name: 'The Wine Glass', ref: 'Q782639' },
      fields: [{
        field: 'artists', old: ['Johannes Vermeer'], new: ['Jan Vermeer van Haarlem the Elder'], held: true,
      }],
      treasureId: 3102, artists: ['Jan Vermeer van Haarlem the Elder'], made: { year: 1659, month: null, day: null, span: null, circa: false },
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Wine.jpg',
      imageCredit: null, treasureType: 'painting',
    }],
  };
}

function renderCard(item: ReviewQueueItem) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GatedCard sections={[{ id: item.id, name: item.name, held: item }]} onDone={() => {}} />
    </QueryClientProvider>,
  );
}

describe('a held card about a part', () => {
  it('says what a card whose only part field has no value on either side proposes', () => {
    // No field of the object's own, and a work with no makers on either side: no group,
    // no table, and the note still says what publishing writes.
    const item = held();
    renderCard({ ...item, proposed: null, proposed_parts: [{ ...item.proposed_parts![0], fields: [{ field: 'artists', old: [], new: undefined, held: true }] }] });
    expect(screen.getByText(/The source proposed only facts with no value on either side/)).toBeInTheDocument();
    expect(screen.queryByText('The Wine Glass')).not.toBeInTheDocument();
  });

  it('does not say it asks nothing when its own field is empty but works arrived beside it', () => {
    // The held half carries only a fact with no value on either side; two works arrived
    // in the same group, and the card's button releases them too.
    const item = { ...held(), proposed: [{ field: 'makers', old: [], new: undefined, held: true }], proposed_parts: [] };
    const contents: ReviewQueueItem = { ...item, kind: 'contents', proposed: null, pending_treasures: 2, pending_locations: 0 };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <GatedCard sections={[{ id: item.id, name: item.name, held: item, contents }]} onDone={() => {}} />
      </QueryClientProvider>,
    );
    expect(screen.queryByText(/asks nothing of you/)).not.toBeInTheDocument();
  });

  it('does not say it asks nothing when its own field is empty but a part asks (#1774)', () => {
    // The object's only field has no value on either side and makes no row; the work's
    // attribution is a real question, and the table below asks it.
    renderCard({ ...held(), proposed: [{ field: 'makers', old: [], new: undefined, held: true }] });
    expect(screen.getByText('The Wine Glass')).toBeInTheDocument();
    expect(screen.queryByText(/asks nothing of you/)).not.toBeInTheDocument();
  });

  it('shows the change under the part\'s name, and counts it', () => {
    renderCard(held());

    expect(screen.getByText('a work in this object')).toBeInTheDocument();
    expect(screen.getByText('The Wine Glass')).toBeInTheDocument();
    expect(screen.getByText('by Jan Vermeer van Haarlem the Elder, 1659')).toBeInTheDocument();
    // Both values in their own columns, and the summary above them.
    expect(screen.getByText('Johannes Vermeer')).toBeInTheDocument();
    expect(screen.getByText('1 changed')).toBeInTheDocument();
    // One question: the row's own answers are the card's.
    expect(screen.queryByRole('button', { name: 'Use all proposed' })).not.toBeInTheDocument();
  });

  it('opens the work where it can be looked at', () => {
    renderCard(held());

    fireEvent.click(screen.getByRole('button', { name: 'The Wine Glass' }));

    // The work as the works preview draws it: named, with its maker, linked to
    // where it came from.
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('The Wine Glass');
    expect(dialog).toHaveTextContent('painting');
    expect(screen.getByRole('link', { name: 'The Wine Glass' }))
      .toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q782639');
  });

  it('heads and seeds a part with the name the row holds now, not the name the run saw', () => {
    // The record names the part as it was when the run wrote it and is never
    // rewritten. A work retitled since — from this very dialog — would otherwise
    // be headed with the old name and the reopened dialog seeded with it again,
    // beside a chip saying the title was corrected (#731).
    const retitled = held();
    retitled.proposed_parts![0].storedName = 'The Glass of Wine';
    retitled.proposed_parts![0].workCuratedFields = ['name'];
    renderCard(retitled);

    expect(screen.getByText('title corrected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'The Glass of Wine' }));
    expect(screen.getByLabelText('Title')).toHaveValue('The Glass of Wine');
  });

  it('draws a work\u2019s picture and its credit as one row with one answer', async () => {
    const withPicture = held();
    withPicture.proposed_parts![0].fields.push(
      { field: 'image_url', old: 'https://commons.wikimedia.org/wiki/Special:FilePath/Old.jpg', new: 'https://commons.wikimedia.org/wiki/Special:FilePath/New.jpg', held: true },
      { field: 'metadata.imageCredit', old: null, new: { author: 'Someone' }, held: true },
    );
    renderCard(withPicture);

    // The server answers the two together (`heldSelection.ts`), so two rows and
    // four buttons would ask one question twice: the credit has no row, and the
    // card holds the attribution's answer and the picture's.
    expect(screen.getByText('picture')).toBeInTheDocument();
    expect(screen.queryByText('picture credit')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Use proposed' })).toHaveLength(2);

    // And the picture's button names the picture: the server widens it onto the
    // credit, which is what keeps the pair one answer.
    fireEvent.click(screen.getAllByRole('button', { name: 'Use proposed' })[1]);
    await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(6194, {
      heldFields: undefined,
      heldParts: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', fields: ['image_url'] }],
      expectedSyncLogId: 64,
    }));
  });

  it('draws the object\u2019s own picture and its credit as one row', () => {
    // The object spells the picture `imageUrl`, not the column name a part uses,
    // which is why the fold reads the server's own pairing, level by level
    // (`pictureCreditPartner`), rather than keying on one name.
    const withObjectPicture = held();
    withObjectPicture.proposed = [
      { field: 'imageUrl', old: 'https://commons.wikimedia.org/wiki/Special:FilePath/Old.jpg', new: 'https://commons.wikimedia.org/wiki/Special:FilePath/New.jpg', held: true },
      {
        field: 'metadata.imageCredit', old: null,
        new: { author: 'JUNG Mi-gyeong' }, held: true,
      },
    ];
    renderCard(withObjectPicture);

    expect(screen.getByText('Picture')).toBeInTheDocument();
    expect(screen.queryByText('Picture credit')).not.toBeInTheDocument();
  });

  it('keeps a credit that changes under the same picture as a row of its own', () => {
    // The Cultural Landscape of Khinalig People keeps its file while Commons
    // corrects the author: no picture is proposed, so the credit is the question.
    const creditOnly = held();
    creditOnly.proposed = [{
      field: 'metadata.imageCredit',
      old: { author: 'No machine-readable author provided.', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Azerbaijani_Village.JPG' },
      new: { author: 'Azeri', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Azerbaijani_Village.JPG' },
      held: true,
    }];
    renderCard(creditOnly);

    expect(screen.getAllByText('Picture credit').length).toBeGreaterThan(0);
    expect(screen.getByText('The same file: Wikimedia Commons names its author differently now.')).toBeInTheDocument();
  });

  it('answers the work\'s row by naming the part the way the record names it', async () => {
    renderCard(held());

    fireEvent.click(screen.getByRole('button', { name: 'Keep current' }));

    // The record names a part and never identifies it (ADR-0026 decision 4), so
    // the answer echoes back the pair the server matches on: neither the
    // reference nor the name is an identity alone — a reference is shared by the
    // components of a serial site listed once per country, and two works in one
    // museum can carry one name.
    await waitFor(() => expect(mockedDeclineHeld).toHaveBeenCalledWith(6194, {
      fields: undefined,
      parts: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', fields: ['artists'] }],
    }, 64));
  });

  it('publishes the work\'s row alone, without touching the object\'s own fields', async () => {
    renderCard(held());

    fireEvent.click(screen.getByRole('button', { name: 'Use proposed' }));

    await waitFor(() => expect(mockedPublish).toHaveBeenCalledWith(6194, {
      heldFields: undefined,
      heldParts: [{ kind: 'treasures', ref: 'Q782639', name: 'The Wine Glass', fields: ['artists'] }],
      expectedSyncLogId: 64,
    }));
  });

  it('locks the object-level buttons too while a refusal is in flight', async () => {
    // Both endpoints take OBJECT_LOCK, and an object publish naming no selection
    // writes every row still open. So a "Publish the change" that wins the lock
    // mid-refusal publishes the very value being refused and clears the pointer;
    // the refusal then finds no proposal, answers 409, and the value is on the
    // site with no card left to answer it. The per-row buttons were guarded from
    // the start — these two publish the most and were not.
    mockedDeclineHeld.mockReset().mockReturnValue(new Promise(() => {}));
    // Two questions, the place's name and the work's attribution: refusing the
    // work's locks the place's row too.
    renderCard({ ...held(), proposed: [{ field: 'name', old: 'Gemäldegalerie', new: 'Gemäldegalerie Berlin', held: true }] });

    const useName = screen.getByRole('button', { name: 'Use new name' });
    expect(useName).toBeEnabled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Keep current' })[0]);

    await waitFor(() => expect(useName).toBeDisabled());
    expect(mockedPublish).not.toHaveBeenCalled();
  });
});

/** A held card about a place: the source moved one component of a serial site. */
function heldPlace(locationId: number | null, curatedFields: string[] = []): ReviewQueueItem {
  return {
    ...held(),
    id: 1084, external_id: '1234', name: 'Cathar Castles', kind_id: 1,
    kind_name: 'World Heritage Sites', kind_type: null,
    proposed_parts: [{
      kind: 'locations',
      item: { name: 'Château de Montségur', ref: '1234-001' },
      fields: [{
        field: 'location', old: { lon: 1.8322, lat: 42.8756 }, new: { lon: 1.841, lat: 42.88 }, held: true,
      }],
      // The point's place is the part, which the correction is written on.
      locationId, placeId: locationId === null ? null : locationId + 1000,
      latitude: 42.8756, longitude: 1.8322, ordinal: 1, curatedFields,
    }],
  };
}

describe('a held card about a place', () => {
  it('opens the place on the map and offers to correct it', () => {
    // The third answer to a held coordinate: "take the source's" and "keep what is
    // here" are the two the card has, and a curator who can see both are wrong has
    // had nowhere to say so.
    renderCard(heldPlace(777));

    fireEvent.click(screen.getByRole('button', { name: 'Château de Montségur' }));

    // Opens on the form, as *this* place of *this* object — one mode, no button to
    // press before the pin is in hand.
    expect(screen.getByRole('dialog')).toHaveTextContent('Château de Montségur');
    expect(screen.getByTestId('correction')).toHaveTextContent('correcting 1777 of Cathar Castles');
  });

  it('says on the part\'s heading when a curator already holds its pin', () => {
    // The run is proposing a coordinate over a pin a curator put there, which is a
    // different decision from one over the source's own — said where the part is
    // named, before the row that asks it.
    renderCard(heldPlace(777, ['location']));

    expect(screen.getByText('pin corrected')).toBeInTheDocument();
  });

  it('offers no correction where no stored row answers to the record', () => {
    // A place the source has since withdrawn: the proposal is still what the run
    // recorded, but there is no row to correct.
    renderCard(heldPlace(null));

    fireEvent.click(screen.getByRole('button', { name: 'Château de Montségur' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('Château de Montségur');
    expect(screen.queryByTestId('correction')).toBeNull();
  });
});

describe('a held card about a work that left (#2622)', () => {
  /** The Gardner's card: the run read that The Concert left on 18 March 1990. */
  function gardner(): ReviewQueueItem {
    const until = { year: 1990, month: 3, day: 18, span: null, circa: false, property: 'P276', statement: 'Q9020104$1' };
    return {
      ...held(), id: 9020, external_id: 'Q9020001', name: 'Isabella Stewart Gardner Museum',
      proposed_parts: [{
        kind: 'treasures', item: { name: 'The Concert', ref: 'Q9020104' },
        fields: [{
          field: 'periods', old: null, held: true,
          new: [{ from: { ...until, year: 1892, month: null, day: null }, ended: true, until, ending: 'lost' }],
          evidence: { door: 'wikidata', of: 'Q9020104', statement: 'P276', readAt: '2026-12-01' },
        }],
        treasureId: 3201, artists: ['Johannes Vermeer'],
      }],
    };
  }

  it('asks the departure as a row of its own, and never says the card asks nothing', () => {
    renderCard(gardner());

    const row = screen.getByRole('row', { name: /The Concert/ });
    expect(row).toHaveTextContent('Johannes Vermeer');
    expect(row).toHaveTextContent('Here');
    expect(row).toHaveTextContent('location since then: unknown');
    expect(screen.queryByText(/asks nothing of you/)).not.toBeInTheDocument();
    // The footer says when it was read.
    expect(screen.getByText(/^Read .*Readers see none of this until you publish\.$/)).toBeInTheDocument();
  });

  it('publishes the work\'s periods on "It left", and refuses them on "Keep it here"', async () => {
    renderCard(gardner());

    fireEvent.click(screen.getByRole('button', { name: 'It left' }));
    await waitFor(() => expect(mockedPublish).toHaveBeenCalled());
    expect(mockedPublish.mock.calls[0][1]).toMatchObject({
      heldParts: [{ kind: 'treasures', ref: 'Q9020104', name: 'The Concert', fields: ['periods'] }],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Keep it here' }));
    await waitFor(() => expect(mockedDeclineHeld).toHaveBeenCalled());
    expect(JSON.stringify(mockedDeclineHeld.mock.calls[0])).toContain('"fields":["periods"]');
  });
});
