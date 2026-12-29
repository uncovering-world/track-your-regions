/**
 * The curate dialog's section on what stood here before or after (#3022): the
 * picked place is said on the side asked, and Remove takes the same pair off.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { sayReplacedBy, takeReplacedByOff } = vi.hoisted(() => ({ sayReplacedBy: vi.fn(), takeReplacedByOff: vi.fn() }));
vi.mock('../../api/parts', () => ({ sayReplacedBy, takeReplacedByOff }));
vi.mock('../curation/parts/PartSearch', () => ({
  PartSearch: ({ role, prompt, chooseLabel, onChoose }: {
    role: string; prompt: string; chooseLabel: string; onChoose: (candidate: { place: { id: number } }) => void;
  }) => <button type="button" title={`${role}: ${prompt}`} onClick={() => onChoose({ place: { id: 77 } })}>{chooseLabel}</button>,
}));

import { ReplacementSection } from './ReplacementSection';

const PILLAR = {
  id: 7642, name: 'Nelson’s Pillar', kind_id: 6, regions: [], may_remove: true,
  from: { year: 1809, month: null, day: null, span: null, circa: false }, until: { year: 1966, month: null, day: null, span: null, circa: false },
};
const onAnswered = vi.fn();
const section = (detail: Parameters<typeof ReplacementSection>[0]['detail']) => render(
  <QueryClientProvider client={new QueryClient()}>
    <ReplacementSection experienceId={6913} name="Spire of Dublin" detail={detail} onAnswered={onAnswered} />
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks();
  sayReplacedBy.mockResolvedValue({});
  takeReplacedByOff.mockResolvedValue({});
});

describe('what stood here before or after', () => {
  it('says the place picked stood there before, and closes the search', async () => {
    section({ replaces: [], replaced_by: [] });
    fireEvent.click(screen.getByRole('button', { name: '+ What stood here before' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stood there before' }));
    await waitFor(() => expect(onAnswered).toHaveBeenCalled());
    expect(sayReplacedBy).toHaveBeenCalledWith(77, 6913);
    expect(await screen.findByRole('button', { name: '+ What stood here before' })).toBeInTheDocument();
  });

  it('says the place picked came after it, and gives the focus back', async () => {
    section({ replaces: [], replaced_by: [] });
    fireEvent.click(screen.getByRole('button', { name: '+ What came after it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Came after it' }));
    await waitFor(() => expect(sayReplacedBy).toHaveBeenCalledWith(6913, 77));
    await waitFor(() => expect(screen.getByRole('button', { name: '+ What came after it' })).toHaveFocus());
  });

  it('takes a word off, and says why it could not', async () => {
    takeReplacedByOff.mockRejectedValue(new Error('The cards no longer say so.'));
    section({ replaces: [PILLAR], replaced_by: [] });
    expect(screen.getByText(/^Before it:/)).toHaveTextContent('Before it: Nelson’s Pillar (1809–1966)');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Nelson’s Pillar' }));
    expect(await screen.findByText('The cards no longer say so.')).toBeInTheDocument();
    expect(takeReplacedByOff).toHaveBeenCalledWith(7642, 6913);
  });

  it('opens no search while a removal is on its way', async () => {
    takeReplacedByOff.mockReturnValue(new Promise(() => {}));
    section({ replaces: [PILLAR], replaced_by: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Nelson’s Pillar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '+ What came after it' })).toBeDisabled());
    expect(screen.getByRole('button', { name: '+ What stood here before' })).toBeDisabled();
  });

  it('offers no removal to a curator of one of the two places only', () => {
    section({ replaces: [{ ...PILLAR, may_remove: false }], replaced_by: [] });
    expect(screen.getByText(/^Before it:/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument();
  });
});
