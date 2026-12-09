/**
 * Jev's reading of which kind an arriving place belongs to (#2342), on places
 * of the monuments-category entrance's candidates (#2171): Wewelsburg read as
 * a castle, the Cellular Jail as a historical site, a highway as no kind, and
 * the Monument to the Battle of the Nations as the monument it arrives as.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ suggestKind: vi.fn(), answerPlannedKind: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: false }) }));

import { answerPlannedKind, suggestKind } from '../../api/curation';
import { KindReadingLine, suggestedKindOf } from './KindReadingLine';
import { queryKeys } from '../../api/queryKeys';

const mockedSuggest = vi.mocked(suggestKind);
const mockedAnswer = vi.mocked(answerPlannedKind);
const MONUMENTS = 6;

function renderLine(id: number, name: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <KindReadingLine experienceId={id} name={name} arrivingKindId={MONUMENTS} />
    </QueryClientProvider>,
  );
}

const planned = (belongs: boolean | null) => ({
  configured: true,
  suggestion: {
    reading: 'planned' as const, kind: null, confidence: 0.95,
    plannedKind: { slug: 'historical-sites', name: 'Historical sites', issue: 1820, belongs },
  },
});

beforeEach(() => {
  mockedSuggest.mockReset();
  mockedAnswer.mockReset();
});

describe("Jev's reading of an arriving place's kind", () => {
  it('names a live kind in words, with no control of its own', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestion: { reading: 'live', kind: { id: 7, name: 'Towers', held: null }, plannedKind: null, confidence: 0.92 },
    });

    renderLine(55216, 'Denny Chimes');

    expect(await screen.findByText('Jev reads this as Towers')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['offered', 'it is in Public art already'],
    ['arriving', 'it is arriving in Public art too'],
    ['kept_out', 'it was kept out of Public art earlier'],
  ] as const)('says where the place stands in a kind it holds (%s), and offers no move', async (held, words) => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestion: { reading: 'live', kind: { id: 3, name: 'Public art', held }, plannedKind: null, confidence: 0.95 },
    });

    renderLine(55102, 'Spire of Dublin');

    expect(await screen.findByText(words, { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names a planned kind with its issue, and records whether the place belongs there', async () => {
    mockedSuggest.mockResolvedValueOnce(planned(null)).mockResolvedValueOnce(planned(true));
    mockedAnswer.mockResolvedValue({ experienceId: 54996, plannedKind: 'historical-sites', belongs: true });

    renderLine(54996, 'Cellular Jail');

    expect(await screen.findByText('Jev reads this as Historical sites, a kind not built yet, issue #1820'))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'It belongs there' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(54996, { plannedKind: 'historical-sites', belongs: true }));
    expect(await screen.findByText(/You said it belongs there; it is listed for when Historical sites is built/))
      .toBeInTheDocument();
  });

  it('says no kind fits where Jev is sure, and draws nothing where it is not (#2703)', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true, suggestion: { reading: 'none', kind: null, plannedKind: null, confidence: 0.91 },
    });
    renderLine(55211, 'Saskatchewan Highway 2');
    expect(await screen.findByText('Jev reads this as no kind of the catalogue, built or planned')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws nothing where Jev is not sure', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true, suggestion: { reading: 'none', kind: null, plannedKind: null, confidence: 0.42 },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderLine(55212, 'Saskatchewan Highway 2', client);
    // Judged on the answer, not while it is asked.
    const key = queryKeys.experience.kindSuggestion(55212, 'Saskatchewan Highway 2');
    await waitFor(() => expect(client.getQueryState(key)?.status).toBe('success'));
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('draws nothing where Jev names the kind the place is arriving in', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestion: { reading: 'live', kind: { id: MONUMENTS, name: 'Monuments & memorials', held: 'arriving' }, plannedKind: null, confidence: 0.79 },
    });

    renderLine(54971, 'Monument to the Battle of the Nations');

    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledWith(54971));
    expect(screen.queryByRole('note')).toBeNull();
  });
});

/**
 * A yes or no on a planned kind shows at once that it was taken (#2718), and a refusal
 * comes back as one line under the reading. It moves no question, so the queue is not
 * read again: only the stored reading is.
 */
describe('an answer about a planned kind, while it is sent', () => {
  it('marks the pressed answer as working and holds the other', async () => {
    mockedSuggest.mockResolvedValue(planned(null));
    mockedAnswer.mockImplementation(() => new Promise(() => {}));
    renderLine(54996, 'Cellular Jail');

    const yes = await screen.findByRole('button', { name: 'It belongs there' });
    fireEvent.click(yes);

    await waitFor(() => expect(yes).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('button', { name: 'It does not' })).toBeDisabled();
  });

  it('says under the reading why an answer was not saved', async () => {
    mockedSuggest.mockResolvedValue(planned(null));
    mockedAnswer.mockRejectedValue(new Error('This place has changed since the card was drawn.'));
    renderLine(54996, 'Cellular Jail');

    fireEvent.click(await screen.findByRole('button', { name: 'It does not' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. This place has changed since the card was drawn.');
    expect(screen.getByRole('button', { name: 'It does not' })).toBeEnabled();
  });

  it('reads the stored reading again, and not the queue', async () => {
    mockedSuggest.mockResolvedValue(planned(null));
    mockedAnswer.mockResolvedValue({ experienceId: 54996, plannedKind: 'historical-sites', belongs: false });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    renderLine(54996, 'Cellular Jail', client);

    fireEvent.click(await screen.findByRole('button', { name: 'It does not' }));

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.experience.kindSuggestion(54996, 'Cellular Jail') }));
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});

describe('the kind "Another kind ▾" opens with', () => {
  const live = (id: number, held: 'offered' | 'arriving' | 'kept_out' | null, confidence = 0.92) =>
    ({ reading: 'live' as const, kind: { id, name: 'Towers', held }, plannedKind: null, confidence });

  it('is the live kind Jev names, where the form can offer it', () => {
    expect(suggestedKindOf(live(7, null), MONUMENTS)).toBe(7);
  });

  it('is none for the arriving kind, a kind the place holds, a planned kind, no reading or no kind', () => {
    expect(suggestedKindOf(live(MONUMENTS, null), MONUMENTS)).toBeUndefined();
    expect(suggestedKindOf(live(7, 'offered'), MONUMENTS)).toBeUndefined();
    expect(suggestedKindOf(planned(null).suggestion, MONUMENTS)).toBeUndefined();
    expect(suggestedKindOf(null, MONUMENTS)).toBeUndefined();
    expect(suggestedKindOf({ reading: 'none', kind: null, plannedKind: null, confidence: 0.42 }, MONUMENTS)).toBeUndefined();
  });

  it('is none where Jev is not sure, as the line draws nothing then (#2703)', () => {
    expect(suggestedKindOf(live(7, null, 0.82), MONUMENTS)).toBeUndefined();
  });
});
