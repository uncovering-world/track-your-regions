/**
 * The proposal card (#2649), laid out as a fact check (#2673). The Pergamon
 * Museum's OpenStreetMap object says "off" with no end; its head links its
 * Wikipedia article, and every fact read names its source (#2677). Turku
 * Cathedral's object gives its ends, which a yes keeps as they stand. The Sanssouci
 * Picture Gallery's says May to October. An answer is only chosen until its
 * one button records it, and "Not sure" writes nothing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/closures', () => ({ answerTimeProposal: vi.fn() }));
vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  getWebsiteChecks: vi.fn().mockResolvedValue({ checks: [] }),
}));

import { answerTimeProposal } from '../../api/closures';
import { TimeProposalCard, placeLine } from './TimeProposalCard';

const mockedAnswer = answerTimeProposal as unknown as ReturnType<typeof vi.fn>;

const proposal = {
  proposalId: 31, what: 'closure', from: null, until: null, fromMonth: null, untilMonth: null,
  osmRef: 'way/313659704', openingHours: 'off', osmName: 'Pergamonmuseum',
  osmDescription: 'Closed due to renovations', layerAsOf: '2026-11-29T12:00:00Z', proposedAt: '2026-11-29T13:00:00Z',
};

const PERGAMON = {
  id: 14539, external_id: 'Q154282', name: 'Pergamon Museum', kind_name: 'Archaeology', kind: 'time-proposals',
  membership_id: 4307, proposed: null, time_proposal: proposal,
  website_url: 'https://www.smb.museum/museen-einrichtungen/pergamonmuseum/',
  wikipedia_url: 'https://en.wikipedia.org/wiki/Pergamon_Museum',
  region_names: ['Berlin', 'Europe', 'Germany'], top_region_names: ['Europe', 'Germany'],
} as unknown as ReviewQueueItem;

const TURKU = {
  ...PERGAMON, id: 9001, name: 'Turku Cathedral', kind_name: 'Places of worship', website_url: null, wikipedia_url: null,
  time_proposal: {
    ...proposal, proposalId: 32, openingHours: '2026 Feb 09-2028 Dec 02 off', osmDescription: null,
    from: { year: 2026, month: 2, day: 9 }, until: { year: 2028, month: 12, day: 2 },
  },
} as unknown as ReviewQueueItem;

const SANSSOUCI = {
  ...PERGAMON, id: 9003, name: 'Sanssouci Picture Gallery', kind_name: 'Art Museums', website_url: 'https://www.spsg.de/',
  time_proposal: {
    ...proposal, proposalId: 34, what: 'season', fromMonth: 5, untilMonth: 10, osmName: 'Bildergalerie',
    openingHours: 'May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off',
    osmDescription: 'Bildergalerie für die Gemäldesammlung Friedrichs des Großen',
  },
} as unknown as ReviewQueueItem;

function show(items: ReviewQueueItem[], onSkip?: () => void) {
  const onDone = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TimeProposalCard items={items} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onDone;
}

function pick(field: string, option: RegExp | string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: field }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

const save = (name: string | RegExp) => screen.getByRole('button', { name });
const row = (label: string) => screen.getByText(label).closest('tr') as HTMLElement;

describe('a proposed closure', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedAnswer.mockResolvedValue({ experienceId: 14539, proposalId: 31 });
  });

  it('says what OpenStreetMap says, asks, and offers the answers and the site to check right under it', () => {
    show([PERGAMON], vi.fn());
    expect(screen.getByText('Berlin, Germany, Europe')).toBeTruthy();
    expect(screen.getByText('OpenStreetMap says it is closed, with no end date.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Is Pergamon Museum closed?' })).toBeTruthy();
    const answers = within(screen.getByRole('group', { name: 'Is Pergamon Museum closed?' }));
    expect(answers.getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes, closed', 'No, it is open', 'Not sure']);
    expect(answers.getByRole('link', { name: 'smb.museum ↗' }).getAttribute('href'))
      .toBe('https://www.smb.museum/museen-einrichtungen/pergamonmuseum/');
    // Nothing to record before an answer: no step, and no button that records.
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it("links the place's Wikipedia article beside its place line", () => {
    show([PERGAMON]);
    const article = screen.getByRole('link', { name: 'Wikipedia ↗' });
    expect(article.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Pergamon_Museum');
    expect(article.parentElement).toBe(screen.getByText('Berlin, Germany, Europe').parentElement);
  });

  it('links no article where the place has none, or where the stored address is refused', () => {
    show([TURKU]);
    expect(screen.queryByRole('link', { name: 'Wikipedia ↗' })).toBeNull();
    cleanup();
    show([{ ...PERGAMON, wikipedia_url: 'javascript:alert(1)' } as ReviewQueueItem]);
    expect(screen.queryByRole('link', { name: 'Wikipedia ↗' })).toBeNull();
  });

  it('says the day it read the place and credits OpenStreetMap, without a click (ADR-0059 decision 3)', () => {
    show([PERGAMON]);
    expect(screen.getByRole('button', { name: 'What we read about it, and where' })).toHaveAttribute('aria-expanded', 'false');
    const credit = screen.getByRole('link', { name: '© OpenStreetMap contributors' });
    expect(credit.closest('.MuiCollapse-root')).toBeNull();
    expect(credit.closest('p')?.textContent).toMatch(/^Read on (29 November 2026|November 29, 2026)\. © OpenStreetMap contributors$/);
  });

  it('folds what it read as a table that names the source of every row', () => {
    show([PERGAMON]);
    fireEvent.click(screen.getByRole('button', { name: 'What we read about it, and where' }));
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['What', 'Says', 'Source']);
    for (const what of ['Opening hours', 'Note', 'End date']) {
      expect(within(row(what)).getByRole('link', { name: 'OpenStreetMap ↗' }).getAttribute('href'))
        .toBe('https://www.openstreetmap.org/way/313659704');
    }
    expect(within(row('Opening hours')).getByText('off')).toBeTruthy();
    expect(within(row('Note')).getByText('Closed due to renovations')).toBeTruthy();
    expect(within(row('End date')).getByText('none given')).toBeTruthy();
    expect(screen.queryByText('Object on the map')).toBeNull();
  });

  it('asks a yes for its end, why and how the curator knows, and records nothing until its button', async () => {
    const onDone = show([PERGAMON]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, closed' }));
    expect(screen.getByRole('button', { name: 'Yes, closed' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Until when?')).toBeTruthy();
    expect(save('Save: closed, no end date known')).toBeDisabled();

    pick('Year', '2027');
    pick('Why closed', 'Renovation');
    pick('How do you know?', 'Their website');
    expect(mockedAnswer).not.toHaveBeenCalled();

    fireEvent.click(save('Save: closed until 2027'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14539, {
      proposalId: 31, answer: 'yes', reasonCode: 'own-website', why: 'renovation', until: { year: 2027, month: null, day: null },
    }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(undefined, 14539));
  });

  it('sends a closure with no end known as null, from the box that says so', async () => {
    show([PERGAMON]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, closed' }));
    pick('How do you know?', /News or a notice/);
    // Neither a year nor the box: the end is not given yet.
    expect(save('Save: closed, no end date known')).toBeDisabled();
    fireEvent.click(screen.getByLabelText('No end date known'));
    fireEvent.click(save('Save: closed, no end date known'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14539, {
      proposalId: 31, answer: 'yes', reasonCode: 'official-notice', until: null,
    }));
  });

  it('asks a no only how the curator knows, and records "open"', async () => {
    show([PERGAMON]);
    fireEvent.click(screen.getByRole('button', { name: 'No, it is open' }));
    expect(screen.queryByText('Until when?')).toBeNull();
    pick('How do you know?', 'Their website');
    expect(mockedAnswer).not.toHaveBeenCalled();
    fireEvent.click(save('Save: open'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14539, { proposalId: 31, answer: 'no', reasonCode: 'own-website' }));
  });

  it('writes nothing on "Not sure", and opens the next question', () => {
    const onSkip = vi.fn();
    show([PERGAMON], onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('passes over one question of a place that has two, and only after the last opens the next place', () => {
    const onSkip = vi.fn();
    const season = { ...SANSSOUCI, id: PERGAMON.id, name: PERGAMON.name } as ReviewQueueItem;
    show([PERGAMON, season], onSkip);
    expect(screen.getAllByRole('button', { name: 'Not sure' })).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Not sure' })[0]);
    expect(onSkip).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: /Is Pergamon Museum closed\?/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /Is it closed from November to April\?/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('asks a question passed over again once the place has no other left', () => {
    const onSkip = vi.fn();
    const season = { ...SANSSOUCI, id: PERGAMON.id, name: PERGAMON.name } as ReviewQueueItem;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const card = (items: ReviewQueueItem[]) => (
      <QueryClientProvider client={client}>
        <TimeProposalCard items={items} onDone={vi.fn()} onSkip={onSkip} />
      </QueryClientProvider>
    );
    const { rerender } = render(card([PERGAMON, season]));
    fireEvent.click(screen.getAllByRole('button', { name: 'Not sure' })[0]);
    // The season is answered, and the queue's next read holds the closure alone.
    rerender(card([PERGAMON]));

    expect(screen.getByRole('heading', { name: /Is Pergamon Museum closed\?/ })).toBeInTheDocument();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it("states Turku Cathedral's two ends, and keeps them as they stand on a yes", async () => {
    // Today is in 2026, the year of the start: it still names that year, or "Feb 9" reads as 2028's.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 30));
    try { show([TURKU]); } finally { vi.useRealTimers(); }
    expect(screen.getByText(/OpenStreetMap says it is closed from (9 Feb 2026|Feb 9, 2026) to (2 Dec 2028|Dec 2, 2028)\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, closed' }));
    pick('How do you know?', /News or a notice/);
    fireEvent.click(save(/^Save: closed until (2 Dec 2028|Dec 2, 2028)$/));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9001, { proposalId: 32, answer: 'yes', reasonCode: 'official-notice' }));
  });
});

describe('a proposed season', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedAnswer.mockResolvedValue({ experienceId: 9003, proposalId: 34 });
  });

  it('asks whether the Sanssouci Picture Gallery is closed in the months OpenStreetMap leaves out', () => {
    show([SANSSOUCI]);
    expect(screen.getByText('OpenStreetMap says it is open only from May to October.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Is it closed from November to April?' })).toBeTruthy();
    const answers = within(screen.getByRole('group', { name: 'Is it closed from November to April?' }));
    expect(answers.getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'Other months…', 'No, open all year']);
  });

  it("says the season in words, with its days and hours, and the value as written there, without the mapper's note", () => {
    show([SANSSOUCI]);
    fireEvent.click(screen.getByRole('button', { name: 'What we read about it, and where' }));
    expect(row('Open').textContent)
      .toMatch(/^Open(1 May|May 1) to (31 October|October 31), Tuesday to Sunday and holidays, 10:00 to 17:30OpenStreetMap ↗$/);
    expect(row('Closed').textContent).toMatch(/^Closed(1 November|November 1) to (30 April|April 30)OpenStreetMap ↗$/);
    expect(within(row('As written there')).getByText('May 01-Oct 31 PH,Tu-Su 10:00-17:30; Nov 01-Apr 30 off')).toBeTruthy();
    expect(screen.queryByText('Note')).toBeNull();
  });

  it('a yes records the months as proposed, and whether they shift, only from its button', async () => {
    show([SANSSOUCI]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByLabelText('The months shift a little from year to year'));
    pick('How do you know?', 'Their website');
    expect(mockedAnswer).not.toHaveBeenCalled();
    fireEvent.click(save('Save: closed from November to April'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9003, {
      proposalId: 34, answer: 'yes', reasonCode: 'own-website', shifts: true,
    }));
  });

  it('opens the month lists under "Other months…" and records the months picked', async () => {
    show([SANSSOUCI]);
    fireEvent.click(screen.getByRole('button', { name: 'Other months…' }));
    pick('To', 'September');
    pick('How do you know?', 'Their website');
    fireEvent.click(save('Save: open from May to September'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9003, expect.objectContaining({ fromMonth: 5, untilMonth: 9 })));
  });

  it('a no records "open all year" with its own reasons', async () => {
    show([SANSSOUCI]);
    fireEvent.click(screen.getByRole('button', { name: 'No, open all year' }));
    expect(screen.queryByLabelText('The months shift a little from year to year')).toBeNull();
    pick('How do you know?', /source's own page/);
    fireEvent.click(save('Save: open all year'));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(9003, { proposalId: 34, answer: 'no', reasonCode: 'source-page' }));
  });
});

describe('placeLine', () => {
  it('names the narrowest regions first, at most three', () => {
    expect(placeLine({ region_names: ['Berlin', 'Europe', 'Germany'], top_region_names: ['Europe', 'Germany'] }))
      .toBe('Berlin, Germany, Europe');
    expect(placeLine({ region_names: null, top_region_names: null })).toBe('');
  });
});
