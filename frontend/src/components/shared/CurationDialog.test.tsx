/**
 * Two promises the dialog makes about a picture, on one real site.
 *
 * An emptied field is an edit, and it has to leave the browser (#696). A
 * dialog that folds an emptied box into `undefined` loses it to `JSON.stringify`:
 * clearing the Image URL of Bamiyan and saving is answered "No fields
 * to update", and clearing it beside a name change is answered success — with
 * the photograph still there. What the API needs is the empty string, which the
 * controller stores as NULL under a claim.
 *
 * And the picture the box names is on screen, with whose it is (#801) — the
 * second block below.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../utils/queryInvalidation', () => ({
  invalidateExperiences: vi.fn(),
}));

vi.mock('../../api/curation', () => ({
  fetchPlaceIdentifiers: vi.fn(async () => ({ experienceId: 0, identifiers: [] })),
  fetchPartItems: vi.fn(async () => ({ experienceId: 0, keeps: [], records: [] })),
  settlePlaceIdentifier: vi.fn(),
  separateKind: vi.fn(),
  fetchPlaceKinds: vi.fn(async () => ({ kinds: [] })),
  keepOutOfKind: vi.fn(),
  setExperienceAdmission: vi.fn(),
  editExperience: vi.fn(),
  rejectExperience: vi.fn(),
  unrejectExperience: vi.fn(),
  removeExperienceFromRegion: vi.fn(),
  fetchCurationLog: vi.fn(),
  setExperienceState: vi.fn(),
  undoPlaceMerge: vi.fn(),
  undoSeparation: vi.fn(),
  takeBackPointItem: vi.fn(),
  takeBackCatalogueRefusal: vi.fn(),
  searchCommemorationSubjects: vi.fn(async () => []),
}));
vi.mock('../../api/experiences', () => ({
  fetchExperience: vi.fn(),
  // The Location field reads this on open; its own test says what it shows. One
  // place per object here, so the remount test below has a place to open.
  fetchExperienceLocations: vi.fn(async (experienceId: number) => ({
    experienceId,
    experienceName: '',
    totalLocations: 1,
    regionId: null,
    locations: [{
      id: 100 + experienceId, experience_id: experienceId, name: null, external_ref: null,
      latitude: 34.84, longitude: 67.82, approximate: null, curated_fields: [], in_region: true, own_pin: true,
      image_url: null, image_credit: null, description: null, wikidata_item: null, wikipedia_url: null, website: null, region_path: null,
      is_part: false, unread: false, refused: false, joined_list: null,
    }],
  }) satisfies ExperienceLocationsResponse),
}));

// Where a find comes from has its own test (SiteFindQuestions.test.tsx); here it
// only has to be in the dialog of a place a find may come from.
vi.mock('../../api/findSiteLinks', () => ({
  fetchFindSiteLinks: vi.fn(async (experienceId: number) => ({ experienceId, links: [] })),
  answerFindSiteLink: vi.fn(),
  searchFindSiteCandidates: vi.fn(),
}));

// Closures and seasons have their own test (ClosuresSection.test.tsx); here a place holds none.
vi.mock('../../api/datedFacts', () => ({
  // A place that stands with no dates recorded, unless a case says otherwise.
  fetchDatedFacts: vi.fn(async () => ({ facts: [{
    fact: 'stood', periods: [{ from: null, ended: false, until: null, ending: null }], source: null, readFrom: null, byCurator: false, addable: false, choices: [],
  }] })),
  changeDatedFact: vi.fn(),
}));
vi.mock('../../api/closures', () => ({
  fetchPlaceClosures: vi.fn(async () => ({ closures: [], seasons: [] })),
  changePlaceClosure: vi.fn(),
  changePlaceSeason: vi.fn(),
}));

// Nor has it stood anywhere else before: unanswered, the read fails on the network and draws its own alert.
vi.mock('../../api/pastPositions', () => ({
  fetchPastPositions: vi.fn(async () => ({ positions: [], today: null })),
  changePastPosition: vi.fn(),
}));

// The parts and their answers have their own test (PlaceParts.test.tsx); here a place holds none.
vi.mock('../../api/parts', () => ({
  fetchPlaceParts: vi.fn(async (experienceId: number) => ({
    experienceId, name: '', in_kind: false, merged_onto: false, parts: [], wholes: [], series: false, offered: [],
  })),
  findPartCandidates: vi.fn(async (experienceId: number) => ({ experienceId, role: 'part', near: true, candidates: [] })),
  addPart: vi.fn(), takeOutPart: vi.fn(), replacePartLine: vi.fn(), setGroupCertification: vi.fn(), sayReplacedBy: vi.fn(), takeReplacedByOff: vi.fn(),
}));

// The point dialog has its own test; here it only has to say which place it holds.
vi.mock('./PointPreviewDialog', () => ({
  PointPreviewDialog: ({ correction }: { correction?: { place: { placeId: number } } }) => (
    <div data-testid="point-dialog">{`correcting ${correction?.place.placeId}`}</div>
  ),
}));

import { fetchExperience, type Experience, type ExperienceLocationsResponse } from '../../api/experiences';
import {
  editExperience, fetchPlaceKinds, rejectExperience, removeExperienceFromRegion,
  unrejectExperience,
} from '../../api/curation';
import { changeDatedFact, fetchDatedFacts, type HeldDatedFact, type Period } from '../../api/datedFacts';
import { fetchPlaceParts, type PlaceParts } from '../../api/parts';
import { ApiError } from '../../api/fetchUtils';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { CurationDialog } from './CurationDialog';

const mockedEdit = editExperience as unknown as ReturnType<typeof vi.fn>;
const mockedDetail = fetchExperience as unknown as ReturnType<typeof vi.fn>;
const mockedReject = rejectExperience as unknown as ReturnType<typeof vi.fn>;
const mockedRemove = removeExperienceFromRegion as unknown as ReturnType<typeof vi.fn>;
const mockedUnreject = unrejectExperience as unknown as ReturnType<typeof vi.fn>;

/** The issue's own example: a site whose picture points at a page the product may not draw. */
const OLD_PICTURE = 'https://whc.unesco.org/document/109141';
const PORTAL_PAGE = 'https://whc.unesco.org/en/list/208';

/** What the place's own read says of its shape, a point by the kind's rule, and that it replaced nothing. */
const SHAPE_READ = { shape: 'point', shape_by: 'kinds', holds_line: false, boundary_geojson: null, replaced_by: [], replaces: [] } as const;

/** Bamiyan's paragraph and where it is placed, which only its own read carries (#657). */
const BAMIYAN_TEXT = {
  description: 'The remains of the Buddhas and the monastic caves around them.',
  description_source: 'unesco',
  description_adapted: false,
  leaf_region_names: ['Bamyan'],
} as const;

const bamiyan: Experience = {
  id: 1,
  name: 'Cultural Landscape and Archaeological Remains of the Bamiyan Valley',
  subtitle: null,
  type: 'cultural',
  // World Heritage: the one kind whose type a curator can set in this dialog.
  kind_id: 1,
  image_url: OLD_PICTURE,
  in_danger: true,
  longitude: 67.82,
  latitude: 34.84,
  kind_name: 'UNESCO World Heritage',
  kind_priority: 1,
  kinds: [{
    kind_id: 1, kind_name: 'UNESCO World Heritage', kind_priority: 1, type: 'cultural', source_id: 1, source_membership: 'present' }],
  location_count: 1, cast_group: false, has_parts: false, leaf_count: null,
  treasure_count: 0,
  finds_count: 0,
  source_membership: 'present',
  gone: false,
  missing_since: null,
  is_new: false,
  image_credit: null,
  danger_since: null,
};

/**
 * The Type select: a combobox that is not a text box, which the Commemorates
 * field's search is, nor the On the map select.
 */
function typeSelect(): HTMLElement {
  const onTheMap = screen.getByRole('combobox', { name: 'On the map' });
  const select = screen.getAllByRole('combobox').find(element => element.tagName !== 'INPUT' && element !== onTheMap);
  expect(select, 'expected the Type select').toBeDefined();
  return select!;
}

function renderDialog(experience: Experience = bamiyan, curatesRegion = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CurationDialog experience={experience} regionId={5} curatesRegion={curatesRegion} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("a place's parts and wholes (#2618)", () => {
  const linked = (id: number, name: string): PlaceParts['parts'][number] => ({
    place: {
      id, name, subtitle: null, kind_name: null, waiting: false, image_url: null, image_credit: null, longitude: 0, latitude: 0,
    },
    in_scope: true, standing: true, list: { reference: '208-001', name: null, dates: { joined: null, with_site: true, joined_by: null, site_joined: null, ended: false, left: null, by_curator: false } }, statement: false, curator: null,
  });

  it('are set in the dialog, above the form, whose Save Changes does not touch them', async () => {
    vi.mocked(fetchPlaceParts).mockResolvedValueOnce({
      experienceId: 1, name: bamiyan.name, in_kind: true, merged_onto: false, series: false, offered: [],
      parts: [linked(11, 'Bamiyan Cliff')], wholes: [linked(12, 'Silk Roads')],
    });
    renderDialog();
    const parts = await screen.findByText('Parts (1)');
    expect(screen.getByText('Bamiyan Cliff')).toBeInTheDocument();
    expect(screen.getByText('Silk Roads')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Take out/ })).toHaveLength(2);
    expect(parts.compareDocumentPosition(screen.getByText('Edit Details')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });
});

describe('rejecting from the region (#613)', () => {
  it('is offered in a region the caller curates', () => {
    renderDialog();
    expect(screen.getByText('Reject from Region')).toBeInTheDocument();
  });

  it('is not offered in a region the caller does not curate, where the reject would be refused', () => {
    // A curator of Tuscany curating the Uffizi from Italy's list.
    renderDialog(bamiyan, false);
    expect(screen.queryByText('Reject from Region')).not.toBeInTheDocument();
  });

  it('says why, from the region act\'s reasons, and keeps the curator\'s words under Other… (#863)', async () => {
    mockedReject.mockResolvedValue({ success: true, experienceId: 1, regionId: 5 });
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      'Wrong place', 'Nothing to see', 'Same as another', 'Gone or not built', 'Other…',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Wrong place' }));
    // A pick only chooses (#2676): the button that names the act records it.
    expect(mockedReject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reject: wrong place' }));
    await waitFor(() => expect(mockedReject).toHaveBeenCalledWith(1, { regionId: 5, reasonCode: 'wrong-place' }));

    mockedReject.mockClear();
    fireEvent.click(await screen.findByRole('button', { name: 'Change the reason (Reject)' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Other…' }));
    fireEvent.change(screen.getByLabelText('A few words'), { target: { value: 'the valley lies in Bamyan, not here' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Reject' })).getByRole('button', { name: 'Done' }));
    expect(mockedReject).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Reject: another reason' }));
    await waitFor(() => expect(mockedReject).toHaveBeenCalledWith(1, {
      regionId: 5, reasonCode: 'other', reason: 'the valley lies in Bamyan, not here',
    }));
  });

  it('takes a rejected place out of the region with the reason picked, and takes a rejection back asking nothing', async () => {
    mockedRemove.mockResolvedValue({ success: true, experienceId: 1, regionId: 5 });
    mockedUnreject.mockResolvedValue({ success: true, experienceId: 1, regionId: 5 });
    renderDialog({ ...bamiyan, is_rejected: true, rejection_reason: 'Same as another' });

    expect(screen.getByText('Reason: Same as another')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from region' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Same as another' }));
    expect(mockedRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from region: same as another' }));
    await waitFor(() => expect(mockedRemove).toHaveBeenCalledWith(1, 5, { reasonCode: 'duplicate' }));

    fireEvent.click(screen.getByRole('button', { name: 'Unreject' }));
    await waitFor(() => expect(mockedUnreject).toHaveBeenCalledWith(1, 5));
  });
});

describe('a place\'s dates and whether it stands (#2649)', () => {
  const year = (y: number) => ({ year: y, month: null, day: null, span: null, circa: false, property: null, statement: null });
  const answer = vi.mocked(changeDatedFact);
  /** A standing as the read gives it: the place's, read from Wikidata, or a kind's (`of`), which a curator set. */
  const stood = (periods: Period[], rest: Partial<HeldDatedFact> = {}): HeldDatedFact => ({
    fact: 'stood', periods, source: 'Wikidata', readFrom: { source: 'Wikidata', item: 'Q521646' }, byCurator: false, addable: false, choices: [], ...rest,
  });
  const inKind = (kindId: number, kindName: string, periods: Period[], canAnswer = true) =>
    stood(periods, { of: { kindId, kindName, type: null, canAnswer }, source: 'Curators', readFrom: null, byCurator: true });
  const holds = (...facts: HeldDatedFact[]) => vi.mocked(fetchDatedFacts).mockResolvedValue({ facts });
  const open = (from: number): Period => ({ from: year(from), ended: false, until: null, ending: null });
  const ended = (from: number, until: number): Period => ({ from: year(from), ended: true, until: year(until), ending: 'destroyed' });

  beforeEach(() => {
    answer.mockReset().mockResolvedValue({ experienceId: 1 });
  });
  // Back to the place with no dates recorded.
  afterEach(() => { vi.mocked(fetchDatedFacts).mockReset(); });

  it('shows a gone place\'s dates, and asks why it still stands, sent with the region open', async () => {
    // The Bamiyan Buddhas, built about 570 and destroyed in 2001; a curator takes it back.
    holds(stood([ended(570, 2001)]));
    renderDialog({ ...bamiyan, gone: true });

    expect(await screen.findByText('Destroyed')).toBeInTheDocument();
    expect(screen.getByText('2001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^From Wikidata: / })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q521646');
    fireEvent.click(screen.getByRole('button', { name: 'It still stands' }));
    const lines = within(screen.getByRole('menu')).getAllByRole('menuitem').map(line => line.textContent);
    expect(lines).toEqual(['It was never gone', 'Rebuilt since', 'Other…']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rebuilt since' }));
    expect(answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'It still stands: rebuilt since' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', seen: ended(570, 2001), period: { ended: false, until: null }, reasonCode: 'rebuilt', regionId: 5,
    }));
  });

  it('takes back a kind the place is no longer there in, naming the kind, while the place stands (#3093)', async () => {
    // The Serapeum of Alexandria: its ruins stand in Archaeology, its temple ended in 391 in Places of worship.
    holds(stood([open(-287)]), inKind(4, 'Places of worship', [ended(-287, 391)]));
    renderDialog();

    expect(await screen.findByText('In Places of worship: no longer there')).toBeInTheDocument();
    expect(screen.getByText('AD 391')).toBeInTheDocument();
    // The kind's dates in a kind's words: the temple opened as one, the place was built.
    expect(screen.getByText('Opened')).toBeInTheDocument();
    expect(screen.getByText('Built')).toBeInTheDocument();
    // The place stands: its own answer is to end it, and the kind's is to take its end back.
    expect(screen.queryByRole('button', { name: 'It still stands' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'It still stands in Places of worship' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'It was never gone' }));
    fireEvent.click(screen.getByRole('button', { name: 'It still stands in Places of worship: it was never gone' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', of: { kindId: 4 }, seen: ended(-287, 391), period: { ended: false, until: null }, reasonCode: 'never-gone', regionId: 5,
    }));
  });

  it('ends a kind the place stands in as the curator\'s, naming the kind, its dates as the place\'s (#3093)', async () => {
    // The Serapeum once a curator said it still stands in Places of worship:
    // the kind holds the place's dates as the curator's, and the word can be taken back.
    holds(stood([open(-287)]), inKind(4, 'Places of worship', [open(-287)]));
    renderDialog();

    expect(await screen.findByText('In Places of worship')).toBeInTheDocument();
    expect(screen.getByText('Set by a curator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'It still stands in Places of worship' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'It no longer stands in Places of worship…' }));
    const dialog = await screen.findByRole('dialog', { name: 'It no longer stands in Places of worship' });
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '391' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Why?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'The rule missed it' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: ended 391' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', of: { kindId: 4 }, seen: open(-287),
      period: { ended: true, until: { year: 391, month: null, day: null }, ending: null }, reasonCode: 'missing-from-rule', regionId: 5,
    }));
  });

  it('takes a kind back on a place gone in every kind, and offers its answers only within the curator\'s scope (#3093)', async () => {
    // The Serapeum once both kinds' ends of 391 were said yes to: the place is gone.
    const temple = [ended(-287, 391)];
    holds(stood(temple), inKind(4, 'Places of worship', temple), inKind(5, 'Archaeology', temple, false));
    renderDialog();

    expect(await screen.findByText('In Archaeology: no longer there')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'It still stands in Places of worship' })).toBeInTheDocument();
    // Archaeology is not the curator's to answer: its dates show, its answers do not.
    expect(screen.queryByRole('button', { name: 'It still stands in Archaeology' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'It no longer stands in Archaeology…' })).toBeNull();
  });

  it('closes a museum in its kind, an ending the place\'s own end does not offer (#3093)', async () => {
    // The Rodin Gallery in Seoul: its building stands, the museum closed in 2016.
    // Art Museums reads a start, so its one open period is its start's row (#3133).
    const museum = { kindId: 2, kindName: 'Art Museums', type: 'art museum', canAnswer: true };
    holds(
      { ...stood([], { source: null, readFrom: null }), fact: 'began', of: museum, addable: true },
      stood([open(1998)]), inKind(2, 'Art Museums', [open(1998)]),
    );
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'It no longer stands…' }));
    let dialog = await screen.findByRole('dialog', { name: 'It no longer stands' });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'How it ended' }));
    expect(within(screen.getByRole('listbox')).queryByRole('option', { name: 'Closed' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    // Its dates are not listed again under the start's row, but its end is still recorded here.
    expect(screen.getAllByText('In Art Museums')).toHaveLength(1);
    fireEvent.click(await screen.findByRole('button', { name: 'It no longer stands in Art Museums…' }));
    dialog = await screen.findByRole('dialog', { name: 'It no longer stands in Art Museums' });
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '2016' } });
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'How it ended' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Closed' }));
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Why?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'The rule missed it' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: closed 2016' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', of: { kindId: 2 }, seen: open(1998),
      period: { ended: true, until: { year: 2016, month: null, day: null }, ending: 'closed' }, reasonCode: 'missing-from-rule', regionId: 5,
    }));
  });

  it('ends a standing place on the year a curator types, asking why', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'It no longer stands…' }));
    const dialog = await screen.findByRole('dialog', { name: 'It no longer stands' });
    fireEvent.change(within(dialog).getByLabelText('Year'), { target: { value: '2001' } });
    // The reason is a field of the form, and Save waits for it (#2676).
    const button = within(dialog).getByRole('button', { name: 'Save: ended 2001' });
    expect(button).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Why?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'The rule missed it' }));
    expect(answer).not.toHaveBeenCalled();
    fireEvent.click(button);

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', seen: { from: null, ended: false, until: null, ending: null },
      period: { ended: true, until: { year: 2001, month: null, day: null }, ending: null }, reasonCode: 'missing-from-rule', regionId: 5,
    }));
  });

  it('says nothing of how a place ended where its one kind only closed, which a place does not', async () => {
    holds(stood([{ ...ended(1998, 2016), ending: 'closed' }]));
    renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Change the end…' }));
    expect(await screen.findByRole('button', { name: 'Save: ended 2016' })).toBeInTheDocument();
  });

  it('opens *Change the end* on the end held, and asks why another differs from the source', async () => {
    holds(stood([ended(570, 2001)]));
    renderDialog({ ...bamiyan, gone: true });

    fireEvent.click(await screen.findByRole('button', { name: 'Change the end…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the end' });
    expect(within(dialog).getByLabelText('Year')).toHaveValue('2001');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Why does it differ from the source?' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'News or a notice says so' }));
    expect(within(dialog).getByRole('button', { name: 'Save: destroyed 2001' })).toBeEnabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Ended on' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Not known' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save: destroyed, date not known' }));

    await waitFor(() => expect(answer).toHaveBeenCalledWith(1, {
      act: 'change', fact: 'stood', seen: ended(570, 2001), period: { ended: true, until: null, ending: 'destroyed' },
      reasonCode: 'official-notice', regionId: 5,
    }));
  });
});

describe('the Location field across objects', () => {
  it('closes a place opened under one object when the dialog moves to the next', async () => {
    // The dialog is mounted for as long as the list is and reconciles across
    // objects. Without a key on the field, the place opened under Bamiyan stayed
    // open under the next object — the form would have corrected Bamiyan's row
    // and reported the other object.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={client}>
        <CurationDialog experience={bamiyan} regionId={5} curatesRegion onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Move or rename/ }));
    expect(screen.getByTestId('point-dialog')).toHaveTextContent('correcting 101');

    view.rerender(
      <QueryClientProvider client={client}>
        <CurationDialog experience={{ ...bamiyan, id: 2, name: 'Minaret of Jam' }} regionId={5} curatesRegion onClose={vi.fn()} />
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('point-dialog')).toBeNull();
    // And the new object's own place is what the field now offers.
    expect(await screen.findByRole('button', { name: 'Move or rename Minaret of Jam' })).toBeInTheDocument();
  });
});

const clear = (label: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

describe('CurationDialog clearing a field', () => {
  beforeEach(() => {
    mockedEdit.mockReset();
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: [] });
    mockedDetail.mockReset();
    mockedDetail.mockResolvedValue({
      ...bamiyan,
      ...BAMIYAN_TEXT,
      ...SHAPE_READ,
      metadata: { website: PORTAL_PAGE, wikipediaUrl: 'https://en.wikipedia.org/wiki/Buddhas_of_Bamiyan' },
    });
  });

  it("credits UNESCO's description, as an adaptation once rewritten, and not once the curator calls it their own", async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);
    expect(screen.getByText('Text:', { exact: false })).toHaveTextContent('Text: UNESCO World Heritage Centre · CC BY-SA 4.0');
    expect(screen.queryByLabelText('My own text')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The niches of two Buddhas, and the caves around them.' } });
    expect(screen.getByText('Text: adapted from', { exact: false })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('My own text'));
    expect(screen.queryByText('UNESCO World Heritage Centre')).not.toBeInTheDocument();
  });

  it('says whose text a rewritten description is whenever it sends one', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The niches of two Buddhas, and the caves around them.' } });
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, {
      description: 'The niches of two Buddhas, and the caves around them.', descriptionAdapted: true,
    }));
  });

  it('sends no word on whose text it is once the description is restored', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The niches of two Buddhas, and the caves around them.' } });
    fireEvent.click(screen.getByLabelText('My own text'));
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: BAMIYAN_TEXT.description } });
    clear('Image URL');
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { imageUrl: '' }));
  });

  it('offers no save once the restored description leaves nothing to send', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'The niches of two Buddhas, and the caves around them.' } });
    fireEvent.click(screen.getByLabelText('My own text'));
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: BAMIYAN_TEXT.description } });

    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('sends an emptied picture rather than dropping it', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    clear('Image URL');
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { imageUrl: '' }));
  });

  it('offers no save while the name is emptied to spaces, even beside another change', async () => {
    // The endpoint stores a name as a person would type it and refuses an
    // empty one (#835): sent, the whole correction would fail, the picture
    // change with it.
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: '   ' } });
    clear('Image URL');

    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('sends the removal beside the other change in the same save', async () => {
    // The silent half: without the empty string this save goes out with the
    // name alone and is answered success, the photograph untouched.
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Bamiyan Valley' } });
    clear('Image URL');
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { name: 'Bamiyan Valley', imageUrl: '' }));
  });

  it('sends an emptied description and link', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    clear('Description');
    clear('Website URL');
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { description: '', websiteUrl: '' }));
  });

  it('edits the subtitle and the description as two fields (#1795)', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText(/^Subtitle/), { target: { value: 'valley of rock-cut Buddhas in Afghanistan' } });
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(
      bamiyan.id, { subtitle: 'valley of rock-cut Buddhas in Afghanistan' },
    ));
    expect(screen.getByLabelText(/^Description/)).toHaveValue(BAMIYAN_TEXT.description);
  });

  it('sends the kind None as an emptied kind', async () => {
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    // The one Select in the dialog; its label is not wired to it by id (#564).
    fireEvent.mouseDown(typeSelect());
    fireEvent.click(screen.getByRole('option', { name: 'None' }));
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { type: '' }));
  });
});

/**
 * The dialog's fields are held by the form layer (#1129); the layer's own
 * spec holds its rules, and these hold that this dialog goes through it.
 */
describe('CurationDialog through the form layer', () => {
  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
  });

  it('shows a refusal under the field it names, and stays open', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: { website: PORTAL_PAGE } });
    mockedEdit.mockRejectedValue(new ApiError(
      'Validation error — imageUrl: Invalid url', 400, 'Validation error', undefined,
      [{ path: 'imageUrl', message: 'Invalid url' }],
    ));
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText('Image URL'), { target: { value: 'not a picture' } });
    save();

    const box = screen.getByLabelText('Image URL');
    await waitFor(() => expect(box).toHaveAccessibleDescription('Invalid url'));
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("sends the shape a curator chose on the map, and nothing while it is untouched (#2652)", async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {} });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: [] });
    renderDialog();
    const menu = await screen.findByRole('combobox', { name: 'On the map' });
    await waitFor(() => expect(menu).not.toHaveAttribute('aria-disabled'));
    expect(screen.getByText("Now: a point, by the kind's rule. Your choice will replace it.")).toBeInTheDocument();

    fireEvent.mouseDown(menu);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /^Shown by its parts/ }));
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { shape: 'none' }));
  });

  it('reads a refused type out with its select', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {} });
    mockedEdit.mockRejectedValue(new ApiError(
      'Validation error — type: Invalid option', 400, 'Validation error', undefined,
      [{ path: 'type', message: 'Invalid option' }],
    ));
    renderDialog();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Bamiyan Valley' } });
    save();

    const select = typeSelect();
    await waitFor(() => expect(select).toHaveAccessibleDescription('Invalid option'));
  });

  it('keeps a saved rename when the save refetches the links', async () => {
    const renamed = 'Bamiyan Valley';
    const site = 'https://www.bamiyan.example/';
    mockedDetail
      .mockResolvedValueOnce({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: { website: PORTAL_PAGE } })
      .mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, name: renamed, metadata: { website: site } });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: ['name', 'metadata.website'] });
    // What the save's invalidation does to the detail read the dialog holds.
    vi.mocked(invalidateExperiences).mockImplementationOnce(queryClient => queryClient.invalidateQueries());
    renderDialog();
    await screen.findByDisplayValue(PORTAL_PAGE);

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: renamed } });
    fireEvent.change(screen.getByLabelText(/^Website URL/), { target: { value: site } });
    save();

    // The caller's snapshot still says the old name; the refetch moves the link alone.
    await waitFor(() => expect(mockedDetail).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText(/^Name/)).toHaveValue(renamed);
    expect(screen.getByLabelText(/^Website URL/)).toHaveValue(site);
  });

  it("holds the description until the place's own read brings it, as the region's row carries none (#657)", async () => {
    let answer: (detail: unknown) => void = () => {};
    mockedDetail.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    renderDialog();

    expect(screen.getByLabelText(/^Description/)).toBeDisabled();
    answer({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {} });

    await waitFor(() => expect(screen.getByLabelText(/^Description/)).toHaveValue(BAMIYAN_TEXT.description));
    expect(screen.getByLabelText(/^Description/)).toBeEnabled();
  });

  it('keeps a website typed before the detail read arrives', async () => {
    let answer: (detail: unknown) => void = () => {};
    mockedDetail.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: [] });
    renderDialog();

    const typed = 'https://www.bamiyan.example/';
    fireEvent.change(screen.getByLabelText(/^Website URL/), { target: { value: typed } });
    answer({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: { website: PORTAL_PAGE, wikipediaUrl: 'https://en.wikipedia.org/wiki/Bamiyan' } });

    // The untouched link moves in; the typed one stays, and is what is sent.
    expect(await screen.findByDisplayValue('https://en.wikipedia.org/wiki/Bamiyan')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Website URL/)).toHaveValue(typed);
    save();
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { websiteUrl: typed }));
  });
});

describe("CurationDialog and a place's address (ADR-0312, #1193)", () => {
  const FROM_MAP = { text: 'набережная реки Мойки 12', text_en: 'Moyka Embankment 12', from_map: true };
  const detail = (over: Record<string, unknown>) => ({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, ...over });
  const field = () => screen.getByLabelText('Address');
  const credit = () => screen.queryByRole('link', { name: '© OpenStreetMap contributors' });

  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: [] });
  });

  it('opens on the line readers are shown, with the map\'s credit until it is typed over, and sends the new one', async () => {
    mockedDetail.mockResolvedValue(detail({ address: FROM_MAP }));
    renderDialog();
    expect(field()).toBeDisabled();
    await waitFor(() => expect(field()).toHaveValue('Moyka Embankment 12'));
    expect(credit()).toBeInTheDocument();

    fireEvent.change(field(), { target: { value: 'Volkonsky House, Moyka Embankment 12' } });
    expect(credit()).toBeNull();
    save();
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { address: 'Volkonsky House, Moyka Embankment 12' }));
  });

  it('is not sent with another change, so the source\'s stays the source\'s', async () => {
    mockedDetail.mockResolvedValue(detail({ address: { text: 'набережная реки Мойки 12', from_map: true } }));
    renderDialog();
    await waitFor(() => expect(field()).toHaveValue('Набережная реки Мойки 12'));
    fireEvent.change(screen.getByLabelText(/^Subtitle/), { target: { value: 'A house' } });
    save();
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { subtitle: 'A house' }));
  });

  it('is sent empty where the curator takes it away', async () => {
    mockedDetail.mockResolvedValue(detail({ address: { text: 'Berggasse 19' } }));
    renderDialog();
    await waitFor(() => expect(field()).toHaveValue('Berggasse 19'));
    fireEvent.change(field(), { target: { value: '' } });
    save();
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { address: '' }));
  });
});

/**
 * The dialog shows the picture it edits, and names whose it is (#801).
 *
 * Both forms draw the picture the Image URL box names, under the box, so a
 * curator checking what it draws opens no other tab and the two forms agree.
 * The credit is part of the picture (ADR-0043), and it is
 * the *stored* picture's: an address typed and not yet saved has none until the
 * save resolves it.
 */
describe('CurationDialog showing the picture it edits', () => {
  // The same site once *Fix pictures* answered it from Commons, as the
  // development catalogue holds it — picture and credit alike.
  const COMMONS_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Bamiyan%20Valley2.jpg';
  const THUMBNAIL = 'https://commons.wikimedia.org/wiki/Special:FilePath/Bamiyan%20Valley2.jpg?width=250';
  const CREDIT = {
    author: 'Carl Montgomery',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
    detailsUrl: 'https://commons.wikimedia.org/wiki/File:Bamiyan_Valley2.jpg',
  };
  // Its neighbour's picture, as a curator might paste it in by mistake — or on purpose.
  const JAM = 'http://commons.wikimedia.org/wiki/Special:FilePath/Minaret%20of%20jam%202009%20ghor.jpg';
  const onCommons: Experience = { ...bamiyan, image_url: COMMONS_PICTURE, image_credit: CREDIT };

  const preview = () => screen.queryByRole('img', { name: 'Picture preview' });
  const type = (value: string) => fireEvent.change(screen.getByLabelText('Image URL'), { target: { value } });

  beforeEach(() => {
    mockedDetail.mockReset();
    mockedDetail.mockResolvedValue({ ...onCommons, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: { website: PORTAL_PAGE } });
  });

  it('draws the stored picture at a size the CDN holds, with its credit', () => {
    renderDialog(onCommons);

    expect(preview()).toHaveAttribute('src', THUMBNAIL);
    expect(screen.getByText('Carl Montgomery')).toBeInTheDocument();
    expect(screen.getByText('CC BY 2.0')).toBeInTheDocument();
  });

  it('shows the line, the picture and its credit of a place opened before its list had read them (#3718)', async () => {
    mockedDetail.mockResolvedValue({ ...onCommons, ...BAMIYAN_TEXT, ...SHAPE_READ, subtitle: 'valley in Afghanistan', metadata: {} });
    renderDialog({ ...bamiyan, subtitle: undefined, image_url: undefined, image_credit: undefined } as unknown as Experience);
    expect(await Promise.all([...['valley in Afghanistan', COMMONS_PICTURE].map(value => screen.findByDisplayValue(value)), screen.findByText('CC BY 2.0')])).toHaveLength(3);
  });

  it('draws nothing once the box is emptied — no frame, and no credit under it', () => {
    renderDialog(onCommons);

    type('');

    expect(preview()).not.toBeInTheDocument();
    expect(screen.queryByText('Carl Montgomery')).not.toBeInTheDocument();
  });

  it('previews an address typed and not yet saved, without a credit', () => {
    // None exists until the save resolves one — and the stored credit is not
    // this picture's photographer.
    renderDialog(onCommons);

    type(JAM);

    expect(preview()).toHaveAttribute('src', `${JAM.replace('http://', 'https://')}?width=250`);
    expect(screen.queryByText('Carl Montgomery')).not.toBeInTheDocument();
  });

  it('hides a picture that does not load, and its credit with it', () => {
    renderDialog(onCommons);

    fireEvent.error(preview() as HTMLElement);

    expect(preview()).not.toBeInTheDocument();
    expect(screen.queryByText('Carl Montgomery')).not.toBeInTheDocument();
  });

  it('asks again for a different address after one failed', () => {
    // The failure is held by address, not as a flag: a curator who retypes the
    // box after a broken picture is asking a new question.
    renderDialog(onCommons);
    fireEvent.error(preview() as HTMLElement);

    type(JAM);

    expect(preview()).toBeInTheDocument();
  });

  it('draws no frame for an address the product may not show', () => {
    // The first fixture's own case: a row still pointing at the World Heritage
    // portal, which `toThumbnailUrl` refuses (ADR-0043). `src=""` would be a
    // broken frame, not "no picture".
    renderDialog(bamiyan);

    expect(preview()).not.toBeInTheDocument();
  });
});

describe('where a find comes from, answered in the dialog (#2242)', () => {
  it('is asked in the dialog of a World Heritage place, never on its card', () => {
    renderDialog();
    expect(screen.getByText('Finds from this place')).toBeInTheDocument();
  });

  it('is not asked of a museum, which shows finds rather than being where they came from', () => {
    const louvre = { ...bamiyan, kind_id: 5, type: 'museum', kinds: [{ ...bamiyan.kinds[0], kind_id: 5, type: 'museum' }] } as Experience;
    renderDialog(louvre);
    expect(screen.queryByText('Finds from this place')).not.toBeInTheDocument();
  });
});

describe('CurationDialog and whom a place commemorates (#2144)', () => {
  // The Monument to Minin and Pozharsky (Q187531) depicts Dmitry Pozharsky (Q15756) and Kuzma Minin (Q469785).
  const pozharsky = { qid: 'Q15756', label: 'Dmitry Pozharsky', article_url: 'https://en.wikipedia.org/wiki/Dmitry_Pozharsky' };
  const minin = { qid: 'Q469785', label: 'Kuzma Minin', article_url: null };

  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
  });

  it('sends the list whole once a subject is removed, and nothing while it is untouched', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [pozharsky, minin] });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: ['subjects.commemorates'] });
    renderDialog();
    await screen.findByTitle('Remove Kuzma Minin');
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();

    fireEvent.click(screen.getByTitle('Remove Kuzma Minin'));
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
    expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, {
      commemorates: [{ item: 'Q15756', label: 'Dmitry Pozharsky', articleUrl: 'https://en.wikipedia.org/wiki/Dmitry_Pozharsky' }],
    });
  });

  it('sends an emptied list as one, the curator\'s word that the place commemorates nobody', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [minin] });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: ['subjects.commemorates'] });
    renderDialog();

    fireEvent.click(await screen.findByTitle('Remove Kuzma Minin'));
    expect(screen.getByText('Nobody named')).toBeInTheDocument();
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, { commemorates: [] }));
  });
});

describe("CurationDialog and a famous person's marker (ADR-0279)", () => {
  it('sends what the person did there and the inscription typed whole, on a marker alone', async () => {
    // Giacomo Leopardi's marker in Naples, which the run read as a home; he died there. What each box does: LifeMarkerFields.test.tsx.
    const leopardi = { qid: 'Q172599', label: 'Giacomo Leopardi', article_url: null, acts: ['lived'], near: false };
    const marker = { ...bamiyan, kind_id: 11, type: 'residence', kinds: [{ ...bamiyan.kinds[0], kind_id: 11, source_id: 14, type: 'residence' }] } as Experience;
    mockedDetail.mockReset().mockResolvedValue({ ...marker, ...SHAPE_READ, metadata: { inscription: 'Qui | morì' }, commemorates: [leopardi], depicts: [] });
    mockedEdit.mockReset().mockResolvedValue({ success: true, experienceId: marker.id, curatedFields: ['subjects.commemorates', 'metadata.inscription'] });
    renderDialog(marker);
    fireEvent.click(await screen.findByLabelText('Lived'));
    fireEvent.click(screen.getByLabelText('Died'));
    expect(screen.getByLabelText('Inscription')).toHaveValue('Qui\nmorì');
    // Its name and its types follow the acts, so no type is offered beside them (ADR-0281).
    expect(screen.getByText('Follows what the person did here, until you type your own')).toBeInTheDocument();
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
    expect(screen.queryByText('Residence')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Inscription'), { target: { value: 'Qui\nmorì Giacomo Leopardi' } });
    save();
    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(marker.id, {
      commemorates: [{ item: 'Q172599', label: 'Giacomo Leopardi', articleUrl: null, acts: ['died'], near: false }],
      inscription: 'Qui\nmorì Giacomo Leopardi',
    }));
  });
});

describe('CurationDialog and what a work depicts (#2421)', () => {
  // Big Vishnu (Q12498977) shows Vishnu (Q11380) riding Garuda (Q188676).
  const garuda = { qid: 'Q188676', label: 'Garuda', article_url: 'https://en.wikipedia.org/wiki/Garuda' };
  const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: 'https://en.wikipedia.org/wiki/Garuda' };
  const bigVishnu = { ...bamiyan, kinds: [{ ...bamiyan.kinds[0], kind_id: 3, source_id: 3, type: 'religious statue' }] } as Experience;

  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
  });

  it('is not offered on a place no source that reads it holds', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [] });
    renderDialog();
    await screen.findByText('Nobody named');
    expect(screen.queryByText('Depicts')).not.toBeInTheDocument();
  });

  it('is offered where a source that reads it holds the place still waiting for a curator', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [] });
    vi.mocked(fetchPlaceKinds).mockResolvedValueOnce({ kinds: [
      { membershipId: 9, kindId: 3, kindName: 'Public art', type: null, state: 'waiting', reason: null, added: false },
    ] } as never);
    renderDialog();
    expect(await screen.findByText('Depicts')).toBeInTheDocument();
  });

  it('keeps both lines shut until the stored lists are read, so an unread list is never saved as empty', async () => {
    let answer: (value: unknown) => void = () => {};
    mockedDetail.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    renderDialog(bigVishnu);
    expect(await screen.findByLabelText('Add a figure')).toBeDisabled();
    expect(screen.getByLabelText('Add a person or event')).toBeDisabled();

    answer({ ...bigVishnu, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [garuda] });
    await screen.findByTitle('Remove Garuda');
    expect(screen.getByLabelText('Add a figure')).toBeEnabled();
  });

  it('moves a figure read as commemorated to what the work depicts, and sends both lines', async () => {
    mockedDetail.mockResolvedValue({ ...bigVishnu, ...SHAPE_READ, metadata: {}, commemorates: [garuda], depicts: [] });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bigVishnu.id, curatedFields: ['subjects.commemorates', 'subjects.depicts'] });
    renderDialog(bigVishnu);
    await screen.findByTitle('Remove Garuda');
    expect(screen.getByText('No figure named')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Move Garuda to Depicts' }));
    expect(screen.getByText('Nobody named')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Garuda to Commemorates' })).toBeInTheDocument();
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bigVishnu.id, { commemorates: [], depicts: [GARUDA] }));
  });

  it('sends an emptied list as one, the curator\'s word that the work shows no named figure', async () => {
    mockedDetail.mockResolvedValue({ ...bigVishnu, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [garuda] });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bigVishnu.id, curatedFields: ['subjects.depicts'] });
    renderDialog(bigVishnu);

    fireEvent.click(await screen.findByTitle('Remove Garuda'));
    expect(screen.getByText('No figure named')).toBeInTheDocument();
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bigVishnu.id, { depicts: [] }));
  });
});

describe('CurationDialog and who made a place (#2651)', () => {
  // The Thinker (Q18003128), read with Rodin (Q30755) and the Hébrard foundry (Q3075740) both as its makers.
  const rodin = { qid: 'Q30755', label: 'Auguste Rodin', role: 'creator' as const, article_url: null };
  const hebrard = { qid: 'Q3075740', label: 'Fonderie Hébrard', role: 'creator' as const, article_url: null };

  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
  });

  it('sends the whole list once a role changes: the foundry cast this copy', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [], makers: [rodin, hebrard] });
    mockedEdit.mockResolvedValue({ success: true, experienceId: bamiyan.id, curatedFields: ['makers'] });
    renderDialog();

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Maker 2: role' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Cast by'));
    save();

    await waitFor(() => expect(mockedEdit).toHaveBeenCalledWith(bamiyan.id, {
      makers: [
        { item: 'Q30755', label: 'Auguste Rodin', role: 'creator' },
        { item: 'Q3075740', label: 'Fonderie Hébrard', role: 'cast_by' },
      ],
    }));
  });

  it('sends nothing of a row added and left without a name', async () => {
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: {}, commemorates: [], depicts: [], makers: [rodin] });
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'Add a maker' }));
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });
});

describe('the description while the place\'s own read fails (#657)', () => {
  beforeEach(() => {
    mockedEdit.mockReset();
    mockedDetail.mockReset();
  });

  it('says the stored paragraph did not load, keeps the field shut, and opens it once Try again reads it', async () => {
    // Bamiyan's paragraph is the place's own read's: a dialog that took a failed
    // read for an empty paragraph would offer to save over UNESCO's text.
    mockedDetail.mockRejectedValueOnce(new Error('502'));
    mockedDetail.mockResolvedValue({ ...bamiyan, ...BAMIYAN_TEXT, ...SHAPE_READ, metadata: { website: PORTAL_PAGE } });
    renderDialog();

    const note = await screen.findByText('The stored address and description did not load, so they cannot be edited yet.');
    expect(screen.getByLabelText(/^Description/)).toBeDisabled();

    fireEvent.click(within(note.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.getByLabelText(/^Description/)).toBeEnabled());
    expect(screen.getByLabelText(/^Description/)).toHaveValue(BAMIYAN_TEXT.description);
    expect(screen.queryByText(/did not load/)).not.toBeInTheDocument();
  });
});
