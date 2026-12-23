/**
 * The correction of a World Heritage Site's facts (#2648): ten ticks and an
 * area, saved with a reason, sending only what changed. Seville is the case,
 * whose (vi) UNESCO's dataset leaves out.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { HeritageRecord } from '../../api/heritage';
import { HeritageCorrectionDialog } from './HeritageCorrectionDialog';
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
});
