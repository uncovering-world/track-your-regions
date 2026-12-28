/**
 * The hand placement card (#2652). Thieboudienne was placed by hand in the
 * Wikivoyage Senegal; an admin merged Senegal and The Gambia into Senegambia,
 * where readers now find it. The card sets the two side by side, the new region
 * and The Gambia tinted, and asks where it goes: kept in Senegambia, put in West
 * Africa, or left out. A pick only chooses until its one button records it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerHandPlacement: vi.fn(),
  getWebsiteChecks: vi.fn().mockResolvedValue({ checks: [] }),
}));

import { answerHandPlacement } from '../../api/curation';
import { ApiError } from '../../api/fetchUtils';
import { HandPlacementCard } from './HandPlacementCard';

const mockedAnswer = answerHandPlacement as unknown as ReturnType<typeof vi.fn>;

const placement = {
  regionId: 812, regionName: 'Senegambia', worldViewName: 'Wikivoyage Regions',
  placedAt: '2026-03-12T10:00:00Z', addedByCurator: true, formerRegionName: 'Senegal',
  change: { act: 'merged', decidedAt: '2026-12-04T09:00:00Z' },
  formerHolds: { names: ['Senegal'], ids: [31], total: 1 },
  nowHolds: { names: ['Senegal', 'The Gambia'], ids: [31, 32], total: 2, added: [32] },
  offers: [{ id: 640, name: 'West Africa', holds: { names: ['Senegambia'], ids: [812], total: 1 } }],
  otherViews: [{ worldViewName: 'Administrative', regionId: 202, regionName: 'Senegal' }],
};

const THIEBOUDIENNE = {
  id: 20871, external_id: null, name: 'Thieboudienne', kind_name: 'Curators', kind: 'hand-placements',
  proposed: null, hand_placement: placement, region_names: ['Senegambia', 'Africa'], top_region_names: ['Africa'],
} as unknown as ReviewQueueItem;

let client: QueryClient;

function show(items: ReviewQueueItem[], onSkip?: () => void) {
  const onDone = vi.fn();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HandPlacementCard items={items} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onDone;
}

const row = (label: string) => screen.getByText(label).closest('tr') as HTMLElement;
const QUESTION = 'Where does Thieboudienne go in Wikivoyage Regions?';

describe('a hand placement an admin moved', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedAnswer.mockResolvedValue({ experienceId: 20871, regionId: 640 });
  });

  it('says only that it was placed by hand when a source brought the record', () => {
    show([{ ...THIEBOUDIENNE, hand_placement: { ...placement, addedByCurator: false } } as unknown as ReviewQueueItem]);
    expect(screen.getByText(/^Placed by hand on /)).toBeTruthy();
    expect(screen.queryByText(/Added by a curator/)).toBeNull();
  });

  it('sets the region then and now side by side, the new ones tinted, and asks where it goes', () => {
    show([THIEBOUDIENNE], vi.fn());
    expect(screen.getByText(/^Added by a curator · placed by hand on /)).toBeTruthy();
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads[0]).toBe('Wikivoyage Regions');
    expect(heads[1]).toMatch(/^Until /);
    expect(heads[2]).toMatch(/^Now, since /);
    expect(heads).toHaveLength(3);

    const region = within(row('Its region')).getAllByRole('cell').map((c) => c.textContent);
    expect(region).toEqual(['Its region', 'Senegal', 'Senegambia']);
    // The tint is on the names readers find it under now, and only there.
    expect(within(row('Its region')).getByText('Senegambia').tagName).toBe('SPAN');
    const holds = row('That region holds');
    expect(within(holds).getAllByRole('cell').map((c) => c.textContent)).toEqual(['That region holds', 'Senegal', 'Senegal, The Gambia']);
    expect(within(holds).getByText('The Gambia').tagName).toBe('SPAN');

    expect(screen.getByText('Merged by an admin')).toBeTruthy();
    expect(screen.getByText('In the Administrative view it is still in Senegal.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Region edits/ })).toBeNull();

    expect(screen.getByRole('heading', { level: 3, name: QUESTION })).toBeTruthy();
    const answers = within(screen.getByRole('group', { name: QUESTION }));
    expect(answers.getAllByRole('button').map((b) => b.textContent))
      .toEqual(['Keep it in Senegambia', 'Another region', 'Leave it out', 'Not sure']);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('offers the regions under and above it, and saves the one picked', async () => {
    const onDone = show([THIEBOUDIENNE]);
    fireEvent.click(screen.getByRole('button', { name: 'Another region' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'West Africa · holds Senegambia' }));
    // The pick closes the list, and the button it opened from is marked picked.
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByRole('button', { name: 'West Africa' }).getAttribute('aria-pressed')).toBe('true');
    // Said of the placement, not of readers: a curator may have refused it there.
    expect(screen.getByText('Until you save, it stays in Senegambia.')).toBeTruthy();
    expect(mockedAnswer).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save: in West Africa' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(20871, { regionId: 812, answer: 'move', toRegionId: 640 }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('says why an answer was refused, and reads the queue again when it was answered elsewhere', async () => {
    const sentence = 'This was answered already. Reload to see where it is now.';
    mockedAnswer.mockRejectedValue(new ApiError(sentence, 409, sentence, undefined));
    show([THIEBOUDIENNE]);
    const reread = vi.spyOn(client, 'invalidateQueries');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it in Senegambia' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: in Senegambia' }));
    await waitFor(() => expect(screen.getByText(sentence)).toBeTruthy());
    expect(reread).toHaveBeenCalled();
  });

  it('keeps it where readers find it, or leaves it out of the view', async () => {
    show([THIEBOUDIENNE]);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it in Senegambia' }));
    expect(screen.getByRole('button', { name: 'Save: in Senegambia' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: leave it out' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(20871, { regionId: 812, answer: 'leave_out' }));
  });

  it('says that a region still lists a place left out of it', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 20871, regionId: 812 });
    const onDone = show([THIEBOUDIENNE]);
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: leave it out' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Senegambia still lists Thieboudienne, by its location or by a placement in a region inside it.'));
  });

  it('tints only the division it gained when two share a name', () => {
    const nowHolds = { names: ['Victoria', 'Victoria'], ids: [51, 52], total: 2, added: [52] };
    show([{ ...THIEBOUDIENNE, hand_placement: { ...placement, nowHolds } } as unknown as ReviewQueueItem]);
    const holds = row('That region holds');
    expect(within(holds).getAllByRole('cell')[2].textContent).toBe('Victoria, Victoria');
    // One of the two is tinted, the one the region gained.
    expect(within(holds).getAllByText('Victoria').map((name) => name.tagName)).toEqual(['SPAN']);
  });

  it('drops a region picked once it is no longer offered, and Save with it, for good', () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const card = (item: ReviewQueueItem) => (
      <QueryClientProvider client={client}>
        <HandPlacementCard items={[item]} onDone={vi.fn()} />
      </QueryClientProvider>
    );
    const view = render(card(THIEBOUDIENNE));
    fireEvent.click(screen.getByRole('button', { name: 'Another region' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'West Africa · holds Senegambia' }));
    expect(screen.getByRole('button', { name: 'Save: in West Africa' })).toBeTruthy();
    const africa = { id: 600, name: 'Africa', holds: { names: ['West Africa'], ids: [640], total: 1 } };
    const reread = { ...THIEBOUDIENNE, hand_placement: { ...placement, offers: [africa] } } as unknown as ReviewQueueItem;
    view.rerender(card(reread));
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Another region' }).getAttribute('aria-pressed')).toBe('false');
    // Offered again, West Africa is not picked until the curator picks it.
    view.rerender(card(THIEBOUDIENNE));
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Another region' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('offers no other region where none is offered', () => {
    show([{ ...THIEBOUDIENNE, hand_placement: { ...placement, offers: [] } } as unknown as ReviewQueueItem]);
    expect(screen.queryByRole('button', { name: 'Another region' })).toBeNull();
  });

  it('says how many more a long list holds', () => {
    const nowHolds = { names: ['Dakar', 'Thiès'], ids: [41, 42], total: 14, added: [] };
    show([{ ...THIEBOUDIENNE, hand_placement: { ...placement, nowHolds } } as unknown as ReviewQueueItem]);
    expect(within(row('That region holds')).getByText(/Dakar, Thiès and 12 more/)).toBeTruthy();
  });

  it('reads a redrawn outline as the same region, with no date of an edit', () => {
    show([{
      ...THIEBOUDIENNE,
      hand_placement: {
        ...placement, formerRegionName: 'Senegambia', change: null,
        formerHolds: { names: [], ids: [], total: 0 }, nowHolds: { names: [], ids: [], total: 0, added: [] },
      },
    } as unknown as ReviewQueueItem]);
    expect(screen.getAllByRole('columnheader')[2].textContent).toBe('Now');
    expect(screen.queryByText(/since/)).toBeNull();
    expect(within(row('Its region')).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Its region', 'Senegambia', 'Senegambia']);
    expect(within(row('That region holds')).getAllByRole('cell').map((c) => c.textContent))
      .toEqual(['That region holds', 'Ground drawn by hand', 'That ground, redrawn']);
    expect(screen.getByText('Its outline was redrawn by an admin')).toBeTruthy();
    expect(screen.getByText('Before the redraw')).toBeTruthy();
  });

  it('writes nothing on "Not sure", and opens the next question', () => {
    const onSkip = vi.fn();
    show([THIEBOUDIENNE], onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });
});
