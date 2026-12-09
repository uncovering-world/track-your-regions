/**
 * The card for two near places with similar names (#1249), on Durham: the
 * World Heritage site "Durham Castle and Cathedral" has Durham Cathedral
 * 139 m off under a name two thirds alike, and a public-art row named
 * "Durham Castle and Cathedral" 20 m off under the same name.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../../api/curation', () => ({ answerMergeProposals: vi.fn(), suggestMergeProposals: vi.fn() }));
const auth = vi.hoisted(() => ({ isAdmin: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('../shared/PointPreviewDialog', () => ({
  PointPreviewDialog: ({ open, name, pins }: { open: boolean; name: string; pins?: readonly { label: string; own?: boolean; detail?: string }[] }) => (
    open ? <div data-testid="the-map-dialog" data-name={name} data-pins={pins?.map(pin => [`${pin.label}${pin.own ? ' (this card)' : ''}`, pin.detail].filter(Boolean).join(' — ')).join(' | ')} /> : null
  ),
}));

import { answerMergeProposals, suggestMergeProposals } from '../../api/curation';
import { MergeProposalsCard } from './MergeProposalsCard';

const mockedAnswer = answerMergeProposals as unknown as ReturnType<typeof vi.fn>;
const mockedSuggest = suggestMergeProposals as unknown as ReturnType<typeof vi.fn>;

const DURHAM = {
  id: 1225, external_id: '370', name: 'Durham Castle and Cathedral', kind_id: 1, kind_name: 'World Heritage Sites',
  missing_since: null, source_membership: 'present', gone: false, kind: 'merge-proposals', proposed: null,
  merge_pairs: [
    {
      proposalId: 41, otherId: 13341, otherName: 'Durham Cathedral', otherKinds: ['Places of worship'],
      otherImageUrl: null, otherImageCredit: null, otherLatitude: 54.7733, otherLongitude: -1.5755,
      otherWikidataItem: 'Q1250209', anchorWikidataItem: 'Q1250209', otherItemClaimed: true, anchorItemClaimed: true, anchorKinds: ['World Heritage Sites'],
      otherWikidataLabel: null, otherWikidataDescription: null, anchorWikidataLabel: null, anchorWikidataDescription: null,
      distanceM: 139, nameSimilarity: 0.6486,
      exact: false, reachM: 300, foundBy: 'similar', matchedWords: null, proposedAt: '2026-10-17T10:00:00.000Z',
    },
    {
      proposalId: 42, otherId: 11800, otherName: 'Durham Castle and Cathedral', otherKinds: ['Public art'],
      otherImageUrl: null, otherImageCredit: null, otherLatitude: 54.7745, otherLongitude: -1.5760,
      otherWikidataItem: 'Q5316567', anchorWikidataItem: 'Q1250209', otherItemClaimed: true, anchorItemClaimed: true, anchorKinds: ['World Heritage Sites'],
      otherWikidataLabel: null, otherWikidataDescription: null, anchorWikidataLabel: null, anchorWikidataDescription: null,
      distanceM: 20, nameSimilarity: 1,
      exact: true, reachM: 300, foundBy: 'similar', matchedWords: null, proposedAt: '2026-10-17T10:00:00.000Z',
    },
  ],
} as unknown as ReviewQueueItem;

/**
 * Babylon on dev, 2026-10-24 (#1970): the World Heritage site resolves to the
 * item of its listing, the Archaeology row to the ancient city's, and the two
 * names are the same, so only the items' descriptions tell them apart.
 */
const BABYLON = {
  id: 183, external_id: '278', name: 'Babylon', kind_id: 1, kind_name: 'World Heritage Sites',
  missing_since: null, source_membership: 'present', gone: false, kind: 'merge-proposals', proposed: null,
  merge_pairs: [{
    proposalId: 37, otherId: 14711, otherName: 'Babylon', otherKinds: ['Archaeology'],
    otherImageUrl: null, otherImageCredit: null, otherLatitude: 32.5363, otherLongitude: 44.4209,
    otherWikidataItem: 'Q5684', anchorWikidataItem: 'Q100329356', otherItemClaimed: true, anchorItemClaimed: true, anchorKinds: ['World Heritage Sites'],
    otherWikidataLabel: 'Babylon', otherWikidataDescription: 'capital city of Babylonia and an archaeological site in modern-day Iraq',
    anchorWikidataLabel: 'Babylon', anchorWikidataDescription: 'archaeological site of ancient Babylon, Iraq',
    distanceM: 64, nameSimilarity: 1, exact: false, reachM: 3000, foundBy: 'similar', matchedWords: null, proposedAt: '2026-10-17T10:00:00.000Z',
  }],
} as unknown as ReviewQueueItem;

/**
 * Pair 350 on dev, 2026-11-01 (#2202): Bisotun, the World Heritage site, and
 * "Bisotūn", the caravanserai at the foot of the rock, a component of The
 * Persian Caravanserai, 451 m apart — whether the one stands within the other
 * is read from one map with both.
 */
const BISOTUN = {
  id: 586, external_id: '1222', name: 'Bisotun', kind_id: 1, kind_name: 'World Heritage Sites',
  latitude: 34.3883, longitude: 47.4367,
  missing_since: null, source_membership: 'present', gone: false, kind: 'merge-proposals', proposed: null,
  merge_pairs: [{
    proposalId: 350, otherId: 38201, otherName: 'Bisotūn', otherKinds: [], otherPartOf: 'The Persian Caravanserai',
    otherImageUrl: null, otherImageCredit: null, otherLatitude: 34.3845, otherLongitude: 47.4349,
    otherWikidataItem: null, anchorWikidataItem: 'Q1189440', otherItemClaimed: false, anchorItemClaimed: true,
    anchorKinds: ['World Heritage Sites'], anchorPartOf: null,
    otherWikidataLabel: null, otherWikidataDescription: null, anchorWikidataLabel: null, anchorWikidataDescription: null,
    distanceM: 451, nameSimilarity: 0.8, exact: false, reachM: 3000, foundBy: 'similar', matchedWords: null,
    proposedAt: '2026-10-30T10:00:00.000Z',
  }],
} as unknown as ReviewQueueItem;

/**
 * Saint Stepanos Monastery and the main church of its ensemble (#2194):
 * Q957628 is the monastery's own item, and each of the ensemble's three
 * components carries it too, only referring to it.
 */
const STEPANOS = {
  ...DURHAM, id: 13548, name: 'Saint Stepanos Monastery', kind_name: 'Places of worship',
  merge_pairs: [{
    ...(DURHAM.merge_pairs ?? [])[0], proposalId: 346, otherId: 37659,
    otherName: 'The main church (Monastery of Saint Stepanos Esemble)', otherKinds: [],
    otherPartOf: 'Armenian Monastic Ensembles of Iran', anchorKinds: ['Places of worship'],
    otherWikidataItem: 'Q957628', anchorWikidataItem: 'Q957628', otherItemClaimed: false, anchorItemClaimed: true,
    anchorWikidataLabel: 'Saint Stepanos Monastery', anchorWikidataDescription: 'Armenian monastery in Iran',
  }],
} as unknown as ReviewQueueItem;

function renderCard(onDone = vi.fn(), item = DURHAM) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MergeProposalsCard item={item} onDone={onDone} />
    </QueryClientProvider>,
  );
  return onDone;
}

describe('two near places with similar names', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    // A deployment without Jev: no judgement beside any pair.
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it('lists each pair with how the two stand to each other, and saves nothing until something is answered', () => {
    renderCard();
    expect(screen.getByText('2 places within reach of this one carry a name alike. For each, say whether the two are one place, two places, or one part of the other. One place keeps this entry, the older, and folds the other into it.')).toBeTruthy();
    expect(screen.getByText(/139 m apart · names 65 % alike/)).toBeTruthy();
    expect(screen.getByText(/20 m apart · the same name/)).toBeTruthy();
    expect(screen.getByText('same name, same spot')).toBeTruthy();
    // Two different Wikidata items on the public-art pair, and one shared item on the cathedral's.
    expect(screen.getAllByText('Two different Wikidata items:')).toHaveLength(1);
    expect(screen.getByText(/Both claim Wikidata/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Q1250209' })[0]).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1250209');
    expect(screen.getByRole('button', { name: 'Save answers' })).toBeDisabled();
  });

  it("wraps a pair's answers under the place where the card is too narrow for both, so nothing leaves it (#2735)", () => {
    renderCard();
    const answers = screen.getAllByRole('button', { name: /^One place: / })[0].parentElement!;
    const row = answers.parentElement!;
    const place = row.firstElementChild as HTMLElement;
    // The answers wrap as a group, then among themselves on the narrowest card.
    expect(getComputedStyle(row).flexWrap).toBe('wrap');
    expect(getComputedStyle(answers).flexWrap).toBe('wrap');
    // The place keeps a room of its own before the answers stand beside it.
    expect(place).toHaveTextContent('Durham Cathedral');
    expect(getComputedStyle(place).flexBasis).toBe('16rem');
    expect(getComputedStyle(place).flexShrink).toBe('1');
  });

  it('shows both places of a pair on one map, each pin saying which place it is and what it is (#2202)', () => {
    renderCard(vi.fn(), BISOTUN);
    fireEvent.click(screen.getByRole('button', { name: 'Show both on the map' }));

    const dialog = screen.getByTestId('the-map-dialog');
    expect(dialog.dataset.name).toBe('Bisotun and Bisotūn');
    expect(dialog.dataset.pins).toBe(
      // The map labels each pin by its place; what the place is goes to its row (#2273).
      'Bisotun (this card) — World Heritage Sites | Bisotūn — part of The Persian Caravanserai',
    );
  });

  it('shows the other place alone where this card\'s own place has no point', () => {
    renderCard();
    fireEvent.click(screen.getAllByRole('button', { name: 'Show where it stands' })[0]);

    const dialog = screen.getByTestId('the-map-dialog');
    expect(dialog.dataset.name).toBe('Durham Cathedral');
    expect(dialog.dataset.pins).toBe('Durham Cathedral — Places of worship');
  });

  it('names each place beside its own Wikidata item, with what the item is', () => {
    renderCard(vi.fn(), BABYLON);
    expect(screen.getByText('Two different Wikidata items:')).toBeTruthy();
    const anchor = screen.getByText(/Babylon \(this card, World Heritage Sites\):/);
    expect(anchor.textContent).toContain('Q100329356 — Babylon, archaeological site of ancient Babylon, Iraq');
    const other = screen.getByText(/Babylon \(Archaeology\):/);
    expect(other.textContent).toContain('Q5684 — Babylon, capital city of Babylonia and an archaeological site in modern-day Iraq');
    expect(screen.getByRole('link', { name: 'Q5684' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q5684');
    expect(screen.getByRole('link', { name: 'Q100329356' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q100329356');
  });

  it("names a serial site's part by the site it is part of, which is in no kind of its own (#1250)", () => {
    // Mtskheta on dev, 2026-10-27: the Places of worship row and the site's part, 62 m apart.
    const svetitskhoveli = {
      ...BABYLON, id: 13221, name: 'Svetitskhoveli Cathedral', kind_name: 'Places of worship',
      merge_pairs: [{
        ...BABYLON.merge_pairs![0], proposalId: 51, otherId: 37310, otherName: 'Svetitskhoveli Cathedral', otherKinds: [],
        otherPartOf: 'Historical Monuments of Mtskheta', anchorPartOf: null, anchorKinds: ['Places of worship'],
        otherWikidataItem: 'Q1152972', anchorWikidataItem: 'Q42587240',
        otherWikidataLabel: null, otherWikidataDescription: null, anchorWikidataLabel: null, anchorWikidataDescription: null,
        distanceM: 62,
      }],
    } as unknown as ReviewQueueItem;
    renderCard(vi.fn(), svetitskhoveli);
    expect(screen.getByText('Part of Historical Monuments of Mtskheta')).toBeTruthy();
    expect(screen.getByText(/Svetitskhoveli Cathedral \(part of Historical Monuments of Mtskheta\):/)).toBeTruthy();
    expect(screen.queryByText(/This place is part of/)).toBeNull();
  });

  it('says which place has no item when only one resolves to one', () => {
    const [pair] = BABYLON.merge_pairs!;
    renderCard(vi.fn(), { ...BABYLON, merge_pairs: [{ ...pair, anchorWikidataItem: null, anchorWikidataLabel: null, anchorWikidataDescription: null }] });
    expect(screen.getByText('Only one of the two has a Wikidata item:')).toBeTruthy();
    expect(screen.getByText(/Babylon \(this card, World Heritage Sites\):/).textContent).toContain('no item');
    expect(screen.getByRole('link', { name: 'Q5684' })).toBeTruthy();
  });

  it('answers one place for every exact pair at once, and sends only what was answered', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 1225, merged: [{ proposalId: 42, mergeId: 7 }], two: 0, partOf: 0, refused: [] });
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'One place for the exact pair' }));
    expect(screen.getByRole('button', { name: 'One place: Durham Castle and Cathedral' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1225, [{ proposalId: 42, answer: 'one' }]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Durham Castle and Cathedral: 1 place merged into it'));
  });

  it('records which place is the part, the other place first and turned round on a click', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 1225, merged: [], two: 0, partOf: 1, refused: [] });
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'One part of the other: Durham Cathedral' }));
    const which = screen.getByRole('group', { name: 'Which is the part: Durham Cathedral or Durham Castle and Cathedral' });
    expect(which).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Durham Castle and Cathedral is part of Durham Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1225, [{ proposalId: 41, answer: 'part_of', partId: 1225 }]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Durham Castle and Cathedral: 1 pair recorded as part of the other'));
  });

  it('keeps a pair as two places, and says so once saved', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 1225, merged: [], two: 1, partOf: 0, refused: [] });
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    // A second click on the same answer takes it back.
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    expect(screen.getByRole('button', { name: 'Save answers' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1225, [{ proposalId: 41, answer: 'two' }]));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Durham Castle and Cathedral: 1 pair kept as two places'));
  });

  it('says a merged pair whose answer went unrecorded once, as a merge with a note, never as a refusal beside it', async () => {
    mockedAnswer.mockResolvedValue({
      experienceId: 1225, merged: [{ proposalId: 42, mergeId: 7 }], two: 0, partOf: 0,
      refused: [{ proposalId: 42, error: 'Merged, but the answer could not be recorded: This pair was answered already — reload to see where it stands' }],
    });
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'One place: Durham Castle and Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Durham Castle and Cathedral: 1 place merged into it (1 with the answer unrecorded: Merged, but the answer could not be recorded: This pair was answered already — reload to see where it stands)',
    ));
  });

  it('names a refused pair with its reason', async () => {
    mockedAnswer.mockResolvedValue({
      experienceId: 1225, merged: [], two: 1, partOf: 0,
      refused: [{ proposalId: 42, error: 'Both places belong to the same kind, which one place cannot hold twice' }],
    });
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'One place: Durham Castle and Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 answers' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      'Durham Castle and Cathedral: 1 pair kept as two places, 1 pair refused: Both places belong to the same kind, which one place cannot hold twice',
    ));
  });

  it('works on the save pressed at once, and holds the one-button answer until it lands (#2718)', async () => {
    let land: (value: unknown) => void = () => {};
    mockedAnswer.mockReturnValue(new Promise(resolve => { land = resolve; }));
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    const save = screen.getByRole('button', { name: 'Save 1 answer' });
    fireEvent.click(save);
    expect(save.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'One place for the exact pair' })).toBeDisabled();
    land({ experienceId: 1225, merged: [], two: 1, partOf: 0, refused: [] });
    await waitFor(() => expect(save.getAttribute('aria-busy')).toBeNull());
  });

  it('says on the card why the answers were not saved, and tells nothing as done (#2718)', async () => {
    mockedAnswer.mockRejectedValue(new Error('This pair was answered already.'));
    const onDone = renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Two places: Durham Cathedral' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not saved. This pair was answered already.');
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('a pair found because one name stands within the other (#1652)', () => {
  beforeEach(() => {
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({ configured: false, suggestions: [] });
  });

  it('says so instead of a share that would read as a reason not to ask', () => {
    const geghard = {
      ...DURHAM, id: 407, name: 'Monastery of Geghard and the Upper Azat Valley',
      merge_pairs: [{
        ...(DURHAM.merge_pairs ?? [])[0], proposalId: 51, otherId: 13263, otherName: 'Geghard', distanceM: 7,
        nameSimilarity: 0.17, exact: false, foundBy: 'words',
      }],
    } as unknown as ReviewQueueItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MergeProposalsCard item={geghard} onDone={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/7 m apart · one name within the other/)).toBeTruthy();
    expect(screen.queryByText(/17 % alike/)).toBeNull();
  });

  it("asks a pair drawn with one outline for its outline, whatever the names: Castel Sant'Angelo and its museum (#2125)", () => {
    const castle = {
      ...DURHAM, id: 3127, name: "Castel Sant'Angelo",
      merge_pairs: [{
        ...(DURHAM.merge_pairs ?? [])[0], proposalId: 52, otherId: 51207, otherName: 'National Museum of Castel Sant\'Angelo',
        distanceM: 0, nameSimilarity: 0.55, exact: false, foundBy: 'outline', matchedWords: null,
      }],
    } as unknown as ReviewQueueItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MergeProposalsCard item={castle} onDone={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/carries a name alike or the same outline\./)).toBeTruthy();
    expect(screen.getByText(/0 m apart · drawn with the same outline/)).toBeTruthy();
    expect(screen.queryByText(/55 % alike/)).toBeNull();
  });

  it("says the words a containment stood on: a town's name alone as one word in common (#2194)", () => {
    // Tallinn's Old Town beside Freedom Square, 431 m: the one word the two names share is the town's,
    // and "one name within the other" read as a name match that was not there.
    const tallinn = {
      ...DURHAM, id: 54, name: 'Historic Centre (Old Town) of Tallinn',
      merge_pairs: [
        {
          ...(DURHAM.merge_pairs ?? [])[0], proposalId: 115, otherId: 16500, otherName: 'Freedom Square (Tallinn)', distanceM: 431,
          nameSimilarity: 0.19, exact: false, foundBy: 'words', matchedWords: ['tallinn'],
        },
        {
          ...(DURHAM.merge_pairs ?? [])[0], proposalId: 116, otherId: 16501, otherName: 'Westminster Abbey', distanceM: 40,
          nameSimilarity: 0.3, exact: false, foundBy: 'words', matchedWords: ['westminster', 'abbey'],
        },
      ],
    } as unknown as ReviewQueueItem;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MergeProposalsCard item={tallinn} onDone={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/431 m apart · one word in common: “tallinn”/)).toBeTruthy();
    expect(screen.getByText(/40 m apart · the words “westminster”, “abbey” stand in both places’ names/)).toBeTruthy();
    expect(screen.queryByText(/one name within the other/)).toBeNull();
  });

  it("says whose item one shared item is, where only one place claims it as its own (#2194)", () => {
    renderCard(vi.fn(), STEPANOS);
    const line = screen.getByText(/is Saint Stepanos Monastery’s own item/);
    expect(line.textContent).toContain('Wikidata Q957628 — Saint Stepanos Monastery, Armenian monastery in Iran is Saint Stepanos Monastery’s own item; '
      + 'The main church (Monastery of Saint Stepanos Esemble) carries it too, as several places do, and only refers to it.');
    expect(screen.queryByText(/Both claim Wikidata/)).toBeNull();
  });
});

describe("Jev's judgement on the card (#1249)", () => {
  beforeEach(() => {
    auth.isAdmin = false;
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { proposalId: 41, judgement: 'part_of', confidence: 0.84 },
        { proposalId: 42, judgement: 'one', confidence: 0.95 },
      ],
    });
  });

  it('says what Jev makes of each pair at its level, with no figure, and chooses nothing for the curator', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        // A margin of 42 points between its options: a near coin toss, said as leaning.
        { proposalId: 41, judgement: 'part_of', confidence: 0.42 },
        { proposalId: 42, judgement: 'one', confidence: 0.95 },
      ],
    });
    renderCard();
    expect(await screen.findByText('Jev is sure: one place')).toBeTruthy();
    expect(screen.getByText('Jev leans to one part of the other')).toBeTruthy();
    // The names' likeness is a percentage of the card's own; Jev's figure is not on its face.
    expect(screen.queryByText(/42 %|95 %/)).toBeNull();
    expect(mockedSuggest).toHaveBeenCalledWith(1225);
    expect(screen.getByRole('button', { name: 'Save answers' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'One place: Durham Castle and Cathedral' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('says Jev does not know where its margin is under the leaning bar', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [{ proposalId: 42, judgement: 'one', confidence: 0.08 }],
    });
    renderCard();
    expect(await screen.findByText('Jev does not know')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Jev is very sure of/ })).toBeNull();
  });

  it('shows an admin the figure only behind the words', async () => {
    auth.isAdmin = true;
    renderCard();
    const words = await screen.findByText('Jev is sure: one place');
    expect(words).toHaveTextContent(/^Jev is sure: one place$/);
    fireEvent.mouseOver(words);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Confidence 95 %');
  });

  it('answers one place at one press only for the pairs Jev calls one place and is very sure of', async () => {
    mockedAnswer.mockResolvedValue({ experienceId: 1225, merged: [{ proposalId: 42, mergeId: 7 }], two: 0, partOf: 0, refused: [] });
    renderCard();
    expect(await screen.findByText('Jev is sure: one part of the other')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'One place for the pair Jev is very sure of' });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(screen.getByRole('button', { name: 'One place: Durham Castle and Cathedral' })).toHaveAttribute('aria-pressed', 'true');
    // The part-of pair is left to the curator, whatever Jev's confidence.
    expect(screen.getByRole('button', { name: 'One part of the other: Durham Cathedral' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 answer' }));
    await waitFor(() => expect(mockedAnswer).toHaveBeenCalledWith(1225, [{ proposalId: 42, answer: 'one' }]));
  });

  it('offers no such button when Jev is very sure of no pair being one place', async () => {
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { proposalId: 41, judgement: 'part_of', confidence: 0.95 },
        // Sure, as the row says, but under the button's bar.
        { proposalId: 42, judgement: 'one', confidence: 0.6 },
      ],
    });
    renderCard();
    expect(await screen.findByText('Jev is sure: one place')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Jev is very sure of/ })).toBeNull();
    // The exact pair's own button stands regardless of Jev.
    expect(screen.getByRole('button', { name: 'One place for the exact pair' })).toBeTruthy();
  });
});

describe("Jev's judgement against the pair's own item (#2188)", () => {
  beforeEach(() => {
    auth.isAdmin = false;
    mockedAnswer.mockReset();
    mockedSuggest.mockReset();
  });

  it('says Jev disagrees where both places claim one item as their own and Jev calls them two places', async () => {
    // Durham Cathedral and the site both claim Q1250209; the public-art pair carries another item.
    mockedSuggest.mockResolvedValue({
      configured: true,
      suggestions: [
        { proposalId: 41, judgement: 'two', confidence: 0.3 },
        { proposalId: 42, judgement: 'two', confidence: 0.7 },
      ],
    });
    renderCard();
    expect(await screen.findByText("Jev disagrees with the card's evidence")).toBeTruthy();
    expect(screen.queryByText('Jev leans to two places')).toBeNull();
    // Two items tell two things apart: the same reading of the other pair is Jev's to give.
    expect(screen.getByText('Jev is sure: two places')).toBeTruthy();
  });

  it('tells an admin what Jev said and how sure, behind the disagreement', async () => {
    auth.isAdmin = true;
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [{ proposalId: 41, judgement: 'two', confidence: 0.7 }] });
    renderCard();
    fireEvent.mouseOver(await screen.findByText("Jev disagrees with the card's evidence"));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Jev is sure: two places · confidence 70 %');
  });

  it('says Jev does not know, not that it disagrees, where its margin is under the leaning bar', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [{ proposalId: 41, judgement: 'two', confidence: 0.1 }] });
    renderCard();
    expect(await screen.findByText('Jev does not know')).toBeTruthy();
    expect(screen.queryByText("Jev disagrees with the card's evidence")).toBeNull();
  });

  it('leaves two places as the suggestion where only one place claims the item and the other refers to it', async () => {
    mockedSuggest.mockResolvedValue({ configured: true, suggestions: [{ proposalId: 346, judgement: 'two', confidence: 0.7 }] });
    renderCard(vi.fn(), STEPANOS);
    expect(await screen.findByText('Jev is sure: two places')).toBeTruthy();
    expect(screen.queryByText("Jev disagrees with the card's evidence")).toBeNull();
  });
});
