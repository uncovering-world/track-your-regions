/**
 * The AI spending limits on the AI Settings page (#2930): today's and this
 * month's spend beside each limit, a limit reached said as such, and the two
 * limits set or cleared, an empty field being no limit.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AISpendingLimitsCard } from './AISpendingLimitsCard';
import { getAIUsage, updateSpendingLimits, type AIUsageSummary } from '../../api/admin/ai';

vi.mock('../../api/admin/ai', () => ({
  getAIUsage: vi.fn(),
  updateSpendingLimits: vi.fn(async (limits: unknown) => limits),
}));

const usage = (over: Partial<AIUsageSummary> = {}): AIUsageSummary => ({
  today: 0.42, thisMonth: 12.5, allTime: 80, spendingLimits: { day: null, month: null },
  limitedSpend: { today: 0.42, thisMonth: 12.5 }, byModelFeature: [], ...over,
});

function show(summary: AIUsageSummary) {
  vi.mocked(getAIUsage).mockResolvedValue(summary);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AISpendingLimitsCard /></QueryClientProvider>);
}

beforeEach(() => vi.clearAllMocks());

describe('the spending limits card', () => {
  it('shows each period\'s spend beside an empty limit where none is set', async () => {
    show(usage());
    expect(await screen.findByText('$0.420')).toBeTruthy();
    expect(screen.getByText('$12.50')).toBeTruthy();
    expect((screen.getByLabelText('Today’s limit in US dollars') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('This month’s limit in US dollars') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('Reached')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save limits' })).toBeDisabled();
  });

  it('shows the spend the limit is held to, Jev\'s suggestions included (#2955)', async () => {
    show(usage({ today: 4.99, limitedSpend: { today: 5.01, thisMonth: 12.5 }, spendingLimits: { day: 5, month: null } }));
    expect(await screen.findByText('$5.01')).toBeTruthy();
    expect(screen.queryByText('$4.99')).toBeNull();
    expect(screen.getAllByText('Reached')).toHaveLength(1);
  });

  it('says a limit is reached, and what that refuses', async () => {
    show(usage({ spendingLimits: { day: 5, month: 10 } }));
    expect(await screen.findByText('This month’s limit is reached. New AI calls are refused until next month or until it is raised.')).toBeTruthy();
    expect(screen.getAllByText('Reached')).toHaveLength(1);
    expect((screen.getByLabelText('This month’s limit in US dollars') as HTMLInputElement).value).toBe('10');
  });

  it('saves a limit typed and clears one emptied', async () => {
    show(usage({ spendingLimits: { day: 5, month: null } }));
    fireEvent.change(await screen.findByLabelText('This month’s limit in US dollars'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Today’s limit in US dollars'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(updateSpendingLimits).toHaveBeenCalledWith({ day: null, month: 50 }, expect.anything()));
  });

  it('shows the saved limits at once, before the spend is read again', async () => {
    show(usage({ spendingLimits: { day: 5, month: null } }));
    vi.mocked(getAIUsage).mockReturnValue(new Promise(() => {}));
    fireEvent.change(await screen.findByLabelText('This month’s limit in US dollars'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect((screen.getByLabelText('This month’s limit in US dollars') as HTMLInputElement).value).toBe('50');
  });

  // A limit typed with a sign, a currency or a word, or past what the backend
  // takes, is no amount: it is said under the field and never read as no limit.
  it.each(['-3', '$50', '50 USD', '1-2', '2000000', '2,50', '10,00'])('saves nothing while a field holds %s', async (typed) => {
    show(usage({ spendingLimits: { day: 5, month: null } }));
    fireEvent.change(await screen.findByLabelText('Today’s limit in US dollars'), { target: { value: typed } });
    expect(screen.getByText('Enter an amount up to $1,000,000, or leave it empty.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save limits' })).toBeDisabled();
  });

  // The card writes "$1,000,000": a comma groups thousands, as the hint does,
  // so 1,000 is a thousand dollars and never one.
  it('takes cents after a point, and thousands grouped by commas', async () => {
    show(usage());
    fireEvent.change(await screen.findByLabelText('Today’s limit in US dollars'), { target: { value: '40.75' } });
    fireEvent.change(screen.getByLabelText('This month’s limit in US dollars'), { target: { value: '1,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(updateSpendingLimits).toHaveBeenCalledWith({ day: 40.75, month: 1000 }, expect.anything()));
  });

  it('says a limit of $0 is lifted only by raising it', async () => {
    show(usage({ today: 0, spendingLimits: { day: 0, month: null } }));
    expect(await screen.findByText('Today’s limit is $0. Every new AI call is refused until it is raised.')).toBeTruthy();
  });

  // A tiny limit set through the API shows in plain digits, and editing the
  // other limit sends it back as stored rather than re-reading its text.
  it('keeps a stored limit it shows in plain digits, and sends it back untouched', async () => {
    show(usage({ spendingLimits: { day: 0.0000001, month: null } }));
    expect(((await screen.findByLabelText('Today’s limit in US dollars')) as HTMLInputElement).value).toBe('0.0000001');
    fireEvent.change(screen.getByLabelText('This month’s limit in US dollars'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    await waitFor(() => expect(updateSpendingLimits).toHaveBeenCalledWith({ day: 0.0000001, month: 30 }, expect.anything()));
  });

  it('says a failed save may or may not have changed the limits, and reads them again', async () => {
    vi.mocked(updateSpendingLimits).mockRejectedValueOnce(new Error('500'));
    show(usage({ spendingLimits: { day: 5, month: null } }));
    fireEvent.change(await screen.findByLabelText('Today’s limit in US dollars'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    expect(await screen.findByText('The save was not confirmed, so the limits may or may not have changed. Try again.')).toBeTruthy();
    await waitFor(() => expect(getAIUsage).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText('Today’s limit in US dollars') as HTMLInputElement).value).toBe('8');
  });

  it('says a failed save at once, without waiting for the limits to be read again', async () => {
    vi.mocked(updateSpendingLimits).mockRejectedValueOnce(new Error('500'));
    show(usage({ spendingLimits: { day: 5, month: null } }));
    fireEvent.change(await screen.findByLabelText('Today’s limit in US dollars'), { target: { value: '8' } });
    vi.mocked(getAIUsage).mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    expect(await screen.findByText('The save was not confirmed, so the limits may or may not have changed. Try again.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save limits' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
