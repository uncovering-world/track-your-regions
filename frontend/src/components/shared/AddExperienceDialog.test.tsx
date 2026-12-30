/**
 * The new-place dialog goes through the form layer (ADR-0076, #1129).
 *
 * The rules themselves are held by `useEditForm.test.tsx`; this holds that the
 * dialog's create reaches them: what a curator left blank is not sent, and a
 * refusal lands on the field it names — the coordinates box for `latitude`,
 * which the body splits out of one field — or, naming none, above the button.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../utils/queryInvalidation', () => ({
  invalidateExperiences: vi.fn(),
}));

vi.mock('../../api/curation', () => ({
  assignExperienceToRegion: vi.fn(),
  createManualExperience: vi.fn(),
}));
vi.mock('../../api/experiences', () => ({
  searchExperiences: vi.fn(async () => ({ results: [] })),
  fetchExperienceKinds: vi.fn(async () => [
    { id: 1, name: 'World Heritage Sites', display_priority: 1 },
    { id: 2, name: 'Art Museums', display_priority: 2 },
  ]),
}));
// The auto-fill finds nothing: what is sent is what the curator filled in.
vi.mock('../../api/geocode', () => ({
  searchPlaces: vi.fn(async () => []),
  suggestImageUrl: vi.fn(async () => { throw new Error('No image found'); }),
}));

// The picker draws a map, which happy-dom cannot; here it only has to set the pin.
// The pin is passed per test: a right one, and one whose latitude was mistyped.
let pin = { lat: 34.3964, lng: 64.5161 };
vi.mock('./LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (c: { lat: number; lng: number }) => void }) => (
    <div data-testid="location-picker">
      <button type="button" onClick={() => onChange(pin)}>Drop pin</button>
    </div>
  ),
}));

import { assignExperienceToRegion, createManualExperience } from '../../api/curation';
import { searchExperiences } from '../../api/experiences';
import { searchPlaces, suggestImageUrl } from '../../api/geocode';
import { ApiError } from '../../api/fetchUtils';
import { AddExperienceDialog } from './AddExperienceDialog';

const mockedCreate = createManualExperience as unknown as ReturnType<typeof vi.fn>;

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AddExperienceDialog open onClose={vi.fn()} regionId={5} regionName="Afghanistan" defaultKindId={1} />
    </QueryClientProvider>,
  );
}

/** The Minaret of Jam, filled in with its name and a pin and nothing else. */
function fillMinaret() {
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Minaret of Jam' } });
  fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
  pickCreate();
}

/** Create, saying why from the list the button opens (#863): the rule missed it, then the button that says so (#2676). */
function pickCreate() {
  fireEvent.click(screen.getByRole('button', { name: 'Create Experience' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create Experience: the rule missed it' }));
}

/** The same, once the button is there to find. */
async function create() {
  await screen.findByRole('button', { name: 'Create Experience' });
  pickCreate();
}

beforeEach(() => {
  mockedCreate.mockReset();
  pin = { lat: 34.3964, lng: 64.5161 };
});

describe('AddExperienceDialog create', () => {
  it('sends what was filled in and no blank key for what was not', async () => {
    mockedCreate.mockResolvedValue({ id: 900 });
    renderDialog();

    fillMinaret();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    // Strict: a key sent as `undefined` or `''` fails here, where toEqual would pass it.
    expect(mockedCreate.mock.calls[0][0]).toStrictEqual({
      name: 'Minaret of Jam',
      kindId: 1,
      latitude: 34.3964,
      longitude: 64.5161,
      regionId: 5,
      reasonCode: 'missing-from-rule',
    });
  });

  it('opens on the museum of a cast, and tells the save which cast it takes (ADR-0355)', async () => {
    mockedCreate.mockResolvedValue({ id: 903 });
    const onCreated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddExperienceDialog
          open onClose={vi.fn()} regionId={7} defaultKindId={2} onCreated={onCreated}
          museumOfCast={{ castId: 12, item: 'Q1752085', name: 'Norton Simon Museum', latitude: 34.1462, longitude: -118.1592, kinds: [2] }}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Add Norton Simon Museum')).toBeTruthy();
    // Its list is named for a screen reader, not only drawn with a label.
    expect(screen.getByRole('combobox', { name: /^Kind/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    // Only the kinds the next run would know the museum by.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /^Kind/ }));
    expect((await screen.findAllByRole('option')).map(option => option.textContent)).toEqual(['Art Museums']);
    fireEvent.click(screen.getByRole('option', { name: 'Art Museums' }));
    pickCreate();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toStrictEqual({
      name: 'Norton Simon Museum', kindId: 2, latitude: 34.1462, longitude: -118.1592, regionId: 7,
      reasonCode: 'missing-from-rule', museumOfCast: { castId: 12, item: 'Q1752085' },
    });
  });

  it('sends the address typed (#1193)', async () => {
    mockedCreate.mockResolvedValue({ id: 902 });
    renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: /^Address/ }), { target: { value: 'c/o Freud, Berggasse 19' } });
    fillMinaret();
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ address: 'c/o Freud, Berggasse 19' });
  });

  it('offers an addition\'s reasons, and keeps the curator\'s words under Other…', async () => {
    mockedCreate.mockResolvedValue({ id: 901 });
    renderDialog();
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));

    fireEvent.click(screen.getByRole('button', { name: 'Create Experience' }));
    expect(screen.getByText('Why add it by hand?')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['The rule missed it', 'Other…']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Other…' }));
    fireEvent.change(screen.getByLabelText('A few words'), { target: { value: 'a minaret no rule reads' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Create Experience' })).getByRole('button', { name: 'Done' }));
    // A pick only chooses (#2676): the button that names the act records it.
    expect(mockedCreate).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Create Experience: another reason' }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ reasonCode: 'other', note: 'a minaret no rule reads', regionId: 5 });
  });

  it('shows a refusal naming latitude under the coordinates', async () => {
    pin = { lat: 94.3964, lng: 64.5161 };
    const message = 'Number must be less than or equal to 90';
    mockedCreate.mockRejectedValue(new ApiError(
      `Validation error — latitude: ${message}`, 400, 'Validation error', undefined,
      [{ path: 'latitude', message }],
    ));
    renderDialog();

    fillMinaret();

    const shown = await screen.findByText(message);
    expect(screen.getByTestId('location-picker').parentElement).toContainElement(shown);
    // On its field, and nowhere else.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a refusal naming no field as the form error', async () => {
    mockedCreate.mockRejectedValue(new ApiError('Curator access required', 403, 'Curator access required', undefined));
    renderDialog();

    fillMinaret();

    expect(await screen.findByRole('alert')).toHaveTextContent('Curator access required');
  });
});

/**
 * A draft kept across a close (#1147): the lazy wrapper keeps the dialog
 * mounted so a half-typed place survives, and the reopened draft behaves as
 * it did before — its kind and type stay, and a value auto-fill wrote for the
 * old name still moves with a new one.
 */
describe('a draft kept across a close', () => {
  const mockedSearch = searchPlaces as unknown as ReturnType<typeof vi.fn>;
  beforeEach(() => { mockedSearch.mockClear(); });
  const JAM = { lat: 34.3964, lng: 64.5161, display_name: 'Minaret of Jam, Ghor, Afghanistan' };
  const BAMIYAN = { lat: 34.8318, lng: 67.8273, display_name: 'Buddhas of Bamiyan, Bamyan, Afghanistan' };

  function renderKept(defaultKindId?: number) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (open: boolean, kind: number | undefined) => (
      <QueryClientProvider client={client}>
        <AddExperienceDialog open={open} onClose={vi.fn()} regionId={5} regionName="Afghanistan" defaultKindId={kind} />
      </QueryClientProvider>
    );
    const { rerender } = render(view(true, defaultKindId));
    return {
      /**
       * Close with the Close button and open again: from the same button by
       * default, from a kind's "+" when given a kind, from one naming none on null.
       */
      closeAndReopen: (reopenWith: number | null = defaultKindId ?? null) => {
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        rerender(view(false, defaultKindId));
        rerender(view(true, reopenWith ?? undefined));
      },
    };
  }

  const kindSelect = async () => (await screen.findAllByRole('combobox'))[0];
  const typeSelect = async () => (await screen.findAllByRole('combobox'))[1];

  const nameBox = () => screen.getByRole('textbox', { name: /^Name/ });

  it('keeps the kind the curator chose', async () => {
    const { closeAndReopen } = renderKept(undefined);
    fireEvent.mouseDown((await screen.findAllByRole('combobox'))[0]);
    fireEvent.click(await screen.findByRole('option', { name: 'World Heritage Sites' }));

    closeAndReopen();

    expect(await kindSelect()).toHaveTextContent('World Heritage Sites');
  });

  it('starts the draft after a create with no kind, for the next opening to name', async () => {
    mockedCreate.mockResolvedValue({ id: 902 });
    const { closeAndReopen } = renderKept(1);
    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
    await create();
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));

    // Reopened from the list's generic button, which names no kind.
    closeAndReopen(null);

    expect(await kindSelect()).not.toHaveTextContent('World Heritage Sites');
  });

  it('keeps the kind when reopened from a button that names none', async () => {
    const { closeAndReopen } = renderKept(1);
    // The kinds arrive from a query; the select reads blank until they do.
    await waitFor(async () => expect(await kindSelect()).toHaveTextContent('World Heritage Sites'));

    closeAndReopen(null);

    await waitFor(async () => expect(await kindSelect()).toHaveTextContent('World Heritage Sites'));
    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
    // The kind is the form's value, not only the select's label.
    expect(screen.getByRole('button', { name: 'Create Experience' })).toBeEnabled();
  });

  it('keeps the type when reopened from the kind it already has', async () => {
    const { closeAndReopen } = renderKept(undefined);
    fireEvent.mouseDown(await kindSelect());
    fireEvent.click(await screen.findByRole('option', { name: 'World Heritage Sites' }));
    fireEvent.mouseDown(await typeSelect());
    fireEvent.click(await screen.findByRole('option', { name: 'Cultural' }));

    closeAndReopen(1);

    expect(await typeSelect()).toHaveTextContent('Cultural');
  });

  it('looks a place up only when asked, never as the name is typed', async () => {
    renderKept(1);

    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    expect(mockedSearch).not.toHaveBeenCalled();

    fireEvent.keyDown(nameBox(), { key: 'Enter' });
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledWith('Minaret of Jam Afghanistan', 1));
  });

  it('drops a lookup still running when the name changes under it', async () => {
    let answer!: (places: typeof JAM[]) => void;
    mockedSearch.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderKept(1);

    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(1));
    fireEvent.change(nameBox(), { target: { value: 'Buddhas of Bamiyan' } });
    answer([JAM]);

    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(screen.queryByText(/Minaret of Jam, Ghor/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Look up' })).not.toBeDisabled();
    mockedSearch.mockImplementation(async () => []);
  });

  it("looks up again without moving a pin the curator placed since", async () => {
    mockedSearch.mockImplementation(async (query: string) => [query.startsWith('Minaret') ? JAM : BAMIYAN]);
    mockedCreate.mockResolvedValue({ id: 902 });
    pin = { lat: 34.3967, lng: 64.5158 };
    renderKept(1);

    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
    fireEvent.change(nameBox(), { target: { value: 'Buddhas of Bamiyan' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Look up again' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(2));
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ latitude: pin.lat, longitude: pin.lng });
    mockedSearch.mockImplementation(async () => []);
  });

  it('moves a pin a lookup placed when the name is replaced after reopening', async () => {
    mockedSearch.mockImplementation(async (query: string) => [query.startsWith('Minaret') ? JAM : BAMIYAN]);
    mockedCreate.mockResolvedValue({ id: 901 });
    const { closeAndReopen } = renderKept(1);

    fireEvent.change(nameBox(), { target: { value: 'Minaret of Jam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(1));
    closeAndReopen();

    // Replaced by clearing it first, which forgets the last lookup.
    fireEvent.change(nameBox(), { target: { value: '' } });
    fireEvent.change(nameBox(), { target: { value: 'Buddhas of Bamiyan' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    await waitFor(() => expect(mockedSearch).toHaveBeenCalledTimes(2));
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({
      name: 'Buddhas of Bamiyan', latitude: BAMIYAN.lat, longitude: BAMIYAN.lng,
    });
    mockedSearch.mockImplementation(async () => []);
  });
});

/**
 * The location a lookup fills in (#270): the matched item's own coordinate
 * where the item is the place — no place was found, or the item is the one the
 * found place links to — and the found place's point otherwise; a lookup that
 * finds neither says so. The place search is asked with the region's name first and
 * by the name alone when that finds nothing: *Europe*, the region the defect
 * was found in, is no part of an address, and "Charles Bridge Europe" finds
 * nothing.
 */
describe('the location a lookup fills in', () => {
  const mockedSearch = searchPlaces as unknown as ReturnType<typeof vi.fn>;
  const mockedSuggest = suggestImageUrl as unknown as ReturnType<typeof vi.fn>;
  // Charles Bridge as Wikidata holds it (Q204871), with its coordinate (P625).
  const CHARLES_BRIDGE = {
    imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Prague%2007-2016%20View%20from%20Petrinska%20Tower%20img2.jpg',
    source: 'wikidata_search',
    entityLabel: 'Charles Bridge',
    wikidataId: 'Q204871',
    description: 'bridge in Prague, Czech Republic',
    coordinates: { lat: 50.086388888889, lng: 14.411944444444 },
  };
  // The Mona Lisa (Q12418): a picture and a description, and no coordinate of its own.
  const MONA_LISA = {
    imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Mona%20Lisa%2C%20by%20Leonardo%20da%20Vinci%2C%20from%20C2RMF%20retouched.jpg',
    source: 'wikidata_search',
    entityLabel: 'Mona Lisa',
    wikidataId: 'Q12418',
    description: 'oil painting by Leonardo da Vinci in the Louvre, Paris',
  };

  beforeEach(() => {
    mockedSearch.mockReset();
    mockedSearch.mockImplementation(async () => []);
    mockedSuggest.mockReset();
  });
  afterEach(() => {
    mockedSuggest.mockImplementation(async () => { throw new Error('No image found'); });
  });

  function renderIn(regionName: string) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AddExperienceDialog open onClose={vi.fn()} regionId={7} regionName={regionName} defaultKindId={1} />
      </QueryClientProvider>,
    );
  }
  function lookUpIn(regionName: string, name: string) {
    renderIn(regionName);
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: name } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
  }
  const lookUpInEurope = (name: string) => lookUpIn('Europe', name);

  it("asks once, with the region's name, where the search can use it", async () => {
    // What Nominatim answers for "Old Town Hall Czechia": Brno's, where the name
    // alone finds the one in Hemel Hempstead.
    const BRNO = { display_name: 'Stará radnice, Mečová, Brno-město', lat: 49.193013, lng: 16.6080704, type: 'townhall', wikidataId: 'Q439347' };
    mockedSearch.mockImplementation(async (query: string) => (query === 'Old Town Hall Czechia' ? [BRNO] : []));
    mockedSuggest.mockImplementation(async () => { throw new Error('No image found'); });
    mockedCreate.mockResolvedValue({ id: 904 });
    lookUpIn('Czechia', 'Old Town Hall');

    expect(await screen.findByText(/Found: Stará radnice/)).toBeInTheDocument();
    // OpenStreetMap's data, shown with its credit (#2356).
    expect(screen.getByText('Found by Nominatim · © OpenStreetMap contributors')).toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedSearch.mock.calls).toEqual([['Old Town Hall Czechia', 1]]);
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ latitude: BRNO.lat, longitude: BRNO.lng });
  });

  it("asks again by the name alone where the region's name finds nothing", async () => {
    // Karlův most as Nominatim answers "Charles Bridge", linked to Q204871.
    const KARLUV_MOST = { display_name: 'Karlův most, Křižovnické náměstí, Staré Město', lat: 50.0866258, lng: 14.4101485, type: 'bridge', wikidataId: 'Q204871' };
    mockedSearch.mockImplementation(async (query: string) => (query === 'Charles Bridge' ? [KARLUV_MOST] : []));
    mockedSuggest.mockImplementation(async () => ({ ...CHARLES_BRIDGE, source: 'wikidata_direct' }));
    mockedCreate.mockResolvedValue({ id: 905 });
    lookUpInEurope('Charles Bridge');

    expect(await screen.findByText('Charles Bridge', { selector: 'strong' })).toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedSearch.mock.calls).toEqual([['Charles Bridge Europe', 1], ['Charles Bridge', 1]]);
    expect(mockedSuggest).toHaveBeenCalledWith(expect.objectContaining({ wikidataId: 'Q204871' }));
    // The item's own coordinate, not Nominatim's point for the same bridge.
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ latitude: 50.086388888889, longitude: 14.411944444444 });
  });

  it("places the pin at the matched item's coordinate when the place search finds nothing", async () => {
    mockedSuggest.mockImplementation(async () => CHARLES_BRIDGE);
    mockedCreate.mockResolvedValue({ id: 903 });
    lookUpInEurope('Charles Bridge');

    expect(await screen.findByText('Charles Bridge', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.queryByText(/No location found/)).not.toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({
      name: 'Charles Bridge', latitude: 50.086388888889, longitude: 14.411944444444, regionId: 7,
    });
  });

  it('says beside the match that no location was found, until the curator sets one', async () => {
    mockedSuggest.mockImplementation(async () => MONA_LISA);
    lookUpInEurope('Mona Lisa');

    expect(await screen.findByText('Mona Lisa', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/No location found/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Experience' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
    expect(screen.queryByText(/No location found/)).not.toBeInTheDocument();
  });

  it('says no location was found when nothing matched at all', async () => {
    mockedSuggest.mockImplementation(async () => { throw new Error('No image found'); });
    lookUpInEurope('Charles Bridge');

    expect(await screen.findByText(/No location found/)).toBeInTheDocument();
  });

  it('keeps a pin the curator drops while the lookup runs', async () => {
    let answer!: (suggestion: typeof CHARLES_BRIDGE) => void;
    mockedSuggest.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    mockedCreate.mockResolvedValue({ id: 906 });
    pin = { lat: 50.0865, lng: 14.4114 };
    lookUpInEurope('Charles Bridge');

    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Drop pin' }));
    answer(CHARLES_BRIDGE);
    expect(await screen.findByText('Charles Bridge', { selector: 'strong' })).toBeInTheDocument();

    // The pin is the curator's, not the lookup's: a lookup asked again leaves it.
    mockedSuggest.mockImplementation(async () => CHARLES_BRIDGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Look up again' }));
    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(2));
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({ latitude: pin.lat, longitude: pin.lng });
  });

  it('fills nothing from an item matched by the bare name elsewhere', async () => {
    // Brno's Old Town Hall as Nominatim answers "Old Town Hall Czechia", here
    // without its wikidata tag; the name layer then matches Hanover's (Q439391).
    const BRNO = { display_name: 'Stará radnice, Mečová, Brno-město', lat: 49.193013, lng: 16.6080704, type: 'townhall', wikidataId: null };
    const HANOVER = {
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/L1040840b%20Altes%20Rathaus%20Hannover%20v%20W.jpg',
      source: 'wikidata_search',
      entityLabel: 'Old Town Hall',
      wikidataId: 'Q439391',
      description: 'old town hall in Hanover, Germany',
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Old_Town_Hall_(Hanover)',
      coordinates: { lat: 52.37122549513791, lng: 9.736017726780437 },
    };
    mockedSearch.mockImplementation(async (query: string) => (query === 'Old Town Hall Czechia' ? [BRNO] : []));
    mockedSuggest.mockImplementation(async () => HANOVER);
    mockedCreate.mockResolvedValue({ id: 907 });
    lookUpIn('Czechia', 'Old Town Hall');

    // The namesake is named for the curator to judge, never as the place's match.
    expect(await screen.findByText(/No item matched the place/)).toBeInTheDocument();
    expect(screen.getByText('(Q439391)', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/Matched:/)).not.toBeInTheDocument();
    expect(screen.getByText(/Found: Stará radnice/)).toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const sent = mockedCreate.mock.calls[0][0];
    expect(sent).toMatchObject({ latitude: BRNO.lat, longitude: BRNO.lng });
    expect(sent).not.toHaveProperty('imageUrl');
    expect(sent).not.toHaveProperty('description');
    expect(sent).not.toHaveProperty('wikipediaUrl');
  });

  it('takes back what an earlier lookup filled when the next finds only a namesake', async () => {
    // The first lookup finds no place, so the name layer's Hanover hall is taken
    // as the place; looked up again, Nominatim finds Brno's, and Hanover's
    // picture, description and link must not stay under it.
    const BRNO = { display_name: 'Stará radnice, Mečová, Brno-město', lat: 49.193013, lng: 16.6080704, type: 'townhall', wikidataId: null };
    const HANOVER = {
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/L1040840b%20Altes%20Rathaus%20Hannover%20v%20W.jpg',
      source: 'wikidata_search',
      entityLabel: 'Old Town Hall',
      wikidataId: 'Q439391',
      description: 'old town hall in Hanover, Germany',
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Old_Town_Hall_(Hanover)',
      coordinates: { lat: 52.37122549513791, lng: 9.736017726780437 },
    };
    mockedSearch.mockImplementation(async () => []);
    mockedSuggest.mockImplementation(async () => HANOVER);
    mockedCreate.mockResolvedValue({ id: 909 });
    lookUpIn('Czechia', 'Old Town Hall');
    expect(await screen.findByText('Old Town Hall', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(/Matched:/)).toBeInTheDocument();

    mockedSearch.mockImplementation(async (query: string) => (query === 'Old Town Hall Czechia' ? [BRNO] : []));
    fireEvent.click(screen.getByRole('button', { name: 'Look up again' }));
    expect(await screen.findByText(/No item matched the place/)).toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const sent = mockedCreate.mock.calls[0][0];
    expect(sent).toMatchObject({ latitude: BRNO.lat, longitude: BRNO.lng });
    expect(sent).not.toHaveProperty('imageUrl');
    expect(sent).not.toHaveProperty('description');
    expect(sent).not.toHaveProperty('wikipediaUrl');
    mockedSearch.mockImplementation(async () => []);
  });

  it('drops a Suggest answer that arrives after a lookup started', async () => {
    // Suggest is pressed, then Look up finds Brno and refuses Hanover's hall as
    // a namesake; Suggest's answer, Hanover's, must not bring it back.
    const BRNO = { display_name: 'Stará radnice, Mečová, Brno-město', lat: 49.193013, lng: 16.6080704, type: 'townhall', wikidataId: null };
    const HANOVER = {
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/L1040840b%20Altes%20Rathaus%20Hannover%20v%20W.jpg',
      source: 'wikidata_search',
      entityLabel: 'Old Town Hall',
      wikidataId: 'Q439391',
      description: 'old town hall in Hanover, Germany',
      wikipediaUrl: 'https://en.wikipedia.org/wiki/Old_Town_Hall_(Hanover)',
      coordinates: { lat: 52.37122549513791, lng: 9.736017726780437 },
    };
    let answerSuggest: (value: typeof HANOVER) => void = () => {};
    mockedSuggest.mockImplementation(async () => HANOVER);
    mockedSuggest.mockImplementationOnce(() => new Promise((resolve) => { answerSuggest = resolve; }));
    mockedSearch.mockImplementation(async (query: string) => (query === 'Old Town Hall Czechia' ? [BRNO] : []));
    mockedCreate.mockResolvedValue({ id: 910 });
    renderIn('Czechia');
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Old Town Hall' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest' }));
    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByText(/No item matched the place/)).toBeInTheDocument();
    await act(async () => { answerSuggest(HANOVER); });

    expect(screen.getByText(/No item matched the place/)).toBeInTheDocument();
    expect(screen.queryByText(/Matched:/)).not.toBeInTheDocument();
    await create();
    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const sent = mockedCreate.mock.calls[0][0];
    expect(sent).not.toHaveProperty('imageUrl');
    expect(sent).not.toHaveProperty('description');
    expect(sent).not.toHaveProperty('wikipediaUrl');
    mockedSearch.mockImplementation(async () => []);
  });

  it('drops a Suggest answer for a name edited while it ran, and says nothing was found', async () => {
    const HANOVER = {
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/L1040840b%20Altes%20Rathaus%20Hannover%20v%20W.jpg',
      source: 'wikidata_search',
      entityLabel: 'Old Town Hall',
      wikidataId: 'Q439391',
      description: 'old town hall in Hanover, Germany',
      coordinates: { lat: 52.37122549513791, lng: 9.736017726780437 },
    };
    let answerSuggest: (value: typeof HANOVER) => void = () => {};
    mockedSuggest.mockImplementationOnce(() => new Promise((resolve) => { answerSuggest = resolve; }));
    renderIn('Czechia');
    const nameField = screen.getByRole('textbox', { name: /^Name/ });
    fireEvent.change(nameField, { target: { value: 'Old Town Hall' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest' }));
    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(1));

    fireEvent.change(nameField, { target: { value: 'Old Town Hall Brno' } });
    // The mutation's state reaches the screen a tick after its promise settles.
    await act(async () => {
      answerSuggest(HANOVER);
      await new Promise(resolve => setTimeout(resolve, 20));
    });

    expect(screen.queryByText(/Found via/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Image URL/ })).toHaveValue('');
  });

  it("places the pin at the matched item's coordinate and keeps the curator's own picture", async () => {
    const own = 'https://commons.wikimedia.org/wiki/Special:FilePath/Karl%C5%AFv%20most%20at%20dawn.jpg';
    mockedSuggest.mockImplementation(async () => CHARLES_BRIDGE);
    mockedCreate.mockResolvedValue({ id: 908 });
    renderIn('Europe');
    fireEvent.change(screen.getByRole('textbox', { name: /^Image URL/ }), { target: { value: own } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Charles Bridge' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));

    expect(await screen.findByText('Charles Bridge', { selector: 'strong' })).toBeInTheDocument();
    await create();

    await waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(mockedCreate.mock.calls[0][0]).toMatchObject({
      latitude: 50.086388888889, longitude: 14.411944444444, imageUrl: own,
    });
  });

  it('does not suggest by an item a lookup took for another name', async () => {
    // The Minaret of Jam as Nominatim answers it, linked to Q192981.
    const JAM = { display_name: 'Minaret of Jam, Ghor, Afghanistan', lat: 34.3964, lng: 64.5161, type: 'tower', wikidataId: 'Q192981' };
    mockedSearch.mockImplementation(async (query: string) => (query.startsWith('Minaret') ? [JAM] : []));
    mockedSuggest.mockImplementation(async () => { throw new Error('No image found'); });
    lookUpIn('Afghanistan', 'Minaret of Jam');
    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(1));

    // A new name the place search finds nothing for: the minaret's id goes with it.
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Buddhas of Bamiyan' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Look up again' }));
    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Suggest' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Suggest' }));

    await waitFor(() => expect(mockedSuggest).toHaveBeenCalledTimes(3));
    expect(mockedSuggest.mock.calls[2][0].wikidataId).toBeUndefined();
  });
});

/** Adding a place the catalogue holds to the region, from Search & Add (#863). */
describe('adding an existing place to the region', () => {
  it('says why, from an addition\'s reasons, and sends it with the region', async () => {
    const mockedFind = searchExperiences as unknown as ReturnType<typeof vi.fn>;
    const mockedAssign = assignExperienceToRegion as unknown as ReturnType<typeof vi.fn>;
    mockedFind.mockResolvedValue({ results: [{ id: 3218, name: 'Minaret of Jam', kind_name: 'World Heritage Sites' }] });
    mockedAssign.mockResolvedValue({ success: true, experienceId: 3218, regionId: 5 });
    renderDialog();

    fireEvent.click(screen.getByRole('tab', { name: 'Search & Add' }));
    fireEvent.change(screen.getByPlaceholderText('Search experiences by name...'), { target: { value: 'Jam' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['The rule missed it', 'Other…']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'The rule missed it' }));
    expect(mockedAssign).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add: the rule missed it' }));

    await waitFor(() => expect(mockedAssign).toHaveBeenCalledWith(3218, { regionId: 5, reasonCode: 'missing-from-rule' }));
  });
});
