/**
 * The curate dialog's Closures and seasons (#2649, mock C7). The Pergamon
 * Museum's closure in force ends or is corrected; one confirmed for a
 * renovation that has not begun reads by its months and can still be taken
 * off or corrected; correcting only the reason of Turku Cathedral's closure
 * keeps its stated last day, 2 December 2028.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlaceClosure, PlaceClosuresAndSeasons, PlaceSeason } from '../../api/closures';

vi.mock('../../api/closures', () => ({
  fetchPlaceClosures: vi.fn(), changePlaceClosure: vi.fn(), changePlaceSeason: vi.fn(),
}));

import { changePlaceClosure, changePlaceSeason, fetchPlaceClosures } from '../../api/closures';
import { monthNames } from '../../utils/dateFormat';
import { ClosuresSection } from './ClosuresSection';

const mockedFetch = fetchPlaceClosures as unknown as ReturnType<typeof vi.fn>;
const mockedChange = changePlaceClosure as unknown as ReturnType<typeof vi.fn>;
const months = monthNames();

const on = (year: number, month: number | null, day: number | null) =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });

function closure(over: Partial<PlaceClosure>): PlaceClosure {
  return {
    id: 31, from: null, until: on(2027, null, null), why: 'renovation', inForce: true, ahead: false,
    readFrom: { osmRef: 'way/313659704', openingHours: 'off', layerAsOf: '2026-11-28T00:00:00.000Z' },
    decidedBy: 'A curator', decidedByYou: true, decidedAt: '2026-12-02T10:00:00.000Z', ...over,
  } as PlaceClosure;
}

async function show(closures: PlaceClosure[], seasons: PlaceSeason[] = []) {
  mockedFetch.mockResolvedValue({ closures, seasons } satisfies PlaceClosuresAndSeasons);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ClosuresSection experienceId={14539} onAnswered={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByText('Closures and seasons');
}

/** Ends the closure with the first reason its list offers: a pick only chooses, and the button that says so records it (#2676). */
function endWithFirstReason() {
  fireEvent.click(screen.getByRole('button', { name: 'End this closure' }));
  fireEvent.click(within(screen.getByRole('menu')).getAllByRole('menuitem')[0]);
  expect(mockedChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^End this closure: / }));
}

describe('ClosuresSection', () => {
  beforeEach(() => {
    mockedChange.mockReset();
    mockedChange.mockResolvedValue({ experienceId: 14539 });
  });

  it('reads a closure in force with where it was read and who confirmed it, and ends it with a reason', async () => {
    await show([closure({})]);
    expect(screen.getByText(/^Closed until 2027 \(renovation, OpenStreetMap, confirmed by you on /)).toBeTruthy();
    endWithFirstReason();
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(14539, { act: 'end', closureId: 31, reasonCode: 'reopened' }));
  });

  it('reads a closure that has not begun by its months, and lets it be taken off or corrected', async () => {
    await show([closure({ inForce: false, ahead: true, from: on(2027, 3, 1), until: on(2027, 6, 30) })]);
    expect(screen.getByText((text) => text.startsWith(`Closed from ${months[2]} 2027 until ${months[5]} 2027`))).toBeTruthy();
    expect(screen.queryByText(/now over/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Correct…' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take it off' }));
    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(14539, { act: 'end', closureId: 31, reasonCode: 'never-closed' }));
  });

  it("keeps Turku Cathedral's stated last day when only the reason is corrected", async () => {
    await show([closure({ until: on(2028, 12, 2), why: null })]);
    fireEvent.click(screen.getByRole('button', { name: 'Correct…' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByLabelText('Reason'));
    fireEvent.click(screen.getByRole('option', { name: 'Renovation' }));
    // The reason is a field of the form, and Save waits for it (#2676).
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'How do you know?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[0]);
    expect(mockedChange).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(14539, expect.objectContaining({
      act: 'correct', closureId: 31, why: 'renovation', until: { year: 2028, month: 12, day: 2 },
    })));
  });

  it("does not show a failed end in the season's correction opened after it", async () => {
    const verla: PlaceSeason = {
      id: 7, fromMonth: 5, untilMonth: 9, shifts: false, readFrom: null,
      decidedBy: 'A curator', decidedByYou: false, decidedAt: null,
    } as PlaceSeason;
    await show([closure({})], [verla]);
    mockedChange.mockRejectedValue(new Error('That closure is no longer there. Reload to see it'));
    endWithFirstReason();
    await screen.findByText(/Could not change it: That closure is no longer there/);

    fireEvent.click(screen.getAllByRole('button', { name: 'Correct…' })[1]);
    expect(within(screen.getByRole('dialog')).queryByText(/Could not change it/)).toBeNull();
  });

  it('holds every correction while an act is on its way, so its failure is still shown', async () => {
    const verla = {
      id: 7, fromMonth: 5, untilMonth: 9, shifts: false, readFrom: null,
      decidedBy: 'A curator', decidedByYou: false, decidedAt: null,
    } as PlaceSeason;
    await show([closure({})], [verla]);
    mockedChange.mockReturnValue(new Promise(() => {}));
    endWithFirstReason();
    await waitFor(() => expect(mockedChange).toHaveBeenCalled());
    await waitFor(() => {
      for (const button of screen.getAllByRole('button', { name: 'Correct…' })) expect((button as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("removes Verla's season and corrects its months only from the button that says so (#2676)", async () => {
    const changeSeason = changePlaceSeason as unknown as ReturnType<typeof vi.fn>;
    changeSeason.mockReset();
    changeSeason.mockResolvedValue({ experienceId: 14539 });
    const verla = {
      id: 7, fromMonth: 5, untilMonth: 9, shifts: false, readFrom: null,
      decidedBy: 'A curator', decidedByYou: false, decidedAt: null,
    } as PlaceSeason;
    await show([], [verla]);

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(screen.getByRole('menu')).getAllByRole('menuitem')[0]);
    expect(changeSeason).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(changeSeason).toHaveBeenCalledWith(14539, expect.objectContaining({ act: 'remove', seasonId: 7 })));

    changeSeason.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Correct…' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'How do you know?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[0]);
    expect(changeSeason).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(changeSeason).toHaveBeenCalledWith(14539, expect.objectContaining({
      act: 'correct', seasonId: 7, fromMonth: 5, untilMonth: 9, reasonCode: 'own-website',
    })));
  });

  it('says when the closures could not be read, rather than showing none', async () => {
    mockedFetch.mockRejectedValue(new Error('Internal server error'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ClosuresSection experienceId={14539} onAnswered={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/Could not read them: Internal server error/)).toBeTruthy();
    mockedFetch.mockResolvedValue({ closures: [closure({})], seasons: [] } satisfies PlaceClosuresAndSeasons);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^Closed until 2027/)).toBeTruthy();
  });

  it('shows a closure that is over without its buttons', async () => {
    await show([closure({ inForce: false, ahead: false, until: on(2025, 2, 12) })]);
    expect(screen.getByText(/^Closed once, now over/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'End this closure' })).toBeNull();
  });
});
