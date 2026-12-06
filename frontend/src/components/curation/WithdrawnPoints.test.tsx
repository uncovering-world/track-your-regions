/**
 * Tests for the card that asks about a place an object lost.
 *
 * The two things worth pinning are what the card *says*, because that is the whole of
 * whether the answer is decidable: a part the source now offers somewhere else moved and
 * did not go, and a part somebody had visited is a different weight of decision from one
 * nobody had. Both are facts on the row, and both were invisible before this card existed.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({
  setLocationState: vi.fn(),
}));

// The form has its own test; what this file pins is that the map both cards open
// offers it, and as what — a place readers do not see.
vi.mock('../shared/PointCorrection', () => ({
  PointCorrection: ({ place }: { place: { objectName: string; unseen?: string } }) => (
    <div data-testid="correction">{`correcting a place of ${place.objectName}, unseen=${String(place.unseen)}`}</div>
  ),
}));

import {
  WithdrawnCard, AnsweredWithdrawalCard, lineKey, pointTitle, withdrawalStory, wouldReveal,
} from './WithdrawnPoints';
import { setLocationState } from '../../api/curation';
import { AnswerBenchContext, type AnswerRow } from '../../hooks/useReviewAnswer';
import type { ReviewQueueItem } from '../../api/reviewQueue';

const mockedState = setLocationState as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockedState.mockReset();
  mockedState.mockResolvedValue({ locationId: 13211, offeredToReaders: false });
});

type Point = NonNullable<ReviewQueueItem['withdrawn_points']>[number];
type AnsweredPoint = NonNullable<ReviewQueueItem['answered_points']>[number];

/** Bilbao's own withdrawn point, which is the only one the catalogue has. */
function point(over: Partial<Point> = {}): Point {
  return {
    id: 13211,
    placeId: 1289,
    name: null,
    externalRef: 'Q127064',
    missingSince: '2026-08-10T20:03:01.941Z',
    latitude: 43.265974,
    longitude: -2.93785,
    visited: false,
    replacedMetres: null,
    replacedRef: null,
    ...over,
  };
}

/** The queue row that carries it: one venue, one place still offered. */
function item(over: Partial<ReviewQueueItem> = {}): ReviewQueueItem {
  return {
    id: 1592,
    external_id: 'Q127064',
    name: 'Bilbao Fine Arts Museum',
    kind_id: 3,
    kind_name: 'Public art',
    missing_since: null,
    source_membership: 'present',
    existence: 'extant',
    kind: 'withdrawn',
    proposed: null,
    offered_locations: 1,
    withdrawn_points: [point()],
    ...over,
  } as ReviewQueueItem;
}

/** The card under a query client, since every answer on it is a mutation. */
function renderCard(
  over: Partial<ReviewQueueItem> = {},
  onDone: (message?: string) => void = () => {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WithdrawnCard item={item(over)} onDone={onDone} />
    </QueryClientProvider>,
  );
}

describe('the map a withdrawn point opens', () => {
  it('offers the correction, as a place readers do not see', () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'See where it was' }));

    // One mode: the map opens on the form, no button to press first. `unseen:
    // 'withdrawn'` is what makes the form and its outcome say that a moved pin is
    // still shown to nobody until the point is answered "false alarm".
    expect(screen.getByTestId('correction'))
      .toHaveTextContent('correcting a place of Bilbao Fine Arts Museum, unseen=withdrawn');
  });
});

describe('lineKey', () => {
  it('keeps a part line and a point apart when their ids are the same number', () => {
    // A part's line carries its part's place id, a point its own row's: the two
    // id spaces meet, and the card holds both kinds of line side by side.
    const part = point({ id: 7001, recordId: 9101 });
    const lone = point({ id: 7001 });
    expect(lineKey(part)).not.toBe(lineKey(lone));
  });
});

describe('pointTitle', () => {
  it('falls back to the source reference, because most parts have no name', () => {
    // Bilbao's withdrawn point carries only `Q127064`, and 787 of the 788 single-point
    // UNESCO sites carry a component reference. A card headed by the name alone would be
    // headed by nothing at all.
    expect(pointTitle(point())).toContain('Q127064');
    expect(pointTitle(point({ name: 'Waldsiedlung Zehlendorf' }))).toBe('Waldsiedlung Zehlendorf');
  });

  it('says something rather than nothing when neither is there', () => {
    expect(pointTitle(point({ name: null, externalRef: null }))).toBe('An unnamed part');
  });
});

describe('withdrawalStory', () => {
  it('says a part the source offers far away moved rather than went', () => {
    // The difference between a rewritten coordinate and a departure, which is the whole
    // decision — and which a curator would otherwise settle by comparing references.
    expect(withdrawalStory(point({ replacedMetres: 1200 }), 1)).toMatch(/1 km away now/);
    expect(withdrawalStory(point({ replacedMetres: 1200 }), 1)).toMatch(/moved rather than/);
  });

  it('names the number a renumbered part is listed under now (#2182)', () => {
    // Western Tien-Shan's Bashkizilsay area, 1490-013 before and 1490-011 now, 3.5 km on.
    const story = withdrawalStory(point({ externalRef: '1490-013', replacedMetres: 3532, replacedRef: '1490-011' }), 11);
    expect(story).toMatch(/lists this same part as 1490-011 4 km away now/);
  });

  it('says a centimetre is the same place written more precisely, not a move', () => {
    // Bilbao, and 0.01 is what a client actually receives rather than what was measured:
    // the geography distance is 0.01244 m — 1.2 cm, the figure the queue's own comment
    // and `docs/tech/experiences.md` carry — and `replacedMetres` arrives through
    // `round(…, 2)`, so 0.012 would be a value this API cannot send. The cause was a
    // stored latitude rounded to six decimals where a later run wrote 43.265973888. A
    // card calling that a move would be wrong about the only thing it is for.
    const story = withdrawalStory(point({ replacedMetres: 0.01 }), 1);
    expect(story).toMatch(/1 cm from here/);
    expect(story).toMatch(/not a move/);
    expect(story).not.toMatch(/moved rather than/);
  });

  it('gives a move of tens of metres in metres, beside the kilometre case', () => {
    // The arm the map button exists for: 40 m is a move a curator has to answer, 400 km
    // is another, and both come through here. Asserted beside the 1200 and 0.01 cases
    // because those two satisfy the other arms — without this one, deleting the metres
    // line rounds 40 to "0 km" and the card says a part that moved 40 m went nowhere.
    const story = withdrawalStory(point({ replacedMetres: 40 }), 1);
    expect(story).toMatch(/40 m away now/);
    expect(story).toMatch(/moved rather than/);
    expect(story).not.toMatch(/0 km/);
  });

  it('reads metres inside the tolerance as a rewrite, not a move', () => {
    // The band this card actually receives. `026` collapses the pairs the old comparison
    // wrote, but leaves standing any whose old row carries a visit — anywhere up to ten
    // metres, not only Bilbao's centimetre. A source that nudged a pin three metres
    // before the fix produced exactly this, and splitting at one metre told the curator
    // "it moved rather than went" about a rewrite the writer itself now forgives.
    const story = withdrawalStory(point({ replacedMetres: 3 }), 1);
    expect(story).toMatch(/3 m from here/);
    expect(story).toMatch(/not a move/);
    expect(story).not.toMatch(/moved rather than/);
  });

  it('reads the tolerance boundary itself as a rewrite, because ST_DWithin includes it', () => {
    // Ten exactly, which the three-metre case above cannot pin: it survives `<=` turning
    // into `<`, and this does not. The number has to be inclusive on both sides of the
    // product — the writer and migration 026 both ask `ST_DWithin(…, 10)`, which is
    // inclusive — or a pair at exactly ten metres is absorbed by one and called a move
    // by the other.
    const story = withdrawalStory(point({ replacedMetres: 10 }), 1);
    expect(story).toMatch(/10 m from here/);
    expect(story).toMatch(/not a move/);
    expect(story).not.toMatch(/moved rather than/);
  });

  it('says the list is shorter when nothing replaced it', () => {
    expect(withdrawalStory(point({ replacedMetres: null }), 6)).toMatch(/one part shorter/);
  });

  it('says an object with nothing left is on no map at all', () => {
    // Not the same sentence as "one part shorter": an object whose last place went is
    // still listed and now unplaceable, which is worth saying out loud.
    expect(withdrawalStory(point({ replacedMetres: null }), 0)).toMatch(/no map at all/);
  });
});

describe('WithdrawnCard', () => {
  it('offers the three answers, with the one that changes what visitors see set apart', () => {
    renderCard();

    const dropped = screen.getByRole('button', { name: /the source dropped it/i });
    const gone = screen.getByRole('button', { name: /no longer exists/i });
    const falseAlarm = screen.getByRole('button', { name: /false alarm/i });

    // The distinction, not merely the presence: the two answers that leave the point
    // hidden are outlined alike, and the one that puts it back on the map is plain
    // text. Asserted because the title claims it — three identically styled buttons
    // would pass a check that only counts them, and arranging a card as though one
    // answer were the default is a defect no gate can see.
    expect(dropped.className).toMatch(/MuiButton-outlined/);
    expect(gone.className).toMatch(/MuiButton-outlined/);
    expect(falseAlarm.className).toMatch(/MuiButton-text/);
    expect(falseAlarm.className).not.toMatch(/MuiButton-outlined/);
  });

  // What each answer sends, and what it must not send. At the point level the two axes
  // are not interchangeable — `former` leaves the flag standing and hides nothing new,
  // `lost` is the one answer that takes an offered point off every reader-facing read —
  // so a swapped body is a wrong verdict recorded against a real place. It is also the
  // hardest kind to notice, because an answered point appears on no screen (#544). The
  // negative assertions are the half that catches it: two `objectContaining` checks pass
  // for a body carrying both axes.
  it('sends the delisting as a membership verdict, touching neither axis it did not answer', async () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: /the source dropped it/i }));

    await waitFor(() => {
      expect(mockedState).toHaveBeenCalledWith(13211, expect.objectContaining({ membership: 'former' }));
    });
    expect(mockedState.mock.calls[0][1]).not.toHaveProperty('existence');
  });

  it('sends the demolition as an existence verdict, because the source may still list it', async () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: /no longer exists/i }));

    await waitFor(() => {
      expect(mockedState).toHaveBeenCalledWith(13211, expect.objectContaining({ existence: 'lost' }));
    });
    expect(mockedState.mock.calls[0][1]).not.toHaveProperty('membership');
  });

  it('sends the false alarm as restored presence, the one answer that clears the flag', async () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: /false alarm/i }));

    await waitFor(() => {
      expect(mockedState).toHaveBeenCalledWith(13211, expect.objectContaining({ membership: 'present' }));
    });
    expect(mockedState.mock.calls[0][1]).not.toHaveProperty('existence');
  });

  // The wiring, not the wording: `placementNotice` is pinned three ways above, and none of
  // that reaches the page unless the reply is read. This is the line that came apart once
  // — lost against `MissingCard`'s idiom, the one endpoint with nothing after its
  // `client.release()` — and `onDone` is the page's `refresh`, whose first argument *is*
  // the notice, so the two spellings differ by a rendered alert against silence. Paired
  // with the success case, since a notice-always spelling satisfies one of the two.
  it('hands the page the placement failure, so a point in no region is reported', async () => {
    const onDone = vi.fn();
    mockedState.mockResolvedValue({
      locationId: 13211,
      offeredToReaders: true,
      placementFailed: true,
      placementFailedWorldViews: [{ id: 4, name: 'Base layer' }],
    });
    renderCard({}, onDone);

    fireEvent.click(screen.getByRole('button', { name: /false alarm/i }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][0]).toContain('Base layer (world view 4)');
  });

  it('says nothing to the page when the verdict and the placement both landed', async () => {
    const onDone = vi.fn();
    renderCard({}, onDone);

    fireEvent.click(screen.getByRole('button', { name: /the source dropped it/i }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(onDone.mock.calls[0][0]).toBeUndefined();
  });

  it('carries the card the curator was looking at, so a moved question is refused', async () => {
    // The whole stale-card guard is this constant. Drifted, every answer 409s in
    // production while every mocked test here stays green — so the values are pinned
    // rather than the presence of the key.
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: /the source dropped it/i }));

    await waitFor(() => {
      expect(mockedState).toHaveBeenCalledWith(13211, expect.objectContaining({
        expected: { membership: 'present', existence: 'extant', flagged: true },
      }));
    });
  });

  it('says when somebody had been there', () => {
    renderCard({ withdrawn_points: [point({ visited: true })] });

    // The visit survives either answer (ADR-0022) and the card has to say so, or the
    // careful answer is the one that looks destructive.
    expect(screen.getByText(/record is kept whatever you answer/i)).toBeInTheDocument();
  });

  it('says nothing about visits when nobody had been there', () => {
    renderCard();

    expect(screen.queryByText(/record is kept/i)).not.toBeInTheDocument();
  });

  it('counts the parts waiting when more than one went in the same run', () => {
    renderCard({
      offered_locations: 5,
      withdrawn_points: [point(), point({ id: 13212, externalRef: '1239-006' })],
    });

    expect(screen.getByText(/2 of its parts are waiting/i)).toBeInTheDocument();
  });

  it('says the response and the card disagree rather than showing an empty decision', () => {
    // A row reaches this kind because a point was flagged, so an empty list is a bug —
    // and silence would read as "nothing to decide", which is the one answer this screen
    // must never give by accident.
    renderCard({ withdrawn_points: [] });

    expect(screen.getByText(/Reload the page/i)).toBeInTheDocument();
  });
});

/**
 * Tests for the answered half: a verdict standing on a point, and the way back from it.
 *
 * What is worth pinning is the promise the card makes before a click, because a point is
 * hidden by two independent axes and one taken back does not always reveal it — a card
 * saying "puts it back on the map" over an answer that leaves it hidden would be wrong
 * about the only thing the curator is deciding. And that a take-back sends the row as the
 * card is showing it, since that comparison is what stops one undoing a verdict its
 * author never saw.
 */
describe('an answered withdrawal', () => {
  /** The same Bilbao point, one verdict later: the source dropped it, flag standing. */
  function answered(over: Partial<AnsweredPoint> = {}): AnsweredPoint {
    return {
      id: 13211,
      placeId: 1289,
      recordId: null,
      name: null,
      externalRef: 'Q127064',
      missingSince: '2026-08-10T20:03:01.941Z',
      latitude: 43.265974,
      longitude: -2.93785,
      sourceMembership: 'former',
      existence: 'extant',
      decidedAt: '2026-08-15T09:12:00.000Z',
      note: null,
      decidedBy: 'Nikolay',
      visited: false,
      ...over,
    };
  }

  function renderAnswered(
    points: AnsweredPoint[],
    onDone: (message?: string) => void = () => {},
  ) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <AnsweredWithdrawalCard
          item={item({ kind: 'withdrawn-answered', withdrawn_points: null, answered_points: points })}
          onDone={onDone}
        />
      </QueryClientProvider>,
    );
  }

  it('offers a way back from each verdict that stands, and only those', () => {
    // The two are independent claims — one about the source's list, one about the world —
    // so a card offering both on a point carrying one would invite an answer to a
    // question nobody asked, in the shape the endpoint answers 409 to.
    renderAnswered([answered()]);

    expect(screen.getByRole('button', { name: /it is still listed/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /it does still exist/i })).not.toBeInTheDocument();
  });

  it('offers both where both stand, and promises the map back from neither', () => {
    // A point recorded delisted *and* gone: taking either back leaves the other holding
    // it, so both sentences have to say so. This is the case a single "put it back"
    // button gets wrong on both counts.
    renderAnswered([answered({ existence: 'lost' })]);

    expect(screen.getByRole('button', { name: /it is still listed/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /it does still exist/i })).toBeInTheDocument();
    expect(screen.getAllByText(/stays hidden/i)).toHaveLength(2);
    expect(screen.queryByText(/puts it back on the map/i)).not.toBeInTheDocument();
  });

  it('promises the map back where the take-back is the last thing holding it', () => {
    renderAnswered([answered()]);

    expect(screen.getByText(/puts it back on the map/i)).toBeInTheDocument();
  });

  it('reveals a lost point whose flag a run has already cleared', () => {
    // The case a flag-only reading gets wrong: the source offered the point again and the
    // writer's `returned` arm cleared `missing_since`, so nothing but the `lost` verdict
    // is hiding it and taking that back puts it straight back on the map.
    renderAnswered([answered({ sourceMembership: 'present', existence: 'lost', missingSince: null })]);

    expect(screen.getByText(/puts it back on the map/i)).toBeInTheDocument();
  });

  it('sends the row as the card is showing it, so a stale card collides', () => {
    renderAnswered([answered()]);
    fireEvent.click(screen.getByRole('button', { name: /it is still listed/i }));

    return waitFor(() => expect(mockedState).toHaveBeenCalledWith(13211, expect.objectContaining({
      membership: 'present',
      expected: { membership: 'former', existence: 'extant', flagged: true },
    })));
  });

  it('says how many it is not showing, because this list only grows', () => {
    // A point enters when it is answered and leaves only if the verdict is taken back, so
    // an object worked through over months holds more than a card should show. A list
    // quietly standing for the rest is the failure the counted `contents` card avoids.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AnsweredWithdrawalCard
          item={item({
            kind: 'withdrawn-answered',
            withdrawn_points: null,
            answered_points: [answered()],
            answered_points_total: 93,
          })}
          onDone={() => {}}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText(/1 most recently answered of 93/)).toBeInTheDocument();
  });

  it('says nothing about a cap that did not cut anything', () => {
    renderAnswered([answered()]);

    expect(screen.queryByText(/most recently answered of/)).not.toBeInTheDocument();
  });

  it('says when it was answered and by whom, and does not invent a name', () => {
    // The log is scoped per region, so a verdict from a region this curator does not
    // cover comes back with no name. "a curator" is the honest form of that: somebody
    // decided, and who is not this reader's to see.
    const { rerender } = renderAnswered([answered({ note: 'delisted in run 64' })]);
    expect(screen.getByText(/by Nikolay/)).toBeInTheDocument();
    expect(screen.getByText(/delisted in run 64/)).toBeInTheDocument();

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={client}>
        <AnsweredWithdrawalCard
          item={item({
            kind: 'withdrawn-answered',
            withdrawn_points: null,
            answered_points: [answered({ decidedBy: null })],
          })}
          onDone={() => {}}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/by a curator/)).toBeInTheDocument();
  });
});

describe('wouldReveal', () => {
  const base = {
    id: 1, placeId: 1, recordId: null, name: null, externalRef: null, latitude: null, longitude: null,
    decidedAt: null, note: null, decidedBy: null, visited: false,
  };

  it('keeps a point hidden while the other axis still holds it', () => {
    // `offeredLocationSql` is two terms, and the flag only clears where both axes come
    // out clean — so undoing one of two verdicts moves nothing a reader can see.
    const both = { ...base, sourceMembership: 'former' as const, existence: 'lost' as const, missingSince: 'x' };
    expect(wouldReveal(both, 'membership')).toBe(false);
    expect(wouldReveal(both, 'existence')).toBe(false);
  });

  it('reveals a point once nothing is left holding it', () => {
    const former = { ...base, sourceMembership: 'former' as const, existence: 'extant' as const, missingSince: 'x' };
    expect(wouldReveal(former, 'membership')).toBe(true);
  });

  it('reveals a lost point whose flag is already clear, where the flag rule alone would not', () => {
    // The combination the endpoint's own comment names: `former` inherited, so the answer
    // does not clear the flag — but the flag is NULL already, so the point becomes
    // visible and the verdict is a placement event.
    const returned = { ...base, sourceMembership: 'former' as const, existence: 'lost' as const, missingSince: null };
    expect(wouldReveal(returned, 'existence')).toBe(true);
  });
});

/**
 * The answer shows at once that it was taken (#2718): the pressed button works, the
 * card's other answers wait, and a refusal comes back as one line on the card.
 */
describe('an answer to a withdrawn point, while it is sent', () => {
  function fakeStage() {
    return {
      stepAside: vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null })),
      saved: vi.fn(), refused: vi.fn(),
      refusalFor: vi.fn(() => null), clearRefusal: vi.fn(),
    };
  }

  function onBench(over: Partial<ReviewQueueItem>, stage: ReturnType<typeof fakeStage>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <AnswerBenchContext.Provider value={{ row: { key: 'withdrawn:1592', id: 1592, name: 'Bilbao Fine Arts Museum' }, stage }}>
          <WithdrawnCard item={item(over)} onDone={() => {}} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
  }

  it('marks the pressed answer as working and holds the others', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    renderCard();

    const dropped = screen.getByRole('button', { name: /the source dropped it/i });
    fireEvent.click(dropped);

    await waitFor(() => expect(dropped).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: /no longer exists/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /false alarm/i })).toBeDisabled();
  });

  it('says on the card why an answer was not saved, and tells the page nothing', async () => {
    mockedState.mockRejectedValue(new Error('This point has changed since the card was drawn.'));
    const onDone = vi.fn();
    renderCard({}, onDone);

    fireEvent.click(screen.getByRole('button', { name: /no longer exists/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This point has changed since the card was drawn.');
    expect(screen.getByRole('button', { name: /no longer exists/i })).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('steps the card aside where its one point is answered', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench({}, stage);

    fireEvent.click(screen.getByRole('button', { name: /no longer exists/i }));

    await waitFor(() => expect(stage.stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 1592 }), 'Recorded as lost'));
  });

  it('keeps the card standing while another of its points is still asked', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench({ withdrawn_points: [point(), point({ id: 13212, externalRef: 'Q127065' })] }, stage);

    const [first] = screen.getAllByRole('button', { name: /the source dropped it/i });
    fireEvent.click(first);

    await waitFor(() => expect(first).toHaveAttribute('aria-busy', 'true'));
    expect(stage.stepAside).not.toHaveBeenCalled();
  });
});

describe('a take-back of an answered withdrawal, while it is sent', () => {
  const answeredPoint: AnsweredPoint = {
    id: 13211, placeId: 1289, recordId: null, name: null, externalRef: 'Q127064', missingSince: '2026-08-10T20:03:01.941Z',
    latitude: 43.265974, longitude: -2.93785, sourceMembership: 'former', existence: 'lost',
    decidedAt: '2026-08-15T09:12:00.000Z', note: null, decidedBy: 'Nikolay', visited: false,
  };

  function renderAnswered(onDone: (message?: string) => void = () => {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <AnsweredWithdrawalCard
          item={item({ kind: 'withdrawn-answered', withdrawn_points: null, answered_points: [answeredPoint] })}
          onDone={onDone}
        />
      </QueryClientProvider>,
    );
  }

  it('marks the pressed take-back as working and holds the other', async () => {
    mockedState.mockImplementation(() => new Promise(() => {}));
    renderAnswered();

    const listed = screen.getByRole('button', { name: /it is still listed/i });
    fireEvent.click(listed);

    await waitFor(() => expect(listed).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: /it does still exist/i })).toBeDisabled();
  });

  it('says on the card why a take-back was not saved', async () => {
    mockedState.mockRejectedValue(new Error('This point has changed since the card was drawn.'));
    const onDone = vi.fn();
    renderAnswered(onDone);

    fireEvent.click(screen.getByRole('button', { name: /it does still exist/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This point has changed since the card was drawn.');
    expect(onDone).not.toHaveBeenCalled();
  });
});
