/**
 * A run asks about an offered place with nothing to see (#1770). Eboracum,
 * Roman York, is offered by Archaeology with no witness vouching for it, and
 * Jev reads it, sure, as not one place. The card says what vouched and what
 * did not, and its two answers send the membership it asks about.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', () => ({ answerVisitQuestion: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: false }) }));

import { answerVisitQuestion } from '../../api/curation';
import { VisitQuestionCard, witnessLines } from './VisitQuestionCard';
import { AnswerBenchContext, type AnswerRow } from '../../hooks/useReviewAnswer';

const mockedAnswer = answerVisitQuestion as unknown as ReturnType<typeof vi.fn>;

const EBORACUM = {
  id: 9771, external_id: 'Q958954', name: 'Eboracum', kind_name: 'Archaeology', kind: 'visit-question',
  membership_id: 9790, proposed: null,
  visit_question: { witnesses: [], reading: 'not-a-place', confidence: 0.9, askedAt: '2026-10-21T03:37:58Z' },
} as unknown as ReviewQueueItem;

function show(items: ReviewQueueItem[], onDone = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VisitQuestionCard items={items} onDone={onDone} />
    </QueryClientProvider>,
  );
  return onDone;
}

describe('an offered place with nothing to see', () => {
  beforeEach(() => mockedAnswer.mockReset());

  it("says no witness vouched, what each lacked, Jev's reading and the suggested refusal", () => {
    show([EBORACUM]);
    expect(screen.getByText('None of the four witnesses says a visitor goes here.')).toBeTruthy();
    expect(screen.getByText(/^Missing: no travel guide lists it; too few photographs/)).toBeTruthy();
    expect(screen.getByText("Jev reads it as not a place: a culture, a kingdom, a period, an institution or a city's ancient name")).toBeTruthy();
    expect(screen.queryByText(/90 %/)).toBeNull();
    expect(screen.getByText('Suggested: refuse it from Archaeology.')).toBeTruthy();
  });

  it('refuses it from the kind, sending the membership', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9771, membershipId: 9790, answer: 'refused', admission: 'refused' });
    const onDone = show([EBORACUM]);
    fireEvent.click(screen.getByRole('button', { name: 'Refuse from Archaeology' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9771, {
      decision: 'refuse', membershipId: 9790, note: undefined,
    }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Eboracum: out of Archaeology, in the kept-out list'));
  });

  it('keeps it', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 9771, membershipId: 9790, answer: 'kept', admission: 'admitted' });
    const onDone = show([EBORACUM]);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Eboracum: kept in Archaeology'));
  });
});

describe("a travel guide's yes (#2520)", () => {
  it('opens the Wikivoyage articles that use the place\'s item', () => {
    const lupanar = {
      ...EBORACUM, name: 'Lupanar',
      visit_question: { ...EBORACUM.visit_question!, witnesses: ['guide'] },
    } as unknown as ReviewQueueItem;
    show([lupanar]);
    const guide = screen.getByRole('button', { name: /^a travel guide lists it, the Wikivoyage articles about Lupanar$/ });
    expect(guide).toHaveAttribute('aria-haspopup', 'dialog');
    expect(guide.closest('p')).toHaveTextContent('One witness of four says a visitor goes here: a travel guide lists it');
  });
});

describe('the witness lines', () => {
  it('name the one witness found and the three missing', () => {
    expect(witnessLines(['guide'])).toEqual({
      found: 'a travel guide lists it',
      missing: 'too few photographs were taken there; '
        + 'Wikidata gives no heritage listing, opening hours, visitor count or website; '
        + 'the map marks nothing standing there',
    });
  });
});

/**
 * The answer shows at once that it was taken (#2718): the pressed button works, the
 * card's other answer waits, and a refusal comes back as one line on the card.
 */
describe('an answer, while it is sent', () => {
  // In braces: a function returned from beforeEach is run as its teardown, and this mock never settles.
  beforeEach(() => { mockedAnswer.mockReset(); });

  function fakeStage() {
    return {
      stepAside: vi.fn((row: AnswerRow, said: string) => ({ id: 1, row, said, saved: false, savedMark: null })),
      saved: vi.fn(), refused: vi.fn(),
      refusalFor: vi.fn(() => null), clearRefusal: vi.fn(),
    };
  }

  function onBench(items: ReviewQueueItem[], stage: ReturnType<typeof fakeStage>) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AnswerBenchContext.Provider value={{ row: { key: 'visit-question:9771', id: 9771, name: 'Eboracum' }, stage }}>
          <VisitQuestionCard items={items} onDone={() => {}} />
        </AnswerBenchContext.Provider>
      </QueryClientProvider>,
    );
  }

  it('marks the pressed answer as working and holds the other', async () => {
    mockedAnswer.mockImplementation(() => new Promise(() => {}));
    show([EBORACUM]);

    const pressed = screen.getByRole('button', { name: 'Refuse from Archaeology' });
    fireEvent.click(pressed);

    await waitFor(() => expect(pressed).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeDisabled();
  });

  it('says on the card why an answer was not saved, and tells the page nothing', async () => {
    mockedAnswer.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    const onDone = show([EBORACUM]);

    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeEnabled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('steps a one-kind card aside under the answer given', async () => {
    mockedAnswer.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench([EBORACUM], stage);

    fireEvent.click(screen.getByRole('button', { name: 'Refuse from Archaeology' }));

    await waitFor(() => expect(stage.stepAside).toHaveBeenCalledWith(expect.objectContaining({ id: 9771 }), 'Refused'));
  });

  it('keeps a card of two kinds standing, since the other kind is still asked', async () => {
    mockedAnswer.mockImplementation(() => new Promise(() => {}));
    const stage = fakeStage();
    onBench([EBORACUM, { ...EBORACUM, membership_id: 97901, kind_name: 'Public art' } as ReviewQueueItem], stage);

    const [pressed] = screen.getAllByRole('button', { name: /^Refuse/ });
    fireEvent.click(pressed);

    await waitFor(() => expect(pressed).toHaveAttribute('aria-busy', 'true'));
    expect(stage.stepAside).not.toHaveBeenCalled();
  });
});

/**
 * A place Jev reads as gone (#3085): the Statue of Francisco Franco in Melilla,
 * removed in 2021, offered by Public art and Monuments & memorials. The card
 * asks once whether it is gone and when, and suggests no refusal.
 */
describe('an offered place Jev reads as gone', () => {
  const FRANCO = {
    ...EBORACUM, id: 7377, external_id: 'Q47538757', name: 'Statue of Francisco Franco', kind_name: 'Public art',
    membership_id: 7401, visit_question: { witnesses: ['formal'], reading: 'gone', confidence: 0.94, askedAt: '2026-12-16T11:10:00Z' },
  } as unknown as ReviewQueueItem;
  const MONUMENTS = { ...FRANCO, kind_name: 'Monuments & memorials', membership_id: 7402 } as unknown as ReviewQueueItem;

  const knowFrom = (reason: RegExp) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How do you know?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: reason }));
  };

  beforeEach(() => mockedAnswer.mockReset());

  it('asks once for the place whether it is gone, and suggests no refusal', () => {
    show([FRANCO, MONUMENTS]);
    expect(screen.getAllByRole('heading', { name: 'Is Statue of Francisco Franco gone?' })).toHaveLength(1);
    expect(screen.getByText(/Jev reads it as a place that stood and is gone/)).toBeTruthy();
    expect(screen.queryByText(/Suggested: refuse/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Refuse from/ })).toBeNull();
  });

  it('sends gone since the year typed, with its reason, and says where the place went', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 7377, membershipId: 7401, answer: 'gone', admission: 'admitted' });
    const onDone = show([FRANCO]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, gone' }));
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2021' } });
    knowFrom(/rule missed it/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: gone since 2021' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(7377, {
      decision: 'gone', membershipId: 7401, reasonCode: 'missing-from-rule',
      until: { year: 2021, month: null, day: null }, ending: null,
    }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Statue of Francisco Franco: gone, under "No longer there"'));
  });

  it('sends still there with its own reason, and no day', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 7377, membershipId: 7401, answer: 'stands', admission: 'admitted' });
    show([FRANCO]);
    fireEvent.click(screen.getByRole('button', { name: 'No, still there' }));
    expect(screen.queryByLabelText('Gone since')).toBeNull();
    knowFrom(/never gone/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: still there' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(7377, {
      decision: 'stands', membershipId: 7401, reasonCode: 'never-gone',
    }));
  });

  it('sends the words under Other and the note both, so neither is lost', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 7377, membershipId: 7401, answer: 'stands', admission: 'admitted' });
    show([FRANCO]);
    fireEvent.click(screen.getByRole('button', { name: 'No, still there' }));
    knowFrom(/^Other/);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('A few words'), { target: { value: 'seen on a street photo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Calle Plaza, 2024' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save: still there' }));

    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(7377, {
      decision: 'stands', membershipId: 7401, reasonCode: 'other', note: 'seen on a street photo — Calle Plaza, 2024',
    }));
  });
});
