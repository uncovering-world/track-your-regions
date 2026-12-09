/**
 * The series card (#2126). Wikidata names 43 parts of the Catacombs of Rome,
 * 20.1 km apart, and four of them are catalogue places; the Airlift Memorial is
 * a sculpture series of three memorials the catalogue holds none of. The card
 * says what was read, asks whether the place is one place or a group of places,
 * and records the pick with one button.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerSeriesQuestion: vi.fn(),
}));

import { answerSeriesQuestion } from '../../api/curation';
import { SeriesQuestionCard } from './SeriesQuestionCard';

const mockedAnswer = answerSeriesQuestion as unknown as ReturnType<typeof vi.fn>;

const catacomb = (id: number, name: string, item: string, distanceM: number, waiting: boolean, inScope = true) => ({
  place: {
    id, name, subtitle: 'catacomb in Rome, Italy', kind_name: 'Archaeology', waiting,
    image_url: null, image_credit: null, longitude: 12.5, latitude: 41.86,
  },
  item, distanceM, inScope,
});

const CATACOMBS_QUESTION = {
  item: 'Q741051', askedAt: '2026-12-09T08:00:00Z', readAt: '2026-12-09T08:00:00Z', parts: 43, partsNamed: [],
  partsSpreadM: 20100, nearestPartM: 952, ownSpreadM: null, groupClass: null,
  members: [
    catacomb(56101, 'Catacombs of Domitilla', 'Q1050894', 3991, true),
    catacomb(56102, 'Catacomb of Priscilla', 'Q1050906', 4009, true),
    catacomb(56103, 'Catacomb of Callixtus', 'Q1050885', 4089, false),
    catacomb(56104, 'Catacombs of San Sebastiano', 'Q1050925', 4553, true),
  ],
};

const item = (id: number, name: string, question: unknown) => ({
  id, external_id: null, name, kind_name: 'Archaeology', kind: 'series-questions', proposed: null,
  series_question: question, region_names: ['Lazio', 'Italy', 'Europe'], top_region_names: ['Europe'],
} as unknown as ReviewQueueItem);

const CATACOMBS = item(13534, 'Catacombs of Rome', CATACOMBS_QUESTION);
const AIRLIFT = item(53204, 'Airlift Memorial', {
  item: 'Q878229', askedAt: '2026-12-09T08:00:00Z', readAt: '2026-12-09T08:00:00Z', parts: 3,
  partsNamed: [
    { item: 'Q9880601', label: 'Berlin Airlift Memorial' }, { item: 'Q9880602', label: 'Frankfurt Airlift Memorial' },
    { item: 'Q9880603', label: 'Celle Airlift Memorial' },
  ],
  partsSpreadM: 431100, nearestPartM: 1, ownSpreadM: null, groupClass: { item: 'Q19479037', label: 'sculpture series' },
  members: [],
});

function show(one: ReviewQueueItem, onSkip?: () => void) {
  const onDone = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SeriesQuestionCard item={one} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onDone;
}

const cells = (label: string) => within(screen.getByText(label).closest('tr') as HTMLElement)
  .getAllByRole('cell').map((cell) => cell.textContent);
const QUESTION = 'Is Catacombs of Rome one place, or a group of places?';

describe('a place that may be a group of places', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
  });

  it('says what Wikidata states, its pin among its parts and the four catalogue places', () => {
    show(CATACOMBS, vi.fn());
    expect(cells('Its parts')).toEqual(['Its parts', '43 places', 'Wikidata ↗']);
    expect(cells('Farthest two apart')).toEqual(['Farthest two apart', '20.1 km', 'Wikidata ↗']);
    expect(cells('Its pin')).toEqual(['Its pin', '952 m from the nearest part', 'Wikidata ↗']);
    expect(cells('In the catalogue')).toEqual(['In the catalogue', '4 of its parts', '']);
    expect(cells('Catacombs of Domitilla')).toEqual(['Catacombs of Domitilla', '4 km from its pin', 'Wikidata ↗']);
    expect(screen.queryByText('What it is')).toBeNull();
    expect(screen.getByText(/Until you answer, visitors see it as one place with one pin\./)).toBeTruthy();
    const answers = within(screen.getByRole('group', { name: QUESTION })).getAllByRole('button').map((b) => b.textContent);
    expect(answers).toEqual(['A group of places', 'One place', 'Not sure']);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('makes it a group of the places ticked, all four at first', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 13534, answer: 'series', members: [56101, 56102, 56103] });
    show(CATACOMBS);
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    expect(screen.getByRole('heading', { name: 'Which places are its parts?' })).toBeTruthy();
    expect(screen.getByText(/^Its pin goes\. The places you tick are drawn instead/)).toBeTruthy();
    expect(screen.getAllByText('Wikidata says it is a part · 4 km from its pin')).toHaveLength(2);
    expect(screen.getByText('A place waiting for a curator is drawn once it is published.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save: a group of 4' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Catacombs of San Sebastiano' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: a group of 3' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(13534, { answer: 'series', members: [56101, 56102, 56103] }));
  });

  it('offers no tick on a place outside the curator\'s regions', () => {
    const outside = { ...CATACOMBS_QUESTION, members: [...CATACOMBS_QUESTION.members.slice(0, 3), catacomb(56104, 'Catacombs of San Sebastiano', 'Q1050925', 4553, true, false)] };
    show(item(13534, 'Catacombs of Rome', outside));
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    const tick = screen.getByRole('checkbox', { name: 'Catacombs of San Sebastiano' }) as HTMLInputElement;
    expect(tick.checked).toBe(false);
    expect(tick.disabled).toBe(true);
    expect(screen.getByText('Outside the regions you curate')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save: a group of 3' })).toBeTruthy();
  });

  it('sends no member a later read finds outside the curator\'s regions, and shows it unticked', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 13534, answer: 'series', members: [56101, 56102, 56103] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const card = (one: ReviewQueueItem) => (
      <QueryClientProvider client={client}><SeriesQuestionCard item={one} onDone={vi.fn()} /></QueryClientProvider>
    );
    const { rerender } = render(card(CATACOMBS));
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    const outside = { ...CATACOMBS_QUESTION, members: [...CATACOMBS_QUESTION.members.slice(0, 3), catacomb(56104, 'Catacombs of San Sebastiano', 'Q1050925', 4553, true, false)] };
    rerender(card(item(13534, 'Catacombs of Rome', outside)));
    expect((screen.getByRole('checkbox', { name: 'Catacombs of San Sebastiano' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a group of 3' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(13534, { answer: 'series', members: [56101, 56102, 56103] }));
  });

  it('keeps one place, never asking again', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 13534, answer: 'not_series', members: [] });
    show(CATACOMBS);
    fireEvent.click(screen.getByRole('button', { name: 'One place' }));
    expect(screen.getByText('It keeps its one pin, and this question is not asked again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: one place' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(13534, { answer: 'not_series' }));
  });

  it('makes the Airlift Memorial a group with no part yet, saying nothing is drawn until one is added', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 53204, answer: 'series', members: [] });
    show(AIRLIFT);
    expect(cells('What it is')).toEqual(['What it is', 'A sculpture series', 'Wikidata ↗']);
    expect(cells('Its parts')[1]).toBe('3 places: Berlin Airlift Memorial, Frankfurt Airlift Memorial, Celle Airlift Memorial');
    expect(cells('Its pin')[1]).toBe('On one of its parts');
    expect(cells('In the catalogue')[1]).toBe('None of its parts');
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    expect(screen.getByText('None of its 3 parts is in the catalogue yet.')).toBeTruthy();
    expect(screen.getByText(/nothing is drawn on the map until a part is added\. Its pin goes\./)).toBeTruthy();
    expect(screen.getByText('Add a part from its card once one is in the catalogue.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: a group, no part yet' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(53204, { answer: 'series', members: [] }));
  });

  it('moves on without writing on Not sure', () => {
    const onSkip = vi.fn();
    show(CATACOMBS, onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });
});
