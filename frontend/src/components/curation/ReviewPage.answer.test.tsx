/**
 * An answer on the review page, as the curator sees it from the press on (#2718): the card
 * steps aside at once under a quiet line naming the answer, the counts drop, the next card
 * opens, and a refusal brings the card back with its reason. The server is held unanswered
 * here, which is the whole point: none of this waits for it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent, act, within } from '@testing-library/react';

vi.mock('../../utils/queryInvalidation', () => ({
  invalidateExperiences: vi.fn(),
}));

const { mockedFetch } = vi.hoisted(() => ({ mockedFetch: vi.fn() }));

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
}));
vi.mock('../../api/experiences', () => ({
  fetchExperience: vi.fn(),
}));

import { setExperienceState } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { ApiError } from '../../api/fetchUtils';
import { shaped, renderQueue, openRow, at, MISSING } from './reviewQueueFixtures';

const mockedState = setExperienceState as unknown as ReturnType<typeof vi.fn>;
const THREE = [77, 78, 79].map(id => ({ ...MISSING, id, name: `Site ${id}` }));

/** The Questions tab's count, as the tab draws it. */
function questionsCount(): string {
  return within(screen.getByRole('tab', { name: /Questions/ })).getByText(/^\d/).textContent ?? '';
}

/** The quiet line an answer stepped aside under, if any: the page has other live regions. */
function asideLine(): HTMLElement | undefined {
  return screen.queryAllByRole('status').find(element => element.textContent?.includes(' · '));
}

/** A call the test answers when it chooses. */
function held<T>() {
  let settle!: { resolve: (value: T) => void; reject: (error: unknown) => void };
  const promise = new Promise<T>((resolve, reject) => { settle = { resolve, reject }; });
  return { promise, ...settle };
}

describe('an answer on the review page', () => {
  beforeEach(() => {
    mockedFetch.mockReset().mockResolvedValue({ missing: THREE, limit: 25 });
    mockedState.mockReset();
  });

  it('steps the card aside at the press, drops the count and opens the next card', async () => {
    const call = held<unknown>();
    mockedState.mockReturnValue(call.promise);
    renderQueue();
    await openRow(/Site 78/);
    expect(questionsCount()).toBe('3');

    fireEvent.click(await screen.findByRole('button', { name: /former/i }));

    // The server has not answered, and the card is already aside.
    await waitFor(() => expect(asideLine()).toBeDefined());
    expect(asideLine()).toHaveTextContent('Recorded as former · Site 78, saving');
    expect(await screen.findByRole('heading', { name: /Site 79/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Site 78/ })).toBeNull();
    expect(questionsCount()).toBe('2');
    await waitFor(() => expect(at()).toBe('/review?row=missing:79'));

    // Once the server says yes, a tick; once the queue is read again without the row, it goes.
    mockedFetch.mockResolvedValue({ missing: [THREE[0], THREE[2]], limit: 25 });
    await act(async () => { call.resolve({ experienceId: 78 }); });
    await waitFor(() => expect(asideLine()).toBeUndefined());
    expect(questionsCount()).toBe('2');
  });

  it('brings a refused card back, open, with the reason on it and the count restored', async () => {
    const call = held<unknown>();
    mockedState.mockReturnValue(call.promise);
    renderQueue();
    await openRow(/Site 78/);
    fireEvent.click(await screen.findByRole('button', { name: /former/i }));
    expect(await screen.findByRole('heading', { name: /Site 79/ })).toBeInTheDocument();

    await act(async () => {
      call.reject(new ApiError('Another curator answered this card a moment ago.', 409,
        'Another curator answered this card a moment ago.', undefined));
    });

    expect(await screen.findByRole('heading', { name: /Site 78/ })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved. Another curator answered this card a moment ago.');
    expect(asideLine()).toBeUndefined();
    expect(questionsCount()).toBe('3');
    await waitFor(() => expect(at()).toBe('/review?row=missing:78'));
    // Its answers are live again.
    expect(screen.getByRole('button', { name: /former/i })).toBeEnabled();
  });

  it('never brings an answered card back when a later answer\u2019s read cancels its own', async () => {
    mockedState.mockResolvedValue({ experienceId: 0 });
    // As the real one does: an answer invalidates the queue, which cancels a read in flight.
    vi.mocked(invalidateExperiences).mockImplementation(client => {
      void client.invalidateQueries({ queryKey: queryKeys.curation.reviewQueueAll });
    });
    renderQueue();
    await openRow(/Site 77/);
    // From here every read of the queue waits until the test lets it land.
    const reads: Array<(value: unknown) => void> = [];
    mockedFetch.mockImplementation(() => new Promise(resolve => { reads.push(resolve); }));

    fireEvent.click(await screen.findByRole('button', { name: /former/i }));
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    expect(await screen.findByRole('heading', { name: /Site 78/ })).toBeInTheDocument();
    const before = reads.length;
    fireEvent.click(await screen.findByRole('button', { name: /former/i }));
    // The second answer's read replaces the first's, which lands nothing.
    await waitFor(() => expect(reads.length).toBeGreaterThan(before));

    expect(screen.queryByRole('button', { name: /Site 77/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Site 78/ })).toBeNull();
    expect(questionsCount()).toBe('1');

    await act(async () => { reads.forEach(land => land({ missing: [THREE[2]], limit: 25 })); });
    await waitFor(() => expect(asideLine()).toBeUndefined());
    expect(screen.queryByRole('button', { name: /Site 77/ })).toBeNull();
    expect(questionsCount()).toBe('1');
  });

  it('lets no Show more cancel an answer\u2019s read, so its line goes when the read lands', async () => {
    mockedState.mockResolvedValue({ experienceId: 0 });
    vi.mocked(invalidateExperiences).mockImplementation(client => {
      void client.invalidateQueries({ queryKey: queryKeys.curation.reviewQueueAll });
    });
    mockedFetch.mockResolvedValue({ missing: THREE, limit: 3, total: 4, paging: { nextCursor: 'C-2' } });
    renderQueue();
    await openRow(/Site 77/);
    expect(screen.getByRole('button', { name: /Show more/ })).toBeEnabled();
    const reads: Array<(value: unknown) => void> = [];
    mockedFetch.mockImplementation(() => new Promise(resolve => { reads.push(resolve); }));

    fireEvent.click(await screen.findByRole('button', { name: /former/i }));
    await waitFor(() => expect(reads.length).toBeGreaterThan(0));
    // Pressed now, it would cancel the read and add a page to the pages from before the answer.
    expect(screen.getByRole('button', { name: /Show more/ })).toBeDisabled();

    await act(async () => {
      reads.forEach(land => land({ missing: THREE.slice(1), limit: 3, total: 3, paging: { nextCursor: 'C-2' } }));
    });
    await waitFor(() => expect(asideLine()).toBeUndefined());
    expect(screen.queryByRole('button', { name: /Site 77/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Show more/ })).toBeEnabled();
  });

  it('hands the focus of the answer pressed to the bench, and lets the next card take no click at once', async () => {
    mockedState.mockReturnValue(held<unknown>().promise);
    renderQueue();
    await openRow(/Site 78/);
    const former = await screen.findByRole('button', { name: /former/i });
    former.focus();
    fireEvent.click(former);

    expect(await screen.findByRole('heading', { name: /Site 79/ })).toBeInTheDocument();
    // The answered card's button is gone; the focus is on the bench that holds the next card.
    expect(former).not.toBeInTheDocument();
    const bench = document.activeElement as HTMLElement;
    await waitFor(() => expect(bench).toHaveAttribute('tabindex', '-1'));
    expect(bench).toContainElement(screen.getByRole('heading', { name: /Site 79/ }));
    // For a moment the next card ignores the pointer: a double click answers one card, not two.
    expect(bench).toHaveAttribute('data-settling', 'true');
    await waitFor(() => expect(bench).not.toHaveAttribute('data-settling'));
  });

  it('keeps the line of the last question answered above the empty list', async () => {
    mockedFetch.mockResolvedValue({ missing: [THREE[0]], limit: 25 });
    mockedState.mockReturnValue(held<unknown>().promise);
    renderQueue();
    await openRow(/Site 77/);
    fireEvent.click(await screen.findByRole('button', { name: /former/i }));

    expect(await screen.findByText(/Nothing waiting/)).toBeInTheDocument();
    expect(asideLine()).toHaveTextContent('Recorded as former · Site 77, saving');
  });

  it('says a call the server never answered in plain words', async () => {
    // A refusal that came with no sentence, from a network that never answered.
    const call = held<unknown>();
    mockedState.mockReturnValue(call.promise);
    renderQueue();
    await openRow(/Site 78/);
    fireEvent.click(await screen.findByRole('button', { name: /former/i }));
    await act(async () => { call.reject(new TypeError('Failed to fetch')); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. The server did not answer. Try again.');
  });
});
