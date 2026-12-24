/**
 * What the Region Assignment panel says of a world view whose regions changed
 * (#494, ADR-0323): that its places wait, for what, and that it follows the
 * run the backend starts by itself.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssignmentPanel, RESTARTED_UNDER_IT } from './AssignmentPanel';
import { AssignmentWaitNotice } from './AssignmentWaitNotice';
import { getAssignmentStatus, getExperienceCountsByRegion, getSources } from '../../api/admin';
import type { PlacementWait } from '../../api/admin';
import { fetchWorldViews } from '../../api/worldViews';

vi.mock('../../api/admin', () => ({
  getSources: vi.fn(),
  startRegionAssignment: vi.fn(),
  getAssignmentStatus: vi.fn(),
  cancelAssignment: vi.fn(),
  getExperienceCountsByRegion: vi.fn(async () => []),
}));
vi.mock('../../api/worldViews', () => ({ fetchWorldViews: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));

const TITLE = 'The places of this world view wait to be placed again';
const wait = (reason: PlacementWait['reason'], regionsWithoutOutline = 0, regionNames: string[] = []): PlacementWait =>
  ({ reason, regionsWithoutOutline, regionNames });

describe('what a changed world view waits for', () => {
  it.each([
    [wait('due'), 'Its regions changed. Placing starts by itself within 5 minutes.'],
    [wait('editing'), 'Its regions changed less than 2 minutes ago. Placing starts by itself a few minutes after the last change.'],
    [wait('computing'), 'The outlines of its regions are being computed, or wait for their turn. '
      + 'Placing starts by itself once they are done. Starting it now takes the places of a region without an outline off its list.'],
    [wait('empty'), 'None of its regions has an outline yet. Compute them in the world view editor, and placing starts by itself. '
      + 'Starting it now empties the lists of its regions.'],
    [wait('outlines', 1, ['Toscana']), '1 region has no outline yet: Toscana. Compute it in the world view editor, and placing starts by itself. '
      + 'Starting it now takes the places off its list.'],
    [wait('outlines', 1240, ['Aragón', 'Lazio']), '1,240 regions have no outline yet: Aragón, Lazio and 1,238 more. '
      + 'Compute them in the world view editor, and placing starts by itself. Starting it now takes the places off their lists.'],
  ])('is said in words: %o', (waiting, words) => {
    render(<AssignmentWaitNotice wait={waiting} />);
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(words)).toBeInTheDocument();
    // A start that would take places off a list is warned of, and no other.
    expect(screen.getByRole('alert').className.includes('Warning')).toBe(words.includes('Starting it now'));
  });
});

describe('the panel of a changed world view', () => {
  const mockedStatus = getAssignmentStatus as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockedStatus.mockReset();
    (getSources as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (fetchWorldViews as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 5, name: 'Regions of the World', isDefault: false },
      { id: 6, name: 'Wine regions', isDefault: false },
    ]);
  });
  afterEach(() => { vi.useRealTimers(); });

  async function openWorldView() {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AssignmentPanel />
      </QueryClientProvider>,
    );
    fireEvent.mouseDown((await screen.findAllByRole('combobox'))[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'Regions of the World' }));
    await waitFor(() => expect(mockedStatus).toHaveBeenCalled());
  }

  it('keeps the button beside the notice, and follows the run that starts by itself', async () => {
    mockedStatus
      .mockResolvedValueOnce({ running: false, waiting: wait('due') })
      .mockResolvedValueOnce({ running: true, status: 'assigning', statusMessage: 'Finding the regions...' })
      .mockResolvedValue({ running: false, status: 'complete', statusMessage: 'Complete: 3 rows' });
    await openWorldView();
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start Assignment/ })).toBeEnabled();

    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(await screen.findByText('Finding the regions...')).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(await screen.findByText('Complete: 3 rows')).toBeInTheDocument();
  });

  it('reads the counts again where the run started and ended between two asks', async () => {
    mockedStatus
      .mockResolvedValueOnce({ running: false, waiting: wait('due') })
      .mockResolvedValue({ running: false, status: 'complete', statusMessage: 'Complete: 3 rows' });
    const counts = getExperienceCountsByRegion as unknown as ReturnType<typeof vi.fn>;
    await openWorldView();
    await screen.findByText(TITLE);
    counts.mockClear();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(await screen.findByText('Complete: 3 rows')).toBeInTheDocument();
    expect(counts).toHaveBeenCalledTimes(1);
  });

  it('reads the counts again where a run came and went and another change waits since', async () => {
    mockedStatus
      .mockResolvedValueOnce({ running: false, waiting: wait('due') })
      .mockResolvedValue({ running: false, status: 'complete', statusMessage: 'Complete: 3 rows', waiting: wait('editing') });
    const counts = getExperienceCountsByRegion as unknown as ReturnType<typeof vi.fn>;
    await openWorldView();
    await screen.findByText(TITLE);
    counts.mockClear();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(await screen.findByText('Complete: 3 rows')).toBeInTheDocument();
    expect(counts).toHaveBeenCalledTimes(1);
  });

  it('says nothing of the world view before under the one chosen now, whose status is not read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockedStatus.mockResolvedValueOnce({ running: false, waiting: wait('due') }).mockRejectedValue(new Error('no answer'));
    await openWorldView();
    await screen.findByText(TITLE);
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'Wine regions' }));
    await waitFor(() => expect(mockedStatus).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('asks nobody to start it again after a restart where it starts by itself', async () => {
    mockedStatus
      .mockResolvedValueOnce({ running: true, status: 'assigning', statusMessage: 'Finding the regions...' })
      .mockResolvedValue({ running: false, waiting: wait('due') });
    await openWorldView();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    expect(screen.queryByText(RESTARTED_UNDER_IT)).toBeNull();
  });

  it('says nothing, and asks no more, where nothing waits', async () => {
    mockedStatus.mockResolvedValue({ running: false });
    await openWorldView();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(mockedStatus).toHaveBeenCalledTimes(1);
  });
});
