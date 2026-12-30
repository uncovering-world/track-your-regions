/**
 * The pair card when one Wikidata item proposed the pair (#2126, ADR-0218
 * decision 14), on the development catalogue's three pairs: Khajuraho's
 * temple group in Places of worship and the World Heritage site of 15 parts,
 * Baalbek's Archaeology entry and the site of three, and the Mausoleum of the
 * First Qin Emperor, drawn by the same outline as the site's part 441-001.
 * The card says what was read and where, asks what the two are to each other,
 * and records the pick with one button.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', async (original) => ({
  ...await original<typeof import('../../api/curation')>(),
  answerMergeProposals: vi.fn(),
  suggestMergeProposals: vi.fn(() => new Promise(() => {})),
}));

import { answerMergeProposals } from '../../api/curation';
import { MergeProposalsCard } from './MergeProposalsCard';

const mockedAnswer = vi.mocked(answerMergeProposals);

type Pair = NonNullable<ReviewQueueItem['merge_group']>['pairs'][number];
type Shared = NonNullable<Pair['sharedItem']>;
type Part = Shared['parts'][number];

const part = (id: number, name: string, ref: string | null, distanceM: number, more: Partial<Part> = {}): Part => ({
  id, name, ref, distanceM, holdsPin: false, sameOutline: false, imageUrl: null, imageCredit: null, ...more,
});

const KHAJURAHO_PARTS = [
  part(37428, 'Protected Temple Area. Western Group.', '240-001', 177, { holdsPin: true }),
  ...['Chausath Jogini Temple', 'Chopra or square tank', 'Laguan Mahadeva Temple', 'Brahma Temple', 'Hanuman statue',
    'Ghanti Temple', 'Javari Temple', 'Kakra Marh', 'Vamana Temple', 'Adinath Temple', 'Parsvanatha Temple',
    'Santinatha Temple', 'Duladeo Temple', 'Chaturbuj Temple']
    .map((name, i) => part(37429 + i, name, `240-0${String(i + 2).padStart(2, '0')}`, 500 + i * 100)),
];

const pair = (proposalId: number, otherId: number, otherName: string, shared: Omit<Shared, 'wholeId' | 'wholeName'>): Pair => ({
  proposalId, placeA: otherId, placeB: otherId, distanceM: 0, nameSimilarity: 1, exact: false, reachM: 0,
  foundBy: 'shared_item', matchedWords: null, statement: null, proposedAt: '2026-12-09T08:00:00Z',
  sharedItem: { ...shared, wholeId: otherId, wholeName: otherName },
});

const item = (id: number, name: string, kindId: number, kindName: string, kindType: string, pairs: Pair[]) => ({
  id, external_id: null, name, kind_id: kindId, kind_name: kindName, kind_type: kindType, kind: 'merge-proposals',
  proposed: null, region_names: ['Asia'], top_region_names: ['Asia'],
  // A pair's places in the order the table holds them, the lower id first.
  merge_group: { places: [], spreadM: null, commonRegion: null, wholes: [], pairs: pairs.map(one => ({
    ...one, placeA: Math.min(id, one.placeA), placeB: Math.max(id, one.placeA),
  })) },
} as unknown as ReviewQueueItem);

const KHAJURAHO = item(13685, 'Khajuraho Group of Monuments', 4, 'Places of worship', 'temple', [
  pair(901, 170, 'Khajuraho Group of Monuments', {
    item: 'Q167298', label: 'Khajuraho Group of Monuments', description: 'historical temples located in India',
    wholeKinds: ['World Heritage Sites'], wholeRef: '240', placeHasPin: true, placeAreaKm2: null, placeOutline: null, placeOutlineLicence: null,
    partsSpreadM: 3868, parts: KHAJURAHO_PARTS, partsInKind: 6, partsInKindWaiting: 6,
  }),
]);

const BAALBEK = item(14736, 'Baalbek (Baalbek-Hermel)', 5, 'Archaeology', 'site', [
  pair(902, 644, 'Baalbek', {
    item: 'Q178835', label: 'Baalbek', description: 'city in Baalbek-Hermel, Lebanon',
    wholeKinds: ['World Heritage Sites'], wholeRef: '294', placeHasPin: true, placeAreaKm2: null, placeOutline: null, placeOutlineLicence: null,
    partsSpreadM: 808, partsInKind: 0, partsInKindWaiting: 0,
    parts: [
      part(37301, 'Monumental sanctuary complex', '294-001', 436),
      part(37302, 'Temple of Mercury', '294-002', 494),
      part(37303, 'Roman works (Roman quarry)', '294-003', 1086),
    ],
  }),
]);

const MAUSOLEUM = item(15044, 'Mausoleum of the First Qin Emperor', 5, 'Archaeology', 'site', [
  pair(903, 481, 'Mausoleum of the First Qin Emperor', {
    item: 'Q910180', label: 'Mausoleum of the First Qin Emperor', description: 'mausoleum',
    wholeKinds: ['World Heritage Sites'], wholeRef: '441', placeHasPin: true, placeAreaKm2: 0.1275, placeOutline: 'way/257071487', placeOutlineLicence: null,
    partsSpreadM: 1851, partsInKind: 0, partsInKindWaiting: 0,
    parts: [
      part(37374, 'Mausoleum of the First Qin Emperor (Lintong)', '441-001', 0, { holdsPin: true, sameOutline: true }),
      part(37373, 'Pits of Terracotta Army', '441-002', 1851),
    ],
  }),
]);

function show(one: ReviewQueueItem, onSkip?: () => void) {
  const onDone = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MergeProposalsCard item={one} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return onDone;
}

const cells = (label: string) => within(screen.getByText(label).closest('tr') as HTMLElement)
  .getAllByRole('cell').map((cell) => cell.textContent);
const ANSWERED = { experienceId: 0, merged: [], two: 0, partOf: 0, refused: [] };

describe('a kind’s place and a World Heritage site that share one Wikidata item', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
  });

  it('says what was read, each row with its source, and where this pin stands among 15 parts', () => {
    show(KHAJURAHO, vi.fn());
    expect(cells('The item they share'))
      .toEqual(['The item they share', 'Khajuraho Group of Monuments, historical temples located in India', 'Wikidata ↗']);
    expect(cells('This place')).toEqual(['This place', 'In Places of worship, as a temple, with one pin', 'Wikidata ↗']);
    expect(cells('The World Heritage site'))
      .toEqual(['The World Heritage site', 'Khajuraho Group of Monuments, shown by its parts', 'UNESCO ↗']);
    expect(cells('Its parts')).toEqual(['Its parts', '15 places, 3.9 km apart at most', 'UNESCO ↗']);
    expect(cells('Where this pin stands'))
      .toEqual(['Where this pin stands', 'Inside one of them, Protected Temple Area. Western Group.', '']);
    expect(cells('Also in Places of worship'))
      .toEqual(['Also in Places of worship', '6 of its parts, each waiting for a curator', '']);
    expect(screen.getAllByRole('link', { name: 'UNESCO ↗' }).map(link => link.getAttribute('href')))
      .toEqual(['https://whc.unesco.org/en/list/240', 'https://whc.unesco.org/en/list/240/maps/']);
    expect(screen.getByText(/Until you answer, visitors see two cards with this name\./)).toBeTruthy();
    expect(screen.queryByText('Its outline')).toBeNull();
    expect(screen.queryByText('© OpenStreetMap contributors')).toBeNull();
    expect(screen.getByRole('heading', { level: 3 }).textContent)
      .toBe('What are Places of worship’s Khajuraho Group of Monuments and the World Heritage site to each other?');
  });

  it('records the same group with one button, after saying what it changes', async () => {
    mockedAnswer.mockResolvedValue({ ...ANSWERED, merged: [{ proposalId: 901, mergeId: 5 }] });
    const onDone = show(KHAJURAHO, vi.fn());
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'The same group' }));
    expect(cells('Cards')).toEqual(['Cards', '2, one in each kind', '1, listed in both kinds']);
    expect(cells('A visit here')).toEqual(['A visit here', 'Counts on this card', 'Counts on the site']);
    expect(screen.getByText(/The World Heritage site’s entry stays, and this one folds into it/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: the same group' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mockedAnswer).toHaveBeenCalledWith(13685, [{ proposalId: 901, answer: 'one' }]);
  });

  it('says once that a merge stood whose answer was not recorded', async () => {
    const unrecorded = 'Merged, but the answer could not be recorded: This pair was answered already';
    mockedAnswer.mockResolvedValue({ ...ANSWERED, merged: [{ proposalId: 901, mergeId: 5 }], refused: [{ proposalId: 901, error: unrecorded }] });
    const onDone = show(KHAJURAHO, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'The same group' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: the same group' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(`Khajuraho Group of Monuments: ${unrecorded}`));
  });

  it('names each of a few parts and the site by name where the names differ, and records a part of it', async () => {
    mockedAnswer.mockResolvedValue({ ...ANSWERED, partOf: 1 });
    const onDone = show(BAALBEK, vi.fn());
    expect(cells('Its parts')).toEqual(['Its parts', '3 places, 808 m apart at most', 'UNESCO ↗']);
    expect(cells('Temple of Mercury')).toEqual(['Temple of Mercury', '494 m from its pin', 'UNESCO ↗']);
    expect(screen.queryByText('Where this pin stands')).toBeNull();
    expect(screen.getByText(/visitors see two cards that say nothing of each other/)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3 }).textContent)
      .toBe('What are Archaeology’s Baalbek (Baalbek-Hermel) and the World Heritage site Baalbek to each other?');
    fireEvent.click(screen.getByRole('button', { name: 'A part of it' }));
    expect(cells('Its card')).toEqual(['Its card', 'Says nothing of the site', 'Reads “Part of Baalbek”']);
    expect(screen.getByText('It is not one of the 3 parts UNESCO lists, but the site counts it with them: 4 places.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: a part of Baalbek' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mockedAnswer).toHaveBeenCalledWith(14736, [{ proposalId: 902, answer: 'part_of', partId: 14736 }]);
  });

  it('credits an outline a curator took from Commons to its file, never to OpenStreetMap', () => {
    const one = structuredClone(MAUSOLEUM);
    Object.assign(one.merge_group!.pairs[0].sharedItem!, { placeOutline: 'Data:Lintong.map', placeOutlineLicence: 'CC-BY-SA-4.0' });
    show(one, vi.fn());
    expect(cells('Its outline')).toEqual(['Its outline', 'One area of 13 ha', 'Wikimedia Commons ↗']);
    expect(screen.getByRole('link', { name: 'Data:Lintong.map' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/Data:Lintong.map');
    expect(screen.queryByText(/OpenStreetMap/)).toBeNull();
  });

  it('shows the outline with its OpenStreetMap credit, and asks which part before the same place as one of its parts', async () => {
    mockedAnswer.mockResolvedValue({ ...ANSWERED, merged: [{ proposalId: 903, mergeId: 6 }] });
    show(MAUSOLEUM, vi.fn());
    expect(cells('This place')).toEqual(['This place', 'In Archaeology, as a site', 'Wikidata ↗']);
    expect(cells('Its outline')).toEqual(['Its outline', 'One area of 13 ha', 'OpenStreetMap ↗']);
    expect(screen.getByRole('link', { name: 'OpenStreetMap ↗' }).getAttribute('href')).toBe('https://www.openstreetmap.org/way/257071487');
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' }).getAttribute('href'))
      .toBe('https://www.openstreetmap.org/copyright');
    expect(cells('Mausoleum of the First Qin Emperor (Lintong)'))
      .toEqual(['Mausoleum of the First Qin Emperor (Lintong)', 'Drawn by the same outline as this place', 'UNESCO ↗']);
    fireEvent.click(screen.getByRole('button', { name: 'The same place as one of its parts' }));
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('UNESCO lists it as 441-002')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose' })[0]);
    expect(screen.getByRole('button', { name: 'Chosen' })).toBeTruthy();
    expect(cells('On the map')).toEqual(['On the map', 'Two places on one outline', 'One place']);
    expect(screen.getByText('The part’s entry folds into this one, the older.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: the same place as Mausoleum of the First Qin Emperor (Lintong)' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(
      15044, [{ proposalId: 903, answer: 'one_with_part', withPartId: 37374 }],
    ));
  });

  it('counts a curator’s part on the site, but not among the parts UNESCO lists', () => {
    const [baalbek] = BAALBEK.merge_group!.pairs;
    const shared = baalbek.sharedItem!;
    const withCuratorPart = { ...BAALBEK, merge_group: { places: [], spreadM: null, commonRegion: null, wholes: [], pairs: [{ ...baalbek, sharedItem: {
      ...shared, parts: [...shared.parts, part(37304, 'Great Mosque of Baalbek', null, 300)],
    } }] } } as ReviewQueueItem;
    show(withCuratorPart, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'A part of it' }));
    expect(screen.getByText('It is not one of the 3 parts UNESCO lists, but the site counts it with them: 5 places.')).toBeTruthy();
  });

  it('calls a place made of parts no list gives by its kind, with no UNESCO in it', () => {
    const catacombs = item(16020, 'Catacombs of Rome', 4, 'Places of worship', 'church', [
      pair(904, 13534, 'Catacombs of Rome', {
        item: 'Q741051', label: 'Catacombs of Rome', description: 'ancient underground burial places in Rome',
        wholeKinds: ['Archaeology'], wholeRef: null, placeHasPin: true, placeAreaKm2: null, placeOutline: null, placeOutlineLicence: null,
        partsSpreadM: 7000, partsInKind: 0, partsInKindWaiting: 0,
        parts: [part(15436, 'Catacomb of Callixtus', null, 2600), part(42028, 'Catacomb of Priscilla', null, 3100)],
      }),
    ]);
    show(catacombs, vi.fn());
    expect(screen.getByRole('heading', { name: 'What are Places of worship’s Catacombs of Rome and Archaeology’s Catacombs of Rome to each other?' }))
      .toBeTruthy();
    expect(cells('The group of places')).toEqual(['The group of places', 'Catacombs of Rome, shown by its parts', '']);
    fireEvent.click(screen.getByRole('button', { name: 'A part of it' }));
    expect(screen.getByText('It is not one of the 2 parts it holds, but the group counts it with them: 3 places.')).toBeTruthy();
    expect(screen.queryByText(/UNESCO|World Heritage/)).toBeNull();
  });

  it('sets the question aside for the near pairs on Not sure, and asks a next question afresh', () => {
    const [khajuraho] = KHAJURAHO.merge_group!.pairs;
    const near = { ...khajuraho, proposalId: 906, placeA: 13685, placeB: 13690, foundBy: 'similar' as const, sharedItem: null, distanceM: 40 };
    const second = { ...khajuraho, proposalId: 907 };
    const place = (id: number, name: string) => ({
      id, name, kinds: ['Places of worship'], partOf: null, imageUrl: null, imageCredit: null, latitude: null, longitude: null,
      wikidataItem: null, itemClaimed: false, wikidataLabel: null, wikidataDescription: null, nearestM: 40,
      regionNames: ['Madhya Pradesh', 'India', 'Asia'],
    });
    const both = { ...KHAJURAHO, merge_group: {
      places: [place(13685, 'Khajuraho Group of Monuments'), place(13690, 'Kandariya Mahadeva Temple')],
      pairs: [khajuraho, second, near], spreadM: 40, commonRegion: 'Madhya Pradesh', wholes: [],
    } } as ReviewQueueItem;
    const onSkip = vi.fn();
    show(both, onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Unrelated' }));
    expect(screen.getByRole('button', { name: 'Save: unrelated' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    // The next question opens with nothing picked.
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(screen.getByText('Kandariya Mahadeva Temple')).toBeTruthy();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('records unrelated, and Not sure writes nothing', async () => {
    mockedAnswer.mockResolvedValue({ ...ANSWERED, two: 1 });
    const onSkip = vi.fn();
    show(BAALBEK, onSkip);
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Unrelated' }));
    expect(screen.getByText('The two stay apart, and this question is not asked again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save: unrelated' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(14736, [{ proposalId: 902, answer: 'two' }]));
  });

  it('shows the reason a pair was refused, with nothing written', async () => {
    mockedAnswer.mockResolvedValue({ ...ANSWERED, refused: [{ proposalId: 902, error: 'Baalbek is made of parts and is a part of nothing here' }] });
    const onDone = show(BAALBEK, vi.fn());
    fireEvent.click(screen.getByRole('button', { name: 'A part of it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: a part of Baalbek' }));
    expect(await screen.findByText('Baalbek is made of parts and is a part of nothing here')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });
});
