/**
 * The curation dialog's *Parts* and *Part of* sections (#2118, #2618), on
 * the development catalogue's places of 2026-11-13: the Seville site and its
 * three places, the Giralda beside them, Thessaloniki's line "Rotunda" held by
 * the Arch of Galerius and Rotunda, and the Brâncuși ensemble with no part.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { sentence } from '../../../test/sentence';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PartCandidate, PartRow, PlaceParts as Parts } from '../../../api/parts';

vi.mock('../../../utils/queryInvalidation', () => ({ invalidateExperiences: vi.fn() }));
vi.mock('../../../api/parts', () => ({
  setGroupCertification: vi.fn(),
  fetchPlaceParts: vi.fn(),
  findPartCandidates: vi.fn(),
  addPart: vi.fn(),
  takeOutPart: vi.fn(),
  replacePartLine: vi.fn(),
  correctPartListing: vi.fn(),
}));

import { setGroupCertification, addPart, fetchPlaceParts, findPartCandidates, replacePartLine, takeOutPart } from '../../../api/parts';
import { ApiError } from '../../../api/fetchUtils';
import { AnswerBenchContext, type AnswerRow, type AnswerStage } from '../../../hooks/useReviewAnswer';
import { invalidateExperiences } from '../../../utils/queryInvalidation';
import { PlaceParts } from './PlaceParts';

const mockedParts = vi.mocked(fetchPlaceParts);
const mockedFind = vi.mocked(findPartCandidates);
const mockedAdd = vi.mocked(addPart);
const mockedTakeOut = vi.mocked(takeOutPart);
const mockedReplace = vi.mocked(replacePartLine);

const place = (id: number, name: string, kind: string | null): PartRow['place'] => ({
  id, name, subtitle: null, kind_name: kind, waiting: false, image_url: null, image_credit: null, longitude: 0, latitude: 0,
});
const row = (p: PartRow['place'], extra: Partial<PartRow> = {}): PartRow => ({
  place: p, in_scope: true, standing: true, list: null, statement: false, curator: null, ...extra,
});
const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false, property: null, statement: null });
/** A line that joined the List with its site, inscribed in 1987. */
const WITH_SITE = { joined: year(1987), with_site: true, joined_by: null, site_joined: year(1987), ended: false, left: null, by_curator: false };
const SEVILLE = 1175;
/** The region whose list the dialog was opened from. */
const ANDALUSIA = 5;
const CATHEDRAL = row(place(13223, 'Seville Cathedral', 'Places of worship'), { list: { reference: '383bis-001', name: null, dates: WITH_SITE } });
const SITE: Parts = {
  experienceId: SEVILLE, name: 'Cathedral, Alcázar and Archivo de Indias in Seville', in_kind: true, merged_onto: false,
  parts: [CATHEDRAL], wholes: [], series: false, offered: [],
};
const GIRALDA: PartCandidate = {
  place: place(40598, 'Giralda', 'Towers'), distance_m: 77, near_name: 'Seville Cathedral', taken: null, kept_out: false, also_part_of: null, named_part: false,
};

function show(experienceId = SEVILLE, isSite = true, bench: { row: AnswerRow; stage: AnswerStage } | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AnswerBenchContext.Provider value={bench}>
        <PlaceParts experienceId={experienceId} regionId={ANDALUSIA} isSite={isSite} />
      </AnswerBenchContext.Provider>
    </QueryClientProvider>,
  );
}

/** The search for a part opens on a press (#2618). */
const openSearch = async () => fireEvent.click(await screen.findByRole('button', { name: 'Add a part to it…' }));

const answer = (act: 'added' | 'put_back' | 'taken_out') => ({
  wholeId: SEVILLE, partId: 40598, act, standing: act !== 'taken_out', keptOut: false, recordId: null, becameWhole: false,
});

describe("the Parts section of a place made of parts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedFind.mockResolvedValue({ experienceId: SEVILLE, role: 'part', near: true, candidates: [GIRALDA] });
  });

  it('says whose word makes each part, and offers the places near the parts with their distance', async () => {
    mockedParts.mockResolvedValue(SITE);
    show();
    expect(await screen.findByText('Parts (1)')).toBeInTheDocument();
    expect(screen.getByText('Named on UNESCO’s list of its places')).toBeInTheDocument();
    expect(mockedFind).not.toHaveBeenCalled();
    await openSearch();
    expect(await screen.findByText('77 m from Seville Cathedral, a part')).toBeInTheDocument();
    expect(screen.getByText('Near it')).toBeInTheDocument();
  });

  it('adds a part at once, and Undo takes it out again', async () => {
    mockedParts.mockResolvedValue(SITE);
    mockedAdd.mockResolvedValue(answer('added'));
    mockedTakeOut.mockResolvedValue(answer('taken_out'));
    show();
    await openSearch();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mockedAdd).toHaveBeenCalledWith(SEVILLE, { partId: 40598, note: undefined, makesWhole: undefined }));
    expect(await screen.findByText('Giralda added as a part.')).toBeInTheDocument();
    // The open region's list is read again: a first part can take the place's pin off it.
    expect(invalidateExperiences).toHaveBeenCalledWith(expect.anything(), { experienceId: SEVILLE, regionId: ANDALUSIA });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(mockedTakeOut).toHaveBeenCalledWith(SEVILLE, { partId: 40598, note: undefined }));
  });

  it('asks before taking out a part the list names, says it stays out, and keeps the reason', async () => {
    mockedParts.mockResolvedValue(SITE);
    mockedTakeOut.mockResolvedValue({ ...answer('taken_out'), partId: 13223, keptOut: true });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take out…' }));
    expect(screen.getByText(/UNESCO’s list still names it, so later runs keep it out/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Why'), { target: { value: 'Not this one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Take out of this whole' }));
    await waitFor(() => expect(mockedTakeOut).toHaveBeenCalledWith(SEVILLE, { partId: 13223, note: 'Not this one' }));
  });

  it('says when the parts could not be read, and reads them again on asking', async () => {
    mockedParts.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(SITE);
    show();
    expect(await screen.findByText('The parts of this place could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Parts (1)')).toBeInTheDocument();
  });

  it("shows a long whole's first five parts, and the rest on asking", async () => {
    const many = Array.from({ length: 7 }, (_, i) => row(place(40500 + i, `Wudang hall ${i + 1}`, null)));
    mockedParts.mockResolvedValue({ ...SITE, experienceId: 57, parts: many });
    show(57);
    expect(await screen.findByText('Parts (7)')).toBeInTheDocument();
    expect(screen.queryByText('Wudang hall 6')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more parts' }));
    expect(screen.getByText('Wudang hall 7')).toBeInTheDocument();
  });

  it('shows a kept-out part greyed with Put it back', async () => {
    const kept = row(place(15409, 'Arch of Galerius and Rotunda', 'Archaeology'), {
      standing: false, list: { reference: '456-005', name: 'Rotunda', dates: WITH_SITE },
      curator: { admission: 'refused', answered_at: '2026-11-13T10:00:00Z', by_you: true, note: null },
    });
    mockedParts.mockResolvedValue({ ...SITE, experienceId: 146, parts: [kept] });
    mockedAdd.mockResolvedValue(answer('put_back'));
    show(146);
    expect(await screen.findByText('Named on UNESCO’s list of its places as “Rotunda”')).toBeInTheDocument();
    expect(screen.getByText(/^Kept out by you/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put it back' }));
    await waitFor(() => expect(mockedAdd).toHaveBeenCalledWith(146, { partId: 15409, note: undefined, makesWhole: undefined }));
  });
});

describe("places outside the caller's scope", () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists a part outside the scope with no way to answer it, and a candidate outside it as not addable', async () => {
    const elsewhere = row(place(45934, 'Zixiao Palace', 'Places of worship'), { in_scope: false });
    mockedParts.mockResolvedValue({ ...SITE, parts: [elsewhere] });
    mockedFind.mockResolvedValue({
      experienceId: SEVILLE, role: 'part', near: false,
      candidates: [{ ...GIRALDA, place: place(40534, 'Zixiao Palace part', null), taken: 'scope' }],
    });
    show();
    expect(await screen.findByText('Outside the regions you curate')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take out…' })).not.toBeInTheDocument();
    await openSearch();
    expect(await screen.findByText('Outside the regions you curate. A curator of its region adds it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
  });
});

describe('an empty whole and a part', () => {
  beforeEach(() => vi.clearAllMocks());

  it('warns before the first part of a place in a kind of its own, and says it knew', async () => {
    mockedParts.mockResolvedValue({ ...SITE, experienceId: 1145, name: 'Brâncuși Monumental Ensemble of Târgu Jiu', parts: [] });
    mockedFind.mockResolvedValue({
      experienceId: 1145, role: 'part', near: true,
      candidates: [{ ...GIRALDA, place: place(42802, 'Table of Silence', 'Public art'), distance_m: 972, near_name: null }],
    });
    mockedAdd.mockResolvedValue({ ...answer('added'), becameWhole: true });
    show(1145);
    expect(await screen.findByText('No parts yet. Visitors see it as one place with one pin.')).toBeInTheDocument();
    expect(screen.queryByText(/Its first part makes/)).not.toBeInTheDocument();
    await openSearch();
    expect(await screen.findByText(sentence('Its first part makes Brâncuși Monumental Ensemble of Târgu Jiu a place shown only by its parts'))).toBeInTheDocument();
    expect(await screen.findByText('972 m from it')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mockedAdd).toHaveBeenCalledWith(1145, { partId: 42802, note: undefined, makesWhole: true }));
  });

  it("lists a part's wholes, and refuses a whole that is one of its own parts", async () => {
    mockedParts.mockResolvedValue({
      experienceId: 13223, name: 'Seville Cathedral', in_kind: true, merged_onto: true, parts: [], series: false, offered: [],
      wholes: [row(place(SEVILLE, SITE.name, 'World Heritage Sites'), { list: { reference: '383bis-001', name: null, dates: WITH_SITE } })],
    });
    mockedFind.mockResolvedValue({ experienceId: 13223, role: 'whole', near: true, candidates: [] });
    show(13223, false);
    expect(await screen.findByText('Part of')).toBeInTheDocument();
    expect(screen.getByText(SITE.name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add a part to it…' }));
    expect(screen.getByText(sentence('Another place was merged into Seville Cathedral'))).toBeInTheDocument();
  });
});

describe('moving a list line to the place it names (#2527)', () => {
  // Thessaloniki's site: the list's line 456-002 "Rotunda" is held by the Arch of Galerius and Rotunda.
  const THESSALONIKI = 146;
  const ARCH = row(place(15409, 'Arch of Galerius and Rotunda', 'Archaeology'), { list: { reference: '456-002', name: 'Rotunda', dates: WITH_SITE } });
  const SOPHIA = row(place(13723, 'Hagia Sophia', 'Places of worship'));
  const ROTUNDA: PartCandidate = {
    place: place(44213, 'Rotunda', 'Places of worship'), distance_m: 151, near_name: 'Arch of Galerius and Rotunda',
    taken: null, kept_out: false, also_part_of: null, named_part: false,
  };
  const moved = (fromId: number, toId: number, logId = 7001) => ({
    wholeId: THESSALONIKI, fromId, toId, reference: '456-002', keptOut: false, logId,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockedParts.mockResolvedValue({
      experienceId: THESSALONIKI, name: 'Paleochristian and Byzantine Monuments of Thessalonika', in_kind: true, merged_onto: false,
      parts: [ARCH, SOPHIA], wholes: [], series: false, offered: [],
    });
    mockedFind.mockResolvedValue({ experienceId: THESSALONIKI, role: 'line', near: true, candidates: [ROTUNDA] });
  });

  it('offers Replace with… only on a part that holds a line of the list', async () => {
    show(THESSALONIKI);
    expect(await screen.findAllByRole('button', { name: 'Take out…' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Replace with…' })).toHaveLength(1);
  });

  it('moves the line to the place chosen in one act, and Undo moves it back', async () => {
    mockedReplace.mockResolvedValueOnce(moved(15409, 44213)).mockResolvedValueOnce(moved(44213, 15409));
    show(THESSALONIKI);
    fireEvent.click(await screen.findByRole('button', { name: 'Replace with…' }));
    expect(screen.getByText(/UNESCO’s list names the line 456-002 “Rotunda” here/)).toBeInTheDocument();
    // The line's search, which offers a part that holds no line of the list.
    await waitFor(() => expect(mockedFind).toHaveBeenCalledWith(THESSALONIKI, 'line', ''));
    fireEvent.click(await screen.findByRole('button', { name: 'Move the line here' }));
    await waitFor(() => expect(mockedReplace).toHaveBeenCalledWith(THESSALONIKI, {
      partId: 15409, withId: 44213, reference: '456-002', undoes: undefined, note: undefined,
    }));
    expect(await screen.findByText('The line 456-002 moved from Arch of Galerius and Rotunda to Rotunda.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    // The Undo names the line and the move it reverses.
    await waitFor(() => expect(mockedReplace).toHaveBeenLastCalledWith(THESSALONIKI, {
      partId: 44213, withId: 15409, reference: '456-002', undoes: 7001, note: undefined,
    }));
  });

  it('says a place that holds a line already cannot take this one', async () => {
    mockedFind.mockResolvedValue({
      experienceId: THESSALONIKI, role: 'line', near: false,
      candidates: [{ ...ROTUNDA, place: place(13723, 'Hagia Sophia', 'Places of worship'), taken: 'already' }],
    });
    show(THESSALONIKI);
    fireEvent.click(await screen.findByRole('button', { name: 'Replace with…' }));
    expect(await screen.findByText('Holds a line of the list already')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move the line here' })).not.toBeInTheDocument();
  });
});

describe('a word on a pair, as it is sent (#2718)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedParts.mockResolvedValue(SITE);
    mockedFind.mockResolvedValue({ experienceId: SEVILLE, role: 'part', near: true, candidates: [GIRALDA] });
  });

  it('works on the button pressed at once, and holds the other words until it lands', async () => {
    let land: (value: Awaited<ReturnType<typeof addPart>>) => void = () => {};
    mockedAdd
      .mockRejectedValueOnce(new ApiError('Conflict', 409, 'Its first part makes the site a place made of parts.', 'makes-whole'))
      .mockReturnValueOnce(new Promise(resolve => { land = resolve; }));
    show();
    await openSearch();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    const anyway = await screen.findByRole('button', { name: 'Add all the same' });
    fireEvent.click(anyway);
    expect(anyway.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    // The question keeps the server's words while its answer is on its way.
    expect(screen.getByText('Its first part makes the site a place made of parts.')).toBeInTheDocument();
    land(answer('added'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled());
  });

  it('says why a word was not saved, in one line on the section', async () => {
    mockedAdd.mockRejectedValue(new ApiError('Conflict', 409, 'The Giralda is a part of this whole already.', 'taken'));
    show();
    await openSearch();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not saved. The Giralda is a part of this whole already.');
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
  });

  it("asks again with the server's words where the whole stands in a kind of its own", async () => {
    mockedAdd
      .mockRejectedValueOnce(new ApiError('Conflict', 409, 'Its first part makes the site a place made of parts.', 'makes-whole'))
      .mockResolvedValueOnce(answer('added'));
    show();
    await openSearch();
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Its first part makes the site a place made of parts.')).toBeInTheDocument();
    expect(screen.queryByText(/Not saved/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add all the same' }));
    await waitFor(() => expect(mockedAdd).toHaveBeenLastCalledWith(SEVILLE, { partId: 40598, note: undefined, makesWhole: true }));
    expect(await screen.findByText('Giralda added as a part.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add all the same' })).toBeNull();
  });
});

describe('a group of places a curator made, with no part yet (#2126, mock M3)', () => {
  // The Catacombs of Rome after "Shown by its parts", and the four catacombs Wikidata names as its parts.
  const CATACOMBS = 13534;
  const offer = (id: number, name: string): PartCandidate => ({
    place: place(id, name, 'Archaeology'), distance_m: null, near_name: null, taken: null, kept_out: false, also_part_of: null,
    named_part: true,
  });
  const CALLIXTUS = offer(15436, 'Catacomb of Callixtus');
  const OTHERS = [offer(42042, 'Catacombs of Domitilla'), offer(42028, 'Catacomb of Priscilla'), offer(42065, 'Catacombs of San Sebastiano')];
  const EMPTY: Parts = {
    experienceId: CATACOMBS, name: 'Catacombs of Rome', in_kind: true, merged_onto: false, parts: [], wholes: [],
    series: true, offered: [CALLIXTUS, ...OTHERS],
  };
  const added = { wholeId: CATACOMBS, partId: 15436, act: 'added' as const, standing: true, keptOut: false, recordId: 7, becameWhole: true };

  beforeEach(() => {
    vi.clearAllMocks();
    // The search's near list would offer Domitilla again, 370 m from Callixtus: it is listed above already.
    mockedFind.mockResolvedValue({ experienceId: CATACOMBS, role: 'part', near: true, candidates: [{ ...OTHERS[0], distance_m: 370 }] });
  });

  it('offers the places Wikidata names as its parts, with Add, and the search under them', async () => {
    mockedParts.mockResolvedValue(EMPTY);
    show(CATACOMBS, false);
    expect(await screen.findByText('No part yet. Wikidata names these 4 places in the catalogue as its parts.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is drawn on the map until one is added.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add' })).toHaveLength(4);
    expect(screen.queryByText('Wikidata says it is a part')).not.toBeInTheDocument();
    await openSearch();
    expect(screen.getByRole('textbox', { name: 'Add a part: find a place by name' })).toBeInTheDocument();
    await waitFor(() => expect(mockedFind).toHaveBeenCalled());
    expect(screen.queryByText(/370 m from it/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Its first part makes/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a part to it…' })).not.toBeInTheDocument();
  });

  it('adds one at once, then reads Parts (1) with the three more, and Undo takes it out again', async () => {
    mockedParts.mockResolvedValueOnce(EMPTY).mockResolvedValue({
      ...EMPTY, offered: OTHERS,
      parts: [row(CALLIXTUS.place, { curator: { admission: 'admitted', answered_at: '2026-12-09T10:00:00Z', by_you: true, note: null } })],
    });
    mockedAdd.mockResolvedValue(added);
    mockedTakeOut.mockResolvedValue({ ...added, act: 'taken_out', standing: false, recordId: null });
    show(CATACOMBS, false);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add' }))[0]);
    await waitFor(() => expect(mockedAdd).toHaveBeenCalledWith(CATACOMBS, { partId: 15436, note: undefined, makesWhole: true }));
    expect(await screen.findByText('Parts (1)')).toBeInTheDocument();
    expect(screen.getByText('Wikidata names 3 more in the catalogue')).toBeInTheDocument();
    expect(screen.getByText('Catacomb of Callixtus added as a part.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(mockedTakeOut).toHaveBeenCalledWith(CATACOMBS, { partId: 15436, note: undefined }));
  });

  it('says a group with none of its parts in the catalogue has nothing drawn until one is added', async () => {
    mockedParts.mockResolvedValue({ ...EMPTY, offered: [] });
    mockedFind.mockResolvedValue({ experienceId: CATACOMBS, role: 'part', near: true, candidates: [] });
    show(CATACOMBS, false);
    expect(await screen.findByText('No part yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is drawn on the map until one is added.')).toBeInTheDocument();
  });
});

it('withdraws progress for exactly the standing members without taking any out', async () => {
  mockedParts.mockResolvedValue({
    ...SITE, series: true, parts: [CATHEDRAL, row(GIRALDA.place)], certification: { certified: true, proposed: 2, omitted: [] },
  });
  vi.mocked(setGroupCertification).mockResolvedValue({ certified: false });
  show(SEVILLE, false);
  fireEvent.click(await screen.findByRole('checkbox', { name: /complete list of group members/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove visit total' }));
  await waitFor(() => expect(setGroupCertification).toHaveBeenCalledWith(SEVILLE, {
    certified: false, members: [CATHEDRAL.place.id, GIRALDA.place.id],
  }));
});

it('shows no refusal of the review card the dialog is open over', async () => {
  mockedParts.mockResolvedValue({
    ...SITE, series: true, parts: [CATHEDRAL, row(GIRALDA.place)], certification: { certified: true, proposed: 2, omitted: [] },
  });
  const stage: AnswerStage = {
    stepAside: vi.fn(), saved: vi.fn(), refused: vi.fn(), clearRefusal: vi.fn(),
    refusalFor: (_row, scope) => (scope === 'card' ? 'The card was refused.' : null),
  };
  show(SEVILLE, false, { row: { key: 'waiting:40598', id: 40598, name: 'Giralda' }, stage });
  expect(await screen.findByRole('checkbox', { name: /complete list of group members/ })).toBeInTheDocument();
  expect(screen.queryByText('The card was refused.')).toBeNull();
});

it('rereads the parts and clears the stale choice after a certification conflict', async () => {
  mockedParts.mockClear().mockResolvedValue({
    ...SITE, series: true, parts: [CATHEDRAL, row(GIRALDA.place)], certification: { certified: false, proposed: 2, omitted: [] },
  });
  vi.mocked(setGroupCertification).mockRejectedValueOnce(new ApiError('Conflict', 409, 'Review the current parts.', undefined));
  show(SEVILLE, false);
  fireEvent.click(await screen.findByRole('checkbox', { name: /complete list of group members/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm complete list' }));
  await waitFor(() => expect(mockedParts).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('button', { name: 'Confirm complete list' })).toBeNull();
});
