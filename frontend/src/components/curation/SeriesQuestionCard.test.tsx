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
  getSeriesCandidates: vi.fn(),
}));

vi.mock('../../api/parts', () => ({ findPartCandidates: vi.fn() }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAdmin: false }) }));

import { getSeriesCandidates, answerSeriesQuestion } from '../../api/curation';
import { findPartCandidates, type PartCandidate } from '../../api/parts';
import { SeriesQuestionCard } from './SeriesQuestionCard';

const mockedAnswer = answerSeriesQuestion as unknown as ReturnType<typeof vi.fn>;
const mockedFind = vi.mocked(findPartCandidates);

const catacomb = (id: number, name: string, item: string, distanceM: number, waiting: boolean, inScope = true) => ({
  place: {
    id, name, subtitle: 'catacomb in Rome, Italy', kind_name: 'Archaeology', waiting,
    image_url: null, image_credit: null, longitude: 12.5, latitude: 41.86,
  },
  item, distanceM, inScope,
});

const CATACOMBS_QUESTION = {
  item: 'Q741051', askedAt: '2026-12-09T08:00:00Z', readAt: '2026-12-09T08:00:00Z', parts: 43, partsNamed: [],
  partsSpreadM: 20100, nearestPartM: 952, ownSpreadM: null, groupClass: null, readAsGroup: null,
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
  readAsGroup: null, members: [],
});
/** Asked because Jev reads it as a group: its item names no part, and the catalogue holds none (#3308). */
const STONE_CIRCLES = item(16855, 'Senegambian stone circles', {
  item: 'Q846901', askedAt: '2026-12-21T08:00:00Z', readAt: '2026-12-21T08:00:00Z', parts: 0, partsNamed: [],
  partsSpreadM: null, nearestPartM: null, ownSpreadM: null, groupClass: null, readAsGroup: 0.99, members: [],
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
    // Wikidata asks it: no reading of Jev's is shown.
    expect(screen.queryByText(/^Jev reads it as/)).toBeNull();
    expect(screen.getByText(/Until you answer, visitors see it as one place with one pin\./)).toBeTruthy();
    const answers = within(screen.getByRole('group', { name: QUESTION })).getAllByRole('button').map((b) => b.textContent);
    expect(answers).toEqual(['A group of places', 'One place', 'The same place as …', 'Not sure']);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it("says a place is asked because Jev reads it as a group, and that Wikidata names none of its parts (#3308)", () => {
    show(STONE_CIRCLES, vi.fn());
    expect(screen.getByRole('note').textContent).toBe('Jev reads it as a group of separate places, each visited on its own');
    expect(screen.queryByText(/99/)).toBeNull();
    expect(cells('Its parts')).toEqual(['Its parts', 'None named', 'Wikidata ↗']);
    expect(cells('In the catalogue')).toEqual(['In the catalogue', 'None of its parts', '']);
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    expect(screen.getByText('Wikidata names none of its parts.')).toBeTruthy();
    expect(screen.queryByText(/None of its 0 parts/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save: a group, no part yet' })).toBeTruthy();
  });

  it('shows missing names, carries selection across pages and sends only the reviewed item keys', async () => {
    const candidates = Array.from({ length: 888 }, (_, i) => ({
      item: `Q${1000 + i}`, label: `Tower ${i}`, latitude: 55, longitude: 37, reason: null, memberId: null,
    }));
    vi.mocked(getSeriesCandidates).mockResolvedValue({ version: '12345', candidates });
    mockedAnswer.mockResolvedValue({ experienceId: 53204, answer: 'series', members: [1, 2] });
    show(item(53204, 'Dura-Europos', { ...CATACOMBS_QUESTION, parts: 888, hasCandidates: true, members: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'View all 888 parts' }));
    expect(await screen.findByText('Tower 0')).toBeTruthy();
    expect(mockedAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tower 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tower 12' }));
    fireEvent.change(screen.getByLabelText('Find a part'), { target: { value: 'Tower 887' } });
    expect(screen.getByText('Tower 887')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: a group of 2' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(53204, {
      answer: 'series', members: [], additions: { version: '12345', items: ['Q1001', 'Q1012'] },
    }));
  });

  it('withholds the complete-list choice while a selected member awaits publication', () => {
    show(CATACOMBS);
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    expect(screen.queryByRole('checkbox', { name: /complete list of group members/ })).toBeNull();
    expect(screen.getByText(/once all selected places are published/)).toBeTruthy();
  });

  it('certifies only an explicit choice and resets it after a member changes', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 13534, answer: 'series', members: [56101, 56102, 56103] });
    show(item(13534, 'Catacombs of Rome', { ...CATACOMBS_QUESTION,
      members: CATACOMBS_QUESTION.members.map(m => ({ ...m, place: { ...m.place, waiting: false } })),
    }));
    fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
    const choice = screen.getByRole('checkbox', { name: /complete list of group members/ }) as HTMLInputElement;
    expect(choice.checked).toBe(false);
    fireEvent.click(choice);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Catacombs of San Sebastiano' }));
    expect(choice.checked).toBe(false);
    expect(screen.getByText(/Wikidata named 43 parts/)).toBeTruthy();
    fireEvent.click(choice);
    fireEvent.click(screen.getByRole('button', { name: 'Save: a group of 3' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(13534, {
      answer: 'series', members: [56101, 56102, 56103], certify: true,
    }));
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

describe('the same place as … (#2126)', () => {
  // Medinet Habu (15323) and the places near it on the development catalogue of 9 December.
  const near = (id: number, name: string, kind: string, subtitle: string, distance: number, extra: Partial<PartCandidate> = {}): PartCandidate => ({
    place: { id, name, subtitle, kind_name: kind, waiting: false, image_url: null, image_credit: null, longitude: 32.6, latitude: 25.72 },
    distance_m: distance, near_name: null, taken: null, kept_out: false, also_part_of: null, named_part: false, ...extra,
  });
  const RAMESSES = near(14132, 'Mortuary Temple of Ramesses III', 'Places of worship', 'mortuary temple of Ramesses III in Egypt', 70, { named_part: true });
  const AMENHOTEP = near(14133, 'Mortuary Temple of Amenhotep III', 'Places of worship', 'temple of Egyptian pharaoh Amenhotep III', 771);
  const THEBES = near(15330, 'Thebes', 'Archaeology', 'ancient Egyptian city', 919, { taken: 'kind' });
  const DEIR = near(56200, 'Deir el-Medina', 'Towers', 'ancient village of workers', 1200, { taken: 'one-whole' });
  // Medinet Habu's own whole, an area: a place and its own part are two places (ADR-0218 decision 13).
  const NECROPOLIS = near(15331, 'Theban Necropolis', 'Monuments & memorials', 'necropolis on the west bank', 1500, { taken: 'loop' });
  const MEDINET_HABU = item(15323, 'Medinet Habu', {
    item: 'Q932622', askedAt: '2026-12-09T08:00:00Z', readAt: '2026-12-09T08:00:00Z', parts: 3, partsNamed: [],
    partsSpreadM: 263, nearestPartM: 70, ownSpreadM: null, groupClass: null, readAsGroup: null,
    members: [catacomb(14132, 'Mortuary Temple of Ramesses III', 'Q1361232', 70, false)],
  });

  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedFind.mockResolvedValue({ experienceId: 15323, role: 'same', near: true, candidates: [RAMESSES, AMENHOTEP, THEBES, DEIR, NECROPOLIS] });
  });

  it('offers the places near it, says which Wikidata names a part and which cannot be the same place', async () => {
    show(MEDINET_HABU);
    fireEvent.click(screen.getByRole('button', { name: 'The same place as …' }));
    expect(screen.getByRole('heading', { name: 'The same place as which?' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Find the place by name' })).toBeTruthy();
    expect(await screen.findByText('Wikidata says it is a part · 70 m from it')).toBeTruthy();
    expect(mockedFind).toHaveBeenCalledWith(15323, 'same', '');
    expect(screen.getByText('771 m from it')).toBeTruthy();
    expect(screen.getByText('It stands in a kind Medinet Habu stands in too. One place holds one record of a kind.')).toBeTruthy();
    expect(screen.getByText('It is a part of a whole Medinet Habu is a part of too. Two parts of one whole are two places.')).toBeTruthy();
    expect(screen.getByText('It is a whole or a part of Medinet Habu. A place and its own part are two places.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Choose' })).toHaveLength(2);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('folds Medinet Habu into the older entry it is the same place as, with one Save', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 15323, answer: 'same_place', members: [], mergeId: 61 });
    show(MEDINET_HABU);
    fireEvent.click(screen.getByRole('button', { name: 'The same place as …' }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Choose' }))[0]);
    expect(screen.getByRole('button', { name: 'Chosen' })).toBeTruthy();
    expect(screen.getByText(/^Medinet Habu folds into Mortuary Temple of Ramesses III, the older entry\./)).toBeTruthy();
    expect(screen.getByText(/You can undo it from its history\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: the same place as Mortuary Temple of Ramesses III' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(15323, { answer: 'same_place', sameAs: 14132 }));
  });

  it('says the place asked stays where it is the older entry', async () => {
    mockedFind.mockResolvedValue({
      experienceId: 15323, role: 'same', near: true, candidates: [near(56180, 'Medinet Habu temple', 'Towers', 'temple', 40)],
    });
    show(MEDINET_HABU);
    fireEvent.click(screen.getByRole('button', { name: 'The same place as …' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose' }));
    expect(screen.getByText(/^Medinet Habu temple folds into Medinet Habu, the older entry\./)).toBeTruthy();
  });
});

it('drops confirmation when a queue reread changes scope without a new timestamp', () => {
  const client = new QueryClient();
  const members = CATACOMBS_QUESTION.members.map(m => ({ ...m, place: { ...m.place, waiting: false } }));
  const card = (lastInScope: boolean) => (
    <QueryClientProvider client={client}>
      <SeriesQuestionCard item={item(13534, 'Catacombs of Rome', {
        ...CATACOMBS_QUESTION, members: members.map((m, i) => ({ ...m, inScope: i !== 3 || lastInScope })),
      })} onDone={vi.fn()} />
    </QueryClientProvider>
  );
  const { rerender } = render(card(true));
  fireEvent.click(screen.getByRole('button', { name: 'A group of places' }));
  const choice = () => screen.getByRole('checkbox', { name: /complete list of group members/ }) as HTMLInputElement;
  fireEvent.click(choice());
  expect(choice().checked).toBe(true);
  rerender(card(false));
  expect(choice().checked).toBe(false);
  rerender(card(true));
  expect(choice().checked).toBe(false);
});
