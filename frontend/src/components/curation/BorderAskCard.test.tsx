/**
 * The border card (#2999). The Darresham chapel's point lies 262 m inside
 * GADM's Nakhchivan, on the Azerbaijani bank of the Aras, though the chapel
 * stands on the Iranian one: the line is drawn off. Drobeta's point is one the
 * World Heritage list gives for Trajan's Bridge too, 258 m inside Serbia: the
 * point is off. The card says what was read, asks which side the place is on,
 * and records the pick with one button.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerBorderAsk: vi.fn(),
}));

// The map needs WebGL; the step is read through what the picker hands back.
vi.mock('../shared/LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (to: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 44.6239, lng: 22.6667 })}>Put the pin on the castrum</button>
  ),
}));

import { answerBorderAsk } from '../../api/curation';
import { BorderAskCard, nextRunWords } from './BorderAskCard';

const mockedAnswer = vi.mocked(answerBorderAsk);

const leaf = (regionId: number, name: string, country: string) => ({ regionId, name, country, layer: 'Administrative' });

const item = (id: number, name: string, ask: unknown) => ({
  id, external_id: null, name, kind_name: 'World Heritage Sites', kind: 'border-asks', proposed: null,
  border_ask: ask, region_names: ['Asia'], top_region_names: ['Asia'],
} as unknown as ReviewQueueItem);

const DARRESHAM = item(37657, 'Darresham Chapel', {
  latitude: 38.99, longitude: 45.4522222, approximate: null, sharedWith: [],
  pointSource: { id: 10, name: 'World Heritage components' }, reachM: 400,
  leaf: leaf(901, 'Nakhchivan', 'Azerbaijan'),
  near: [{ ...leaf(902, 'West Azarbaijan', 'Iran'), metres: 262 }],
});

const DROBETA = item(39585, 'Drobeta', {
  latitude: 44.6166667, longitude: 22.6666667, approximate: 'shared', sharedWith: ['Podul lui Traian'],
  pointSource: { id: 10, name: 'World Heritage components' }, reachM: 1400,
  leaf: leaf(903, 'Borski', 'Serbia'),
  near: [{ ...leaf(904, 'Mehedinți', 'Romania'), metres: 258 }],
});

function show(one: ReviewQueueItem, onSkip?: () => void) {
  const onDone = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <BorderAskCard item={one} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onDone;
}

const cells = (label: string) => within(screen.getByText(label).closest('tr') as HTMLElement)
  .getAllByRole('cell').slice(1).map((cell) => cell.textContent);

describe('a place whose point lies near a border', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
  });

  it('reads its point, its region, the nearest other and the border, then asks which side', () => {
    show(DARRESHAM, vi.fn());
    expect(cells('Its point')).toEqual(['38.9900°N, 45.4522°E', 'World Heritage components']);
    expect(cells('The region it is in')).toEqual(['Nakhchivan, Azerbaijan', 'Administrative']);
    expect(cells('The nearest other region')).toEqual(['West Azarbaijan, Iran', 'Administrative']);
    expect(cells('Their border')).toEqual(['262 m from the point', 'Administrative']);
    expect(screen.getByText('Readers find it in Nakhchivan, where its point lies, until a border or the point moves.')).toBeInTheDocument();
    const answers = within(screen.getByRole('group', { name: 'Is Darresham Chapel in Nakhchivan, or in West Azarbaijan?' }));
    expect(answers.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'In Nakhchivan, where its point is', 'In West Azarbaijan: the border is drawn off', 'The point is off', 'Not sure',
    ]);
  });

  it('says the point is given for another place too, where it is', () => {
    show(DROBETA);
    expect(cells('Its point')[0]).toBe('44.6167°N, 22.6667°E, also given for Podul lui Traian');
  });

  it('reports the line, and says the place stays where its point lies', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 37657, answer: 'line' });
    show(DARRESHAM);
    fireEvent.click(screen.getByRole('button', { name: 'In West Azarbaijan: the border is drawn off' }));
    expect(screen.getByText(/It stays in Nakhchivan until the border there is redrawn/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save: the border is drawn off, it is in West Azarbaijan' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(37657, { answer: 'line', regionId: 901, sideRegionId: 902 }));
  });

  it('keeps it where its point is', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 39585, answer: 'stands' });
    show(DROBETA);
    fireEvent.click(screen.getByRole('button', { name: 'In Borski, where its point is' }));
    expect(screen.getByText('It is asked again only if its point or this border moves.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save: in Borski' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(39585, { answer: 'stands', regionId: 903 }));
  });

  it('moves the point, saying how far and that the list will not move it back', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 39585, answer: 'moved' });
    show(DROBETA);
    fireEvent.click(screen.getByRole('button', { name: 'The point is off' }));
    expect(screen.getByText(/Saving keeps this point: the next World Heritage list run will not move it back\. Readers find it where the new point lies\./))
      .toBeInTheDocument();
    // Nothing moved yet: no move said, and nothing to save.
    expect(screen.queryByText(/of the current point/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Put the pin on the castrum' }));
    expect(screen.getByText('804 m north of the current point.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save: the point, 804 m north' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(39585, {
      answer: 'moved', regionId: 903, latitude: 44.6239, longitude: 22.6667,
    }));
  });

  it('names the run that would move a point back by its source, and none where a curator set it', () => {
    expect(nextRunWords({ id: 1, name: 'UNESCO World Heritage Sites' })).toBe('the next World Heritage list run');
    expect(nextRunWords({ id: 4, name: 'Places of worship' })).toBe('the next Places of worship run');
    expect(nextRunWords(null)).toBeNull();
  });

  it('offers no Not sure without a next place, and draws nothing without an ask', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <BorderAskCard item={item(1, 'Nowhere', null)} onDone={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
    show(DARRESHAM);
    expect(screen.queryByRole('button', { name: 'Not sure' })).toBeNull();
  });
});
