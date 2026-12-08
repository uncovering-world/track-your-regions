/**
 * The correction of a World Heritage Site's facts (#2648): ten ticks, an area
 * and the Danger List stays, saved with a reason, sending only what changed.
 * Seville, whose (vi) UNESCO's dataset leaves out, and Cologne Cathedral, on
 * the Danger List from July 2004 to July 2006.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HeritageRecord } from '../../api/heritage';
import { HeritageCorrectionDialog } from './HeritageCorrectionDialog';
import { correctionOf, dayOfTyped, formOf, stayOf } from './heritageForm';
import { staysText } from '../../utils/heritageWords';
import { unescoCriterion } from '../../utils/unescoCriteria';

const correct = vi.fn();
vi.mock('../../api/heritage', () => ({ correctPlaceHeritage: (...args: unknown[]) => correct(...args) }));

const SEVILLE: HeritageRecord = {
  membership_id: 383,
  facts: {
    criteria: ['(i)', '(ii)', '(iii)'],
    area_ha: 12,
    listings: [{ from: { year: 1987, month: null, day: null, statement: null }, ended: false, until: null, ending: null }],
    stays: [],
  },
  claimed: [],
};

function renderDialog(record: HeritageRecord = SEVILLE) {
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HeritageCorrectionDialog experienceId={9786} record={record} onClose={() => {}} onSaved={onSaved} />
    </QueryClientProvider>,
  );
  return onSaved;
}

beforeEach(() => correct.mockReset());

/** The reason the form asks, picked from its list: UNESCO's own page says otherwise. */
function pickWhy() {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Why does it differ from UNESCO’s data?' }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'UNESCO’s own page says otherwise' }));
}

describe('HeritageCorrectionDialog', () => {
  it('shows the ten criteria, cultural apart from natural, each with its meaning', () => {
    renderDialog();

    const cultural = screen.getByText('Cultural criteria').closest('fieldset') as HTMLElement;
    const natural = screen.getByText('Natural criteria').closest('fieldset') as HTMLElement;
    expect(within(cultural).getAllByRole('checkbox')).toHaveLength(6);
    expect(within(natural).getAllByRole('checkbox')).toHaveLength(4);
    expect(within(cultural).getAllByRole('checkbox', { checked: true })).toHaveLength(3);
    // Each tick carries the label and the meaning a curator chooses by, in its own group.
    for (const [group, numerals] of [[cultural, ['i', 'ii', 'iii', 'iv', 'v', 'vi']], [natural, ['vii', 'viii', 'ix', 'x']]] as const) {
      for (const numeral of numerals) {
        const criterion = unescoCriterion(numeral)!;
        expect(within(group).getByText(criterion.label)).toBeInTheDocument();
        expect(within(group).getByText(criterion.meaning)).toBeInTheDocument();
      }
    }
    expect(screen.getByText('The listed site, without its buffer zone.')).toBeInTheDocument();
  });

  it('says no stay is recorded rather than that the site was never on the Danger List', () => {
    expect(staysText([])).toBe('None recorded');
  });

  it('saves Seville\'s (vi) with the reason picked, sending the criteria alone', async () => {
    correct.mockResolvedValue({ heritage: SEVILLE, corrected: ['heritage.criteria'] });
    const onSaved = renderDialog();

    const save = screen.getByRole('button', { name: /Save/ });
    expect(save).toBeDisabled();
    const cultural = screen.getByText('Cultural criteria').closest('fieldset') as HTMLElement;
    fireEvent.click(within(cultural).getAllByRole('checkbox')[5]);
    // The reason is a field of the form, and Save waits for it (#2676).
    expect(save).toBeDisabled();
    pickWhy();
    expect(correct).not.toHaveBeenCalled();
    fireEvent.click(save);

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(correct).toHaveBeenCalledWith(9786, { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], reasonCode: 'source-page' });
  });

  it('cannot be dismissed while its save is in flight', async () => {
    let answer: (value: unknown) => void = () => {};
    correct.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const onSaved = renderDialog();

    const cultural = screen.getByText('Cultural criteria').closest('fieldset') as HTMLElement;
    fireEvent.click(within(cultural).getAllByRole('checkbox')[5]);
    pickWhy();
    fireEvent.click(screen.getByRole('button', { name: /Save/ }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled());
    answer({ heritage: SEVILLE, corrected: ['heritage.criteria'] });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('compares the form with the record it opened on, so a refetch while open changes nothing to send', () => {
    const client = new QueryClient();
    const dialog = (record: HeritageRecord) => (
      <QueryClientProvider client={client}>
        <HeritageCorrectionDialog experienceId={9786} record={record} onClose={() => {}} onSaved={() => {}} />
      </QueryClientProvider>
    );
    const { rerender } = render(dialog(SEVILLE));

    rerender(dialog({ ...SEVILLE, facts: { ...SEVILLE.facts, area_ha: 12.5 } }));
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  });

  it('refuses an area of 0, and saves nothing', () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText('Area (ha)'), { target: { value: '0' } });
    expect(screen.getByText('More than 0 hectares')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  });

  it('adds a stay with "+ Add a stay", and says when it ends before it begins', () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: '+ Add a stay' }));
    fireEvent.change(screen.getByLabelText('From year'), { target: { value: '2006' } });
    fireEvent.change(screen.getByLabelText('Until year'), { target: { value: '2004' } });
    expect(screen.getByText('Ends before it begins')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  });

  it('offers a month only beside a year, and clears it with the year', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: '+ Add a stay' }));
    const from = screen.getByLabelText('From year').closest('div.MuiStack-root') as HTMLElement;
    expect(within(from).getAllByRole('combobox')[0]).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(screen.getByLabelText('From year'), { target: { value: '2004' } });
    expect(within(from).getAllByRole('combobox')[0]).not.toHaveAttribute('aria-disabled');
  });

  it('clears a stay\'s month and day with its year', () => {
    const record: HeritageRecord = {
      ...SEVILLE,
      facts: {
        ...SEVILLE.facts,
        stays: [{ from: { year: 2004, month: 7, day: 5, statement: null }, ended: true, until: { year: 2006, month: 7, day: null, statement: null } }],
      },
    };
    renderDialog(record);
    const from = screen.getByLabelText('From year').closest('div.MuiStack-root') as HTMLElement;
    expect(screen.getByLabelText('From day')).toHaveValue('5');
    expect(within(from).getAllByRole('combobox')[0]).toHaveTextContent('July');

    fireEvent.change(screen.getByLabelText('From year'), { target: { value: '' } });

    expect(screen.getByLabelText('From day')).toHaveValue('');
    // The month's field keeps no month: its select shows nothing picked.
    expect(within(from).getAllByRole('combobox')[0]).not.toHaveTextContent('July');
    expect(within(from).getAllByRole('combobox')[0]).toHaveAttribute('aria-disabled', 'true');
  });

  it('marks a stay that ended on a day no one states, and leaves its until blank', () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: '+ Add a stay' }));
    fireEvent.change(screen.getByLabelText('From year'), { target: { value: '1992' } });
    expect(screen.getByText('No until: on the list today.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ended, day not known' }));

    expect(screen.getByLabelText('Until year')).toBeDisabled();
    expect(screen.queryByText('No until: on the list today.')).toBeNull();
  });
});

describe('the form behind the dialog', () => {
  const typed = (year: string, month = '', day = '') => ({ year, month, day });

  it('sends Cologne\'s stay of July 2004 to July 2006 as typed, and nothing else', () => {
    const form = formOf(SEVILLE);
    const row = { key: 1, from: typed('2004', '7'), until: typed('2006', '7'), endedUnknown: false };
    const { changes, errors } = correctionOf({ ...form, stays: [row] }, SEVILLE);

    expect(errors).toEqual({ stays: {} });
    expect(changes).toEqual({
      stays: [{ from: { year: 2004, month: 7, day: null }, ended: true, until: { year: 2006, month: 7, day: null } }],
    });
  });

  it('refuses a month with no year rather than lose it', () => {
    const row = { key: 1, from: typed('', '7'), until: typed(''), endedUnknown: false };
    expect(stayOf(row)).toBe('A year for the month');
    expect(stayOf({ ...row, from: typed('') })).toEqual({ from: null, ended: false, until: null });
  });

  it('sends a stay that ended on a day not known as ended, with no until', () => {
    const row = { key: 1, from: typed('1992'), until: typed(''), endedUnknown: true };
    expect(stayOf(row)).toEqual({ from: { year: 1992, month: null, day: null }, ended: true, until: null });
  });

  it('reads no day where the typed one is not on the calendar, before the Convention, or ahead', () => {
    expect(dayOfTyped(typed('2005', '2', '30'))).toBeUndefined();
    expect(dayOfTyped(typed('1960'))).toBeUndefined();
    expect(dayOfTyped(typed('9000'))).toBeUndefined();
    expect(dayOfTyped(typed(''))).toBeNull();
    expect(dayOfTyped(typed('2013', '3', '20'))).toEqual({ year: 2013, month: 3, day: 20 });
  });

  it('keeps a stored stay whose end is not known as ended', () => {
    const record: HeritageRecord = { ...SEVILLE, facts: { ...SEVILLE.facts, stays: [{ from: { year: 2013, month: null, day: null, statement: null }, ended: true, until: null }] } };
    const [row] = formOf(record).stays;
    expect(stayOf(row)).toEqual({ from: { year: 2013, month: null, day: null }, ended: true, until: null });
    expect(correctionOf(formOf(record), record).changes).toEqual({});
  });

  it('refuses two open stays on the last row', () => {
    const form = formOf(SEVILLE);
    const rows = [
      { key: 1, from: typed('1990'), until: typed(''), endedUnknown: false },
      { key: 2, from: typed('2013'), until: typed(''), endedUnknown: false },
    ];
    expect(correctionOf({ ...form, stays: rows }, SEVILLE).errors.stays).toEqual({ 2: 'Only one stay can still be open' });
  });
});
