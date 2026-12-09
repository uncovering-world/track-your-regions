/**
 * A rule the extraction interview's AI proposed is shown to the admin, in a field
 * the admin can edit, and saved only by the save button; a discard saves nothing
 * (#2926).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProposedRulesList } from './ProposedRulesList';
import { discardProposedRule, saveProposedRule } from '../../api/admin/wikivoyageExtract';

vi.mock('../../api/admin/wikivoyageExtract', async () => ({
  saveProposedRule: vi.fn().mockResolvedValue({ pageTitle: 'Kyoto', ruleSaved: 'x' }),
  discardProposedRule: vi.fn().mockResolvedValue({ pageTitle: 'Kyoto', proposedRule: null }),
}));

const PROPOSED = 'When a page describes a city, return empty regions: cities are leaves.';

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ProposedRulesList proposals={[{ id: 7, pageTitle: 'Kyoto', text: PROPOSED }]} />
    </QueryClientProvider>,
  );
}

describe("the rule the AI proposed from an admin's answer", () => {
  beforeEach(() => {
    vi.mocked(saveProposedRule).mockClear();
    vi.mocked(discardProposedRule).mockClear();
  });

  it('is shown in a field the admin edits, and saved in the edited words on the button only', async () => {
    renderList();

    expect(screen.getByText('Save this rule for every later extraction?')).toBeInTheDocument();
    expect(screen.getByText(/your answer about Kyoto/)).toBeInTheDocument();
    const field = screen.getByLabelText('Rule');
    expect(field).toHaveValue(PROPOSED);

    fireEvent.change(field, { target: { value: ' A city page is a leaf. ' } });
    expect(saveProposedRule).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save this rule' }));
    await waitFor(() => expect(saveProposedRule).toHaveBeenCalledWith(7, 'A city page is a leaf.'));
    expect(discardProposedRule).not.toHaveBeenCalled();
  });

  it('saves nothing when the admin discards it', async () => {
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Discard this rule' }));
    await waitFor(() => expect(discardProposedRule).toHaveBeenCalledWith(7));
    expect(saveProposedRule).not.toHaveBeenCalled();
  });

  it('offers no save while the field is empty', () => {
    renderList();

    fireEvent.change(screen.getByLabelText('Rule'), { target: { value: '  ' } });
    expect(screen.getByRole('button', { name: 'Save this rule' })).toBeDisabled();
  });
});
