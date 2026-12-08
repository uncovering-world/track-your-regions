import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MovedRegionVisit } from '../api/visited';

const fetchMoved = vi.fn();
const answer = vi.fn();
vi.mock('../api/visited', () => ({
  fetchMovedRegionVisits: () => fetchMoved(),
  answerMovedRegionVisit: (...args: unknown[]) => answer(...args),
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 7 } }) }));

const { MovedVisitCards } = await import('./MovedVisitCards');

/** Tuscany, divided in three in the Wikivoyage view: the tick now on Central Italy. */
const tuscany = (offers: Array<[number, string]>): MovedRegionVisit => ({
  regionId: 20, regionName: 'Central Italy', worldViewId: 2, worldViewName: 'Wikivoyage Regions',
  formerRegionName: 'Tuscany', change: { act: 'deleted', decidedAt: '2026-12-08T10:00:00Z' },
  offers: offers.map(([id, name]) => ({ id, name })), markedAt: '2026-12-03T09:00:00Z', notes: 'Val d\'Orcia',
  trips: [{ year: 2015, month: null, day: null }],
});
const THREE: Array<[number, string]> = [[21, 'Maremma'], [22, 'Metropolitan Florence'], [23, 'Siena']];

function renderCards(regionIds: number[] | null = null) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MovedVisitCards worldViewId={2} regionIds={regionIds} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMoved.mockReset();
  answer.mockReset();
  answer.mockResolvedValue({ ticked: 2 });
});

describe('a tick an edit moved', () => {
  it('says what happened and asks, with Save asleep until a region is picked', async () => {
    fetchMoved.mockResolvedValue([tuscany(THREE)]);
    renderCards();

    expect(await screen.findByText('Your visit to Tuscany')).toBeInTheDocument();
    expect(screen.getByText(/^Tuscany was divided in three on .+\. For now your visit counts as somewhere in Central Italy\.$/)).toBeInTheDocument();
    expect(screen.getByText('Which were you in?')).toBeInTheDocument();
    expect(screen.getByText('Your trip and your note stay with the visit.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('records the regions picked, with a check mark on each', async () => {
    fetchMoved.mockResolvedValue([tuscany(THREE)]);
    renderCards();

    fireEvent.click(await screen.findByRole('button', { name: 'Siena' }));
    fireEvent.click(screen.getByRole('button', { name: 'Maremma' }));
    expect(screen.getByRole('button', { name: 'Siena' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('CheckIcon')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Save: in Maremma and Siena' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(20, [21, 23]));
  });

  it('leaves it where it is at once, and sends no region', async () => {
    fetchMoved.mockResolvedValue([tuscany(THREE)]);
    renderCards();

    fireEvent.click(await screen.findByRole('button', { name: 'Leave it in Central Italy' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(20, []));
  });

  it('has one button where nothing took the region\'s place', async () => {
    fetchMoved.mockResolvedValue([tuscany([])]);
    renderCards();

    expect(await screen.findByText('Tuscany is no longer on this map. Your visit now counts as somewhere in Central Italy.'))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it in Central Italy' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(20, []));
  });

  it('says a world view was deleted where no change of a region moved it: the Great Belt shores', async () => {
    fetchMoved.mockResolvedValue([{
      ...tuscany([[31, 'Fyn'], [32, 'Sjælland']]), formerRegionName: 'Great Belt shores', regionName: 'Denmark',
      worldViewName: 'Administrative', change: null,
    }]);
    renderCards();

    expect(await screen.findByText('The world view that held Great Belt shores was deleted. '
      + 'For now your visit counts as somewhere in Denmark, on Administrative.')).toBeInTheDocument();
    expect(screen.queryByText(/divided/)).not.toBeInTheDocument();
  });

  it('names the act: a merge is not a division', async () => {
    fetchMoved.mockResolvedValue([{ ...tuscany(THREE), change: { act: 'merged', decidedAt: '2026-12-08T10:00:00Z' } }]);
    renderCards();

    expect(await screen.findByText(/^Tuscany was merged into the region above it on .+\. For now your visit counts/)).toBeInTheDocument();
  });

  it('names the one region that took its place', async () => {
    fetchMoved.mockResolvedValue([tuscany([[23, 'Siena']])]);
    renderCards();

    expect(await screen.findByText(/^Tuscany was replaced by Siena on /)).toBeInTheDocument();
    expect(screen.getByText('Were you in Siena?')).toBeInTheDocument();
  });

  it('offers more than three regions as a list', async () => {
    fetchMoved.mockResolvedValue([tuscany([...THREE, [24, 'Umbria']])]);
    renderCards();

    fireEvent.click(await screen.findByRole('button', { name: 'Pick the regions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Umbria' }));

    // The menu stays open for a second pick, so the card behind it is hidden from the tree.
    expect(screen.getByRole('button', { name: 'Save: in Umbria', hidden: true })).toBeEnabled();
  });

  it('shows only the visits on the regions of the list shown', async () => {
    fetchMoved.mockResolvedValue([tuscany(THREE)]);
    renderCards([5, 6]);

    await waitFor(() => expect(fetchMoved).toHaveBeenCalled());
    expect(screen.queryByText('Your visit to Tuscany')).not.toBeInTheDocument();
  });

  it('says so when the answer is not saved, and keeps the card', async () => {
    fetchMoved.mockResolvedValue([tuscany(THREE)]);
    answer.mockRejectedValue(new Error('Network'));
    renderCards();

    fireEvent.click(await screen.findByRole('button', { name: 'Leave it in Central Italy' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Your answer was not saved');
    expect(screen.getByText('Your visit to Tuscany')).toBeInTheDocument();
  });
});
