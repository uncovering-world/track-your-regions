/**
 * The proposal card (#2649, mock C6). The Pergamon Museum's OpenStreetMap
 * object says "off" with no end: the curator names why and until when, or
 * answers that no end is known, or that it is not closed. Turku Cathedral's
 * object gives its ends, which a yes keeps as they stand. Verla's says May to
 * September: yes, other months, or not seasonal.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/closures', () => ({ answerTimeProposal: vi.fn() }));

import { answerTimeProposal } from '../../api/closures';
import { TimeProposalCard } from './TimeProposalCard';

const mockedAnswer = answerTimeProposal as unknown as ReturnType<typeof vi.fn>;

const proposal = {
  proposalId: 31, what: 'closure', from: null, until: null, fromMonth: null, untilMonth: null,
  osmRef: 'way/313659704', openingHours: 'off', osmName: 'Pergamonmuseum',
  osmDescription: 'closed for renovation', layerAsOf: '2026-11-20T00:00:00Z', proposedAt: '2026-11-21T03:00:00Z',
};

const PERGAMON = {
  id: 14539, external_id: 'Q154282', name: 'Pergamon Museum', kind_name: 'Archaeology', kind: 'time-proposals',
  membership_id: 4307, proposed: null, time_proposal: proposal,
} as unknown as ReviewQueueItem;

const TURKU = {
  ...PERGAMON, id: 9001, name: 'Turku Cathedral', kind_name: 'Places of worship',
  time_proposal: {
    ...proposal, proposalId: 32, openingHours: '2026 Feb 09-2028 Dec 02 off', osmDescription: null,
    from: { year: 2026, month: 2, day: 9 }, until: { year: 2028, month: 12, day: 2 },
  },
} as unknown as ReviewQueueItem;

const VERLA = {
  ...PERGAMON, id: 9002, name: 'Verla Groundwood and Board Mill', kind_name: 'World Heritage Sites',
  time_proposal: { ...proposal, proposalId: 33, what: 'season', fromMonth: 5, untilMonth: 9, openingHours: 'May-Sep Tu-Su 10:00-18:00', osmDescription: null },
} as unknown as ReviewQueueItem;

function show(items: ReviewQueueItem[], onDone = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TimeProposalCard items={items} onDone={onDone} />
    </QueryClientProvider>,
  );
  return onDone;
}

function choose(button: string, reason: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: button }));
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: reason }));
}

describe('a proposed closure', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedAnswer.mockResolvedValue({ experienceId: 14539, proposalId: 31 });
  });

  it("asks whether the Pergamon Museum is closed, quoting OpenStreetMap with its credit and link", () => {
    show([PERGAMON]);
    expect(screen.getByText('Is Pergamon Museum closed?')).toBeTruthy();
    expect(screen.getByText(/OpenStreetMap.s "Pergamonmuseum" says "off", with the note "closed for renovation". It gives no end./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'OpenStreetMap' }).getAttribute('href')).toBe('https://www.openstreetmap.org/way/313659704');
    expect(screen.getByText('© OpenStreetMap contributors')).toBeTruthy();
  });

  it('holds "Closed until then" until a year is picked, and sends a closure with no end as null', async () => {
    const onDone = show([PERGAMON]);
    expect((screen.getByRole('button', { name: 'Closed until then' }) as HTMLButtonElement).disabled).toBe(true);

    choose('Closed, end not known', /own website/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14539, {
      proposalId: 31, answer: 'yes', reasonCode: 'own-website', until: null,
    }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(undefined, 14539));
  });

  it("sends a refusal with its reason", async () => {
    show([PERGAMON]);
    choose('Not closed', /source's own page/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14539, { proposalId: 31, answer: 'no', reasonCode: 'source-page' }));
  });

  it("states Turku Cathedral's two ends, and keeps them as they stand on a yes", async () => {
    // Today is in 2026, the year of the start: it still names that year, or "Feb 9" reads as 2028's.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30));
    try { show([TURKU]); } finally { vi.useRealTimers(); }
    expect(screen.getByText(/It gives (9 Feb 2026|Feb 9, 2026) to (2 Dec 2028|Dec 2, 2028)\./)).toBeTruthy();
    choose('Closed until then', /News or a notice/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9001, { proposalId: 32, answer: 'yes', reasonCode: 'official-notice' }));
  });
});

describe('a proposed season', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedAnswer.mockResolvedValue({ experienceId: 9002, proposalId: 33 });
  });

  it('asks whether Verla is open only in its months, and a yes sends the months as proposed', async () => {
    show([VERLA]);
    expect(screen.getByText(/Is Verla Groundwood and Board Mill open only from .* to .*\?/)).toBeTruthy();
    choose('Yes', /own website/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9002, {
      proposalId: 33, answer: 'yes', reasonCode: 'own-website', shifts: false,
    }));
  });

  it('sends that the months shift where the curator ticks it', async () => {
    show([VERLA]);
    fireEvent.click(screen.getByLabelText('The months shift from year to year'));
    choose('Yes', /own website/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9002, expect.objectContaining({ shifts: true })));
  });

  it('opens the month lists under "Other months…" and sends the months picked', async () => {
    show([VERLA]);
    fireEvent.click(screen.getByRole('button', { name: 'Other months…' }));
    expect(screen.getByLabelText('Open from')).toBeTruthy();
    choose('Yes, these months', /own website/);
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9002, expect.objectContaining({ fromMonth: 5, untilMonth: 9 })));
  });
});
