/**
 * The near-places card (#1249), asked about as a group (#2829), on Dzordzor as
 * the development catalogue holds it: the chapel as a place of worship, and
 * two lines of the Armenian Monastic Ensembles of Iran 21 m off on one point,
 * the main chapel and the Baran village. The pass paired the chapel with each
 * line, and the two lines with nothing.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', () => ({ answerMergeProposals: vi.fn(), suggestMergeProposals: vi.fn() }));
const auth = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../shared/PointPreviewDialog', () => ({
  PointPreviewDialog: ({ open, name, pins, sitePlaces }: {
    open: boolean; name: string; pins?: readonly { label: string; own?: boolean; detail?: string }[];
    sitePlaces?: readonly (readonly { placeId: number; name: string | null; ref: string | null }[])[];
  }) => (
    open ? (
      <div
        data-testid="the-map-dialog" data-name={name}
        data-pins={pins?.map(pin => [`${pin.label}${pin.own ? ' (this card)' : ''}`, pin.detail].filter(Boolean).join(' — ')).join(' | ')}
        data-site-places={sitePlaces?.flat().map(one => one.name ?? one.ref).join(' | ')}
      />
    ) : null
  ),
}));

import { answerMergeProposals, suggestMergeProposals } from '../../api/curation';
import { MergeProposalsCard } from './MergeProposalsCard';

const mockedAnswer = answerMergeProposals as unknown as ReturnType<typeof vi.fn>;
const mockedSuggest = suggestMergeProposals as unknown as ReturnType<typeof vi.fn>;

type Group = NonNullable<ReviewQueueItem['merge_group']>;
type Place = Group['places'][number];
type Pair = Group['pairs'][number];

const ENSEMBLES = { id: 1262, name: 'Armenian Monastic Ensembles of Iran', kinds: ['World Heritage Sites'] };
const place = (id: number, name: string, more: Partial<Place> = {}): Place => ({
  id, name, kinds: [], partOf: null, imageUrl: null, imageCredit: null, latitude: 38.8912, longitude: 44.6211,
  wikidataItem: 'Q2561858', itemClaimed: false, wikidataLabel: 'Dzordzor Chapel', wikidataDescription: 'chapel in Iran',
  nearestM: 21, regionNames: ['West Azarbaijan', 'Iran', 'Asia'], ...more,
});
const pair = (proposalId: number, placeA: number, placeB: number, more: Partial<Pair> = {}): Pair => ({
  proposalId, placeA, placeB, distanceM: 21, nameSimilarity: 0.42, exact: false, reachM: 300, foundBy: 'words',
  matchedWords: ['Dzordzor'], sharedItem: null, statement: null, proposedAt: '2026-12-09T08:00:00Z', ...more,
});

const CHAPEL = 13954;
const MAIN = 41532;
const VILLAGE = 41533;
const DZORDZOR_GROUP: Group = {
  places: [
    place(CHAPEL, 'Dzordzor Chapel', { kinds: ['Places of worship'], itemClaimed: true, latitude: 38.8913, longitude: 44.6213 }),
    place(MAIN, 'The main chapel (Dzordzor)', { partOf: { ...ENSEMBLES, ref: '1262-007' }, nearestM: 0 }),
    place(VILLAGE, 'The Baran village (Dzordzor)', { partOf: { ...ENSEMBLES, ref: '1262-008' }, nearestM: 0 }),
  ],
  pairs: [pair(61, CHAPEL, MAIN), pair(62, CHAPEL, VILLAGE)],
  spreadM: 21,
  commonRegion: 'West Azarbaijan',
  wholes: [],
};

/** The same group with the village a place of its own, no line of the list: all three may be one place. */
const ONE_LINE_GROUP: Group = {
  ...DZORDZOR_GROUP,
  places: DZORDZOR_GROUP.places.map(one => (one.id === VILLAGE ? { ...one, partOf: null } : one)),
};

const item = (group: Group, more: Partial<ReviewQueueItem> = {}) => ({
  id: CHAPEL, external_id: 'Q5318019', name: 'Dzordzor Chapel', kind_id: 4, kind_name: 'Places of worship',
  missing_since: null, source_membership: 'present', gone: false, kind: 'merge-proposals', proposed: null,
  region_names: ['Asia', 'Iran', 'West Azarbaijan'], top_region_names: ['Asia', 'Iran'], merge_group: group, ...more,
} as unknown as ReviewQueueItem);
const DZORDZOR = item(DZORDZOR_GROUP);
const ONE_LINE = item(ONE_LINE_GROUP);

function renderCard(subject = DZORDZOR, onDone = vi.fn(), onSkip: (() => void) | undefined = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MergeProposalsCard item={subject} onDone={onDone} onSkip={onSkip} />
    </QueryClientProvider>,
  );
  return { onDone, onSkip };
}

/**
 * The innermost element whose text holds the sentence `text`: a sentence whose
 * place names are set in bold (#3081) is split across elements, and shares its
 * line with the card's other sentences, so its words are matched on the
 * element that holds them all.
 */
const sentence = (text: string) => (_: string, element: Element | null) =>
  Boolean(element?.textContent?.includes(text)) && ![...(element?.children ?? [])].some(child => child.textContent?.includes(text));

/** The bold names inside an element, in order. */
const boldNames = (element: HTMLElement) => [...element.querySelectorAll('strong')].map(one => one.textContent);

/** The options of a place's menu, opened. */
function menuOptions(placeName: string): string[] {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `What ${placeName} is` }));
  const options = within(screen.getByRole('listbox')).getAllByRole('option').map(option => option.textContent ?? '');
  return options;
}

function pick(placeName: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: `What ${placeName} is` }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

describe('near places asked about as a group (#2829)', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    // A deployment without Jev: no reading anywhere.
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it('heads the card with the group, and shows every place alike, none of them the card’s own', () => {
    renderCard();
    expect(screen.getByRole('heading', { level: 2, name: '3 places at Dzordzor' })).toBeTruthy();
    expect(screen.getByText('Places of worship · World Heritage Sites (Armenian Monastic Ensembles of Iran) · West Azarbaijan, Iran'))
      .toBeTruthy();
    expect(screen.getByText('Dzordzor Chapel')).toBeTruthy();
    expect(screen.getByRole('link', { name: '1262-007 ↗' })).toBeTruthy();
    expect(screen.getByText('Found by names alike within 300 m.')).toBeTruthy();
    expect(screen.queryByText(/this card|this place|this one/i)).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Which of these are one place?' })).toBeTruthy();
    // Nothing is picked, so there is nothing to save.
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('says the Wikidata statement a far pair was found by, and asks it as any pair (ADR-0259)', async () => {
    // The Antonine Wall states P361 toward the Frontiers of the Roman Empire, 125 km from the site's nearest place:
    // too far for the pass to answer, so a curator does.
    const FRONTIERS = 5800;
    const ANTONINE = 16760;
    const group: Group = {
      places: [
        place(FRONTIERS, 'Frontiers of the Roman Empire', { kinds: ['World Heritage Sites'], latitude: null, longitude: null, nearestM: null }),
        place(ANTONINE, 'Antonine Wall', { kinds: ['Archaeology'], itemClaimed: true, latitude: 55.97, longitude: -4.0, nearestM: null }),
      ],
      pairs: [pair(71, FRONTIERS, ANTONINE, {
        distanceM: 125_000, nameSimilarity: 0.1, reachM: 10_000, foundBy: 'statement', matchedWords: null,
        statement: { property: 'P361', subject: 'Q210957', value: 'Q4147903', partId: ANTONINE },
      })],
      spreadM: null,
      commonRegion: null,
      wholes: [],
    };
    mockedAnswer.mockResolvedValue({ experienceId: FRONTIERS, merged: [], two: 0, partOf: 1, refused: [] });
    renderCard(item(group, { id: FRONTIERS, name: 'Frontiers of the Roman Empire' }));

    const said = screen.getByText(sentence('Wikidata says Antonine Wall is part of Frontiers of the Roman Empire, 125 km from its nearest place.'));
    expect(boldNames(said)).toEqual(['Antonine Wall', 'Frontiers of the Roman Empire']);
    expect(screen.queryByText(/names alike/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Some are one place…' }));
    pick('Antonine Wall', 'A part of Frontiers of the Roman Empire');
    fireEvent.click(screen.getByRole('button', { name: 'Save: Antonine Wall a part of Frontiers of the Roman Empire' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(FRONTIERS, [{ proposalId: 71, answer: 'part_of', partId: ANTONINE }]));
  });

  it('says whose Wikidata item each place carries, and whether it is its own', () => {
    renderCard();
    const rows = screen.getAllByRole('row');
    const chapel = rows.find(row => row.textContent?.includes('Dzordzor Chapel'))!;
    expect(chapel.textContent).toContain('Q2561858, its own');
    const main = rows.find(row => row.textContent?.includes('The main chapel'))!;
    expect(main.textContent).toContain('Q2561858, carried');
  });

  it("names a component's site and links its list line to the site's table of parts (#3263)", () => {
    // Proposal 1507 on dev: Pinnacle Point Site Complex, line 1723-002 of a serial site, 47 m from Pinnacle Point in Archaeology.
    const SITE = { id: 599, name: 'The Emergence of Modern Human Behaviour: The Pleistocene Occupation Sites of South Africa', kinds: ['World Heritage Sites'] };
    const regions = ['Western Cape', 'South Africa', 'Africa'];
    const pinnacle: Group = {
      places: [
        place(602, 'Pinnacle Point Site Complex', { partOf: { ...SITE, ref: '1723-002' }, wikidataItem: null, regionNames: regions }),
        place(17774, 'Pinnacle Point', { kinds: ['Archaeology'], wikidataItem: 'Q1814354', itemClaimed: true, regionNames: regions }),
      ],
      pairs: [pair(1507, 602, 17774, { distanceM: 47 })],
      spreadM: 47,
      commonRegion: 'Western Cape',
      wholes: [],
    };
    renderCard(item(pinnacle, { id: 602, name: 'Pinnacle Point Site Complex' }));
    const component = screen.getAllByRole('row').find(row => row.textContent?.includes('Pinnacle Point Site Complex'))!;
    expect(component.textContent).toContain(`World Heritage list line 1723-002 ↗ of ${SITE.name}`);
    const line = within(component).getByRole('link', { name: '1723-002 ↗' });
    expect(line.getAttribute('href')).toBe('https://whc.unesco.org/en/list/1723/maps/');
    // The place of a kind keeps its kind and links its item.
    const archaeology = screen.getAllByRole('row').find(row => row.textContent?.startsWith('Pinnacle Point Curate'))!;
    expect(archaeology.textContent).toContain('Archaeology');
    expect(within(archaeology).getByRole('link', { name: 'Q1814354' })).toBeTruthy();
  });

  it('shows the places on one map, each by its name', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Show the 3 places on the map' }));
    const dialog = screen.getByTestId('the-map-dialog');
    expect(dialog.getAttribute('data-name')).toBe('3 places at Dzordzor');
    expect(dialog.getAttribute('data-pins')).not.toContain('(this card)');
    expect(dialog.getAttribute('data-pins')?.split(' | ').map(pin => pin.split(' — ')[0]))
      .toEqual(['Dzordzor Chapel', 'The main chapel (Dzordzor)', 'The Baran village (Dzordzor)']);
  });

  it("hands the map the other components of the site a place is a component of, never the group's own (#3264)", () => {
    // Proposal 1507 on dev: Pinnacle Point Site Complex is line 1723-002; the site's other lines are
    // Diepkloof Rock Shelter, 394 km off, and Sibudu Cave, 997 km off.
    const SITE = { id: 599, name: 'The Emergence of Modern Human Behaviour: The Pleistocene Occupation Sites of South Africa', kinds: ['World Heritage Sites'] };
    const sitePoint = (placeId: number, name: string, ref: string, latitude: number, longitude: number) => ({
      placeId, name, ref, latitude, longitude, imageUrl: null, imageCredit: null,
    });
    const pinnacle: Group = {
      places: [
        place(602, 'Pinnacle Point Site Complex', { partOf: { ...SITE, ref: '1723-002' }, latitude: -34.208, longitude: 22.09 }),
        place(17774, 'Pinnacle Point', { kinds: ['Archaeology'], latitude: -34.207863, longitude: 22.089515 }),
      ],
      pairs: [pair(1507, 602, 17774, { distanceM: 47 })],
      spreadM: 47,
      commonRegion: 'Western Cape',
      wholes: [{ id: 599, otherPlaces: [
        sitePoint(17607, 'Sibudu Cave', '1723-003', -29.5226, 31.0859),
        sitePoint(601, 'Diepkloof Rock Shelter', '1723-001', -32.3868, 18.4527),
      ] }],
    };
    renderCard(item(pinnacle, { id: 602, name: 'Pinnacle Point Site Complex' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the 2 places on the map' }));
    const dialog = screen.getByTestId('the-map-dialog');
    expect(dialog.getAttribute('data-pins')?.split(' | ').map(pin => pin.split(' — ')[0])).toEqual(['Pinnacle Point Site Complex', 'Pinnacle Point']);
    expect(dialog.getAttribute('data-site-places')).toBe('Sibudu Cave | Diepkloof Rock Shelter');
  });

  it('keeps all apart, each pair written two places', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: CHAPEL, merged: [], two: 2, partOf: 0, refused: [] });
    const { onDone } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'All apart' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: 3 places, each its own' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(CHAPEL, [
      { proposalId: 61, answer: 'two' }, { proposalId: 62, answer: 'two' },
    ]));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('makes all one place, each pair written one place', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: CHAPEL, merged: [], two: 0, partOf: 0, refused: [] });
    renderCard(ONE_LINE);
    fireEvent.click(screen.getByRole('button', { name: 'All one place' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: the 3 places are one place' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(CHAPEL, [
      { proposalId: 61, answer: 'one' }, { proposalId: 62, answer: 'one' },
    ]));
  });

  it('offers each place only the places it has a pair with, and saves what the menus say', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: CHAPEL, merged: [], two: 1, partOf: 0, refused: [] });
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Some are one place…' }));
    // The village was paired with the chapel alone, not with the main chapel on its own point.
    expect(menuOptions('The Baran village (Dzordzor)')).toEqual([
      'A place of its own', 'The same place as Dzordzor Chapel', 'A part of Dzordzor Chapel',
    ]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'A place of its own' }));
    expect(menuOptions('Dzordzor Chapel')).toEqual([
      'A place of its own', 'The same place as The main chapel (Dzordzor)', 'The same place as The Baran village (Dzordzor)',
      'A part of The main chapel (Dzordzor)', 'A part of The Baran village (Dzordzor)',
    ]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'A place of its own' }));

    pick('The main chapel (Dzordzor)', 'The same place as Dzordzor Chapel');
    // The same place as reads both ways.
    expect(screen.getByRole('combobox', { name: 'What Dzordzor Chapel is' }).textContent).toBe('The same place as The main chapel (Dzordzor)');
    fireEvent.click(screen.getByRole('button', { name: 'Save: Dzordzor Chapel and The main chapel (Dzordzor) are one place' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(CHAPEL, [
      { proposalId: 61, answer: 'one' }, { proposalId: 62, answer: 'two' },
    ]));
  });

  it('never offers to make two lines of one list one place, and says why', () => {
    renderCard();
    expect(screen.queryByRole('button', { name: 'All one place' })).toBeNull();
    const said = screen.getByText(sentence('The main chapel (Dzordzor) and The Baran village (Dzordzor) are parts of '
      + 'Armenian Monastic Ensembles of Iran, so they stay two places.'));
    expect(boldNames(said)).toEqual(['The main chapel (Dzordzor)', 'The Baran village (Dzordzor)', 'Armenian Monastic Ensembles of Iran']);
    fireEvent.click(screen.getByRole('button', { name: 'Some are one place…' }));
    pick('The main chapel (Dzordzor)', 'The same place as Dzordzor Chapel');
    // The chapel is one place with the main chapel now, so the village may not join it.
    expect(menuOptions('The Baran village (Dzordzor)')).toEqual(['A place of its own', 'A part of Dzordzor Chapel']);
  });

  it('writes a part on its pair, naming the part', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: CHAPEL, merged: [], two: 1, partOf: 1, refused: [] });
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Some are one place…' }));
    pick('The Baran village (Dzordzor)', 'A part of Dzordzor Chapel');
    fireEvent.click(screen.getByRole('button', { name: 'Save: The Baran village (Dzordzor) a part of Dzordzor Chapel' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(CHAPEL, [
      { proposalId: 61, answer: 'two' }, { proposalId: 62, answer: 'part_of', partId: VILLAGE },
    ]));
  });

  it('presses no answer for the curator, an exact group included, and writes nothing until saved', () => {
    const exact = item({ ...ONE_LINE_GROUP, pairs: ONE_LINE_GROUP.pairs.map(one => ({ ...one, exact: true })) });
    renderCard(exact);
    expect(screen.getByRole('button', { name: 'All one place' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: /^Save:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All one place' }));
    expect(screen.getByRole('button', { name: 'Save: the 3 places are one place' })).toBeTruthy();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('writes nothing on Not sure', () => {
    const { onSkip } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Not sure' }));
    expect(onSkip).toHaveBeenCalled();
    expect(mockedAnswer).not.toHaveBeenCalled();
  });

  it('says what did not land, naming the group', async () => {
    mockedAnswer.mockResolvedValue({
      experienceId: CHAPEL, merged: [], two: 1, partOf: 0,
      refused: [{ proposalId: 62, error: 'Both places belong to the same kind.' }],
    });
    const { onDone } = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'All apart' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save: 3 places, each its own' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('3 places at Dzordzor: 1 pair not saved. Both places belong to the same kind.'));
  });

  it('says both a pair not saved and a merge whose answer was not recorded', async () => {
    const unrecorded = 'Merged, but the answer could not be recorded: This pair was answered already';
    mockedAnswer.mockResolvedValue({
      experienceId: CHAPEL, merged: [{ proposalId: 61, mergeId: 5 }], two: 0, partOf: 0,
      refused: [{ proposalId: 61, error: unrecorded }, { proposalId: 62, error: 'Both places belong to the same kind.' }],
    });
    const { onDone } = renderCard(ONE_LINE);
    fireEvent.click(screen.getByRole('button', { name: 'All one place' }));
    fireEvent.click(screen.getByRole('button', { name: /^Save: / }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      `3 places at Dzordzor: 1 pair not saved. Both places belong to the same kind. ${unrecorded}`,
    ));
  });
});

describe("Jev's readings on the group (#1249)", () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('sets the two names of one reading apart in bold, however many words they hold (#3081)', async () => {
    // Two sections of Hadrian's Wall, whose names hold an "and" of their own.
    const SECTION = "Hadrian's Wall in wall mile 0, section between Eastfield Avenue and Tumulus Avenue";
    const SECTIONS = "Hadrian's Wall in wall mile 0, two sections of Hadrian's Wall between Sharpe Road and The Avenue <&>";
    const wall: Group = {
      places: [place(5829, SECTION), place(5857, SECTIONS)],
      pairs: [pair(71, 5829, 5857)],
      spreadM: 40,
      commonRegion: null,
      wholes: [],
    };
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [{ proposalId: 71, judgement: 'two', confidence: 0.95 }] });
    renderCard(item(wall, { id: 5829, name: SECTION }));

    const said = await screen.findByText(sentence(`Jev reads ${SECTION} and ${SECTIONS} as two places, sure.`));
    // Each name is one bold block, and a name holding markup characters is text.
    expect(boldNames(said)).toEqual([SECTION, SECTIONS]);
  });

  it('says a reading under the later place’s menu, naming the other, and chooses nothing, a very sure one included', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [
      { proposalId: 61, judgement: 'one', confidence: 0.95 },
      { proposalId: 62, judgement: 'two', confidence: 0.6 },
    ] });
    renderCard();
    expect(await screen.findByText('Jev reads 2 pairs: each is said under its place in “Some are one place…”.', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Some are one place…' }));
    expect(boldNames(screen.getByText(sentence('Jev is sure: the same place as Dzordzor Chapel')))).toEqual(['Dzordzor Chapel']);
    expect(screen.getByText(sentence('Jev is sure: a place apart from Dzordzor Chapel'))).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'What The main chapel (Dzordzor) is' }).textContent).toBe('A place of its own');
    expect(screen.getByRole('combobox', { name: 'What The Baran village (Dzordzor) is' }).textContent).toBe('A place of its own');
  });
});
