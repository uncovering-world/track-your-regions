/**
 * The curate dialog's condition rows: Ruins (#3135, ADR-0267) and Not in
 * worship (#3254, ADR-0274). The
 * Kaiser-Wilhelm-Gedächtniskirche has stood in ruins since 22 November 1943:
 * the curator adds the ruin with its day and how they know, and the button
 * says what it records. The Church of Our Lady in Dresden's ruin is ended in
 * 2005 by *Change…*, which starts from the days it holds; a ruin that never
 * was one is taken off with its reason. The Old Synagogue in Kraków has not
 * been in worship since 1958: the same row, in its own words, offered only on
 * a place in Places of worship.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ConditionName, ConditionPeriod, PlaceCondition } from '../../api/conditions';

import { ApiError } from '../../api/fetchUtils';

vi.mock('../../api/conditions', () => ({ fetchCondition: vi.fn(), changeCondition: vi.fn() }));

import { changeCondition, fetchCondition } from '../../api/conditions';
import { ConditionRows } from './ConditionRows';

const mockedFetch = vi.mocked(fetchCondition);
const mockedChange = vi.mocked(changeCondition);

const on = (year: number, month: number | null = null, day: number | null = null) =>
  ({ year, month, day, span: null, circa: false, property: null, statement: null });
const DRESDEN: ConditionPeriod = { id: 61, period: { from: on(1945), ended: false, until: null, ending: null }, source: 'Curators' };
const KRAKOW: ConditionPeriod = { id: 62, period: { from: on(1958), ended: false, until: null, ending: null }, source: 'Places of worship' };

async function show(periods: ConditionPeriod[], condition: ConditionName = 'ruined', addable = true) {
  mockedFetch.mockResolvedValue({ periods } satisfies PlaceCondition);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ConditionRows condition={condition} experienceId={3135} name="A church" addable={addable} regionId={7} onAnswered={vi.fn()} />
    </QueryClientProvider>,
  );
  if (addable) await screen.findByRole('button', { name: condition === 'ruined' ? 'It stood in ruins…' : 'It was not in worship…' });
  if (periods.length > 0) await screen.findByRole('button', { name: 'Change…' });
}

/** Picks the option of the pop-up list labelled `label`. */
function choose(label: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

const type = (label: string, value: string, index = 0) =>
  fireEvent.change(screen.getAllByRole('textbox', { name: label })[index], { target: { value } });

describe('ConditionRows', () => {
  beforeEach(() => {
    mockedChange.mockReset();
    mockedChange.mockResolvedValue({ experienceId: 3135 });
  });

  it('adds a ruin that still stands as one, from its day, and says so on the button', async () => {
    await show([]);
    fireEvent.click(screen.getByRole('button', { name: 'It stood in ruins…' }));
    type('Year', '1943');
    choose('Month', 'November');
    type('Day', '22');
    choose('How do you know?', /history says so/);
    // The day reads in the reader's locale: "22 Nov 1943", "Nov 22, 1943".
    fireEvent.click(screen.getByRole('button', { name: /^Save: in ruins since .*1943$/ }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, 'ruined', {
      act: 'add', from: { year: 1943, month: 11, day: 22 }, until: null, reasonCode: 'place-history', regionId: 7,
    }));
  });

  it('ends a ruin from the days it holds', async () => {
    await show([DRESDEN]);
    expect(screen.getByText('since 1945 (Curators)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('textbox', { name: 'Year' })).toHaveProperty('value', '1945');
    expect(screen.getByText(/Shortening it leaves the place standing in those years/)).toBeTruthy();
    choose('In ruins until', 'Another date…');
    type('Year', '2005', 1);
    choose('How do you know?', /Rebuilt/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: in ruins from 1945 until 2005' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, 'ruined', {
      act: 'change', periodId: 61, from: { year: 1945, month: null, day: null }, until: { year: 2005, month: null, day: null },
      reasonCode: 'rebuilt', regionId: 7,
    }));
  });

  it('closes the form when the ruin it changes is no longer there, and keeps it open on a refusal of its dates', async () => {
    await show([DRESDEN]);
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    choose('How do you know?', /Rebuilt/);
    mockedChange.mockRejectedValueOnce(new ApiError('That ruin ends before it starts. Choose other dates', 400, 'That ruin ends before it starts. Choose other dates', undefined));
    fireEvent.click(screen.getByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(screen.getByText(/That ruin ends before it starts/)).toBeTruthy());
    expect(screen.getByRole('dialog')).toBeTruthy();
    mockedChange.mockRejectedValueOnce(new ApiError('That ruin is no longer there. Reload to see it', 409, 'That ruin is no longer there. Reload to see it', undefined));
    fireEvent.click(screen.getByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('takes off a ruin that never was one, with its reason', async () => {
    await show([DRESDEN]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    // A gap the ruin closed stays closed, and the curator is told before choosing.
    expect(within(screen.getByRole('menu')).getByText('Why? The place stays standing in its years')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'It was never a ruin' }));
    expect(mockedChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, 'ruined', {
      act: 'remove', periodId: 61, reasonCode: 'never-ruined', regionId: 7,
    }));
  });

  it('says a place of worship was not in worship, in its own words, and the button says what it records', async () => {
    await show([], 'secular');
    fireEvent.click(screen.getByRole('button', { name: 'It was not in worship…' }));
    expect(screen.getByText('It stays in Places of worship. Its card and its rows say it is not in worship.')).toBeTruthy();
    type('Year', '1939');
    choose('How do you know?', /history says so/);
    fireEvent.click(screen.getByRole('button', { name: 'Save: not in worship since 1939' }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, 'secular', {
      act: 'add', from: { year: 1939, month: null, day: null }, until: null, reasonCode: 'place-history', regionId: 7,
    }));
  });

  it('changes and takes off the Old Synagogue\'s span not in worship, its reason its own', async () => {
    await show([KRAKOW], 'secular');
    expect(screen.getByText('Not in worship')).toBeTruthy();
    expect(screen.getByText('since 1958 (Places of worship)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    expect(screen.getByRole('dialog', { name: 'Change when it was not in worship' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(within(screen.getByRole('menu')).getByText('Why? It stays in Places of worship either way')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Services are held there' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove: / }));
    await waitFor(() => expect(mockedChange).toHaveBeenCalledWith(3135, 'secular', {
      act: 'remove', periodId: 62, reasonCode: 'services-held', regionId: 7,
    }));
  });

  it('offers no span not in worship on a place outside Places of worship, and lists one it holds', async () => {
    await show([], 'secular', false);
    await waitFor(() => expect(mockedFetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'It was not in worship…' })).toBeNull();
    await show([KRAKOW], 'secular', false);
    expect(screen.getByText('since 1958 (Places of worship)')).toBeTruthy();
  });
});
