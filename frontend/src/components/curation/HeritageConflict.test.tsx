/**
 * The conflict a World Heritage fact a curator corrected raises when a later
 * run still reads UNESCO's data otherwise (#2648). Seville, whose (vi) a
 * curator restored on 3 November 2026, read again by UNESCO's dataset as
 * (i)(ii)(iii).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { criterionLabel } from '../../utils/unescoCriteria';
import { HeritageConflictCard, heritageConflictQuestion, isHeritageConflict } from './HeritageConflict';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { displayName: 'Ana' } }) }));
const fetchHeritage = vi.fn();
vi.mock('../../api/heritage', () => ({ fetchPlaceHeritage: (...args: unknown[]) => fetchHeritage(...args) }));

/** The card under a query client; the place's record answers none unless a test says otherwise. */
function renderCard(card: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{card}</QueryClientProvider>);
}

const NAME = 'Cathedral, Alcázar and Archivo de Indias in Seville';
const criteria = {
  field: 'heritage.criteria', old: ['(i)', '(ii)', '(iii)', '(vi)'], new: ['(i)', '(ii)', '(iii)'],
  curatedConflict: true, claim: { by: 'Ana', at: '2026-11-03T10:00:00Z' },
};
const SEVILLE = { id: 1, name: NAME, external_id: '383', proposed: [criteria], sync_log_id: 77 } as unknown as ReviewQueueItem;

describe('the question a World Heritage conflict asks', () => {
  it('asks the curator who corrected the criteria whether to keep them', () => {
    // The day is written as the date words write it, which leave out the year still running.
    expect(heritageConflictQuestion(NAME, [criteria], 'Ana')).toEqual({
      question: `Keep your criteria for ${NAME}?`,
      line: expect.stringMatching(/^You corrected the criteria on .*Nov.*\. UNESCO’s data leaves out “Tied to events or ideas”\. Your value stays until you answer\.$/),
      owner: 'mine',
    });
  });

  it('names another curator, and says readers see the stays', () => {
    const danger = {
      field: 'heritage.danger', old: [], new: [{ from: { year: 2004, month: 7, day: null }, ended: true, until: { year: 2006, month: 7, day: null } }],
      claim: { by: 'Ben', at: '2026-11-03T10:00:00Z' },
    };
    const { question, line } = heritageConflictQuestion('Cologne Cathedral', [danger], 'Ana');
    expect(question).toBe('Keep the curator’s Danger List stays for Cologne Cathedral?');
    expect(line).toMatch(/^Ben corrected the Danger List stays on .*Nov.*\. Readers see that value until you answer\.$/);
    // The same correction once Ben's account is deleted (#1176).
    const gone = { ...danger, claim: { ...danger.claim, by: 'a deleted account' } };
    expect(heritageConflictQuestion('Cologne Cathedral', [gone], 'Ana').line).toMatch(/^A deleted account corrected the Danger List stays on /);
  });

  it('says so where the curator\'s value now matches UNESCO\'s, rather than naming nothing', () => {
    const back = { ...criteria, old: ['(iii)', '(ii)', '(i)'] };
    expect(heritageConflictQuestion(NAME, [back], 'Ana').line)
      .toMatch(/^You corrected the criteria on .*Nov.*\. It now matches UNESCO’s data\. Your value stays until you answer\.$/);
  });

  it('says how UNESCO\'s reading differs without giving the curator an edit they did not make', () => {
    // Ana put (iii) for (ii); the run reads (i)(iii)(iv). (iv) was never in her record.
    const swapped = { ...criteria, old: ['(i)', '(iii)'], new: ['(i)', '(iii)', '(iv)'] };
    const { line } = heritageConflictQuestion(NAME, [swapped], 'Ana');
    expect(line).toContain(`UNESCO’s data lists “${criterionLabel('(iv)')}”.`);
    expect(line).not.toMatch(/took out|added/);
  });

  it('names the Danger List stays as what readers see, beside a fact they are not shown', () => {
    const area = { field: 'heritage.area', old: 13, new: 12, claim: { by: 'Ben', at: '2026-11-04T10:00:00Z' } };
    const danger = { field: 'heritage.danger', old: [], new: [{ from: { year: 2013, month: null, day: null }, ended: false, until: null }], claim: criteria.claim };
    expect(heritageConflictQuestion(NAME, [area, danger], 'Ana').line)
      .toBe('You and Ben corrected these facts. Readers see the corrected Danger List stays until you answer.');
  });

  it('is asked only where every field is a World Heritage fact', () => {
    expect(isHeritageConflict([criteria])).toBe(true);
    expect(isHeritageConflict([criteria, { field: 'location', old: null, new: null }])).toBe(false);
    expect(isHeritageConflict([])).toBe(false);
  });
});

describe('HeritageConflictCard', () => {
  /** Seville's record as the curator left it: (vi) restored, 13 ha. */
  const RECORD = { heritage: { facts: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], area_ha: 13, stays: [], listings: [] } } };
  beforeEach(() => fetchHeritage.mockReset().mockResolvedValue(RECORD));

  it('shows the curator\'s answer beside UNESCO\'s, and answers with the fields', async () => {
    const onKeep = vi.fn();
    const onUse = vi.fn();
    renderCard(<HeritageConflictCard item={SEVILLE} busy={false} refusal={null} onKeep={onKeep} onUse={onUse} />);

    expect(screen.getByRole('heading', { name: `Keep your criteria for ${NAME}?` })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Your answer' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `UNESCO: ${NAME}` })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/383');
    // Keep keeps the value the record holds, so it waits for the record's read, and says nothing of the run's snapshot meanwhile.
    expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeDisabled();
    expect(screen.getByText('Reading the place’s record…')).toBeInTheDocument();
    expect(screen.queryByText(/Tied to events or ideas/)).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Keep my answer' }));
    expect(onKeep).toHaveBeenCalledWith(['heritage.criteria']);
    fireEvent.click(screen.getByRole('button', { name: 'Use UNESCO’s' }));
    expect(onUse).toHaveBeenCalledWith(['heritage.criteria']);
  });

  it('answers each fact on its own where it asks about several, and names whose answer another curator gave', async () => {
    const area = { field: 'heritage.area', old: 13, new: 12, curatedConflict: true, claim: { by: 'Ben', at: '2026-11-03T10:00:00Z' } };
    const bens = { ...SEVILLE, proposed: [{ ...criteria, claim: area.claim }, area] } as unknown as ReviewQueueItem;
    const onKeep = vi.fn();
    const onUse = vi.fn();
    renderCard(<HeritageConflictCard item={bens} busy={false} refusal={null} onKeep={onKeep} onUse={onUse} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep their criteria' })).toBeEnabled());

    fireEvent.click(screen.getByRole('button', { name: 'Keep their criteria' }));
    expect(onKeep).toHaveBeenCalledWith(['heritage.criteria']);
    fireEvent.click(screen.getByRole('button', { name: 'Use UNESCO’s area' }));
    expect(onUse).toHaveBeenCalledWith(['heritage.area']);
    fireEvent.click(screen.getByRole('button', { name: 'Keep all their answers' }));
    expect(onKeep).toHaveBeenLastCalledWith(['heritage.criteria', 'heritage.area']);
    expect(screen.queryByRole('button', { name: 'Keep my answer' })).toBeNull();
  });

  it('names each fact\'s own claimant where Ana corrected the criteria and Ben the area', () => {
    const area = { field: 'heritage.area', old: 13, new: 12, curatedConflict: true, claim: { by: 'Ben', at: '2026-11-04T10:00:00Z' } };
    const both = { ...SEVILLE, proposed: [criteria, area] } as unknown as ReviewQueueItem;
    const { question, line, owner } = heritageConflictQuestion(NAME, both.proposed!, 'Ana');
    expect(owner).toBe('mixed');
    expect(question).toBe(`Keep the corrected World Heritage facts for ${NAME}?`);
    expect(line).toBe('You and Ben corrected these facts. These values stay until you answer.');

    renderCard(<HeritageConflictCard item={both} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />);
    expect(screen.getByRole('columnheader', { name: 'Curators’ answers' })).toBeInTheDocument();
    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(screen.getByText('Ben’s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep my criteria' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep their area' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep all the answers' })).toBeInTheDocument();
  });

  it('shows the area the record holds now, which Keep keeps, over the one the run saw', async () => {
    const area = { field: 'heritage.area', old: 13, new: 12, curatedConflict: true, claim: { by: 'Ana', at: '2026-11-04T10:00:00Z' } };
    fetchHeritage.mockResolvedValue({ heritage: { facts: { criteria: ['(i)'], area_ha: 14, stays: [], listings: [] } } });
    renderCard(<HeritageConflictCard item={{ ...SEVILLE, proposed: [area] } as unknown as ReviewQueueItem} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeEnabled());
    const cells = within(screen.getByRole('row', { name: /^Area/ })).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent(/^14 ha$/);
    expect(cells[2]).toHaveTextContent(/^12 ha/);
    expect(screen.queryByText('13 ha')).toBeNull();
    expect(fetchHeritage).toHaveBeenCalledWith(1);
  });

  it('keeps Keep waiting while a cached record is read again', async () => {
    let answer: (value: unknown) => void = () => {};
    fetchHeritage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(queryKeys.curation.placeHeritage(1), RECORD);
    render(
      <QueryClientProvider client={client}>
        <HeritageConflictCard item={SEVILLE} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(fetchHeritage).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeDisabled();
    answer(RECORD);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeEnabled());
  });

  it('keeps Keep waiting while a cached record\'s refresh is paused offline', async () => {
    onlineManager.setOnline(false);
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      client.setQueryData(queryKeys.curation.placeHeritage(1), RECORD);
      render(
        <QueryClientProvider client={client}>
          <HeritageConflictCard item={SEVILLE} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />
        </QueryClientProvider>,
      );
      expect(await screen.findByText('Reading the place’s record…')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeDisabled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('keeps Keep waiting where the read finds no record of the place', async () => {
    fetchHeritage.mockResolvedValue({ heritage: null });
    renderCard(<HeritageConflictCard item={SEVILLE} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />);

    expect(await screen.findByText(/could not be read, so Keep waits/)).toBeInTheDocument();
    expect(screen.getByText('Not read')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeDisabled();
  });

  it('keeps Keep waiting, and says why, where the place\'s record cannot be read', async () => {
    // A read that failed and is not tried again on its own: the card holds no stored value to keep.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false } } });
    client.getQueryCache().build(client, { queryKey: queryKeys.curation.placeHeritage(1) })
      .setState({ status: 'error', error: new Error('offline'), fetchStatus: 'idle', data: undefined });
    render(
      <QueryClientProvider client={client}>
        <HeritageConflictCard item={SEVILLE} busy={false} refusal={null} onKeep={vi.fn()} onUse={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/could not be read, so Keep waits/)).toBeInTheDocument();
    expect(screen.getByText('Not read')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep my answer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Use UNESCO’s' })).toBeEnabled();
  });
});
